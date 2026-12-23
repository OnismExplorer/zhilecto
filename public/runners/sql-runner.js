/*
 * 知拾 SQL runner (Web Worker) on SQLite compiled to WebAssembly (sql.js), served from this site
 * (/runtimes/sqljs/<version>/, copied from node_modules by scripts/copy-runtimes.mjs).
 *
 * Sandbox: every run opens a fresh database that lives only in this worker's memory, built from
 * the case's input (CREATE TABLE … / INSERT …), runs the answer on it and throws it away. Nothing
 * here can reach the site's database or the network: SQL is never sent to the server, network
 * access is removed from the worker once the runtime has loaded, and the WebAssembly build has no
 * load_extension / readfile. Statements that open other database files (ATTACH, DETACH, VACUUM
 * [INTO]) are refused — SQLite's own parser classifies each statement, so comments or odd casing
 * do not hide one — as such a file would outlive the run and leak from one case into the next.
 *
 * Output: the rows of the answer's last statement that returns rows, one row per line, columns
 * separated by a tab (NULL for null, blobs as hex).
 */
let SQL = null;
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

async function load(base) {
  if (SQL) return SQL;
  importScripts(`${base}sql-wasm.js`);
  SQL = await self.initSqlJs({ locateFile: (file) => `${base}${file}` });
  removeInterfaces();
  return SQL;
}

const OUTPUT_LIMIT = 64 * 1024;

function cell(v) {
  if (v === null || v === undefined) return "NULL";
  if (v instanceof Uint8Array) return Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("");
  return String(v);
}

// Normalised by SQLite (comments stripped, keywords upper-cased): "ATTACH?AS a;", "VACUUM INTO?;".
const BLOCKED = /^(ATTACH|DETACH|VACUUM)\b/;

/**
 * Like db.exec, one statement at a time (each is prepared only after the previous one ran, so it
 * can use the tables that one made), refusing statements that reach outside this database. Every
 * statement that returns rows is kept, including those that return none.
 */
function execute(db, sql) {
  const results = [];
  for (const stmt of db.iterateStatements(sql)) {
    const normalized = (stmt.getNormalizedSQL() || "").trimStart();
    const blocked = BLOCKED.exec(normalized);
    if (blocked) throw new Error(`沙箱中不能使用 ${blocked[1]}：每次运行只有自己的一个内存数据库`);
    const columns = stmt.getColumnNames();
    const values = [];
    while (stmt.step()) values.push(stmt.get());
    if (columns.length) results.push({ columns, values });
  }
  return results;
}

function run(setup, query) {
  const db = new SQL.Database();
  const t0 = performance.now();
  try {
    try {
      db.run("PRAGMA foreign_keys = ON");
      if (setup.trim()) execute(db, setup);
    } catch (e) {
      return { stdout: "", stderr: "", error: { kind: "RE", message: `建表数据出错：${e && e.message ? e.message : e}` }, timeMs: 0 };
    }
    let results;
    try {
      results = execute(db, query);
    } catch (e) {
      const message = String(e && e.message ? e.message : e);
      return { stdout: "", stderr: message, error: { kind: /syntax error|incomplete input|unrecognized token/i.test(message) ? "CE" : "RE", message }, timeMs: Math.round(performance.now() - t0) };
    }
    const last = results.pop();
    const stdout = last ? last.values.map((row) => row.map(cell).join("\t")).join("\n") + (last.values.length ? "\n" : "") : "";
    const columns = last ? last.columns : [];
    if (stdout.length > OUTPUT_LIMIT) return { stdout: stdout.slice(0, OUTPUT_LIMIT), stderr: "", error: { kind: "OLE", message: "输出超过 64 KiB" }, timeMs: Math.round(performance.now() - t0) };
    return { stdout, stderr: columns.length ? `列：${columns.join("\t")}` : "", error: null, timeMs: Math.round(performance.now() - t0) };
  } finally {
    db.close();
  }
}

self.onmessage = async (event) => {
  const { id, type, sqlBase, code, stdin } = event.data;
  try {
    await load(sqlBase);
  } catch (e) {
    return post({ id, failed: `SQLite 运行环境加载失败：${String((e && e.message) || e)}` });
  }
  if (type === "load") return post({ id, loaded: true });
  try {
    post({ id, ...run(stdin ?? "", code ?? "") });
  } catch (e) {
    // SQLite itself gave up (out of memory): the page starts a new worker.
    const text = String((e && e.message) || e);
    post({ id, crashed: true, error: { kind: "RE", message: /memory/i.test(text) ? "内存不足：查询占用的内存超出了浏览器的限制" : text } });
  }
};
