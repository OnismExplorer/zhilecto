/*
 * 知拾 JavaScript runner (Web Worker). Runs one coding answer against one input, Node-style:
 * require("fs").readFileSync(0), readline, process.stdin / stdout and console are provided.
 * TypeScript and ES modules arrive already compiled to CommonJS. The code runs on the learner's
 * own device; network access is removed from the worker before any of it runs.
 */
for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches", "BroadcastChannel"]) {
  try {
    Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false });
  } catch {
    /* not present */
  }
}

const OUTPUT_LIMIT = 64 * 1024;

class Exit extends Error {
  constructor(code) {
    super(`exit ${code}`);
    this.code = code;
  }
}
class OutputLimit extends Error {}

function inspect(v, depth = 0) {
  if (typeof v === "string") return depth ? `'${v}'` : v;
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v !== "object" || v === null) return String(v);
  if (depth > 2) return Array.isArray(v) ? "[Array]" : "[Object]";
  if (Array.isArray(v)) return v.length ? `[ ${v.map((x) => inspect(x, depth + 1)).join(", ")} ]` : "[]";
  if (v instanceof Map) return `Map(${v.size}) { ${[...v].map(([k, x]) => `${inspect(k, depth + 1)} => ${inspect(x, depth + 1)}`).join(", ")} }`;
  if (v instanceof Set) return `Set(${v.size}) { ${[...v].map((x) => inspect(x, depth + 1)).join(", ")} }`;
  if (v instanceof Error) return v.stack || String(v);
  const entries = Object.entries(v);
  return entries.length ? `{ ${entries.map(([k, x]) => `${k}: ${inspect(x, depth + 1)}`).join(", ")} }` : "{}";
}

function format(args) {
  if (typeof args[0] === "string" && /%[sdifjoO%]/.test(args[0])) {
    let i = 1;
    const head = args[0].replace(/%([sdifjoO%])/g, (m, f) => {
      if (f === "%") return "%";
      if (i >= args.length) return m;
      const a = args[i++];
      return f === "d" || f === "i" ? String(parseInt(a, 10)) : f === "f" ? String(parseFloat(a)) : f === "s" ? String(a) : inspect(a, 1);
    });
    return [head, ...args.slice(i).map((a) => inspect(a))].join(" ");
  }
  return args.map((a) => inspect(a)).join(" ");
}

/** "TypeError: … (第 3 行)": the line in the learner's code (the function wrapper adds two lines). */
function describe(e) {
  if (!(e instanceof Error)) return String(e);
  const at = /<anonymous>:(\d+):\d+/.exec(String(e.stack || ""));
  const line = at ? Number(at[1]) - 2 : 0;
  return `${e.name}: ${e.message}${line > 0 ? `（第 ${line} 行）` : ""}`;
}

async function run(code, stdin) {
  let stdout = "";
  let stderr = "";
  const write = (s) => {
    stdout += s;
    if (stdout.length > OUTPUT_LIMIT) throw new OutputLimit();
  };
  const lines = stdin.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const listeners = [];

  const consoleShim = {
    log: (...a) => write(format(a) + "\n"),
    info: (...a) => write(format(a) + "\n"),
    debug: (...a) => write(format(a) + "\n"),
    warn: (...a) => (stderr += format(a) + "\n"),
    error: (...a) => (stderr += format(a) + "\n"),
    table: (...a) => write(format(a) + "\n"),
  };
  const emitter = () => {
    const handlers = {};
    const api = {
      on(ev, fn) {
        (handlers[ev] ||= []).push(fn);
        return api;
      },
      once(ev, fn) {
        return api.on(ev, fn);
      },
      addListener(ev, fn) {
        return api.on(ev, fn);
      },
    };
    listeners.push(handlers);
    return api;
  };
  const stdinStream = Object.assign(emitter(), {
    fd: 0,
    isTTY: false,
    setEncoding() {},
    resume() {},
    pause() {},
    read: () => null,
    [Symbol.asyncIterator]: async function* () {
      yield stdin;
    },
  });
  const process = {
    stdin: stdinStream,
    stdout: { write: (s) => (write(String(s)), true), isTTY: false },
    stderr: { write: (s) => ((stderr += String(s)), true) },
    argv: ["node", "main.js"],
    env: {},
    platform: "linux",
    exitCode: 0,
    exit(code = 0) {
      throw new Exit(code);
    },
    nextTick: (fn, ...a) => queueMicrotask(() => fn(...a)),
    hrtime: Object.assign(() => [0, 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }),
    memoryUsage: () => ({ heapUsed: 0, rss: 0 }),
    on() {
      return process;
    },
  };
  const readline = {
    createInterface() {
      const rl = Object.assign(emitter(), {
        close() {},
        question(_q, cb) {
          queueMicrotask(() => cb(lines.shift() ?? ""));
        },
        [Symbol.asyncIterator]: async function* () {
          for (const l of lines) yield l;
        },
      });
      rl.__lines = true;
      return rl;
    },
  };
  const fs = {
    readFileSync(fd, enc) {
      if (fd === 0 || fd === "/dev/stdin") return enc ? stdin : new TextEncoder().encode(stdin);
      throw new Error(`ENOENT: no such file or directory, open '${fd}'`);
    },
  };
  const modules = { fs, readline, process, os: { EOL: "\n" }, util: { inspect: (v) => inspect(v, 1), format: (...a) => format(a) } };
  const requireShim = (name) => {
    const m = modules[String(name).replace(/^node:/, "")];
    if (!m) throw new Error(`Cannot find module '${name}'`);
    return m;
  };
  const cjsModule = { exports: {} };

  const t0 = performance.now();
  let error = null;
  try {
    const AsyncFunction = (async () => {}).constructor;
    const fn = new AsyncFunction("require", "process", "console", "module", "exports", code);
    await fn(requireShim, process, consoleShim, cjsModule, cjsModule.exports);
    // Input events arrive after the program's first pass, as in Node.
    for (const h of listeners) {
      for (const l of h.line ? lines : []) for (const f of h.line) f(l);
      for (const f of h.data || []) f(stdin);
      for (const f of h.end || []) f();
      for (const f of h.close || []) f();
    }
    await new Promise((r) => setTimeout(r, 0));
  } catch (e) {
    if (e instanceof Exit) {
      if (e.code) error = { kind: "RE", message: `进程以退出码 ${e.code} 结束` };
    } else if (e instanceof OutputLimit) {
      error = { kind: "OLE", message: "输出超过 64 KiB" };
    } else {
      error = { kind: e instanceof SyntaxError ? "CE" : "RE", message: describe(e) };
    }
  }
  return { stdout, stderr: stderr.slice(0, 4000), error, timeMs: Math.round(performance.now() - t0) };
}

self.onmessage = async (event) => {
  const { id, code, stdin } = event.data;
  self.postMessage({ id, ...(await run(code, stdin)) });
};
