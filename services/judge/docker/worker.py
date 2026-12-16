"""Trusted container-side driver. No standard answers or host credentials enter this image.

One fresh container per case; both compilation and execution run as a non-root user.
The host still compares stdout, rather than trusting a submitted program's claimed verdict.
"""
import base64
import json
import math
import os
import resource
import selectors
import signal
import subprocess
import sys
import time

LIMIT = 65536
LANGUAGES = {
    "java": ("Main.java", ["javac", "-J-Xmx128m", "-J-XX:+UseSerialGC", "-J-XX:ActiveProcessorCount=1", "Main.java"],
             ["java", "-Xms16m", "-Xmx128m", "-XX:MaxMetaspaceSize=64m", "-XX:CompressedClassSpaceSize=32m", "-XX:ReservedCodeCacheSize=32m", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1", "Main"]),
    "cpp": ("main.cpp", ["g++", "-std=c++17", "-O2", "-pipe", "main.cpp", "-o", "main"], ["./main"]),
    "c": ("main.c", ["gcc", "-std=c17", "-O2", "-pipe", "main.c", "-o", "main", "-lm"], ["./main"]),
    "python": ("main.py", ["python3", "-m", "py_compile", "main.py"], ["python3", "-I", "main.py"]),
    "javascript": ("main.js", ["node", "--check", "main.js"], ["node", "--max-old-space-size=128", "main.js"]),
    "typescript": ("main.ts", ["tsc", "--target", "es2020", "--module", "commonjs", "--typeRoots", "/usr/share/nodejs/@types", "--types", "node", "main.ts"], ["node", "--max-old-space-size=128", "main.js"]),
    "go": ("main.go", ["go", "build", "-o", "main", "main.go"], ["./main"]),
    "rust": ("main.rs", ["rustc", "-O", "main.rs", "-o", "main"], ["./main"]),
    "shell": ("main.sh", ["sh", "-n", "main.sh"], ["sh", "main.sh"]),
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
    output = bytearray()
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
            if verdict != "OK":
                break
        # A program can close its output descriptors and keep running: still enforce wall time.
        if verdict == "OK":
            try:
                code = process.wait(timeout=max(0.001, deadline - time.monotonic()))
                if code != 0:
                    verdict = "TLE" if code == -signal.SIGXCPU else "RE"
            except subprocess.TimeoutExpired:
                verdict = "TLE"
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait()
        poller.close()
        process.stdout.close()
        process.stderr.close()
    return verdict, bytes(output)


def main():
    request = json.loads(sys.stdin.buffer.read(1000000))
    filename, compile_command, command = LANGUAGES[request["language"]]
    with open("/work/" + filename, "w", encoding="utf-8") as source:
        source.write(request["code"])
    compiled, _ = execute(compile_command, b"", 15, 15)
    if compiled != "OK":
        return {"verdict": "CE", "stdout": ""}
    verdict, output = execute(command, request["stdin"].encode("utf-8"), request["wallSeconds"], request["cpuSeconds"])
    return {"verdict": verdict, "stdout": base64.b64encode(output).decode("ascii")}


try:
    print(json.dumps(main()), flush=True)
except Exception:
    # Infrastructure errors must not be mistaken for wrong answers.
    sys.exit(70)
