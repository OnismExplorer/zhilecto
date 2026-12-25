/**
 * Stand-ins for external services during end-to-end tests (never used outside tests):
 *   - GitHub OAuth + REST API   (GITHUB_OAUTH_URL=http://localhost:3199, GITHUB_API_URL=http://localhost:3199/api)
 *   - the Anthropic Messages API for the AI assistant (AI_BASE_URL=http://localhost:3199/anthropic)
 *   - an SMTP server that keeps every message (SMTP_URL=smtp://localhost:3198); tests read the
 *     latest one sent to an address with GET /__mail?to=<address> → {subject, text, html}
 * Tests choose the GitHub identity that "approves" the next authorization with
 * POST /__github/identity {id, login, name, email}.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";

const PORT = Number(process.env.MOCK_PORT ?? 3199);
const CLIENT_ID = "e2e-client";
const CLIENT_SECRET = "e2e-secret";

let identity = { id: 1001, login: "octo-e2e", name: "Octo E2E", email: "octo@e2e.local" };
const codes = new Map(); // code -> { identity, challenge, redirectUri }
const tokens = new Map(); // token -> identity

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return Object.fromEntries(new URLSearchParams(raw));
  }
}

function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(value));
}

/**
 * Deterministic structured-output answers (Messages API shape: one text block holding JSON
 * that matches output_config.format). The task is recognised from the system prompt.
 */
function aiResponse(request) {
  const system = typeof request.system === "string" ? request.system : JSON.stringify(request.system ?? "");
  const user = JSON.stringify(request.messages ?? []);
  let value;
  if (system.includes("查阅自己的学习资料")) {
    // Cites the first source, and one that does not exist.
    const title = /<source n=\\"1\\" title=\\"([^"\\]*)/.exec(user)?.[1] ?? "?";
    const turns = (user.match(/<earlier_turn>/g) ?? []).length;
    value = { found: true, answer_md: `${turns ? `（接着第 ${turns} 轮）` : ""}你在「${title}」里记过：主动关闭的一方最后进入 **TIME_WAIT**[1][99]。\n\n\`arr[1]\` 不是引用。` };
  } else if (system.includes("读懂这份简历")) {
    value = {
      projects: [
        { name: "商品详情页性能优化", summary: "负责首屏优化，用 SSR 和懒加载把首屏时间降低 40%。", detail: "负责商品详情页首屏优化，引入 SSR 与图片懒加载，首屏时间降低 40%。" },
        { name: "活动搭建平台", summary: "低代码搭建运营活动页，累计上线 300 多个页面。", detail: "从零搭建低代码活动平台，组件 60 多个，上线 300 多个活动页。" },
      ],
      // What the model was sent, for the test (contacts must be hidden).
      ...(/13800138000|lin@example\.com/.test(user) ? { projects: [{ name: "LEAKED", summary: "", detail: "" }] } : {}),
    };
  } else if (system.includes("正在深挖候选人的简历")) {
    const n = (user.match(/<turn n=/g) ?? []).length;
    value = [
      { remark: "", question: `${/target_job role=\\*"前端/.test(user) ? "结合你应聘的前端岗位，" : ""}先介绍一下这个项目的背景，你具体负责哪一部分？`, dig: false },
      { remark: "职责讲清楚了。", question: "首屏时间降低 40% 是怎么测出来的？", dig: true },
      { remark: "指标有了来历。", question: "为什么选 SSR，而不是静态化？", dig: false },
    ][Math.min(n, 2)];
  } else if (system.includes("给候选人这次深挖的总结")) {
    value = {
      summary: "项目背景讲得清楚，数据的来历需要准备得更扎实。",
      strengths: ["先说结论，再讲过程"],
      gaps: ["没有说明样本范围和统计口径"],
      risks: ["「降低 40%」没有说明对比的基线"],
      answers: [{ n: 1, points: "- 业务背景\n- 本人职责", answer: "我负责详情页的首屏优化。【补充：团队人数】" }],
    };
  } else if (system.includes("识别图片里的题目")) {
    // As many questions as pictures arrived; the first needs its picture.
    const n = (user.match(/"type":"image"/g) ?? []).length;
    value = {
      questions: Array.from({ length: n }, (_, i) => ({
        prompt: i ? `第 ${i + 1} 题：判断二叉树是否平衡。` : "如图，电路中的总电阻是多少？\n\n已知 $R_1=2$。",
        key_points_md: "",
        answer_md: "并联。\n\n（答案由 AI 补充，请核对）",
        topic: "电路",
        tags: [],
        difficulty: "easy",
        type: i ? "essay" : "single",
        ...(i ? {} : { options: ["1 Ω", "2 Ω"], correct: [0], figure: 1 }),
      })),
    };
  } else if (system.includes("Write a complete single-file")) {
    value = { code: "print(input())" };
  } else if (system.includes("编程题的学习者一条提示")) {
    const level = /第 (\d) 级/.exec(system)?.[1] ?? "1";
    value = { hint_md: `第 ${level} 级提示：先把两个数读进来，再想想加法。` };
  } else if (system.includes("点评一份已经通过")) {
    value = {
      summary: "思路正确，代码简洁。",
      time_complexity: "O(1)",
      space_complexity: "O(1)",
      edge_cases: ["输入带有多余空格或换行时"],
      readability: ["变量名可以更有含义"],
      better_md: "",
    };
  } else if (system.includes("为什么答错")) {
    value = {
      diagnosis: "你选了 B（协商缓存），但题目问的是不请求服务器就能使用的缓存。",
      misconception: "把强缓存和协商缓存的触发条件弄反了。",
      explanation_md: "- **A** 正确：强缓存命中时直接使用本地副本。\n- **B** 错误：协商缓存仍要请求服务器验证。",
      tips: ["记住：强缓存不发请求，协商缓存发请求但可能返回 304"],
    };
  } else if (system.includes("举一反三")) {
    const type = /type=(essay|single|multiple|judge|blank)/.exec(system)?.[1] ?? "essay";
    const count = Number(/出 (\d+) 道/.exec(system)?.[1] ?? 3);
    value = {
      questions: Array.from({ length: count }, (_, i) => ({
        prompt: `相似题 ${i + 1}：哪个响应头会让浏览器在有效期内不请求服务器？`,
        key_points_md: "- Cache-Control: max-age",
        answer_md: "Cache-Control 的 max-age 控制强缓存。",
        topic: "",
        tags: ["缓存"],
        difficulty: "easy",
        type,
        ...(type === "single" ? { options: ["Cache-Control", "ETag", "Last-Modified", "Vary"], correct: [0] } : {}),
      })),
    };
  } else if (system.includes("岗位描述（JD）")) {
    value = {
      name: "前端面试冲刺",
      role: "前端开发工程师",
      summary: "看重 React 工程能力与浏览器网络基础。",
      areas: [
        { name: "计算机网络与 HTTP 缓存", topic: "计算机网络", importance: "core", reason: "JD 要求熟悉 HTTP 与缓存策略" },
        { name: "React 与状态管理", topic: "React", importance: "core", reason: "JD 要求精通 React 及其生态" },
        { name: "性能优化", topic: "性能优化", importance: "bonus", reason: "有性能优化经验者优先" },
      ],
      questions: [
        { prompt: "React 的协调（reconciliation）是如何工作的？", key_points_md: "- 虚拟 DOM 对比\n- key 的作用", answer_md: "React 比较新旧元素树……", topic: "React", tags: [], difficulty: "medium", type: "essay" },
      ],
    };
  } else if (system.includes("拆出")) {
    value = {
      questions: [
        {
          prompt: "HTTP 强缓存与协商缓存分别由哪些响应头控制？",
          key_points_md: "- 强缓存：Cache-Control / Expires\n- 协商缓存：ETag / Last-Modified",
          answer_md: "强缓存命中时不请求服务器；协商缓存带上 If-None-Match / If-Modified-Since 去验证。",
          topic: "计算机网络",
          tags: ["HTTP", "缓存"],
          difficulty: "medium",
        },
        {
          prompt: "TCP 为什么需要三次握手？",
          key_points_md: "- 确认双方收发能力\n- 同步初始序列号",
          answer_md: "三次握手让双方确认对方能收发，并交换初始序列号，避免历史连接干扰。",
          topic: "计算机网络",
          tags: ["TCP"],
          difficulty: "easy",
        },
      ],
    };
  } else if (system.includes("按要点点评")) {
    // 系统设计题: a point is covered when its first two characters appear in the design, else missed.
    const said = user.replaceAll("\\n", "\n");
    const points = [...(/<key_points>\n([\s\S]*?)\n<\/key_points>/.exec(said)?.[1] ?? "").matchAll(/^(\d+)\. (.+)$/gm)];
    const answer = /<candidate_answer>\n([\s\S]*)\n<\/candidate_answer>/.exec(said)?.[1] ?? "";
    value = {
      points: points.map(([, n, text]) => {
        const met = answer.includes(text.slice(0, 2));
        return { n: Number(n), status: met ? "covered" : "missed", comment: met ? `图中画出了${text.slice(0, 2)}。` : `方案里没有${text.slice(0, 2)}，可以补上。` };
      }),
      summary: "主流程完整，高并发下的保护还不够。",
      strengths: ["读写路径分开"],
      risks: ["数据库是单点"],
      followups: ["缓存失效的瞬间，大量请求打到数据库怎么办？"],
    };
  } else if (system.includes("评估候选人的回答")) {
    value = {
      score: 72,
      summary: "覆盖了主要区别，遗漏了 304 的含义。",
      strengths: ["说明了强缓存不发请求"],
      missing: ["协商缓存命中返回 304"],
      suggestion: "hard",
    };
  } else if (system.includes("决定是否追问")) {
    // The AI interviewer: one follow-up, then nothing more to ask.
    value = /followup n=\\*"1/.test(user)
      ? { remark: "补充了校验的优先级，回答完整了。", followup: null }
      : { remark: "结论清楚，原理还可以展开。", followup: "如果响应同时带有 ETag 和 Last-Modified，服务器优先用哪个校验？" };
  } else if (system.includes("问完了")) {
    value = {
      summary: "主问题答得清楚，追问中补上了校验优先级。",
      strengths: ["先说结论再讲原理"],
      gaps: ["没有提到 304 Not Modified"],
      suggested: "hard",
    };
  } else if (system.includes("编写测试用例")) {
    // Squares of 2, 3, 4, … (the authoring test's sample input 3 must be dropped as a duplicate).
    const count = Number(/生成 (\d+) 个测试用例/.exec(system)?.[1] ?? 5);
    const outputs = system.includes("expected 给出");
    value = { cases: Array.from({ length: count }, (_, i) => ({ stdin: `${i + 2}`, ...(outputs ? { expected: `${(i + 2) ** 2}` } : {}), note: i ? `一般情况 ${i + 1}` : "边界：最小值" })) };
  } else if (system.includes("为每道题建议")) {
    const ids = [...new Set([...user.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)].map((m) => m[0]))];
    value = { items: ids.map((id) => ({ id, topic: "自动分类", tags: ["AI 建议"] })) };
  } else {
    value = { followups: [{ prompt: "如果响应同时带有 ETag 和 Last-Modified，服务器优先校验哪个？", answer_md: "优先 ETag（更精确）。" }] };
  }
  return {
    id: `msg_${randomBytes(6).toString("hex")}`,
    type: "message",
    role: "assistant",
    model: request.model,
    stop_reason: "end_turn",
    stop_sequence: null,
    content: [{ type: "text", text: JSON.stringify(value) }],
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = url.pathname;

  if (req.method === "GET" && path === "/health") return json(res, 200, { ok: true });
  if (req.method === "GET" && path === "/__mail") {
    const to = (url.searchParams.get("to") ?? "").toLowerCase();
    const found = mailbox.filter((m) => m.to.includes(to)).at(-1);
    return found ? json(res, 200, found) : json(res, 404, { error: "no mail" });
  }
  if (req.method === "POST" && path === "/judge/run") {
    const request = await body(req);
    const wrong = request.code.includes("999");
    return json(res, 200, { passed: wrong ? 0 : 10, total: 10, verdict: wrong ? "WA" : "AC", taskHash: request.taskHash });
  }

  if (req.method === "POST" && path === "/__github/identity") {
    identity = { ...identity, ...(await body(req)) };
    return json(res, 200, identity);
  }

  // The user "approves" immediately and is sent back with a code.
  if (req.method === "GET" && path === "/login/oauth/authorize") {
    if (url.searchParams.get("client_id") !== CLIENT_ID) return json(res, 400, { error: "bad_client" });
    const code = randomBytes(12).toString("hex");
    codes.set(code, {
      identity: { ...identity },
      challenge: url.searchParams.get("code_challenge"),
      redirectUri: url.searchParams.get("redirect_uri"),
    });
    const back = new URL(url.searchParams.get("redirect_uri"));
    back.searchParams.set("code", code);
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    res.writeHead(302, { Location: back.toString() });
    return res.end();
  }

  if (req.method === "POST" && path === "/login/oauth/access_token") {
    const b = await body(req);
    const grant = codes.get(b.code);
    codes.delete(b.code);
    if (b.client_id !== CLIENT_ID || b.client_secret !== CLIENT_SECRET) return json(res, 200, { error: "incorrect_client_credentials" });
    if (!grant || grant.redirectUri !== b.redirect_uri) return json(res, 200, { error: "bad_verification_code" });
    const challenge = createHash("sha256").update(b.code_verifier ?? "").digest("base64url");
    if (challenge !== grant.challenge) return json(res, 200, { error: "invalid_code_verifier" });
    const token = randomBytes(16).toString("hex");
    tokens.set(token, grant.identity);
    return json(res, 200, { access_token: token, token_type: "bearer", scope: "read:user,user:email" });
  }

  if (req.method === "GET" && (path === "/api/user" || path === "/api/user/emails")) {
    const who = tokens.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
    if (!who) return json(res, 401, { message: "Bad credentials" });
    if (path === "/api/user") {
      return json(res, 200, { id: who.id, login: who.login, name: who.name, avatar_url: `https://avatars.example.com/u/${who.id}` });
    }
    return json(res, 200, who.email ? [{ email: who.email, primary: true, verified: true }] : []);
  }

  if (req.method === "POST" && path === "/anthropic/v1/messages") {
    if (!req.headers["x-api-key"] && !/^Bearer \S+/.test(req.headers.authorization ?? "")) {
      return json(res, 401, { type: "error", error: { type: "authentication_error" } });
    }
    return json(res, 200, aiResponse(await body(req)));
  }

  if (req.method === "POST" && ["/openai/v1/chat/completions", "/openai/v1/responses", "/gemini/v1beta/models/fixed-e2e-model:generateContent"].includes(path)) {
    const gemini = path.startsWith("/gemini/");
    if (gemini ? !req.headers["x-goog-api-key"] : !/^Bearer \S+/.test(req.headers.authorization ?? "")) return json(res, 401, { error: "unauthorized" });
    const input = await body(req);
    const response = aiResponse({ model: input.model || "fixed-e2e-model", system: input.instructions || input.systemInstruction?.parts?.[0]?.text || input.messages?.[0]?.content || "", messages: input.messages || input.input || input.contents });
    const text = response.content[0].text;
    if (gemini) return json(res, 200, { modelVersion: "fixed-e2e-model", candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 } });
    if (path.endsWith("/responses")) return json(res, 200, { model: input.model, status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 20 } });
    return json(res, 200, { model: input.model, choices: [{ finish_reason: "stop", message: { role: "assistant", content: text } }], usage: { prompt_tokens: 10, completion_tokens: 20 } });
  }

  json(res, 404, { error: "not found" });
});

server.listen(PORT, () => console.log(`mock services on :${PORT}`));

// ---- SMTP: accepts everything, keeps the decoded messages in memory --------------------------
const SMTP_PORT = Number(process.env.MOCK_SMTP_PORT ?? 3198);
const mailbox = [];

/** RFC 2047 encoded words (=?UTF-8?B?…?= / =?UTF-8?Q?…?=) in a header. */
function decodeWords(value) {
  return value.replace(/\s*=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, _charset, enc, text) =>
    enc.toUpperCase() === "B" ? Buffer.from(text, "base64").toString("utf8") : decodeQp(text.replace(/_/g, " ")),
  );
}
function decodeQp(text) {
  const bytes = text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}
function parseHeaders(block) {
  const headers = {};
  for (const line of block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return headers;
}
function decodeBody(headers, body) {
  const enc = (headers["content-transfer-encoding"] ?? "").toLowerCase();
  if (enc === "base64") return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (enc === "quoted-printable") return decodeQp(body);
  return body;
}
/** {text, html} of a message, walking multipart bodies. */
function parts(raw) {
  const split = raw.search(/\r?\n\r?\n/);
  const headers = parseHeaders(raw.slice(0, split));
  const body = raw.slice(split).replace(/^\r?\n\r?\n/, "");
  const type = headers["content-type"] ?? "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (boundary) {
    const out = { text: "", html: "" };
    for (const chunk of body.split(`--${boundary}`).slice(1)) {
      if (chunk.startsWith("--")) break;
      const p = parts(chunk.replace(/^\r?\n/, ""));
      out.text += p.text;
      out.html += p.html;
    }
    return out;
  }
  const decoded = decodeBody(headers, body);
  return type.startsWith("text/html") ? { text: "", html: decoded } : { text: decoded, html: "" };
}

createTcpServer((socket) => {
  socket.setEncoding("utf8");
  let buffer = "";
  let inData = false;
  let rcpt = [];
  const reply = (line) => socket.write(line + "\r\n");
  reply("220 mock ESMTP");
  socket.on("data", (chunk) => {
    buffer += chunk;
    while (true) {
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        const raw = buffer.slice(0, end).replace(/^\.\./gm, ".");
        buffer = buffer.slice(end + 5);
        inData = false;
        const headers = parseHeaders(raw.slice(0, raw.search(/\r?\n\r?\n/)));
        mailbox.push({ to: rcpt.join(",").toLowerCase(), subject: decodeWords(headers.subject ?? ""), ...parts(raw) });
        rcpt = [];
        reply("250 OK queued");
        continue;
      }
      const nl = buffer.indexOf("\r\n");
      if (nl < 0) return;
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 2);
      const verb = line.slice(0, 4).toUpperCase();
      if (verb === "EHLO") reply("250-mock\r\n250-8BITMIME\r\n250 SMTPUTF8");
      else if (verb === "HELO") reply("250 mock");
      else if (verb === "MAIL") reply("250 OK");
      else if (verb === "RCPT") {
        rcpt.push(/<([^>]*)>/.exec(line)?.[1] ?? "");
        reply("250 OK");
      } else if (verb === "DATA") {
        inData = true;
        reply("354 End data with <CR><LF>.<CR><LF>");
      } else if (verb === "RSET") {
        rcpt = [];
        reply("250 OK");
      } else if (verb === "QUIT") {
        reply("221 Bye");
        socket.end();
      } else reply("250 OK");
    }
  });
  socket.on("error", () => {});
}).listen(SMTP_PORT, () => console.log(`mock SMTP on :${SMTP_PORT}`));
