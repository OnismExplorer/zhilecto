"""Trusted container-side driver. No standard answers or host credentials enter this image.

One fresh container per request: the program is compiled once, then started anew for every input,
and what a run left behind (processes, files) is cleared before the next one. Both compilation and
execution run as a non-root user. Prints one line of JSON per input, in order; it may stop before
the last one (see main), and the host goes on with a new container.
The host still compares stdout, rather than trusting a submitted program's claimed verdict.
"""
import base64
import ctypes
import json
import math
import os
import re
import resource
import selectors
import signal
import stat
import subprocess
import sys
import time

LIMIT = 65536
# Once this much was printed for the host, it takes the rest from another container.
REPLY = 4_000_000
WORK, TMP, STDIN = "/work", "/tmp", "/work/.input"
# What the compiler or a program said on standard error (part of it), shown with the verdict.
SAID = 4000
# Memory a language's runtime itself takes on top of what the question allows the program, in MiB.
RUNTIME_MB = {"java": 128, "javascript": 64, "typescript": 64}
SIGNALS = {
    signal.SIGSEGV: "段错误（SIGSEGV）：可能是数组越界、空指针或递归太深",
    signal.SIGFPE: "算术错误（SIGFPE）：可能是除以 0",
    signal.SIGABRT: "程序异常终止（SIGABRT）",
    signal.SIGXFSZ: "写出的文件太大",
}
# An ES module (Node.js runs it only from a .mjs file).
MODULE = re.compile(r"^[ \t]*(?:import(?:\s+[\w{*\"']|\s*[{*\"'])|export(?:\s+[\w{*]|\s*[{*]))", re.M)
LANGUAGES = {
    "java": ("Main.java", ["javac", "-J-Xmx128m", "-J-XX:+UseSerialGC", "-J-XX:ActiveProcessorCount=1", "Main.java"],
             ["java", "-Xms16m", "-Xmx{memory}m", "-XX:MaxMetaspaceSize=64m", "-XX:CompressedClassSpaceSize=32m", "-XX:ReservedCodeCacheSize=32m", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1", "Main"]),
    "cpp": ("main.cpp", ["g++", "-std=c++17", "-O2", "-pipe", "main.cpp", "-o", "main"], ["./main"]),
    "c": ("main.c", ["gcc", "-std=c17", "-O2", "-pipe", "main.c", "-o", "main", "-lm"], ["./main"]),
    "python": ("main.py", ["python3", "-m", "py_compile", "main.py"], ["python3", "-I", "main.py"]),
    "javascript": ("main.js", ["node", "--check", "main.js"], ["node", "--max-old-space-size={memory}", "main.js"]),
    "typescript": ("main.ts", ["tsc", "--target", "es2022", "--lib", "es2022", "--module", "commonjs", "--moduleDetection", "force", "--skipLibCheck", "--typeRoots", "/usr/share/nodejs/@types", "--types", "node", "main.ts"], ["node", "--max-old-space-size={memory}", "main.js"]),
    "go": ("main.go", ["go", "build", "-o", "main", "main.go"], ["./main"]),
    "rust": ("main.rs", ["rustc", "-O", "main.rs", "-o", "main"], ["./main"]),
    "shell": ("main.sh", ["bash", "-n", "main.sh"], ["bash", "main.sh"]),
}


def execute(command, stdin, seconds, cpu):
    def limits():
        resource.setrlimit(resource.RLIMIT_CPU, (math.ceil(cpu), math.ceil(cpu) + 1))
        resource.setrlimit(resource.RLIMIT_FSIZE, (32 * 1024 * 1024, 32 * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))

    # File-backed stdin avoids a deadlock if the program never consumes input.
    with open(STDIN, "wb+") as source:
        source.write(stdin)
        source.seek(0)
        process = subprocess.Popen(command, stdin=source, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   cwd=WORK, start_new_session=True, preexec_fn=limits)
    poller = selectors.DefaultSelector()
    poller.register(process.stdout, selectors.EVENT_READ, "stdout")
    poller.register(process.stderr, selectors.EVENT_READ, "stderr")
    output, said = bytearray(), bytearray()
    sizes = {"stdout": 0, "stderr": 0}
    deadline = time.monotonic() + seconds
    verdict = "OK"
    try:
        while poller.get_map():
            if time.monotonic() >= deadline:
                verdict = "TLE"
                break
            for key, _ in poller.select(min(0.05, max(0, deadline - time.monotonic()))):
                chunk = os.read(key.fileobj.fileno(), 8192)
                if not chunk:
                    poller.unregister(key.fileobj)
                    continue
                sizes[key.data] += len(chunk)
                if sizes[key.data] > LIMIT:
                    verdict = "OLE"
                    break
                if key.data == "stdout":
                    output.extend(chunk)
                else:
                    said.extend(chunk)
            if verdict != "OK":
                break
        # A program can close its output descriptors and keep running: still enforce wall time.
        while verdict == "OK":
            done, status, usage = os.wait4(process.pid, os.WNOHANG)
            if done:
                process.returncode = os.waitstatus_to_exitcode(status)
                if process.returncode != 0:
                    verdict = "TLE" if process.returncode == -signal.SIGXCPU else "RE"
                break
            if time.monotonic() >= deadline:
                verdict = "TLE"
            time.sleep(0.002)
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        if process.returncode is None:
            _, status, usage = os.wait4(process.pid, 0)
            process.returncode = os.waitstatus_to_exitcode(status)
        poller.close()
        process.stdout.close()
        process.stderr.close()
    return verdict, bytes(output), bytes(said), process.returncode, usage


def text(data, tail=True):
    """Bytes as text to show: valid UTF-8, no control characters; when long, its end (or its start)."""
    shown = "".join(c for c in data.decode("utf-8", "replace") if c in "\n\t" or c >= " ").strip()
    if len(shown) <= SAID:
        return shown
    return "…" + shown[-SAID:] if tail else shown[:SAID] + "…"


def end_leftovers():
    """Ends every process a program left running (it may have left its process group). False: some go on."""
    # Only as the container's first process, where "all processes" are the container's own.
    if os.getpid() != 1:
        return True
    for _ in range(500):
        try:
            os.kill(-1, signal.SIGKILL)
        except ProcessLookupError:
            return True
        try:
            while os.waitpid(-1, os.WNOHANG)[0]:
                pass
        except ChildProcessError:
            pass
        time.sleep(0.002)
    return False


def files():
    """What is in the two writable folders, with enough to tell that a file changed."""
    found = {}
    for top in (WORK, TMP):
        os.chmod(top, 0o700)
        for folder, folders, names in os.walk(top):
            for name in folders + names:
                path = os.path.join(folder, name)
                s = os.lstat(path)
                found[path] = (s.st_ino, s.st_mode) if stat.S_ISDIR(s.st_mode) else (s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
    return found


def remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        # A program may have locked its own folder.
        os.chmod(path, 0o700)
        for name in os.listdir(path):
            remove(os.path.join(path, name))
        os.rmdir(path)
    elif os.path.lexists(path):
        os.unlink(path)


def compile_source(language, code, filename, command):
    """Writes and compiles the source in an empty folder; what went wrong, or None and the files to keep."""
    for path in files():
        remove(path)
    with open(os.path.join(WORK, filename), "w", encoding="utf-8") as source:
        source.write(code)
    compiled, printed, said, status, _ = execute(command, b"", 15, 15)
    if compiled != "OK":
        # tsc reports on standard output. The first errors matter most.
        return ("编译超过 15 秒" if compiled == "TLE" else "编译器内存不足" if status == -signal.SIGKILL else text(said + printed, tail=False)), {}
    end_leftovers()
    # Build caches count toward the container's memory, and the program does not need them.
    for name in ("go", "go-cache", ".cache", ".input"):
        remove(os.path.join(WORK, name))
    for path in files():
        if path.startswith(TMP):
            remove(path)
    return None, files()


def clean(kept):
    """Clears what a run left behind. False when the compiled program itself was changed."""
    now = files()
    same = all(now.get(path) == state for path, state in kept.items())
    for path in now:
        if path not in kept:
            remove(path)
    return same


def run_case(language, command, stdin, request):
    memory = request["memoryKb"] // 1024
    verdict, output, said, code, usage = execute(command, stdin.encode("utf-8"), request["wallSeconds"], request["cpuSeconds"])
    used = usage.ru_utime + usage.ru_stime
    peak = usage.ru_maxrss // 1024
    words, reason = text(said), ""
    if verdict in ("OK", "RE") and used > request["cpuSeconds"]:
        verdict = "TLE"
    elif verdict in ("OK", "RE") and (peak > memory + RUNTIME_MB.get(language, 0) or code == -signal.SIGKILL):
        # The container's own limit (above the question's) ends a program with SIGKILL.
        verdict, reason = "RE", f"超出内存限制（{memory} MiB）"
    elif verdict == "RE" and "JavaScript heap out of memory" in words:
        words, reason = "", f"超出内存限制（{memory} MiB）"
    elif verdict == "RE" and code < 0:
        reason = SIGNALS.get(-code, f"程序被信号 {-code} 终止")
    elif verdict == "RE" and not words:
        reason = f"程序以退出码 {code} 结束"
    message = "\n".join(part for part in (words, reason) if part)
    return {"verdict": verdict, "stdout": base64.b64encode(output).decode("ascii"), "timeMs": round(used * 1000), "message": message}


# A small server on a copy of the data folder made with the image: one connection at a time, no network.
MYSQL, MYSQL_DATA, SOCKET = "/opt/mysql", "/work/mysql", "/work/mysql.sock"
MYSQL_SETTINGS = [
    f"{MYSQL}/bin/mysqld", "--no-defaults", f"--datadir={MYSQL_DATA}", f"--socket={SOCKET}", "--pid-file=/work/mysql.pid",
    f"--lc-messages-dir={MYSQL}/share", f"--character-sets-dir={MYSQL}/share/charsets", f"--tmpdir={MYSQL_DATA}",
    "--skip-networking", "--mysqlx=OFF", "--disable-log-bin", "--performance-schema=OFF", "--event-scheduler=OFF",
    "--local-infile=OFF", "--secure-file-priv=NULL", "--default-time-zone=+00:00", "--max-connections=8",
    "--table-open-cache=100", "--table-definition-cache=400", "--open-files-limit=800", "--thread-cache-size=0",
    "--innodb-data-file-path=ibdata1:12M:autoextend", "--innodb-temp-data-file-path=ibtmp1:12M:autoextend",
    "--innodb-autoextend-increment=8", "--innodb-redo-log-capacity=8M", "--innodb-log-buffer-size=1M", "--innodb-buffer-pool-size=32M",
    "--innodb-flush-log-at-trx-commit=0", "--innodb-doublewrite=OFF", "--innodb-use-native-aio=OFF",
    "--innodb-read-io-threads=1", "--innodb-write-io-threads=1", "--innodb-purge-threads=1", "--innodb-page-cleaners=1",
    "--innodb-parallel-read-threads=1", "--temptable-max-ram=16M", "--tmp-table-size=16M", "--log-error-verbosity=1",
]
# A question's tables and rows are the author's: they get this long whatever its answers are allowed.
SETUP_SECONDS = 10


class TooMuch(Exception):
    pass


def start_mysql():
    """Starts the server and returns its process and a connection that may do everything."""
    import pymysql
    subprocess.run(["cp", "-r", "--sparse=always", f"{MYSQL}/data", MYSQL_DATA], check=True)
    process = subprocess.Popen(MYSQL_SETTINGS, cwd=WORK, env={"LD_LIBRARY_PATH": f"{MYSQL}/lib", "PATH": os.environ.get("PATH", "")},
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + 30
    while True:
        try:
            return process, pymysql.connect(unix_socket=SOCKET, user="root", autocommit=True)
        except pymysql.err.OperationalError:
            if process.poll() is not None or time.monotonic() > deadline:
                raise
            time.sleep(0.05)


def cell(value):
    return "NULL" if value is None else value.hex() if isinstance(value, bytes) else str(value)


def rows_of(cursor, sql):
    """Runs statements; the rows of the last one that returns any (one per line, columns apart by a tab) and its columns."""
    cursor.execute(sql)
    output, columns = "", []
    while True:
        if cursor.description:
            lines, size = [], 0
            columns = [c[0] for c in cursor.description]
            for row in cursor:
                lines.append("\t".join(cell(v) for v in row) + "\n")
                size += len(lines[-1].encode("utf-8"))
                if size > LIMIT:
                    raise TooMuch
            output = "".join(lines)
        if not cursor.nextset():
            return output, columns


def query_case(admin, setup, query, seconds):
    """One case in a database of its own: the tables and rows of the case, then the answer."""
    import pymysql
    import threading
    admin.query("DROP DATABASE IF EXISTS answer")
    admin.query("CREATE DATABASE answer CHARACTER SET utf8mb4")
    # Values stay as MySQL writes them (dates, decimals); only binary ones arrive as bytes.
    learner = pymysql.connect(unix_socket=SOCKET, user="answer", database="answer", charset="utf8mb4", autocommit=True, conv={},
                              client_flag=pymysql.constants.CLIENT.MULTI_STATEMENTS)
    late = []

    def run(sql, limit):
        cursor = learner.cursor(pymysql.cursors.SSCursor)
        timer = threading.Timer(limit, lambda: (late.append(True), admin.query(f"KILL {learner.thread_id()}")))
        started = time.monotonic()
        timer.start()
        try:
            return *rows_of(cursor, sql), time.monotonic() - started
        except TooMuch:
            # Before the cursor goes: it would read the rest of the rows first.
            learner._force_close()
            raise
        finally:
            timer.cancel()
            timer.join()

    def told(error):
        code, message = (*error.args, "", "")[:2] if len(error.args) > 1 else (0, str(error))
        return code, f"ERROR {code}: {message}"

    try:
        if setup.strip():
            try:
                run(setup, SETUP_SECONDS)
            except pymysql.err.Error as error:
                return {"verdict": "RE", "stdout": "", "message": "建表数据出错：" + (f"超过 {SETUP_SECONDS} 秒" if late else told(error)[1])}
            except TooMuch:
                return {"verdict": "RE", "stdout": "", "message": "建表数据出错：输出超过 64 KiB"}
        started = time.monotonic()
        try:
            output, columns, took = run(query, seconds)
        except TooMuch:
            return {"verdict": "OLE", "stdout": "", "timeMs": round((time.monotonic() - started) * 1000), "message": ""}
        except pymysql.err.Error as error:
            took = round((time.monotonic() - started) * 1000)
            if late:
                return {"verdict": "TLE", "stdout": "", "timeMs": took, "message": ""}
            code, message = told(error)
            # 1064: syntax; 1065: nothing but comments.
            return {"verdict": "CE" if code in (1064, 1065) else "RE", "stdout": "", "timeMs": took, "message": text(message.encode("utf-8"))}
        return {"verdict": "OK", "stdout": base64.b64encode(output.encode("utf-8")).decode("ascii"), "timeMs": round(took * 1000),
                "message": "列：" + "\t".join(columns) if columns else ""}
    finally:
        learner._force_close()
        try:
            admin.query(f"KILL {learner.thread_id()}")
        except pymysql.err.Error:
            pass


def answer_queries(request):
    """MySQL questions: `code` is a query, and each input the statements that make the tables it runs on."""
    import pymysql
    process, admin = start_mysql()
    admin.query("SET SESSION lock_wait_timeout = 5")
    deadline = time.monotonic() + request["seconds"]
    printed, timeouts, stop = 0, 0, request["stopAfterTimeouts"]
    for place, setup in enumerate(request["inputs"]):
        try:
            outcome = query_case(admin, setup, request["code"], request["cpuSeconds"])
        except pymysql.err.Error:
            # The container ran out of memory and ended the server; anything else is not the answer's doing.
            time.sleep(0.2)
            if process.poll() != -signal.SIGKILL:
                if place:
                    return
                raise
            outcome = {"verdict": "RE", "stdout": "", "message": "查询占用的内存超出了判题数据库的限制"}
        line = json.dumps({"case": place, **outcome})
        print(line, flush=True)
        printed += len(line)
        timeouts += outcome["verdict"] == "TLE"
        if stop and timeouts == stop == place + 1:
            return
        if time.monotonic() >= deadline or printed > REPLY or process.poll() is not None:
            return


def main():
    """
    One line per input: {"case": its place, "verdict", "stdout", "timeMs", "message"}. Ends early
    when the code does not compile (one line, CE), when the first `stopAfterTimeouts` inputs all ran
    out of time, when `seconds` are used up, when much was printed, or when the folders could not be
    put back as they were.
    """
    request = json.loads(sys.stdin.buffer.read(16_000_000))
    if request["language"] == "mysql":
        return answer_queries(request)
    language, memory = request["language"], request["memoryKb"] // 1024
    filename, compile_command, command = LANGUAGES[language]
    if language == "javascript" and MODULE.search(request["code"]):
        filename = "main.mjs"
        compile_command, command = [[filename if part == "main.js" else part for part in c] for c in (compile_command, command)]
    command = [part.replace("{memory}", str(memory)) for part in command]
    problem, kept = compile_source(language, request["code"], filename, compile_command)
    if problem is not None:
        print(json.dumps({"case": 0, "verdict": "CE", "stdout": "", "message": problem}), flush=True)
        return
    deadline = time.monotonic() + request["seconds"]
    printed, timeouts, stop = 0, 0, request["stopAfterTimeouts"]
    for place, stdin in enumerate(request["inputs"]):
        outcome = run_case(language, command, stdin, request)
        line = json.dumps({"case": place, **outcome})
        print(line, flush=True)
        printed += len(line)
        timeouts += outcome["verdict"] == "TLE"
        if stop and timeouts == stop == place + 1:
            return
        if place + 1 == len(request["inputs"]) or time.monotonic() >= deadline or printed > REPLY or not end_leftovers():
            return
        try:
            if not clean(kept):
                problem, kept = compile_source(language, request["code"], filename, compile_command)
                if problem is not None:
                    return
        except (OSError, RecursionError):
            return


try:
    # The programs run as the same user: keep them out of this process (/proc/1/mem, /proc/1/fd).
    ctypes.CDLL(None).prctl(4, 0)  # PR_SET_DUMPABLE
except (OSError, AttributeError):
    pass
try:
    main()
except Exception:
    # Infrastructure errors must not be mistaken for wrong answers.
    sys.exit(70)
