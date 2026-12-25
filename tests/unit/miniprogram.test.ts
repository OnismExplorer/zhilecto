import { afterEach, describe, expect, it, vi } from "vitest";
import { miniProgram, settle } from "../support/miniprogram";

const ORIGIN = "http://127.0.0.1:3000";
const TOKEN = "t".repeat(43);
const TICKET = "T".repeat(43);

async function until(check: () => unknown, rounds = 50) {
  for (let i = 0; i < rounds && !check(); i++) await settle();
  expect(check()).toBeTruthy();
}

function signedIn(storage: Map<string, unknown>) {
  storage.set("zhilecto.session", TOKEN);
  storage.set("zhilecto.sessionOrigin", ORIGIN);
  storage.set("zhilecto.sessionUser", "u1");
}

const exam = () => ({
  id: "e1", status: "active", title: "模拟", now: new Date().toISOString(), deadlineAt: null, score: null,
  items: ["i1", "i2"].map((id) => ({ id, questionId: "q-" + id, type: "essay", prompt: "题目", response: null, flagged: false })),
});

type Instance = Record<string, (...args: never[]) => unknown> & { data: Record<string, unknown> };
let open: Instance | null = null;
afterEach(() => {
  open?.onUnload?.();
  open = null;
});

describe("mini program answer input", () => {
  type Observer = (question: unknown, response: unknown, revealed: boolean, languages: string[]) => void;
  const observe = (input: Instance) => (input.observers as unknown as Record<string, Observer>)["question, response, revealed, judgeLanguages"].bind(input);

  it("keeps the served option order until the answer is revealed", () => {
    const { instance } = miniProgram();
    const input = instance("components/answer-input/index.js");
    const question = { id: "a", type: "single", options: [{ id: "o2", md: "B" }, { id: "o1", md: "A" }], authoredOrder: ["o1", "o2"] };
    observe(input)(question, null, false, []);
    expect((input.data.choices as { id: string }[]).map((c) => c.id)).toEqual(["o2", "o1"]);
    observe(input)(question, null, true, []);
    expect((input.data.choices as { id: string }[]).map((c) => c.id)).toEqual(["o1", "o2"]);
  });

  it("sets a text answer once per question instead of on every keystroke", () => {
    const { instance } = miniProgram();
    const input = instance("components/answer-input/index.js");
    observe(input)({ id: "e", type: "essay" }, { kind: "text", text: "x" }, false, []);
    observe(input)({ id: "e", type: "essay" }, { kind: "text", text: "xy" }, false, []);
    expect(input.data.text).toBe("x");
    observe(input)({ id: "f", type: "essay" }, null, false, []);
    expect(input.data.text).toBe("");
  });
});

describe("mini program exam", () => {
  it("sends the last answer when the page is left within the save delay", async () => {
    const mp = miniProgram({ exam: () => mp.ok(exam()), "exam-answer": () => mp.ok(null) });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/exams/run.js"));
    page.onLoad({ id: "e1" } as never);
    page.onShow();
    await until(() => page.data.exam);
    page.changeResponse({ detail: { response: { kind: "text", text: "hello" } } } as never);
    open = null;
    page.onUnload();
    await until(() => mp.requests.some((r) => r.operation === "exam-answer"));
    expect(mp.requests.find((r) => r.operation === "exam-answer")?.body).toMatchObject({ itemId: "i1", response: { text: "hello" } });
    await until(() => !mp.storage.has("zhilecto.exam.e1.i1"));
  });

  it("sends answers kept from an earlier visit, also right before submitting", async () => {
    let online = false;
    const mp = miniProgram({
      exam: () => mp.ok(exam()),
      "exam-answer": () => (online ? mp.ok(null) : { status: 500, data: { ok: false, message: "offline" } }),
      "exam-submit": () => mp.ok(null),
    });
    signedIn(mp.storage);
    mp.storage.set("zhilecto.exam.e1.i2", { response: { kind: "text", text: "kept" }, stamp: 1 });
    const page = (open = mp.instance("pages/exams/run.js"));
    page.onLoad({ id: "e1" } as never);
    page.onShow();
    await until(() => page.data.exam);
    // Still offline: the answer stays on the device and the answer sheet counts it.
    expect((page.data.tiles as { answered: boolean }[]).map((t) => t.answered)).toEqual([false, true]);

    online = true;
    await page.submit();
    const sent = mp.requests.map((r) => r.operation);
    expect(sent.lastIndexOf("exam-answer")).toBeLessThan(sent.indexOf("exam-submit"));
    expect(mp.requests.findLast((r) => r.operation === "exam-answer")?.body).toMatchObject({ itemId: "i2", response: { text: "kept" } });
    expect(mp.storage.has("zhilecto.exam.e1.i2")).toBe(false);
    expect(String(mp.calls.find((c) => c.api === "showModal")?.options.content)).toContain("还有 1 题未作答");
  });
});

describe("mini program exam results", () => {
  it("says how far the judge is, asks again, and offers the self-rating only once it is done", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const coding = { id: "i1", position: 1, questionId: "q1", type: "coding", prompt: "p", response: { kind: "code", code: "x" }, flagged: false, score: null as number | null, isCorrect: null as boolean | null };
      let judging: unknown = { answer: 1, answers: 2, done: 120, total: 600, stopped: false };
      const mp = miniProgram({ exam: () => mp.ok({ ...exam(), status: "submitted", judging, score: { ratio: null }, items: [coding] }) });
      signedIn(mp.storage);
      const page = mp.instance("pages/exams/run.js");
      page.onLoad({ id: "e1" } as never);
      page.onShow();
      await vi.waitFor(() => expect(page.data.exam).toBeTruthy());
      expect(page.data).toMatchObject({ judging: true, judgeText: "正在评测编程题 1 / 2 · 用例 120 / 600…" });
      judging = null;
      Object.assign(coding, { score: 1, isCorrect: true });
      await vi.advanceTimersByTimeAsync(3000);
      await vi.waitFor(() => expect(page.data).toMatchObject({ judging: false, judgeText: "", current: { score: 1 } }));
      const asked = mp.requests.length;
      await vi.advanceTimersByTimeAsync(9000);
      expect(mp.requests).toHaveLength(asked);
      page.onUnload();
    } finally { vi.useRealTimers(); }
  });
});

describe("mini program sign-in", () => {
  it("opens the login page with the page to return to", async () => {
    const mp = miniProgram();
    mp.stack.push({ route: "pages/detail/index", options: { kind: "question", id: "x", ticket: "secret" } });
    const api = (await import("node:module")).createRequire(import.meta.url)("../../miniprogram/utils/api.js");
    expect(api.requireLogin()).toBe(false);
    expect(mp.calls.find((c) => c.api === "reLaunch")?.options.url).toBe(
      "/pages/login/index?redirect=" + encodeURIComponent("/pages/detail/index?kind=question&id=x"),
    );
  });

  it("signs in with WeChat from the website and signs the web-view in", async () => {
    const mp = miniProgram({
      "wechat-login": () => mp.ok({ token: TOKEN, userId: "u1" }),
      "web-ticket": () => mp.ok(TICKET),
    });
    const page = mp.instance("pages/login/index.js");
    page.onLoad({ mode: "wechat", next: encodeURIComponent("/questions") } as never);
    await until(() => mp.calls.some((c) => c.api === "reLaunch"));
    expect(mp.calls.find((c) => c.api === "reLaunch")?.options.url).toBe(`/pages/web/index?ticket=${TICKET}&path=${encodeURIComponent("/questions")}`);
    expect(mp.storage.get("zhilecto.session")).toBe(TOKEN);
  });

  it("adopts the website's ticket on a native page", async () => {
    const mp = miniProgram({ handoff: () => mp.ok({ token: TOKEN, userId: "u1" }) });
    const page = mp.instance("pages/data/index.js");
    page.onLoad({ ticket: TICKET, mode: "restore", section: "export" } as never);
    await page.onShow();
    expect(mp.requests[0]).toEqual({ operation: "handoff", body: TICKET });
    expect(mp.storage.get("zhilecto.session")).toBe(TOKEN);
    expect(page.data.mode).toBe("restore");
    expect(mp.calls.some((c) => c.api === "pageScrollTo")).toBe(true);
  });

  it("says so when the website's ticket has expired", async () => {
    const mp = miniProgram({ handoff: () => ({ status: 403, data: { ok: false, message: "expired" } }) });
    const page = mp.instance("pages/data/index.js");
    page.onLoad({ ticket: TICKET } as never);
    await page.onShow();
    expect(page.data.expired).toBe(true);
    expect(mp.calls.some((c) => c.api === "reLaunch")).toBe(false);
  });
});

describe("mini program web-view", () => {
  it("opens deep links, signs in with a ticket and refuses other sites", () => {
    const mp = miniProgram();
    const page = mp.instance("pages/web/index.js");
    page.onLoad({ path: encodeURIComponent("/c/abcdefghijklmnop") } as never);
    expect(page.data.src).toBe(ORIGIN + "/c/abcdefghijklmnop");
    page.onLoad({ path: "//evil.example/x" } as never);
    expect(page.data.src).toBe(ORIGIN + "/");
    page.onLoad({ ticket: TICKET, path: "/today" } as never);
    expect(page.data.src).toBe(`${ORIGIN}/api/miniprogram/web-session?ticket=${TICKET}&next=${encodeURIComponent("/today")}`);
  });

  it("forwards the page being read, which opens the same page again", () => {
    const mp = miniProgram();
    const page = mp.instance("pages/web/index.js");
    const shared = page.onShareAppMessage({ webViewUrl: ORIGIN + "/questions?q=%E4%B8%AD" } as never) as { path: string };
    const query = shared.path.slice(shared.path.indexOf("?path=") + 6);
    // The runtime may hand the query over encoded or already decoded.
    for (const path of [query, decodeURIComponent(query)]) {
      page.onLoad({ path } as never);
      expect(page.data.src).toBe(ORIGIN + "/questions?q=%E4%B8%AD");
    }
    expect((page.onShareAppMessage({ webViewUrl: ORIGIN + "/api/miniprogram/web-session?ticket=x" } as never) as { path: string }).path)
      .toBe("/pages/web/index?path=%2F");
  });
});

describe("mini program practice", () => {
  const session = () => ({
    id: "s1", status: "active", elapsedMs: 0, judgeLanguages: [],
    items: [{ id: "p1", questionId: "q1", type: "essay", status: "pending", prompt: "题目", response: null, previews: { again: 60, hard: 3600, good: 86400 } }],
  });

  it("answers with the words just typed, even when the page reloads within the draft delay", async () => {
    const mp = miniProgram({ "practice-session": () => mp.ok(session()), "practice-answer": () => mp.ok({}) });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/practice/index.js"));
    page.onLoad({ id: "s1" } as never);
    page.onShow();
    await until(() => page.data.current);
    page.changeResponse({ detail: { response: { kind: "text", text: "最新的回答" } } } as never);
    await page.reload();
    await page.answer();
    expect(mp.requests.find((r) => r.operation === "practice-answer")?.body).toMatchObject({ response: { text: "最新的回答" } });
  });
  it("buzzes lightly when a rating is pressed, before the server answers, and firmly for a wrong answer", async () => {
    let release = () => {};
    const mp = miniProgram({
      "practice-session": () => mp.ok(session()),
      "practice-rate": () => new Promise((resolve) => { release = () => resolve(mp.ok({ nextDueAt: null })); }),
      "practice-answer": () => mp.ok({ correct: false }),
    });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/practice/index.js"));
    page.onLoad({ id: "s1" } as never);
    page.onShow();
    await until(() => page.data.current);
    const rating = page.rate({ currentTarget: { dataset: { rating: "good" } } } as never);
    const buzzes = () => mp.calls.filter((c) => c.api === "vibrateShort").map((c) => c.options.type);
    expect(buzzes()).toEqual(["light"]);
    release();
    await rating;
    page.changeResponse({ detail: { response: { kind: "text", text: "答案" } } } as never);
    await page.answer();
    expect(buzzes()).toEqual(["light", "heavy"]);
  });
});

describe("mini program question editor", () => {
  const item = (more: object) => ({
    id: "q1", version: 3, type: "coding", title: "两数之和", prompt: "题干", answerMd: "略", difficulty: "medium", tags: [], knowledge: [], options: null,
    answerKey: { language: "python", starter: "", samples: [{ stdin: "1 2", expected: "3" }], timeLimitMs: 1000 }, ...more,
  });
  async function edit(more: object) {
    const mp = miniProgram({ question: () => mp.ok({ item: item(more) }), profile: () => mp.ok({ user: { id: "u1" } }), "question-update": () => mp.ok({ id: "q1" }) });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/editor/index.js"));
    page.onLoad({ kind: "question", id: "q1" } as never);
    page.onShow();
    await until(() => page.data.ready);
    return { page, saved: async () => { await page.save(); return mp.requests.find((r) => r.operation === "question-update")?.body as { version: number; input: Record<string, unknown> }; } };
  }

  it("edits a few hidden cases as text", async () => {
    const { page, saved } = await edit({ judgeCases: [{ stdin: "2 2", expected: "4" }] });
    expect(JSON.parse((page.data.form as { judgeCasesText: string }).judgeCasesText)).toEqual([{ stdin: "2 2", expected: "4" }]);
    page.input({ currentTarget: { dataset: { name: "judgeCasesText" } }, detail: { value: "" } } as never);
    expect((await saved()).input.judgeCases).toEqual([]);
  });

  it("only shows how many there are when they are too many to edit, and saves without them", async () => {
    const { page, saved } = await edit({ caseCount: 998 });
    expect(page.data.form).toMatchObject({ caseCount: 998, judgeCasesText: "" });
    page.input({ currentTarget: { dataset: { name: "title" } }, detail: { value: "新标题" } } as never);
    const body = await saved();
    expect(body).toMatchObject({ version: 3, input: { title: "新标题", answerKey: { samples: [{ stdin: "1 2", expected: "3" }] } } });
    expect(body.input).not.toHaveProperty("judgeCases");
  });
});

describe("mini program links", () => {
  // WXML keeps "&amp;" as it is: "?kind=question&amp;id=…" arrives as { kind, "amp;id" } and the id is lost.
  it("joins query parameters with a plain & in every page link", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(import.meta.dirname, "../../miniprogram");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".wxml"));
    const urls = files.flatMap((f) => [...readFileSync(path.join(root, f), "utf8").matchAll(/\burl="([^"]*)"/g)].map((m) => ({ f, url: m[1] })));
    expect(urls.length).toBeGreaterThan(10);
    for (const { f, url } of urls) {
      const query = url.split("?")[1] ?? "";
      for (const pair of query ? query.split("&") : []) expect(pair, `${f}: ${url}`).toMatch(/^[a-zA-Z]+=/);
    }
    const detail = urls.filter(({ url }) => url.startsWith("/pages/detail/index"));
    expect(detail.length).toBeGreaterThan(5);
    for (const { f, url } of detail) expect(url, f).toMatch(/[?&]id=\{\{[^}]+\}\}/);
  });
});

describe("mini program question detail", () => {
  const question = { id: "q1", type: "single", prompt: "协商缓存命中时，服务器返回的状态码是？", difficulty: null, topicName: null, tags: [], review: null, options: [{ id: "a", md: "304" }], archivedAt: null };

  it("opens a question from the list with its id", async () => {
    const mp = miniProgram({ question: (body) => mp.ok({ item: { ...question, id: body }, history: [], note: "" }) });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/detail/index.js"));
    page.onLoad({ kind: "question", id: "q1" } as never);
    page.onShow();
    await until(() => page.data.item);
    expect(mp.requests).toEqual([{ operation: "question", body: "q1" }]);
    expect(page.data.error).toBe("");
  });

  it("says what to do instead of sending no id", async () => {
    const mp = miniProgram();
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/detail/index.js"));
    page.onLoad({ kind: "question", "amp;id": "q1" } as never);
    page.onShow();
    await until(() => page.data.error);
    expect(page.data.error).toBe("没有找到要打开的题目，请返回列表重新选择。");
    expect(mp.requests).toEqual([]);
  });
});

describe("mini program practice ended early", () => {
  const item = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
    id, questionId: "q-" + id, type: "essay", status, prompt: "题目 " + id, response: null, previews: { again: 60, hard: 3600, good: 86400 }, ...extra,
  });
  const session = (status: string) => ({
    id: "s1", kind: "custom", status, elapsedMs: 0, judgeLanguages: [],
    items: [item("p1", "rated", { rating: "good", revealed: true }), item("p2", "pending"), item("p3", "pending")],
  });

  it("shows the result once ended, not the unanswered question it was on", async () => {
    let status = "active";
    const mp = miniProgram({
      "practice-session": () => mp.ok(session(status)),
      "practice-finish": () => { status = "completed"; return mp.ok(null); },
    });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/practice/index.js"));
    page.onLoad({ id: "s1" } as never);
    page.onShow();
    await until(() => page.data.current);
    expect(page.data).toMatchObject({ position: 1, summary: false, session: { running: true } });

    await page.finish();
    expect(mp.requests.map((r) => r.operation)).toEqual(["practice-session", "practice-finish", "practice-session"]);
    expect(page.data).toMatchObject({ summary: true, session: { running: false, status: "completed" }, stats: { rated: 1, pending: 2 } });

    // Paging from the answered question never lands on one that can no longer be answered.
    page.showItem(0 as never);
    page.next();
    expect(page.data.summary).toBe(true);
  });

  it("opens a finished session on its result", async () => {
    const mp = miniProgram({ "practice-session": () => mp.ok(session("completed")) });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/practice/index.js"));
    page.onLoad({ id: "s1" } as never);
    page.onShow();
    await until(() => page.data.session);
    expect(page.data).toMatchObject({ summary: true, stats: { pending: 2 } });
    expect(page.data.current).toBeNull();
  });
});

describe("mini program trash", () => {
  it("moves the open item to the trash and shows it as deleted", async () => {
    let deletedAt: string | null = null;
    const item = () => ({ id: "q1", type: "essay", title: "", prompt: "题目", answerMd: "", keyPointsMd: "", personalAnswerMd: "", pitfallsMd: "", tags: [], knowledge: [], archivedAt: deletedAt, deletedAt, version: 1 });
    const mp = miniProgram({
      question: () => mp.ok({ item: item(), history: [], notes: [] }),
      trash: () => ((deletedAt = "2026-01-01T00:00:00.000Z"), mp.ok({ changed: 1 })),
      "trash-restore": () => ((deletedAt = null), mp.ok({ changed: 1 })),
    });
    signedIn(mp.storage);
    const page = (open = mp.instance("pages/detail/index.js"));
    page.onLoad?.({ kind: "question", id: "q1" } as never);
    page.onShow?.();
    await until(() => page.data.item);
    page.remove();
    await until(() => (page.data.item as { deletedAt: string | null }).deletedAt);
    expect(mp.requests.find((r) => r.operation === "trash")!.body).toEqual({ kind: "question", ids: ["q1"] });
    page.restore();
    await until(() => !(page.data.item as { deletedAt: string | null }).deletedAt);
  });
});

describe("formulas", () => {
  it("are plain text here, by the same converter as the website's", async () => {
    const { transform } = await import("sucrase");
    const { readFileSync } = await import("node:fs");
    const { code } = transform(readFileSync("src/lib/math-text.ts", "utf8"), { transforms: ["typescript", "imports"] });
    expect(readFileSync("miniprogram/utils/math-text.js", "utf8"), "run: node scripts/miniprogram-math.mjs").toContain(code);
    expect(code).not.toMatch(/\(\?<[=!]/);
    const view = miniProgram().instance<{ render: (s: string) => Promise<void> }>("components/md-view/index.js");
    await view.render("当 $1 \\le n$，价格 $5 和 $6\n\n$$\nx^2\n$$\n\n```mermaid\nA-->B\n```");
    const texts: string[] = [];
    const walk = (n: { text?: string; children?: unknown[] }) => { if (n.text) texts.push(n.text); n.children?.forEach((c) => walk(c as typeof n)); };
    (view as unknown as { data: { nodes: unknown[] } }).data.nodes.forEach((n) => walk(n as never));
    expect(texts).toEqual(["当 ", "1 ≤ n", "，价格 $5 和 $6", "x²", "流程图（图形请在网页版查看）", "A-->B"]);
  });
});
