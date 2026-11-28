"""Testy pravidlového trenéra. Spuštění: python -m unittest discover -s tests -v"""
import sqlite3
import unittest
from datetime import date, timedelta

from app.coach import recommend
from app.db import SCHEMA

TODAY = date(2026, 10, 24)


class CoachTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self._id = 0

    # --- pomocné funkce ---
    def act(self, days_ago, type_key, km=0.0, minutes=45, te=None, hr=140, max_hr=185):
        self._id += 1
        d = TODAY - timedelta(days=days_ago)
        self.db.execute(
            """INSERT INTO activities (id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, aerobic_te)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (self._id, f"{d.isoformat()} 18:00:00", type_key, type_key, minutes * 60, km * 1000, hr, max_hr, te),
        )

    def history(self, weeks=12):
        """Obvyklý rytmus: týdně jeden běh 5 km a jedna síla 45 minut, vždy daleko od posledních dnů."""
        for w in range(1, weeks + 1):
            self.act(7 * w + 2, "running", km=5.0, minutes=33)
            self.act(7 * w + 4, "strength_training", minutes=45)

    def add_rhr_days(self, values):
        """Klidový tep za posledních dní, values[0] je dnešek."""
        for i, v in enumerate(values):
            self.db.execute("INSERT OR REPLACE INTO daily_summary (date, resting_hr, steps) VALUES (?,?,?)",
                            ((TODAY - timedelta(days=i)).isoformat(), v, 8000))

    def ask(self, score=85, rhr=47, base=48.0, sleep_h=7.5, daily_age=0):
        readiness = {"score": score, "parts": {"sleep": 90, "body_battery": 90, "resting_hr": 85}, "rhr_baseline_30d": base}
        daily = {"date": (TODAY - timedelta(days=daily_age)).isoformat(), "resting_hr": rhr}
        sleep = {"sleep_seconds": int(sleep_h * 3600)}
        for i in range(3):
            self.db.execute("INSERT OR REPLACE INTO sleep (date, sleep_seconds) VALUES (?,?)",
                            ((TODAY - timedelta(days=i)).isoformat(), int(sleep_h * 3600)))
        return recommend(self.db, TODAY, daily, sleep, readiness)

    # --- scénáře ---
    def test_without_score_returns_none(self):
        self.assertIsNone(recommend(self.db, TODAY, None, None, {"score": None}))

    def test_already_trained_today(self):
        self.history()
        self.act(0, "running", km=6, minutes=40)
        r = self.ask()
        self.assertEqual(r["kind"], "done")
        self.assertIn("Dnes:", r["reasons"][0])

    def test_low_readiness_means_rest(self):
        self.history()
        self.assertEqual(self.ask(score=40)["kind"], "rest")

    def test_elevated_resting_hr_means_rest(self):
        self.history()
        r = self.ask(rhr=58, base=48.0)
        self.assertEqual(r["kind"], "rest")
        self.assertIn("klidový tep", r["detail"])

    def test_very_short_sleep_means_rest(self):
        self.history()
        self.assertEqual(self.ask(sleep_h=4.5)["kind"], "rest")

    def test_three_days_in_a_row_means_rest(self):
        self.history()
        for d in (1, 2, 3):
            self.act(d, "strength_training", minutes=40)
        self.assertEqual(self.ask()["kind"], "rest")

    def test_after_a_run_prefers_strength(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        self.assertEqual(self.ask(score=90)["kind"], "strength")

    def test_after_strength_prefers_run(self):
        self.history()
        self.act(1, "strength_training", minutes=45)
        self.assertIn(self.ask(score=90)["kind"], ("easy_run", "quality_run"))

    def test_quality_run_only_when_fresh_and_in_rhythm(self):
        for d in (4, 11, 18, 25):
            self.act(d, "running", km=5, minutes=33)
        self.act(1, "strength_training", minutes=45)
        self.history()
        r = self.ask(score=88)
        self.assertEqual(r["kind"], "quality_run")

    def test_hard_run_yesterday_gives_lighter_day(self):
        self.history()
        self.act(1, "running", km=8, minutes=50, te=4.2)
        r = self.ask(score=85)
        self.assertEqual(r["kind"], "strength")
        self.assertTrue(r["title"].startswith("Lehčí"))

    def test_big_jump_in_running_volume_blocks_running(self):
        self.history()
        self.act(3, "running", km=20, minutes=120)
        r = self.ask(score=90)
        self.assertNotIn(r["kind"], ("easy_run", "quality_run", "run"))
        self.assertTrue(any("víc než v předchozích týdnech" in x or "výrazně víc než obvykle" in x for x in r["reasons"]))

    def test_comeback_after_a_month_without_running(self):
        for w in range(6, 14):
            self.act(7 * w, "running", km=5, minutes=33)
        self.act(1, "strength_training", minutes=45)
        self.history(weeks=0)
        r = self.ask(score=90)
        self.assertEqual(r["kind"], "run")
        self.assertIn("Návrat", r["title"])

    def test_reasons_are_concrete(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        r = self.ask()
        text = " ".join(r["reasons"])
        self.assertIn("Včera:", text)
        self.assertIn("Posledních 7 dní", text)
        self.assertIn("Klidový tep", text)

    # --- nálezy z nezávislé revize ---
    def test_new_user_does_not_get_a_false_volume_jump_warning(self):
        for n in (8, 5, 2):
            self.act(n, "running", km=3, minutes=20)
        r = self.ask(score=88)
        text = " ".join(r["reasons"] + [r["detail"]])
        self.assertNotIn("%", text.split("Objem běhu")[1] if "Objem běhu" in text else "")
        self.assertNotIn("hodně navíc", text)
        self.assertNotIn("výrazně víc", text)

    def test_strength_only_user_is_not_told_to_return_to_running(self):
        for w in range(12):
            self.act(w * 7 + 2, "strength_training", minutes=45)
            self.act(w * 7 + 5, "strength_training", minutes=45)
        self.act(1, "strength_training", minutes=45)
        r = self.ask(score=90)
        self.assertEqual(r["kind"], "rest")
        self.assertNotIn("běh", r["title"].lower())

    def test_strength_only_user_gets_strength_on_a_normal_day(self):
        for w in range(12):
            self.act(w * 7 + 3, "strength_training", minutes=45)
            self.act(w * 7 + 6, "strength_training", minutes=45)
        self.assertEqual(self.ask(score=90)["kind"], "strength")

    def test_occasional_runner_gets_a_light_day_after_running(self):
        for w in range(12):
            self.act(w * 7 + 2, "running", km=5, minutes=33)
        self.act(1, "running", km=5, minutes=33)
        r = self.ask(score=90)
        self.assertEqual(r["kind"], "rest")

    def test_stale_data_gets_neutral_advice(self):
        self.history()
        r = self.ask(daily_age=5)
        self.assertEqual(r["kind"], "stale")
        self.assertIn("nejsou aktuální", r["title"].lower())
        self.assertIn((TODAY - timedelta(days=5)).isoformat(), r["detail"])

    def test_no_training_history_gets_gentle_start(self):
        r = self.ask(score=90)
        self.assertEqual(r["kind"], "start")

    def test_quality_run_detail_does_not_contradict_itself(self):
        for d in (4, 11, 18, 25):
            self.act(d, "running", km=5, minutes=33)
        self.act(1, "strength_training", minutes=45)
        self.history()
        r = self.ask(score=88)
        self.assertEqual(r["kind"], "quality_run")
        self.assertNotIn("Tep drž", r["detail"])
        self.assertIn("zóně 4", r["detail"])
        self.assertIn("zóně 2", r["detail"])

    def test_streak_grammar(self):
        self.history()
        for d in (1, 2, 3):
            self.act(d, "strength_training", minutes=40)
        self.assertIn("3 dny tréninku v řadě", self.ask()["detail"])
        for d in (4, 5):
            self.act(d, "strength_training", minutes=40)
        self.assertIn("5 dní tréninku v řadě", self.ask()["detail"])

    def test_three_days_of_elevated_resting_hr_is_a_soft_signal_with_a_tip(self):
        self.history()
        self.add_rhr_days([54, 54, 54])           # +6 nad základ 48, tři dny v řadě
        r = self.ask(score=86, rhr=54, base=48.0)
        self.assertNotEqual(r["kind"], "rest")    # sám o sobě jen měkký signál
        self.assertTrue(any("tři dny" in t for t in r["tips"]))
        # nemoc smí zaznít jen jako jedna z možných příčin, nikdy jako tvrzení
        self.assertFalse(any("nemoc" in t.lower() and "může mít různé příčiny" not in t.lower() for t in r["tips"]))

    def test_elevated_resting_hr_plus_short_sleep_means_rest(self):
        self.history()
        self.add_rhr_days([54, 54, 54])
        r = self.ask(score=80, rhr=54, base=48.0, sleep_h=6.0)
        self.assertEqual(r["kind"], "rest")

    def test_small_resting_hr_difference_gives_no_illness_hint(self):
        self.history()
        self.add_rhr_days([50, 50, 50])           # jen +2
        r = self.ask(score=86, rhr=50, base=48.0)
        self.assertFalse(any("klidový tep" in t.lower() for t in r["tips"]))

    def test_hard_effort_two_days_ago_makes_strength_lighter(self):
        self.history()
        self.act(2, "running", km=10, minutes=60, te=4.5)
        r = self.ask(score=78)
        self.assertEqual(r["kind"], "strength")
        self.assertTrue(r["title"].startswith("Lehčí"))
        self.assertNotIn("odpočat", r["detail"])

    def test_strength_detail_only_says_rested_when_it_is_true(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        self.assertIn("odpočat", self.ask(score=92)["detail"])

    def test_texts_have_no_diet_or_dose_prescriptions(self):
        self.history()
        self.act(0, "running", km=6, minutes=40)
        blob = " ".join(self.ask(sleep_h=6.0)["tips"]).lower()
        done = self.ask()
        blob += " " + done["detail"].lower()
        for banned in ("jídla", "kofein", "dvě opakování", "cíl je 8 h"):
            self.assertNotIn(banned, blob, banned)

    def test_every_recommendation_explains_the_choice(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        r = self.ask(score=90)
        self.assertEqual(r["kind"], "strength")
        self.assertIn("Včera jsi běžel", r["choice"])
        self.assertIn("běh", r["choice"].lower())

    def test_strength_explanation_says_why_not_running(self):
        self.history()
        for d in (4, 11, 18):
            self.act(d, "running", km=5, minutes=33)
        self.act(2, "running", km=5, minutes=33)
        r = self.ask(score=90)
        self.assertTrue(r["choice"])

    def test_training_recommendations_carry_a_plan_with_numbers(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        strength = self.ask(score=90)
        self.assertEqual(strength["kind"], "strength")
        self.assertGreater(strength["plan"]["minutes"], 0)
        fresh = CoachTest("test_training_recommendations_carry_a_plan_with_numbers")
        fresh.setUp()
        fresh.history()
        fresh.act(1, "strength_training", minutes=45)
        run = fresh.ask(score=70)
        self.assertIn(run["kind"], ("easy_run", "quality_run"))
        self.assertTrue(run["plan"])

    def test_intensity_matches_the_kind_of_day(self):
        self.history()
        self.assertEqual(self.ask(score=40)["plan"]["intensity"]["level"], 1)          # volno je velmi lehké
        self.act(1, "running", km=5, minutes=33)
        fresh_strength = self.ask(score=92)
        self.assertEqual(fresh_strength["plan"]["intensity"]["level"], 4)              # odpočatý, plný trénink
        light_strength = self.ask(score=60)
        self.assertEqual(light_strength["plan"]["intensity"]["level"], 2)              # slabší stav, lehčí trénink
        self.assertEqual(light_strength["plan"]["intensity"]["label"], "lehká")

    def test_quality_run_is_high_and_easy_run_is_low_intensity(self):
        for d in (4, 11, 18, 25):
            self.act(d, "running", km=5, minutes=33)
        self.act(1, "strength_training", minutes=45)
        self.history()
        self.assertEqual(self.ask(score=88)["plan"]["intensity"]["level"], 4)
        self.assertEqual(self.ask(score=70)["plan"]["intensity"]["level"], 2)

    def test_every_plan_chip_has_a_one_sentence_reason(self):
        self.history()
        self.act(1, "running", km=5, minutes=33)
        s = self.ask(score=92)
        for key in ("minutes", "intensity"):
            self.assertTrue(s["plan"]["why"][key], key)
            self.assertLess(len(s["plan"]["why"][key]), 120, "má to být jedna krátká věta")
        self.assertIn("odpočatý", s["plan"]["why"]["intensity"])
        light = self.ask(score=60)
        self.assertIn("není ideální", light["plan"]["why"]["intensity"])
        self.assertIn("kratší", light["plan"]["why"]["minutes"])
        rest = self.ask(score=40)
        self.assertTrue(rest["plan"]["why"]["intensity"])

    def test_choice_present_for_rest_done_and_start(self):
        self.history()
        self.assertTrue(self.ask(score=40)["choice"])
        self.act(0, "running", km=5, minutes=30)
        self.assertTrue(self.ask()["choice"])
        fresh = CoachTest("test_choice_present_for_rest_done_and_start")
        fresh.setUp()
        self.assertTrue(fresh.ask(score=90)["choice"])

    def test_short_sleep_adds_tip(self):
        self.history()
        r = self.ask(sleep_h=6.0)
        self.assertTrue(any("spát" in t for t in r["tips"]))


if __name__ == "__main__":
    unittest.main()
