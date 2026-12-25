/*
 * 知拾 PostgreSQL runner (module Web Worker) on PGlite — PostgreSQL itself compiled to WebAssembly —
 * served from this site (/runtimes/pglite/<version>/, copied from node_modules by
 * scripts/copy-runtimes.mjs).
 *
 * Sandbox: one database that lives only in this worker's memory. Every case runs in a transaction
 * that is rolled back: the case's input (CREATE TABLE … / INSERT …) and then the answer. An answer
 * that ends the transaction itself (COMMIT) may leave something behind; the catalogue is compared
 * with how it was, and the page is asked for a new worker when it differs. Nothing here can reach
 * the site's database or the network: SQL is never sent to the server, and network access is
 * removed from the worker once the database has started.
 *
 * Output: the rows of the answer's last statement that returns rows, one row per line, columns
 * separated by a tab (NULL for null, true / false, everything else as PostgreSQL writes it).
 */
let db = null;
let untouched = "";
const post = self.postMessage.bind(self);

function removeInterfaces() {
  const names = ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts", "Worker", "SharedWorker", "indexedDB", "caches", "cookieStore", "BroadcastChannel", "FileReaderSync", "Notification", "postMessage", "close"];
  for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const name of names) {
      try {
        if (o === self || Object.hasOwn(o, name)) Object.defineProperty(o, name, { value: undefined, configurable: false, writable: false });
      } catch {
        /* not removable here */
      }
    }
  }
}

/** Everything a run could have added outside its own transaction. */
const CATALOGUE = `SELECT concat_ws(' ', (SELECT count(*) FROM pg_class), (SELECT count(*) FROM pg_type), (SELECT count(*) FROM pg_proc), (SELECT count(*) FROM pg_namespace),
  (SELECT count(*) FROM pg_roles), (SELECT count(*) FROM pg_database), (SELECT count(*) FROM pg_extension), (SELECT count(*) FROM pg_cast), (SELECT count(*) FROM pg_operator),
  (SELECT count(*) FROM pg_db_role_setting), (SELECT count(*) FROM pg_prepared_xacts)) AS seen`;
const catalogue = async () => (await db.query(CATALOGUE)).rows[0].seen;

async function load(base) {
  if (db) return;
  const { PGlite, types } = await import(`${base}index.js`);
  const started = new PGlite();
  await started.waitReady;
  removeInterfaces();
  await started.exec("SET TimeZone = 'UTC'");
  // Values as PostgreSQL writes them, not turned into JavaScript's (which would round and reformat).
  parsers = Object.fromEntries(Object.values(types).filter((t) => typeof t === "number").map((oid) => [oid, (text) => text]));
  parsers[16] = (text) => (text === "t" ? "true" : "false");
  db = started;
  untouched = await catalogue();
}
let parsers = {};

const OUTPUT_LIMIT = 64 * 1024;

/** "column "x" does not exist（第 2 行）" and PostgreSQL's hint. */
function describe(e, sql) {
  const text = String((e && e.message) || e);
  const at = Number(e && e.position);
  const line = at > 0 ? `（第 ${Array.from(sql).slice(0, at - 1).filter((c) => c === "\n").length + 1} 行）` : "";
  return `ERROR: ${text}${line}${e && e.detail ? `\nDETAIL: ${e.detail}` : ""}${e && e.hint ? `\nHINT: ${e.hint}` : ""}`;
}

async function run(setup, query) {
  await db.exec("BEGIN");
  try {
    if (setup.trim()) await db.exec(setup);
  } catch (e) {
    return { stdout: "", stderr: "", error: { kind: "RE", message: `建表数据出错：${describe(e, setup)}` }, timeMs: 0 };
  }
  const t0 = performance.now();
  let results;
  try {
    results = await db.exec(query, { rowMode: "array", parsers });
  } catch (e) {
    const message = describe(e, query);
    // 42601: syntax error.
    return { stdout: "", stderr: message, error: { kind: e && e.code === "42601" ? "CE" : "RE", message }, timeMs: Math.round(performance.now() - t0) };
  }
  const timeMs = Math.round(performance.now() - t0);
  const last = results.filter((r) => r.fields.length).pop();
  const stdout = last ? last.rows.map((row) => row.map((v) => (v === null ? "NULL" : String(v))).join("\t") + "\n").join("") : "";
  if (stdout.length > OUTPUT_LIMIT) return { stdout: stdout.slice(0, OUTPUT_LIMIT), stderr: "", error: { kind: "OLE", message: "输出超过 64 KiB" }, timeMs };
  return { stdout, stderr: last ? `列：${last.fields.map((f) => f.name).join("\t")}` : "", error: null, timeMs };
}

/** Back to how the database started. False: something stayed (or the connection is unusable). */
async function clean() {
  try {
    await db.exec("ROLLBACK");
    await db.exec("DISCARD ALL");
    await db.exec("SET TimeZone = 'UTC'");
    return (await catalogue()) === untouched;
  } catch {
    return false;
  }
}

self.onmessage = async (event) => {
  const { id, type, pgBase, code, stdin } = event.data;
  try {
    await load(pgBase);
  } catch (e) {
    return post({ id, failed: `PostgreSQL 运行环境加载失败：${String((e && e.message) || e)}` });
  }
  if (type === "load") return post({ id, loaded: true });
  try {
    const result = await run(stdin ?? "", code ?? "");
    // `crashed`: the page starts a new worker for the next case.
    post({ id, ...result, ...((await clean()) ? {} : { crashed: true }) });
  } catch (e) {
    const text = String((e && e.message) || e);
    post({ id, crashed: true, error: { kind: "RE", message: /memory|unreachable|abort/i.test(text) ? "内存不足：查询占用的内存超出了浏览器的限制" : text } });
  }
};
