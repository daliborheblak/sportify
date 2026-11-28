"""Testy synchronizace se Supabase (bez sítě), stavu synchronizace, týdne a frontendu.
Spuštění: python -m unittest discover -s tests -t . -v"""
import shutil
import sqlite3
import subprocess
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from app import cloud, db as dbmod
from app.config import settings
from app.state import export_csv, set_goal, sync_health, week_overview

ROOT = Path(__file__).resolve().parent.parent
NOW = datetime(2026, 10, 24, 12, 0, tzinfo=timezone.utc)


def mem_db():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(dbmod.SCHEMA)
    return conn


class FakeSupabase:
    """Napodobí to, co cloud.py volá na REST API Supabase."""

    def __init__(self):
        self.tables = {t: {} for t in [*cloud.KEYS, "snapshots", "job_state"]}
        self.files = {}

    def _key(self, table, row):
        keys = cloud.KEYS.get(table, ("key",))
        return tuple(row[k] for k in keys)

    def select_all(self, table, order):
        return [dict(r) for r in self.tables[table].values()]

    def select_eq(self, table, column, value):
        return [dict(r) for r in self.tables[table].values() if str(r[column]) == value]

    def upsert(self, table, rows, on_conflict):
        for r in rows:
            self.tables[table][self._key(table, r)] = dict(r)

    def delete(self, table, filters):
        def match(row):
            for col, f in filters.items():
                op, val = f.split(".", 1)
                if op == "eq" and str(row[col]) != val:
                    return False
                if op == "lt" and not row[col] < int(val):
                    return False
            return True
        self.tables[table] = {k: r for k, r in self.tables[table].items() if not match(r)}

    def storage_list(self, bucket):
        return [{"name": n} for n in self.files]

    def storage_upload(self, bucket, name, data):
        self.files[name] = data

    def storage_delete(self, bucket, names):
        for n in names:
            self.files.pop(n, None)


class PushChangesTest(unittest.TestCase):
    def test_only_changes_are_written_and_removed_rows_deleted(self):
        sb = FakeSupabase()
        sb.upsert("daily_summary", [{"date": "2026-10-20", "steps": 5000, "resting_hr": 50, "avg_stress": None, "body_battery_high": None,
                                     "body_battery_low": None, "body_battery_at_wake": None, "calories": None, "raw_json": "{}"}], ("date",))
        sb.upsert("activities", [{"id": 1, "start_time": "2026-10-20 07:00:00", "type_key": "strength_training"}], ("id",))
        sb.upsert("exercise_summaries", [{"activity_id": 1, "idx": 0, "category": "PUSH_UP"},
                                         {"activity_id": 1, "idx": 1, "category": "SQUAT"}], ("activity_id", "idx"))
        sb.upsert("goals", [{"key": "sessions", "target": 3}], ("key",))
        conn = mem_db()
        cloud.pull(sb, conn)
        self.assertEqual(conn.execute("SELECT steps FROM daily_summary").fetchone()[0], 5000)
        before = {t: cloud.table_state(conn, t) for t in cloud.SYNC_TABLES}

        writes = []
        orig = sb.upsert
        sb.upsert = lambda t, rows, k: (writes.append((t, len(rows))), orig(t, rows, k))
        conn.execute("UPDATE daily_summary SET steps = 7000")
        conn.execute("INSERT INTO activities (id, start_time, type_key) VALUES (2, '2026-10-21 07:00:00', 'running')")
        conn.execute("DELETE FROM exercise_summaries WHERE idx = 1")
        conn.execute("UPDATE goals SET target = 5")      # tabulky uživatele synchronizace nezapisuje
        cloud.push_changes(sb, conn, before)

        self.assertEqual(sb.tables["daily_summary"][("2026-10-20",)]["steps"], 7000)
        self.assertIn((2,), sb.tables["activities"])
        self.assertEqual(list(sb.tables["exercise_summaries"]), [(1, 0)])
        self.assertEqual(sb.tables["goals"][("sessions",)]["target"], 3)
        self.assertEqual(sorted(writes), [("activities", 1), ("daily_summary", 1)])


class RunJobTest(unittest.TestCase):
    def setUp(self):
        self.orig = (settings.db_path, settings.token_file)

    def tearDown(self):
        object.__setattr__(settings, "db_path", self.orig[0])
        object.__setattr__(settings, "token_file", self.orig[1])

    def test_job_syncs_computes_snapshots_keeps_token_and_backs_up(self):
        sb = FakeSupabase()
        sb.upsert("job_state", [{"key": "garmin_token", "value": '{"cached": true}'}], ("key",))

        def fake_sync(days=None):
            assert settings.token_file.read_text(encoding="utf-8") == '{"cached": true}'
            with dbmod.get_conn() as c:
                c.execute("INSERT INTO daily_summary (date, steps, resting_hr) VALUES (?, 9000, 52)", (date.today().isoformat(),))
                c.execute("INSERT INTO sync_log (started_at, finished_at, ok, message) VALUES ('a', 'b', 1, 'OK: 1 dnů')")
            settings.token_file.write_text('{"fresh": true}', encoding="utf-8")
            return "OK: 1 dnů"

        with mock.patch.object(cloud, "from_env", return_value=sb), mock.patch("app.sync.run_sync", fake_sync):
            self.assertEqual(cloud.run_job(), 0)
        self.assertEqual(len(sb.tables["daily_summary"]), 1)
        self.assertEqual(len(sb.tables["sync_log"]), 1)
        self.assertEqual(sb.tables["job_state"][("garmin_token",)]["value"], '{"fresh": true}')
        snaps = sb.tables["snapshots"]
        for key in ("today", "week", "profile", "running_weekly_12", "strength_volume_105"):
            self.assertIn((key,), snaps)
        self.assertEqual(snaps[("today",)]["data"]["daily"]["steps"], 9000)
        self.assertEqual(len(sb.files), 1)

        # druhý běh ve stejném týdnu zálohu nedělá a chyba synchronizace vrátí nenulový kód
        with mock.patch.object(cloud, "from_env", return_value=sb), mock.patch("app.sync.run_sync", lambda days=None: "Chyba: timeout"):
            self.assertEqual(cloud.run_job(), 1)
        self.assertEqual(len(sb.files), 1)

    def test_backup_keeps_last_eight(self):
        sb = FakeSupabase()
        conn = mem_db()
        tmp = Path(self.id().replace(".", "_"))
        try:
            tmp.mkdir()
            day = date(2026, 1, 5)
            for _ in range(12):
                cloud.weekly_backup(sb, conn, day, tmp)
                day += timedelta(days=7)
            self.assertEqual(len(sb.files), cloud.BACKUP_KEEP)
            self.assertIsNone(cloud.weekly_backup(sb, conn, day - timedelta(days=3), tmp))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class SyncHealthTest(unittest.TestCase):
    def setUp(self):
        self.db = mem_db()

    def log(self, hours_ago, ok, message):
        done = (NOW - timedelta(hours=hours_ago)).isoformat()
        self.db.execute("INSERT INTO sync_log (started_at, finished_at, ok, message) VALUES (?, ?, ?, ?)", (done, done, ok, message))

    def test_never(self):
        self.assertEqual(sync_health(self.db, NOW)["level"], "never")

    def test_fresh_is_ok_and_silent(self):
        self.log(1, 1, "OK: 3 aktivit")
        self.assertEqual(sync_health(self.db, NOW), {"level": "ok", "text": ""})

    def test_old_success_is_stale(self):
        self.log(30, 1, "OK")
        h = sync_health(self.db, NOW)
        self.assertEqual(h["level"], "stale")
        self.assertIn("30 h", h["text"])

    def test_key_problem_is_named(self):
        self.log(1, 0, "Chyba: Garmin odmítl API klíč (HTTP 401). Je klíč platný a neexpirovaný?")
        h = sync_health(self.db, NOW)
        self.assertEqual(h["level"], "error")
        self.assertIn("GitHub Secrets", h["text"])

    def test_other_failure_and_partial(self):
        self.log(1, 0, "Chyba: timeout")
        self.assertIn("selhala", sync_health(self.db, NOW)["text"])
        self.log(0.5, 0, "Částečně: 2 aktivit | chyby: nocí: boom")
        self.assertEqual(sync_health(self.db, NOW)["level"], "warn")


class WeekAndGoalsTest(unittest.TestCase):
    def test_week_compares_with_previous_and_tracks_goals(self):
        db = mem_db()
        today = date(2026, 10, 22)     # čtvrtek, týden začíná v pondělí 19. 10.
        add = lambda d, t, dist=0: db.execute(  # noqa: E731
            "INSERT INTO activities (id, start_time, type_key, duration_s, distance_m) VALUES (?, ?, ?, 3600, ?)",
            (abs(hash((d, t))) % 10**9, f"{d} 07:00:00", t, dist))
        add("2026-10-19", "running", 5000)
        add("2026-10-21", "strength_training")
        add("2026-10-12", "running", 8000)
        add("2026-10-20", "walking")           # chůze se nepočítá jako trénink
        set_goal(db, "sessions", 3)
        w = week_overview(db, today)
        self.assertEqual(w["this"]["sessions"], 2)
        self.assertEqual(w["this"]["run_km"], 5.0)
        self.assertEqual(w["previous"]["run_km"], 8.0)
        self.assertEqual(w["goals"], [{"key": "sessions", "target": 3.0, "value": 2}])
        self.assertEqual(w["days_elapsed"], 4)

    def test_export_has_header_and_semicolons(self):
        db = mem_db()
        db.execute("INSERT INTO daily_summary (date, steps) VALUES ('2026-10-20', 8000)")
        text = export_csv(db, "daily")
        self.assertTrue(text.startswith("date;steps;"))
        self.assertNotIn("raw_json", text)


class FrontendTest(unittest.TestCase):
    def setUp(self):
        self.node = shutil.which("node")
        if not self.node:
            self.skipTest("Node není nainstalovaný")

    def test_scripts_parse(self):
        for name in ("data.js", "ui.js", "app.js", "config.js"):
            r = subprocess.run([self.node, "--check", str(ROOT / "web" / name)], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, f"{name}: {r.stderr}")

    def test_sync_health_and_csv_match_python(self):
        script = (ROOT / "web" / "data.js").read_text(encoding="utf-8") + """
const hours = (h) => ({ ok: 1, message: 'OK', finished_at: new Date(Date.now() - h * 3600000).toISOString() });
const out = {
  never: SportifyData.syncHealth(null).level,
  fresh: SportifyData.syncHealth(hours(1)).level,
  stale: SportifyData.syncHealth(hours(30)).text.includes('30 h'),
  naive: SportifyData.syncHealth({ ok: 1, finished_at: new Date(Date.now() - 3600000).toISOString().replace('Z', '') }).level,
  key: SportifyData.syncHealth({ ok: 0, message: 'Chyba: Garmin odmítl API klíč', finished_at: 'x' }).level,
  partial: SportifyData.syncHealth({ ok: 0, message: 'Částečně: 1', finished_at: 'x' }).level,
  csv: SportifyData.toCsv(['a', 'b'], [{ a: 'x;y', b: null }, { a: 'q"r', b: 2 }]),
};
console.log(JSON.stringify(out));
"""
        r = subprocess.run([self.node, "-e", "globalThis.window = {}; globalThis.location = {origin: 'http://x'};\n" + script],
                           capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(r.returncode, 0, r.stderr)
        import json
        out = json.loads(r.stdout)
        self.assertEqual((out["never"], out["fresh"], out["stale"], out["naive"], out["key"], out["partial"]),
                         ("never", "ok", True, "ok", "error", "warn"))
        self.assertEqual(out["csv"], '﻿a;b\r\n"x;y";\r\n"q""r";2\r\n')


if __name__ == "__main__":
    unittest.main()
