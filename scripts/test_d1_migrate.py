import sqlite3
import unittest
import tempfile
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
import d1_migrate as migration


class MigrationTests(unittest.TestCase):
    def test_fresh_and_repeated_and_existing_hand_applied(self):
        paths = migration.migration_paths()
        expected = migration.expected_schema(paths)
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.executescript((migration.ROOT / "server/schema.sql").read_text())
            db.executescript((migration.ROOT / "server/oauth.sql").read_text())
            for path in paths[1:]:
                db.executescript(path.read_text())
            migration.compare(db.execute(migration.QUERY), expected, "preview", True)
            before = list(db.execute("SELECT type,name,sql FROM sqlite_master ORDER BY name"))
            for path in paths:
                db.executescript(path.read_text())
            self.assertEqual(before, list(db.execute("SELECT type,name,sql FROM sqlite_master ORDER BY name")))
            migration.compare(db.execute(migration.QUERY), expected, "preview", True)

    def test_unsafe_sql_rejected(self):
        for statement in [
            "DROP TABLE workspaces;", "DELETE FROM workspaces;",
            "CREATE TABLE bad(id INTEGER);", "CREATE TABLE IF NOT EXISTS bad AS SELECT * FROM workspaces;",
            "CREATE TRIGGER IF NOT EXISTS bad AFTER INSERT ON workspaces BEGIN DELETE FROM workspaces; END;",
            "CREATE TABLE IF NOT EXISTS review_calibration_runs(id TEXT);",
            'CREATE TABLE IF NOT EXISTS "review_calibration_runs"(id TEXT);',
            'CREATE TABLE IF NOT EXISTS "d1_migrations"(id TEXT);',
            "", "-- only comment;",
            "CREATE TABLE IF NOT EXISTS ok(id TEXT); DROP TABLE workspaces;",
            "CREATE TABLE IF NOT EXISTS x(id TEXT)",
        ]:
            with self.subTest(statement=statement), self.assertRaises(ValueError):
                migration.verify_new(statement)
        migration.verify_new("CREATE TABLE IF NOT EXISTS new_table(id TEXT PRIMARY KEY); CREATE INDEX IF NOT EXISTS new_index ON new_table(id);")

    def test_drift_and_incomplete_and_calibration(self):
        expected = migration.expected_schema(migration.migration_paths())
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE workspaces(bad TEXT)")
            with self.assertRaisesRegex(ValueError,"Schema drift"):
                migration.compare(db.execute(migration.QUERY),expected,"preview",False)
        with self.assertRaisesRegex(ValueError,"Missing migration"):
            migration.compare([],expected,"production",True)
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE review_calibration_runs(id TEXT)")
            with self.assertRaisesRegex(ValueError,"Calibration schema"):
                migration.compare(db.execute(migration.QUERY),expected,"production",False)
            migration.compare(db.execute(migration.QUERY),expected,"preview",False)

    def test_schema_rejects_reserved_and_noop(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "0009_test.sql"
            path.write_text('CREATE TABLE IF NOT EXISTS "review_calibration_runs"(id TEXT);')
            with self.assertRaisesRegex(ValueError,"Reserved"):
                migration.expected_schema([path])
            paths = migration.migration_paths()
            path.write_text("CREATE TABLE IF NOT EXISTS workspaces(uid TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL);")
            with self.assertRaisesRegex(ValueError,"No new schema objects"):
                migration.expected_schema([*paths,path])

    def test_case_and_spacing_equivalence(self):
        self.assertEqual(migration.normalize("CREATE TABLE workspaces( uid TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL )"),
                         migration.normalize("create table workspaces (uid text primary key,version integer not null,data text not null);"))

    def test_ledger_prefix(self):
        paths = migration.migration_paths()
        self.assertEqual(migration.verify_ledger([], paths), 0)
        self.assertEqual(migration.verify_ledger([{"name":paths[0].name}], paths), 1)
        with self.assertRaisesRegex(ValueError, "canonical prefix"):
            migration.verify_ledger([{"name":paths[1].name}], paths)

    def test_target_bindings(self):
        for target in migration.TARGETS:
            self.assertEqual(migration.target_config(target).name, f"d1-{target}.json")
        self.assertNotEqual(migration.TARGETS["production"][1],migration.TARGETS["preview"][1])


if __name__ == "__main__":
    unittest.main()
