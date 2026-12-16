"""Local version identification and SQLite snapshots for the running server."""
import hashlib
import os
from pathlib import Path
import sqlite3
import threading
import time
from contextlib import closing
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
VERSION_FILES = ("server.py", "node_bridge.py", "node_file_http.py", "node_dm.mjs", "node_store.mjs",
                 "node_chat_actions.mjs", "node_files.mjs", "node_ai.mjs", "package-lock.json", "messenger_api.py", "messenger_features.py", "maintenance.py",
                 "schema.sql", "feature_schema.sql", "index.html", "features.js", "ui-icons.js", "migration_runner.py",
                 "messenger_ai.py", "ai-features.js", "requirements-ai.txt", "ui_locale.py", "ui-language.js",
                 "workspace-ui.css", "workspace-ui.js", "ui-surfaces.css", "ui-surfaces.js", "team-directory.js", "messenger_ai_search.py", "ai-search.js", "ui-links.js")


def app_version(root=ROOT):
    digest = hashlib.sha256()
    for name in VERSION_FILES:
        path = root / name
        if path.exists():
            digest.update(name.encode())
            digest.update(path.read_bytes())
    for path in sorted((root / "migrations").glob("*.sql")):
        digest.update(path.relative_to(root).as_posix().encode())
        digest.update(path.read_bytes())
    for path in sorted((root / "locales").glob("*.json")):
        digest.update(path.relative_to(root).as_posix().encode())
        digest.update(path.read_bytes())
    for path in sorted((root / "assets").rglob("*")):
        if path.is_file():
            digest.update(path.relative_to(root).as_posix().encode())
            digest.update(path.read_bytes())
    return digest.hexdigest()[:12]


def backup_database(db, directory, keep=7):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    target = directory / f"messenger-backup-{stamp}.sqlite3"
    partial = target.with_suffix(".partial")
    try:
        with closing(sqlite3.connect(db)) as source, closing(sqlite3.connect(partial)) as destination:
            source.backup(destination)
            if destination.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("백업 데이터 확인에 실패했습니다.")
        os.chmod(partial, 0o600)
        partial.replace(target)
    finally:
        if partial.exists():
            partial.unlink()
    for old in sorted(directory.glob("messenger-backup-*.sqlite3"), reverse=True)[max(1, keep):]:
        old.unlink()
    return target


class ServerMaintenance:
    def __init__(self, db):
        self.db = db
        self.running_version = app_version()
        self.available_version = self.running_version
        self.checked_at = 0
        self.stop_event = threading.Event()
        self.backup_error = None
        self.last_backup = None
        self.directory = Path(os.environ.get("CHAT_BACKUP_DIR", Path(db).parent / "backups"))
        self.interval = max(60, int(os.environ.get("CHAT_BACKUP_INTERVAL_SECONDS", "86400")))
        self.keep = max(1, int(os.environ.get("CHAT_BACKUP_KEEP", "7")))
        self.thread = threading.Thread(target=self.run, name="messenger-backups", daemon=True)
        if os.environ.get("CHAT_BACKUP_ENABLED", "1") != "0":
            self.thread.start()

    def version(self):
        if time.monotonic() - self.checked_at >= 5:
            self.available_version = app_version()
            self.checked_at = time.monotonic()
        return {"running": self.running_version, "available": self.available_version,
                "restart_required": self.running_version != self.available_version}

    def run(self):
        while not self.stop_event.is_set():
            try:
                self.last_backup = backup_database(self.db, self.directory, self.keep)
                self.backup_error = None
                print("대화 자동 백업 완료", flush=True)
            except Exception as error:
                self.backup_error = type(error).__name__
                print("대화 자동 백업 실패: " + self.backup_error, flush=True)
            self.stop_event.wait(self.interval)

    def stop(self):
        self.stop_event.set()
        if self.thread.is_alive():
            self.thread.join(timeout=2)
