/*
 * 知拾 Python runner (module Web Worker) on Pyodide, served from this site
 * (/runtimes/pyodide/<version>/, copied from node_modules by scripts/copy-runtimes.mjs).
 * Each run gets a fresh __main__ namespace and its own standard input / output. The code runs
 * on the learner's own device; network access is removed once the runtime has loaded.
 */
let pyodide = null;

async function load(base) {
  if (pyodide) return pyodide;
  const { loadPyodide } = await import(`${base}pyodide.mjs`);
  pyodide = await loadPyodide({ indexURL: base });
  for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches", "BroadcastChannel"]) {
    try {
      Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false });
    } catch {
      /* not present */
    }
  }
  pyodide.runPython("import sys, io");
  return pyodide;
}

const RUN = `
import sys, io, traceback
def __zl_run(code, data):
    out, err = io.StringIO(), io.StringIO()
    sys.stdin, sys.stdout, sys.stderr = io.StringIO(data), out, err
    kind = None
    try:
        compiled = compile(code, "main.py", "exec")
    except SyntaxError:
        traceback.print_exc(limit=0, file=err)
        kind = "CE"
    else:
        try:
            exec(compiled, {"__name__": "__main__", "__builtins__": __builtins__})
        except SystemExit as e:
            if e.code not in (None, 0):
                kind = "RE"
                err.write(f"SystemExit: {e.code}\\n")
        except BaseException:
            traceback.print_exc(limit=-6, file=err)
            kind = "RE"
    finally:
        sys.stdin, sys.stdout, sys.stderr = sys.__stdin__, sys.__stdout__, sys.__stderr__
    return [out.getvalue(), err.getvalue()[-4000:], kind]
`;

self.onmessage = async (event) => {
  const { id, type, base, code, stdin } = event.data;
  try {
    const py = await load(base);
    if (type === "load") return self.postMessage({ id, loaded: true });
    if (!py.globals.has("__zl_run")) py.runPython(RUN);
    const t0 = performance.now();
    const result = py.globals.get("__zl_run")(code, stdin);
    const [stdout, stderr, kind] = result.toJs();
    result.destroy();
    const timeMs = Math.round(performance.now() - t0);
    const error = kind ? { kind, message: stderr.trim().split("\n").filter((l) => !l.includes('"<exec>"')).slice(-8).join("\n") } : stdout.length > 64 * 1024 ? { kind: "OLE", message: "输出超过 64 KiB" } : null;
    self.postMessage({ id, stdout: stdout.slice(0, 64 * 1024 + 1), stderr, error, timeMs });
  } catch (e) {
    self.postMessage({ id, failed: String(e && e.message ? e.message : e) });
  }
};
