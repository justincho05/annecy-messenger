"""Apply append-only SQLite migrations after the legacy schema initialization."""
import hashlib
from pathlib import Path
import re
import sqlite3

NAME = re.compile(r"([0-9]{14})_[a-z][a-z0-9_]*\.sql$")


def statements(source):
    pending = ""
    for character in source:
        pending += character
        if character == ";" and sqlite3.complete_statement(pending):
            yield pending
            pending = ""
    if pending.strip():
        # A final statement may omit its semicolon; SQLite validates its syntax.
        yield pending


def apply_migrations(conn, directory):
    directory = Path(directory)
    files = sorted(directory.glob("*.sql"))
    names = set()
    for path in files:
        match = NAME.fullmatch(path.name)
        if not match or match.group(1) in names:
            raise ValueError("Invalid or duplicate migration number: " + path.name)
        names.add(match.group(1))
    conn.execute("""CREATE TABLE IF NOT EXISTS schema_migrations(
        name TEXT PRIMARY KEY, digest TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)""")
    conn.commit()
    applied = dict(conn.execute("SELECT name,digest FROM schema_migrations"))
    # Missing later files are permitted when running an older application version.
    highest = max(applied, default="")
    for path in files:
        source = path.read_bytes()
        digest = hashlib.sha256(source).hexdigest()
        if path.name in applied:
            if applied[path.name] != digest:
                raise ValueError("Applied migration was modified: " + path.name)
            continue
        if path.name <= highest:
            raise ValueError("New migration precedes an applied migration: " + path.name)
        try:
            conn.execute("BEGIN IMMEDIATE")
            # Serialize competing startups, then recheck the ledger inside the lock.
            existing = conn.execute("SELECT digest FROM schema_migrations WHERE name=?", (path.name,)).fetchone()
            if existing:
                if existing[0] != digest:
                    raise ValueError("Applied migration was modified: " + path.name)
                conn.rollback()
                continue
            current_highest = conn.execute("SELECT max(name) FROM schema_migrations").fetchone()[0] or ""
            if path.name <= current_highest:
                raise ValueError("New migration precedes an applied migration: " + path.name)
            def authorize(action, _arg1, _arg2, _db, _trigger):
                if action in (sqlite3.SQLITE_TRANSACTION, sqlite3.SQLITE_SAVEPOINT,
                              sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
                    return sqlite3.SQLITE_DENY
                return sqlite3.SQLITE_OK
            conn.set_authorizer(authorize)
            try:
                for statement in statements(source.decode("utf-8")):
                    conn.execute(statement)
            finally:
                # Passing None to disable the authorizer is only supported in 3.11+.
                # An allow callback also restores normal operations on the test server's 3.9.
                conn.set_authorizer(lambda *_args: sqlite3.SQLITE_OK)
            conn.execute("INSERT INTO schema_migrations(name,digest) VALUES(?,?)", (path.name, digest))
            conn.commit()
            highest = path.name
        except Exception:
            conn.rollback()
            raise
