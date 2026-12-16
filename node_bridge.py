"""Private, multiplexed stdin/stdout transport for the optional Node.js backend."""
import json
import subprocess
import threading
from concurrent.futures import Future, TimeoutError
from itertools import count
from pathlib import Path


class NodeUnavailable(Exception):
    pass


class NodeBackend:
    def __init__(self, db):
        script = Path(__file__).with_name("node_worker.mjs")
        self.process = subprocess.Popen(
            ["node", str(script), str(Path(db).resolve())],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.lock = threading.Lock()
        self.pending = {}
        self.ids = count(1)
        self.stopped = False
        self.reader = threading.Thread(target=self._receive, daemon=True)
        self.reader.start()
        try:
            self.call("ready")
        except Exception:
            self.close()
            raise

    def _receive(self):
        try:
            for line in self.process.stdout:
                packet = json.loads(line)
                with self.lock:
                    future = self.pending.pop(packet["id"], None)
                if future is not None:
                    future.set_result(packet["result"])
        finally:
            with self.lock:
                self.stopped = True
                for future in self.pending.values():
                    future.set_exception(NodeUnavailable())
                self.pending.clear()

    def call(self, operation, **args):
        with self.lock:
            if self.stopped:
                raise NodeUnavailable()
            number = next(self.ids)
            future = self.pending[number] = Future()
            try:
                self.process.stdin.write(json.dumps([number, operation, args]) + "\n")
                self.process.stdin.flush()
            except (OSError, ValueError):
                self.pending.pop(number, None)
                raise NodeUnavailable() from None
        try:
            # The caller owns the spool until the worker closes it. Large albums
            # can take longer than an ordinary JSON request on a busy disk.
            timeout = 50 if operation == "aiComplete" else 30
            return future.result(timeout=None if operation in ("upload", "download") else timeout)
        except TimeoutError:
            with self.lock:
                self.pending.pop(number, None)
            raise NodeUnavailable() from None

    def close(self):
        with self.lock:
            self.stopped = True
            try:
                self.process.stdin.close()
            except OSError:
                pass  # The worker may already have exited.
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.reader.join()
        self.process.stdout.close()
