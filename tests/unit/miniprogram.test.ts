import { afterEach, describe, expect, it } from "vitest";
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
