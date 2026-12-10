import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

from migration_runner import apply_migrations
from maintenance import app_version

SPEC = importlib.util.spec_from_file_location(
    "pr_guards", Path(__file__).resolve().parents[1] / "scripts" / "check_pr_guards.py")
guards = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guards)


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.folder = self.root / "migrations"
        self.folder.mkdir()
        self.conn = sqlite3.connect(":memory:")
        self.addCleanup(self.conn.close)
        self.conn.execute("CREATE TABLE sample(id INTEGER PRIMARY KEY, body TEXT)")
        self.conn.execute("INSERT INTO sample(body) VALUES('existing conversation')")
        self.conn.commit()

    def migration(self, name, sql):
        path = self.folder / name
        path.write_text(sql, encoding="utf-8")
        return path

    def test_upgrade_preserves_data_runs_once_and_supports_old_code(self):
        self.migration("20261211090000_add_label.sql",
                       "ALTER TABLE sample ADD COLUMN label TEXT NOT NULL DEFAULT '';")
        apply_migrations(self.conn, self.folder)
        apply_migrations(self.conn, self.folder)
        self.assertEqual(self.conn.execute("SELECT body,label FROM sample").fetchone(),
                         ("existing conversation", ""))
        self.assertEqual(self.conn.execute("SELECT count(*) FROM schema_migrations").fetchone()[0], 1)
        old_folder = self.root / "old-version"
        old_folder.mkdir()
        apply_migrations(self.conn, old_folder)
        self.conn.execute("INSERT INTO sample(body) VALUES('old code insert')")
        self.assertEqual(self.conn.execute("SELECT label FROM sample WHERE id=2").fetchone()[0], "")

    def test_failed_sql_rolls_back_whole_file_and_ledger(self):
        self.migration("20261211090000_broken.sql",
                       "ALTER TABLE sample ADD COLUMN extra TEXT; INSERT INTO missing VALUES(1);")
        with self.assertRaises(sqlite3.OperationalError):
            apply_migrations(self.conn, self.folder)
        self.assertNotIn("extra", [r[1] for r in self.conn.execute("PRAGMA table_info(sample)")])
        self.assertEqual(self.conn.execute("SELECT count(*) FROM schema_migrations").fetchone()[0], 0)

    def test_explicit_commit_cannot_bypass_atomicity(self):
        self.migration("20261211090000_commit.sql",
                       "ALTER TABLE sample ADD COLUMN extra TEXT; COMMIT;")
        with self.assertRaises(sqlite3.DatabaseError):
            apply_migrations(self.conn, self.folder)
        self.assertNotIn("extra", [r[1] for r in self.conn.execute("PRAGMA table_info(sample)")])

    def test_edit_of_applied_file_and_older_number_are_rejected(self):
        path = self.migration("20261211090000_label.sql", "ALTER TABLE sample ADD COLUMN label TEXT;")
        apply_migrations(self.conn, self.folder)
        path.write_text("SELECT 1;", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "modified"):
            apply_migrations(self.conn, self.folder)
        path.write_text("ALTER TABLE sample ADD COLUMN label TEXT;", encoding="utf-8")
        self.migration("20261211080000_earlier.sql", "SELECT 1;")
        with self.assertRaisesRegex(ValueError, "precedes"):
            apply_migrations(self.conn, self.folder)

    def test_trigger_body_is_not_split_and_version_tracks_sql(self):
        before = app_version(self.root)
        self.migration("20261211090000_trigger.sql", """
            CREATE TABLE audit(body TEXT);
            CREATE TRIGGER audit_insert AFTER INSERT ON sample BEGIN
                INSERT INTO audit VALUES(NEW.body);
                INSERT INTO audit VALUES('second; entry');
            END;
        """)
        self.assertNotEqual(before, app_version(self.root))
        apply_migrations(self.conn, self.folder)
        self.conn.execute("INSERT INTO sample(body) VALUES('new')")
        self.assertEqual(self.conn.execute("SELECT body FROM audit").fetchall(), [("new",), ("second; entry",)])


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "core.autocrlf", "false")
        self.write("schema.sql", "SELECT 1;\n")
        self.write("feature_schema.sql", "SELECT 2;\n")
        self.write("migrations/20261211090000_first.sql", "SELECT 1;\n")
        self.commit()
        self.base = self.git("rev-parse", "HEAD").decode().strip()

    def git(self, *args):
        return guards.git(*args, cwd=self.repo)

    def write(self, name, content):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def commit(self):
        self.git("add", ".")
        self.git("-c", "core.hooksPath=", "commit", "-qm", "fixture")

    def check(self):
        return guards.check(self.base, self.repo)

    def test_safe_change_and_example_environment_are_allowed(self):
        self.write("notes with spaces.md", "ordinary documentation\n")
        self.write("deploy.env.example", "CHAT_INVITE_CODE=replace-locally\n")
        self.write("migrations/20261211100000_next.sql", "SELECT 2;\n")
        self.commit()
        self.assertEqual(self.check(), [])

    def test_modified_deleted_and_renamed_db_files_are_blocked(self):
        self.write("schema.sql", "SELECT 42;\n")
        (self.repo / "feature_schema.sql").unlink()
        (self.repo / "migrations/20261211090000_first.sql").rename(
            self.repo / "migrations/20261211100000_renamed.sql")
        self.commit()
        errors = self.check()
        self.assertEqual(sum("Existing DB SQL" in e for e in errors), 3)

    def test_sqlite3_and_secret_files_are_blocked(self):
        for name in ["chat.sqlite3", "chat.sqlite3-wal", ".env", "deploy.env", "private.pem"]:
            self.write(name, "test fixture only")
        self.commit()
        self.assertEqual(sum("Forbidden committed file" in e for e in self.check()), 5)

    def test_token_value_is_never_printed(self):
        value = "gh" + "p_" + "A" * 36
        self.write("settings.txt", "credential=" + value + "\n")
        self.commit()
        errors = self.check()
        self.assertTrue(any("GitHub token" in e for e in errors))
        self.assertNotIn(value, "\n".join(errors))

    def test_old_number_duplicate_and_invalid_name_are_blocked(self):
        self.write("migrations/20261211080000_old.sql", "SELECT 1;")
        self.write("migrations/20261211090000_duplicate.sql", "SELECT 1;")
        self.write("migrations/next.sql", "SELECT 1;")
        self.commit()
        errors = self.check()
        self.assertTrue(any("must follow" in e for e in errors))
        self.assertTrue(any("Duplicate" in e for e in errors))
        self.assertTrue(any("Invalid migration filename" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
