"""Testy osobních údajů, cíle a doporučení podle nich. Spuštění: python -m unittest discover -s tests -t . -v"""
import sqlite3
import unittest
from datetime import date, timedelta

from app import db as dbmod
from app.coach import recommend
from app.guidance import build_personal, coach_goal_tips, max_hr_from_age, vo2_band
from app.profile import build_profile
from app.snapshots import build_all
from app.user_profile import bmi_of, load_user, save_user, validate

TODAY = date(2026, 10, 24)


def mem_db():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(dbmod.SCHEMA)
    return conn


class UserProfileTest(unittest.TestCase):
    def test_everything_is_optional_and_empty_by_default(self):
        db = mem_db()
        u = load_user(db)
        self.assertEqual(u, {"birth_year": None, "sex": None, "height_cm": None, "weight_kg": None, "goal": None})
        self.assertIsNone(build_personal(u, TODAY))

    def test_save_load_and_delete(self):
        db = mem_db()
        save_user(db, {"birth_year": 1990, "sex": "male", "height_cm": 180, "weight_kg": 80, "goal": "build_muscle"}, TODAY)
        u = load_user(db)
        self.assertEqual((u["birth_year"], u["sex"], u["height_cm"], u["goal"]), (1990, "male", 180.0, "build_muscle"))
        self.assertEqual(bmi_of(u), 24.7)
        save_user(db, {"goal": None, "sex": None}, TODAY)
        u = load_user(db)
        self.assertIsNone(u["goal"])
        self.assertEqual(u["birth_year"], 1990)

    def test_env_birth_year_is_only_a_fallback(self):
        db = mem_db()
        self.assertEqual(load_user(db, 1985)["birth_year"], 1985)
        save_user(db, {"birth_year": 1990}, TODAY)
        self.assertEqual(load_user(db, 1985)["birth_year"], 1990)

    def test_validation_rejects_nonsense(self):
        for bad in ({"birth_year": 1800}, {"birth_year": 2025}, {"sex": "x"}, {"goal": "fly"}, {"height_cm": 20}, {"weight_kg": 900}):
            with self.assertRaises(ValueError, msg=str(bad)):
                validate(bad, TODAY)


class GuidanceTest(unittest.TestCase):
    def user(self, **kw):
        return {"birth_year": 1990, "sex": "male", "height_cm": 180.0, "weight_kg": 80.0, "goal": None, **kw}

    def test_muscle_goal_gives_protein_in_grams_with_sources(self):
        pc = build_personal(self.user(goal="build_muscle"), TODAY)
        text = " ".join(i["detail"] for i in pc["items"])
        self.assertIn("130 až 175 g bílkovin", text)       # 1,6 až 2,2 g/kg z 80 kg zaokrouhleno na 5 g
        self.assertTrue(all(i["source"] and i["basis"] in ("guideline", "consensus", "heuristic") for i in pc["items"]))
        self.assertEqual(pc["bmi_label"], "zdravé rozmezí")

    def test_loss_goals_use_slow_rate_and_keep_strength(self):
        pc = build_personal(self.user(goal="lose_fat"), TODAY)
        titles = [i["title"] for i in pc["items"]]
        self.assertIn("Hubni pomalu", titles)
        self.assertIn("Silový trénink drží svaly", titles)
        self.assertIn("0,4 až 0,8 kg týdně", " ".join(i["detail"] for i in pc["items"]))

    def test_weight_missing_is_reported_not_guessed(self):
        pc = build_personal(self.user(goal="lose_weight", weight_kg=None, height_cm=None), TODAY)
        self.assertEqual(pc["missing"], ["váhu", "výšku"])
        self.assertIn("% váhy týdně", " ".join(i["detail"] for i in pc["items"]))

    def test_underweight_blocks_weight_loss_advice(self):
        pc = build_personal(self.user(goal="lose_weight", weight_kg=55.0), TODAY)   # BMI 17
        self.assertEqual(pc["items"], [])
        self.assertIn("nedoporučujeme", pc["warnings"][0])
        self.assertEqual(coach_goal_tips(self.user(goal="lose_weight", weight_kg=55.0), TODAY, 100, 1, False), [])

    def test_under_18_gets_no_targets(self):
        pc = build_personal(self.user(goal="lose_fat", birth_year=2012), TODAY)
        self.assertEqual(pc["items"], [])
        self.assertIn("18 let", pc["warnings"][0])

    def test_older_adults_get_pension_style_protein_floor(self):
        pc = build_personal(self.user(goal="build_muscle", birth_year=1950), TODAY)
        self.assertIn("1,2 g na kg", " ".join(pc["notes"]))
        self.assertIn("ledvin", " ".join(pc["notes"]))

    def test_max_hr_and_vo2_band(self):
        self.assertEqual(max_hr_from_age(40), 180)       # Tanaka 208 − 0,7 × 40
        self.assertEqual(vo2_band(28, 35, "male"), "nižší než u většiny vrstevníků")
        self.assertEqual(vo2_band(42, 35, "male"), "běžná pro tvůj věk")
        self.assertEqual(vo2_band(52, 35, "male"), "nadprůměrná")
        self.assertIsNone(vo2_band(42, None, "male"))
        self.assertIsNone(vo2_band(42, 35, None))
        self.assertIsNone(vo2_band(42, 15, "male"))


class CoachGoalTest(unittest.TestCase):
    def setUp(self):
        self.db = mem_db()
        self.n = 0

    def run_on(self, days_ago, minutes=40, km=6):
        self.n += 1
        d = TODAY - timedelta(days=days_ago)
        self.db.execute(
            "INSERT INTO activities (id, start_time, type_key, duration_s, distance_m, max_hr, avg_hr) VALUES (?, ?, 'running', ?, ?, 175, 150)",
            (self.n, f"{d.isoformat()} 07:00:00", minutes * 60, km * 1000))

    def strength(self, days_ago):
        self.n += 1
        d = TODAY - timedelta(days=days_ago)
        self.db.execute(
            "INSERT INTO activities (id, start_time, type_key, duration_s) VALUES (?, ?, 'strength_training', 2700)",
            (self.n, f"{d.isoformat()} 07:00:00"))

    def history(self):
        for w in range(1, 10):                    # pravidelný běh a trocha síly
            self.run_on(w * 3)
        for w in (4, 12, 20, 30):
            self.strength(w)

    def ready(self):
        return {"score": 85, "parts": {}, "reasons": [], "rhr_baseline_30d": None}

    def test_without_goal_nothing_changes(self):
        self.history()
        rec = recommend(self.db, TODAY, None, None, self.ready())
        self.assertNotIn("Cíl:", " ".join(rec["reasons"]))

    def test_muscle_goal_prefers_strength_when_week_is_short_on_it(self):
        self.history()
        user = {"goal": "build_muscle", "birth_year": 1990}
        rec = recommend(self.db, TODAY, None, None, self.ready(), user)
        self.assertEqual(rec["kind"], "strength")
        self.assertIn("nabrat svaly", rec["choice"].lower())
        self.assertTrue(any("bílkovin" in t for t in rec["tips"]))

    def test_age_gives_heart_rate_zones_when_data_lacks_max(self):
        for w in range(1, 8):
            self.run_on(w * 3)
        self.db.execute("UPDATE activities SET max_hr = NULL, avg_hr = NULL")
        rec = recommend(self.db, TODAY, None, None, self.ready(), {"birth_year": 1986})   # věk 40, odhad 180
        if rec["kind"] in ("easy_run", "quality_run"):
            self.assertIn("z tvého věku", rec["detail"])


class SnapshotWithUserTest(unittest.TestCase):
    def test_snapshots_work_with_and_without_user(self):
        db = mem_db()
        for n in range(1, 20):
            db.execute("INSERT INTO daily_summary (date, steps, resting_hr) VALUES (?, 8000, 55)", ((TODAY - timedelta(days=n)).isoformat(),))
        plain = build_all(db, TODAY)
        save_user(db, {"goal": "build_muscle", "birth_year": 1990, "sex": "male"}, TODAY)
        personal = build_all(db, TODAY)
        for snap in (plain, personal):
            self.assertIn("kind", snap["today"]["recommendation"])
            self.assertEqual(snap["today"]["recommendation_unwell"]["kind"], "rest")
        self.assertIsNone(plain["profile"].get("personal"))
        self.assertEqual(personal["profile"]["personal"]["goal"], "build_muscle")


class ProfilePersonalTest(unittest.TestCase):
    def test_personal_is_none_when_nothing_set(self):
        db = mem_db()
        d = TODAY - timedelta(days=1)
        for n in range(1, 20):
            day = (TODAY - timedelta(days=n)).isoformat()
            db.execute("INSERT INTO daily_summary (date, steps, resting_hr) VALUES (?, 8000, 55)", (day,))
        out = build_profile(db, TODAY, None, None)
        self.assertIsNone(out.get("personal"))
        out = build_profile(db, TODAY, None, {"goal": "build_muscle", "birth_year": 1990})
        self.assertEqual(out["personal"]["goal"], "build_muscle")


if __name__ == "__main__":
    unittest.main()
