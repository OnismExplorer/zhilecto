"""Trusted container-side driver. No standard answers or host credentials enter this image.

One fresh container per case; both compilation and execution run as a non-root user.
The host still compares stdout, rather than trusting a submitted program's claimed verdict.
"""
import base64
import json
import math
import os
import re
import resource
import selectors
import signal
import subprocess
import sys
import time

LIMIT = 65536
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
    with open("/work/.input", "wb+") as source:
        source.write(stdin)
        source.seek(0)
        process = subprocess.Popen(command, stdin=source, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   cwd="/work", start_new_session=True, preexec_fn=limits)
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


def main():
    request = json.loads(sys.stdin.buffer.read(1000000))
    language, memory = request["language"], request["memoryKb"] // 1024
    filename, compile_command, command = LANGUAGES[language]
    if language == "javascript" and MODULE.search(request["code"]):
        filename = "main.mjs"
        compile_command, command = [[filename if part == "main.js" else part for part in c] for c in (compile_command, command)]
    command = [part.replace("{memory}", str(memory)) for part in command]
    with open("/work/" + filename, "w", encoding="utf-8") as source:
        source.write(request["code"])
    compiled, printed, said, code, _ = execute(compile_command, b"", 15, 15)
    if compiled != "OK":
        # tsc reports on standard output. The first errors matter most.
        reason = "编译超过 15 秒" if compiled == "TLE" else "编译器内存不足" if code == -signal.SIGKILL else text(said + printed, tail=False)
        return {"verdict": "CE", "stdout": "", "message": reason}
    verdict, output, said, code, usage = execute(command, request["stdin"].encode("utf-8"), request["wallSeconds"], request["cpuSeconds"])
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


try:
    print(json.dumps(main()), flush=True)
except Exception:
    # Infrastructure errors must not be mistaken for wrong answers.
    sys.exit(70)
