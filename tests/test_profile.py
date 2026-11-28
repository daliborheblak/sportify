"""Testy zdravotního profilu. Spuštění: python -m unittest discover -s tests -t . -v"""
import json
import sqlite3
import unittest
from datetime import date, datetime, timedelta, timezone

from app.db import SCHEMA
from app.profile import build_profile
from app.profile_data import load_sleep, Period

TODAY = date(2026, 10, 24)


def epoch_local(d: date, hour: int, minute: int = 0) -> int:
    """Garmin posílá místní čas jako epoch v milisekundách, čtený jako UTC."""
    return int(datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc).timestamp() * 1000)


class ProfileTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self._id = 0

    # --- pomocné funkce ---
    def day(self, n):
        return TODAY - timedelta(days=n)

    def add_daily(self, n, steps=8000, rhr=50, stress=30, bb=80, mod=20, vig=0):
        self.db.execute(
            """INSERT OR REPLACE INTO daily_summary (date, steps, resting_hr, avg_stress, body_battery_at_wake, raw_json)
               VALUES (?,?,?,?,?,?)""",
            (self.day(n).isoformat(), steps, rhr, stress, bb,
             json.dumps({"moderateIntensityMinutes": mod, "vigorousIntensityMinutes": vig})),
        )

    def add_sleep(self, n, hours=7.8, bed_hour=23, bed_minute=0):
        d = self.day(n)
        bed = datetime(d.year, d.month, d.day, bed_hour, bed_minute, tzinfo=timezone.utc) - timedelta(days=1)
        wake = bed + timedelta(hours=hours)
        sec = int(hours * 3600)
        self.db.execute(
            """INSERT OR REPLACE INTO sleep (date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, raw_json)
               VALUES (?,?,?,?,?,?,?)""",
            (d.isoformat(), sec, int(sec * 0.17), int(sec * 0.55), int(sec * 0.23), 600,
             json.dumps({"sleepStartTimestampLocal": int(bed.timestamp() * 1000), "sleepEndTimestampLocal": int(wake.timestamp() * 1000)})),
        )

    def add_act(self, n, type_key, minutes=45, km=0.0, zones=None):
        self._id += 1
        d = self.day(n)
        z = zones or [0, 0, 0, 0, 0]
        self.db.execute(
            """INSERT INTO activities (id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr,
                  hr_zone1_s, hr_zone2_s, hr_zone3_s, hr_zone4_s, hr_zone5_s) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (self._id, f"{d.isoformat()} 18:00:00", type_key, type_key, minutes * 60, km * 1000, 140, 180, *z),
        )

    def fill_days(self, days=90, **kw):
        for n in range(1, days + 1):
            self.add_daily(n, **kw)

    def fill_sleep(self, days=28, **kw):
        for n in range(1, days + 1):
            self.add_sleep(n, **kw)

    def profile(self, birth_year=None):
        return build_profile(self.db, TODAY, birth_year)

    def metric(self, p, key):
        for d in p["dimensions"]:
            for m in d["metrics"]:
                if m["key"] == key:
                    return m
        return None

    def dim(self, p, key):
        return next(d for d in p["dimensions"] if d["key"] == key)

    # --- scénáře ---
    def test_empty_database_makes_no_claims(self):
        p = self.profile()
        self.assertTrue(p["empty"])
        self.assertIsNone(p["archetype"])
        self.assertEqual(p["recommendations"], [])
        self.assertEqual(p["dimensions"], [])
        self.assertIn("synchronizaci", p["message"])

    def test_only_activities_and_nothing_else_still_builds_profile(self):
        for w in range(12):
            self.add_act(w * 7 + 2, "running", minutes=40, km=6)
        p = self.profile()
        self.assertNotIn("empty", p)
        self.assertEqual(p["archetype"]["tier"], 1)

    def test_sedentary_person(self):
        self.fill_days(steps=3000, mod=0, vig=0, rhr=62)
        self.fill_sleep()
        p = self.profile()
        self.assertEqual(p["archetype"]["tier"], 0)
        self.assertEqual(self.dim(p, "movement")["rating"], "low")
        areas = {r["title"] for r in p["recommendations"]}
        self.assertTrue(any("pohyb" in t.lower() for t in areas))
        # Bez jediné zaznamenané aktivity nejde poznat, jestli člověk netrénuje, nebo nefunguje synchronizace.
        self.assertEqual(self.metric(p, "strength")["status"], "nodata")
        self.assertFalse(any("silov" in t.lower() for t in areas))

    def test_recreational_person(self):
        self.fill_days(steps=9000, mod=25, vig=0)
        for w in range(12):
            self.add_act(w * 7 + 2, "running", minutes=40, km=6)
            self.add_act(w * 7 + 4, "strength_training", minutes=45)
        self.assertEqual(self.profile()["archetype"]["tier"], 1)

    def test_trained_athlete(self):
        self.fill_days(steps=11000, mod=40, vig=20)
        for w in range(12):
            for k, t in enumerate(["running", "running", "strength_training", "strength_training", "cycling"]):
                self.add_act(w * 7 + k + 1, t, minutes=60, km=8 if t == "running" else 0)
        p = self.profile()
        self.assertGreaterEqual(p["archetype"]["tier"], 2)
        self.assertEqual(self.metric(p, "strength")["status"], "good")

    def test_walking_and_yoga_do_not_count_as_training(self):
        self.fill_days()
        for w in range(12):
            for k in range(5):
                self.add_act(w * 7 + k + 1, "walking", minutes=60)
        self.assertEqual(self.profile()["archetype"]["facts"]["sessions_per_week"], 0)

    def test_hybrid_mix(self):
        self.fill_days()
        for w in range(12):
            self.add_act(w * 7 + 1, "running", minutes=40, km=6)
            self.add_act(w * 7 + 3, "strength_training", minutes=40)
        self.assertIn("hybrid", self.profile()["archetype"]["mix"])

    def test_short_sleep_is_flagged(self):
        self.fill_days()
        self.fill_sleep(hours=5.4)
        p = self.profile()
        self.assertEqual(self.metric(p, "sleep_hours")["status"], "low")
        self.assertTrue(any("spánek" in r["title"].lower() for r in p["recommendations"]))

    def test_enough_sleep_is_good(self):
        self.fill_days()
        self.fill_sleep(hours=7.9)
        p = self.profile()
        self.assertEqual(self.metric(p, "sleep_hours")["status"], "good")
        self.assertEqual(self.metric(p, "regularity")["status"], "good")

    def test_irregular_sleep_is_flagged(self):
        self.fill_days()
        for n in range(1, 29):
            self.add_sleep(n, hours=8, bed_hour=21 if n % 2 else 2)
        p = self.profile()
        self.assertEqual(self.metric(p, "regularity")["status"], "low")

    def test_sleep_midpoint_does_not_wrap_over_midnight(self):
        # usnutí 23:30 a 00:30 mají střed spánku blízko sebe, ne 24 hodin od sebe
        self.add_sleep(1, hours=8, bed_hour=23, bed_minute=30)
        self.add_sleep(2, hours=8, bed_hour=0, bed_minute=30)
        rows = load_sleep(self.db, Period.last(TODAY, 28))
        mids = [r.midpoint_min for r in rows]
        self.assertLess(abs(mids[0] - mids[1]), 120)

    def test_few_nights_are_not_rated(self):
        self.fill_days()
        self.fill_sleep(days=4)
        m = self.metric(self.profile(), "sleep_hours")
        self.assertEqual(m["status"], "nodata")
        self.assertEqual(m["status_label"], "Málo dat")

    def rhr_rise(self, last_week=56, usual=46):
        for n in range(1, 8):
            self.add_daily(n, rhr=last_week)
        for n in range(8, 91):
            self.add_daily(n, rhr=usual)

    def test_rising_resting_hr_with_other_signals_gets_top_priority(self):
        self.rhr_rise(56, 46)                  # +10 tepů proti obvyklému
        self.fill_sleep(hours=5.5)             # souběžný signál: krátký spánek
        p = self.profile()
        self.assertEqual(self.metric(p, "rhr_trend")["status"], "low")
        rec = next(r for r in p["recommendations"] if "regenerac" in r["title"].lower())
        self.assertEqual(rec["priority"], 1)
        self.assertIn("kratší spánek", rec["why"])

    def test_rising_resting_hr_alone_does_not_trigger_advice(self):
        self.rhr_rise(56, 46)
        self.fill_sleep(hours=8.0)
        p = self.profile()
        self.assertEqual(self.metric(p, "rhr_trend")["status"], "low")   # metrika se ukáže
        self.assertFalse(any("regenerac" in r["title"].lower() for r in p["recommendations"]))  # ale sama o sobě neradí

    def test_small_resting_hr_change_is_fine(self):
        self.rhr_rise(48, 46)
        self.assertEqual(self.metric(self.profile(), "rhr_trend")["status"], "good")

    def test_sleep_efficiency_uses_awake_time(self):
        self.fill_days()
        self.fill_sleep(hours=7.5)
        m = self.metric(self.profile(), "efficiency")
        self.assertEqual(m["status"], "good")
        self.assertGreaterEqual(m["value"], 85)

    def test_low_sleep_efficiency_is_flagged(self):
        self.fill_days()
        for n in range(1, 29):
            self.add_sleep(n, hours=6.0)
            self.db.execute("UPDATE sleep SET awake_seconds = ? WHERE date = ?", (3 * 3600, self.day(n).isoformat()))
        self.assertEqual(self.metric(self.profile(), "efficiency")["status"], "low")

    def test_social_jet_lag_detected(self):
        self.fill_days()
        for n in range(1, 29):
            weekend = self.day(n).weekday() in (5, 6)
            self.add_sleep(n, hours=8, bed_hour=2 if weekend else 23)   # o víkendu o tři hodiny později
        p = self.profile()
        m = self.metric(p, "sjl")
        self.assertIsNotNone(m)
        self.assertEqual(m["status"], "low")
        self.assertGreaterEqual(m["value"], 2.5)

    def test_consistent_weekends_have_no_social_jet_lag(self):
        self.fill_days()
        self.fill_sleep(hours=8)
        self.assertEqual(self.metric(self.profile(), "sjl")["status"], "good")

    def test_steps_threshold_follows_evidence(self):
        self.fill_days(steps=7100)
        self.assertEqual(self.metric(self.profile(), "steps")["status"], "good")
        self.fill_days(steps=4000)
        self.assertEqual(self.metric(self.profile(), "steps")["status"], "low")

    def test_older_adult_sleep_range_is_narrower(self):
        self.fill_days()
        self.fill_sleep(hours=8.6)
        self.assertEqual(self.metric(self.profile(), "sleep_hours")["status"], "good")           # bez věku platí 7 až 9 h
        self.assertEqual(self.metric(self.profile(birth_year=1950), "sleep_hours")["status"], "info")   # od 65 let 7 až 8 h
        self.fill_sleep(hours=7.8)
        self.assertEqual(self.metric(self.profile(birth_year=1950), "sleep_hours")["status"], "good")

    def test_long_sleep_is_never_flagged_as_a_problem(self):
        self.fill_days()
        self.fill_sleep(hours=9.8)
        m = self.metric(self.profile(), "sleep_hours")
        self.assertEqual(m["status"], "info")
        self.assertFalse(any("spánek" in r["title"].lower() for r in self.profile()["recommendations"]))

    def test_type_requires_enough_history(self):
        for n in range(1, 11):
            self.add_daily(n)
        for n in range(1, 11):
            self.add_sleep(n)
        a = self.profile()["archetype"]
        self.assertIsNone(a["tier"])
        self.assertIn("málo dat", a["label"].lower())

    def test_automatic_type_is_capped_below_competition_levels(self):
        self.fill_days(steps=15000, mod=60, vig=60)
        for w in range(12):
            for k in range(6):
                self.add_act(w * 7 + k + 1, "running" if k % 2 else "strength_training", minutes=90, km=12 if k % 2 else 0)
        a = self.profile()["archetype"]
        self.assertEqual(a["tier"], 2)
        self.assertIn("soutěž", a["framework_note"])

    def test_confidence_reflects_coverage(self):
        self.fill_days()
        self.fill_sleep(days=28)
        for w in range(12):
            self.add_act(w * 7 + 1, "running", minutes=40, km=6)
        self.assertEqual(self.profile()["coverage"]["confidence"], "vysoká")
        self.assertEqual(self.profile()["coverage"]["reasons"], [])
        few = ProfileTest("test_notes_mention_disclaimer_and_age_handling")
        few.setUp()
        for n in range(1, 16):
            few.add_daily(n)
        for n in range(1, 11):
            few.add_sleep(n)
        cov = few.profile()["coverage"]
        self.assertIn(cov["confidence"], ("střední", "nízká"))
        joined = " ".join(cov["reasons"])
        self.assertIn("nenosíš", joined)
        self.assertIn("na spaní", joined)

    def test_intensity_note_warns_about_garmin_counting(self):
        self.fill_days(mod=30, vig=5)
        note = self.metric(self.profile(), "intensity")["note"]
        self.assertIn("Garmin", note)
        self.assertIn("Silový trénink", note)

    def test_metrics_carry_basis_and_source_where_guideline(self):
        self.fill_days()
        self.fill_sleep()
        self.add_act(3, "strength_training", minutes=40)
        p = self.profile()
        for key in ("intensity", "strength", "sleep_hours"):
            m = self.metric(p, key)
            self.assertEqual(m["basis"], "guideline", key)
            self.assertTrue(m["source"], key)
        # NSF prahy účinnosti platí pro laboratoř nebo deník, hodinky jsou jen odhad
        self.assertEqual(self.metric(p, "efficiency")["basis"], "vendor")
        self.assertEqual(self.metric(p, "regularity")["basis"], "heuristic")
        self.assertEqual(self.metric(p, "stages")["status"], "info")

    # --- nálezy z nezávislé revize ---
    def test_no_activities_means_strength_and_consistency_are_not_graded(self):
        self.fill_days()
        self.fill_sleep()
        p = self.profile()
        self.assertEqual(self.metric(p, "strength")["status"], "nodata")
        self.assertEqual(self.metric(p, "consistency")["status"], "nodata")
        titles = " ".join(r["title"].lower() for r in p["recommendations"])
        self.assertNotIn("silov", titles)
        self.assertNotIn("pravidelnější trénink", titles)

    def test_new_user_is_not_underestimated(self):
        for n in range(1, 43):
            self.add_daily(n)
        for n in range(1, 43, 2):
            self.add_act(n, "running", minutes=60, km=8)
        p = self.profile()
        self.assertGreaterEqual(p["archetype"]["facts"]["sessions_per_week"], 3.2)
        self.assertEqual(self.metric(p, "consistency")["value"], 1.0)
        self.assertEqual(p["archetype"]["tier"], 2)

    def test_not_worn_days_are_excluded_from_averages(self):
        self.fill_days(steps=9000, stress=30)
        for n in (2, 3, 4):
            self.db.execute("UPDATE daily_summary SET steps = 31, resting_hr = NULL, avg_stress = -1 WHERE date = ?", (self.day(n).isoformat(),))
        p = self.profile()
        self.assertAlmostEqual(self.metric(p, "steps")["value"], 9000, delta=1)
        self.assertAlmostEqual(self.metric(p, "stress")["value"], 30, delta=0.1)
        self.assertLessEqual(p["coverage"]["days_with_data"], 25)

    def test_stress_sentinel_is_not_a_measurement(self):
        self.fill_days(stress=-1)
        self.assertNotIn("stress", {m["key"] for d in self.profile()["dimensions"] for m in d["metrics"]})

    def test_non_object_raw_json_does_not_crash(self):
        self.fill_days()
        self.fill_sleep()
        self.db.execute("UPDATE daily_summary SET raw_json = 'null' WHERE date = ?", (self.day(3).isoformat(),))
        self.db.execute("UPDATE sleep SET raw_json = '[1, 2]' WHERE date = ?", (self.day(3).isoformat(),))
        self.db.execute("UPDATE sleep SET raw_json = 'not json' WHERE date = ?", (self.day(4).isoformat(),))
        self.assertFalse(self.profile().get("empty", False))

    def test_heuristic_metrics_never_use_recommendation_wording(self):
        self.fill_days(steps=4000, stress=80, bb=20)
        self.fill_sleep()
        p = self.profile()
        for key in ("steps", "stress", "body_battery"):
            m = self.metric(p, key)
            self.assertEqual(m["status"], "low", key)
            self.assertNotIn("doporučen", m["status_label"].lower(), key)
            self.assertEqual(m["status_label"], "Mimo orientační rozmezí", key)
        self.assertNotIn("V pořádku", {m["status_label"] for d in p["dimensions"] for m in d["metrics"] if m["basis"] != "guideline"})

    def test_guideline_metrics_use_guideline_wording(self):
        self.fill_days(mod=0, vig=0)
        self.fill_sleep(hours=8)
        self.add_act(3, "strength_training")
        p = self.profile()
        self.assertEqual(self.metric(p, "intensity")["status_label"], "Pod doporučením")
        self.assertEqual(self.metric(p, "sleep_hours")["status_label"], "Splněno")

    def test_dimension_labels_do_not_say_healthy(self):
        self.fill_days()
        self.fill_sleep()
        for d in self.profile()["dimensions"]:
            self.assertNotIn("pořádku", d["rating_label"].lower())
            self.assertNotIn("plní", d["summary"].lower())

    def test_walking_alone_does_not_make_someone_recreationally_active(self):
        self.fill_days(mod=60, vig=0)
        for w in range(12):
            for k in range(4):
                self.add_act(w * 7 + k + 1, "walking", minutes=90)
        a = self.profile()["archetype"]
        self.assertEqual(a["tier"], 0)
        self.assertNotIn("Rekreačně", a["label"])

    def test_archetype_labels_do_not_claim_motivation(self):
        self.fill_days()
        for w in range(12):
            self.add_act(w * 7 + 2, "running", minutes=40, km=6)
            self.add_act(w * 7 + 4, "strength_training", minutes=45)
        a = self.profile()["archetype"]
        text = (a["label"] + " " + a["description"]).lower()
        for banned in ("pro zdraví a radost", "tier"):
            self.assertNotIn(banned, text)
        self.assertIn("orientační", a["framework_note"])

    def test_social_jet_lag_needs_enough_weekend_nights(self):
        self.fill_days()
        for n in range(1, 29):
            if self.day(n).weekday() not in (5, 6):
                self.add_sleep(n, hours=8)
        self.assertIsNone(self.metric(self.profile(), "sjl"))
        # čtyři víkendové noci nestačí
        added = 0
        for n in range(1, 29):
            if self.day(n).weekday() in (5, 6) and added < 4:
                self.add_sleep(n, hours=8, bed_hour=3)
                added += 1
        self.assertIsNone(self.metric(self.profile(), "sjl"))

    def test_recovery_signals_use_calendar_days_not_row_positions(self):
        self.rhr_rise(56, 46)
        # krátké noci jsou jen starší než týden, v posledních 11 dnech žádný záznam spánku
        for n in range(12, 29):
            self.add_sleep(n, hours=5.0)
        p = self.profile()
        self.assertEqual(self.metric(p, "rhr_trend")["status"], "low")
        self.assertFalse(any("regenerac" in r["title"].lower() for r in p["recommendations"]))

    def test_text_has_no_diet_caffeine_or_dose_prescriptions(self):
        self.fill_days(steps=3000, mod=0, rhr=60, stress=70, bb=30)
        self.fill_sleep(hours=5.2)
        p = self.profile()
        text = " ".join(f"{r['title']} {r['detail']} {r['why']}" for r in p["recommendations"]).lower()
        text += " " + " ".join(p["general_tips"]).lower()
        for banned in ("těžké jídlo", "kofein nech", "dostatek jídla", "mg ", "kcal", "30 až 60 minut dřív", "dvě opakování"):
            self.assertNotIn(banned, text, banned)

    def test_efficiency_strength_text_is_not_presented_as_fact(self):
        self.fill_days()
        self.fill_sleep(hours=8)
        text = " ".join(self.profile()["strengths"]).lower()
        self.assertNotIn("nepřerušovaně", text)

    def test_zone_split_reports_shares_and_never_grades_them(self):
        self.fill_days()
        self.add_act(3, "running", minutes=40, km=6, zones=[0, 300, 1500, 300, 0])
        m = self.metric(self.profile(), "intensity_split")
        self.assertEqual(m["status"], "info")
        self.assertAlmostEqual(m["value"]["mid"], 1500 / 2100, places=2)

    def test_consistency_never_exceeds_100_percent(self):
        self.fill_days()
        for n in range(1, 91):
            self.add_act(n, "running", minutes=30, km=4)
        self.assertLessEqual(self.metric(self.profile(), "consistency")["value"], 1.0)

    def test_every_metric_has_valid_status_and_czech_label(self):
        self.fill_days()
        self.fill_sleep()
        self.add_act(3, "running", minutes=40, km=6, zones=[100, 900, 800, 300, 100])
        for d in self.profile()["dimensions"]:
            for m in d["metrics"]:
                self.assertIn(m["status"], ("good", "ok", "low", "info", "nodata"))
                self.assertTrue(m["status_label"])
                self.assertNotIn("None", m["display"])

    def test_recommendations_are_sorted_by_priority(self):
        self.fill_days(steps=3000, mod=0, rhr=60)
        self.fill_sleep(hours=5.5)
        prios = [r["priority"] for r in self.profile()["recommendations"]]
        self.assertEqual(prios, sorted(prios))

    def test_strengths_listed_for_good_metrics(self):
        self.fill_days(steps=10000, mod=40, vig=10, stress=25, bb=90)
        self.fill_sleep(hours=8)
        self.assertTrue(len(self.profile()["strengths"]) >= 3)

    def test_notes_mention_disclaimer_and_age_handling(self):
        self.fill_days()
        self.fill_sleep()
        notes = " ".join(self.profile()["notes"])
        self.assertIn("lékařsk", notes)
        self.assertIn("dospělých", notes)
        self.assertIn("34 let", " ".join(self.profile(birth_year=1992)["notes"]))


if __name__ == "__main__":
    unittest.main()
