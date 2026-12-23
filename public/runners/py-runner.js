/*
 * 知拾 Python runner (module Web Worker) on Pyodide, served from this site
 * (/runtimes/pyodide/<version>/, copied from node_modules by scripts/copy-runtimes.mjs).
 *
 * Each run gets a fresh __main__ module and its own standard input / output, as text and as bytes
 * (sys.stdin.buffer, open(0) and os.read(0, …) work). Things a program changes for everyone —
 * built-ins, the recursion limit, the random seed — are put back afterwards. What a browser tab
 * lacks is stood in for: asyncio.run runs its own event loop to the end, and a thread runs to
 * completion when it is started. A run that breaks the interpreter itself answers `crashed`, and
 * the page starts a new worker.
 *
 * Isolation: the code runs on the learner's own device. This file is served with a Content
 * Security Policy of its own (next.config.ts), and the network and storage interfaces are removed
 * once the runtime has loaded.
 */
const post = self.postMessage.bind(self);
let pyodide = null;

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
  if (pyodide) return pyodide;
  const { loadPyodide } = await import(`${base}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: base });
  removeInterfaces();
  py.runPython(HARNESS);
  pyodide = py;
  return py;
}

const HARNESS = `
import asyncio, asyncio.base_events, builtins, gc, io, linecache, os, random, sys, threading, time, traceback, types

class _ZlLimit(BaseException):
    pass

class _ZlQuit(BaseException):
    pass

class _ZlIn(io.BytesIO):
    def close(self):
        pass
    def fileno(self):
        return 0

class _ZlOut(io.RawIOBase):
    def __init__(self, fd, limit):
        self.fd, self.limit, self.data = fd, limit, bytearray()
    def writable(self):
        return True
    def close(self):
        pass
    def fileno(self):
        return self.fd
    def write(self, b):
        self.data += b
        if self.limit and len(self.data) > self.limit:
            raise _ZlLimit()
        return len(b)

def __zl_setup():
    state = types.SimpleNamespace(stdin=_ZlIn(b""), out=None, err=None, size=0)
    real_open, real_read, real_write, real_fstat = builtins.open, os.read, os.write, os.fstat
    real_limit = sys.setrecursionlimit
    default_limit = sys.getrecursionlimit()

    def text_or_bytes(raw, mode, encoding, errors, newline, reading):
        buffered = io.BufferedReader(raw) if reading else io.BufferedWriter(raw)
        return buffered if "b" in mode else io.TextIOWrapper(buffered, encoding=encoding or "utf-8", errors=errors, newline=newline)

    def open_(file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
        if file is not True and file is not False:
            if file in (0, "/dev/stdin"):
                return text_or_bytes(state.stdin, mode, encoding, errors, newline, True)
            if file in (1, "/dev/stdout"):
                return text_or_bytes(state.out, mode, encoding, errors, newline, False)
            if file in (2, "/dev/stderr"):
                return text_or_bytes(state.err, mode, encoding, errors, newline, False)
        return real_open(file, mode, buffering, encoding, errors, newline, closefd, opener)

    def fstat(fd):
        if fd != 0:
            return real_fstat(fd)
        return os.stat_result((0o100644, 0, 0, 1, 0, 0, state.size, 0, 0, 0))

    def quit_(code=0):
        raise _ZlQuit(code)

    builtins.open = io.open = open_
    os.read = lambda fd, n: state.stdin.read(n) if fd == 0 else real_read(fd, n)
    os.write = lambda fd, b: state.out.write(b) if fd == 1 else state.err.write(b) if fd == 2 else real_write(fd, b)
    os.fstat = fstat
    os._exit = quit_
    # Frames live on the heap: without a ceiling an endless recursion takes all memory instead of failing.
    sys.setrecursionlimit = lambda n: real_limit(min(n, 400_000))

    # asyncio: a loop of its own, run to the end (the runtime's loop only schedules, it cannot wait).
    class Nothing:
        def select(self, timeout):
            if timeout is None:
                raise RuntimeError("asyncio：所有任务都在等待，没有任何任务能继续运行")
            if timeout > 0:
                time.sleep(timeout)
            return []

    class Loop(asyncio.base_events.BaseEventLoop):
        def __init__(self):
            super().__init__()
            self._selector = Nothing()
        def _process_events(self, events):
            pass
        def _write_to_self(self):
            pass

    asyncio.run = getattr(asyncio.run, "__wrapped__", asyncio.run)
    asyncio.new_event_loop = asyncio.events.new_event_loop = Loop
    loops = types.SimpleNamespace(current=None)

    def get_event_loop():
        running = asyncio.events._get_running_loop()
        if running is not None:
            return running
        if loops.current is None or loops.current.is_closed():
            loops.current = Loop()
        return loops.current

    def set_event_loop(loop):
        loops.current = loop

    asyncio.get_event_loop = asyncio.events.get_event_loop = get_event_loop
    asyncio.set_event_loop = asyncio.events.set_event_loop = set_event_loop

    # Threads: a browser worker has one. Each runs to its end when started, which is enough for the
    # usual "a thread with a bigger stack" and for independent tasks.
    def thread_start(self):
        if self._started.is_set():
            raise RuntimeError("threads can only be started once")
        self._started.set()
        ident = threading.get_ident()
        outer = threading._active.get(ident)
        threading._active[ident] = self
        try:
            self.run()
        except SystemExit:
            pass
        except Exception:
            sys.stderr.write(f"Exception in thread {self.name}:\\n")
            traceback.print_exc()
        finally:
            threading._active[ident] = outer

    threading.Thread.start = thread_start
    threading.Thread.join = lambda self, timeout=None: None
    threading.Thread.is_alive = lambda self: False
    threading.stack_size = lambda size=0: 0

    def submit(self, fn, /, *args, **kwargs):
        from concurrent.futures import Future
        f = Future()
        f.set_running_or_notify_cancel()
        try:
            f.set_result(fn(*args, **kwargs))
        except BaseException as e:
            f.set_exception(e)
        return f

    kept = dict(vars(builtins))

    def explain(error, own):
        """The traceback as Python prints it, without frames of the program's harness."""
        te = traceback.TracebackException.from_exception(error)
        seen = set()
        def trim(t):
            if t is None or id(t) in seen:
                return
            seen.add(id(t))
            frames = [f for f in t.stack if (f.lineno or 0) <= own or f.filename != "main.py"]
            frames = [f for f in frames if f.filename not in ("<exec>", "<case>")]
            t.stack = traceback.StackSummary.from_list(frames[-6:])
            trim(t.__cause__)
            trim(t.__context__)
        trim(te)
        return "".join(te.format()).strip()

    def run(code, data, limit, own):
        raw = data.encode("utf-8", "surrogatepass")
        state.size = len(raw)
        state.stdin, state.out, state.err = _ZlIn(raw), _ZlOut(1, limit), _ZlOut(2, None)
        sys.stdin = io.TextIOWrapper(io.BufferedReader(state.stdin), encoding="utf-8", newline="\\n")
        sys.stdout = io.TextIOWrapper(io.BufferedWriter(state.out), encoding="utf-8")
        sys.stderr = io.TextIOWrapper(io.BufferedWriter(state.err), encoding="utf-8", errors="backslashreplace", line_buffering=True)
        sys.argv = ["main.py"]
        if "concurrent" in code or "to_thread" in code or "executor" in code:
            import concurrent.futures.thread
            concurrent.futures.thread.ThreadPoolExecutor.submit = submit
        lines = code.splitlines(True)
        linecache.cache["main.py"] = (len(code), None, lines, "main.py")
        main = types.ModuleType("__main__")
        main.__dict__["__builtins__"] = builtins
        outer = sys.modules["__main__"]
        sys.modules["__main__"] = main
        running = asyncio.events._get_running_loop()
        asyncio.events._set_running_loop(None)
        kind, message, t0 = None, "", time.perf_counter()
        try:
            try:
                compiled = compile(code, "main.py", "exec")
            except (SyntaxError, ValueError) as e:
                kind, message = "CE", "".join(traceback.format_exception_only(e)).strip()
            else:
                t0 = time.perf_counter()
                exec(compiled, main.__dict__)
                sys.stdout.flush()
        except (SystemExit, _ZlQuit) as e:
            code_ = e.code if isinstance(e, SystemExit) else e.args[0]
            if code_ not in (None, 0):
                kind, message = "RE", f"SystemExit: {code_}" if isinstance(code_, str) else f"进程以退出码 {code_} 结束"
        except _ZlLimit:
            kind, message = "OLE", "输出超过 64 KiB"
        except BaseException as e:
            kind, message = "RE", explain(e, own or len(lines))
        elapsed = (time.perf_counter() - t0) * 1000
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except _ZlLimit:
                kind, message = "OLE", "输出超过 64 KiB"
            except BaseException:
                pass
        state.out.limit = None
        out, err = bytes(state.out.data[: limit + 1]), bytes(state.err.data[-4000:])
        # What the program changed for everyone goes back to how it was.
        asyncio.events._set_running_loop(running)
        loops.current = None
        sys.modules["__main__"] = outer
        main.__dict__.clear()
        sys.stdin, sys.stdout, sys.stderr = sys.__stdin__, sys.__stdout__, sys.__stderr__
        for name in list(vars(builtins)):
            if name not in kept:
                delattr(builtins, name)
        vars(builtins).update(kept)
        sys.settrace(None)
        real_limit(default_limit)
        random.seed()
        if "decimal" in sys.modules:
            sys.modules["decimal"].setcontext(sys.modules["decimal"].Context())
        gc.collect()
        return [out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), kind, message[-4000:], elapsed]

    return run

__zl_run = __zl_setup()
`;

/** Why the interpreter itself stopped, for a run it did not survive. */
function crashMessage(e) {
  const text = String((e && e.message) || e);
  if (/call stack|too much recursion|stack overflow/i.test(text)) return "递归太深，超出了浏览器的栈空间";
  if (/memory|allocation/i.test(text)) return "内存不足：程序占用的内存超出了浏览器的限制";
  return `Python 运行环境异常终止：${text.slice(0, 300)}`;
}

self.onmessage = async (event) => {
  const { id, type, base, code, stdin, lines } = event.data;
  let py;
  try {
    py = await load(base);
  } catch (e) {
    return post({ id, failed: `Python 运行环境加载失败：${String((e && e.message) || e)}` });
  }
  if (type === "load") return post({ id, loaded: true });
  try {
    const result = py.globals.get("__zl_run")(code, stdin, 64 * 1024, lines || 0);
    const [stdout, stderr, kind, message, ms] = result.toJs();
    result.destroy();
    post({ id, stdout, stderr, error: kind ? { kind, message } : null, timeMs: Math.round(ms) });
  } catch (e) {
    post({ id, crashed: true, error: { kind: "RE", message: crashMessage(e) } });
  }
};
