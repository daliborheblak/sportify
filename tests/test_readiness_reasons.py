import unittest

from app.metrics import readiness, readiness_reasons


class ReadinessReasonsTest(unittest.TestCase):
    def test_great_morning_is_explained_in_plain_words(self):
        daily = {"body_battery_at_wake": 97, "resting_hr": 48}
        sleep = {"sleep_seconds": int(7.8 * 3600)}
        r = readiness_reasons(daily, sleep, None, 47.9)
        texts = " ".join(x["text"] for x in r)
        self.assertIn("Dobře ses vyspal (7 h 48 min)", texts)
        self.assertIn("Body Battery máš 97", texts)
        self.assertIn("obvyklém rozmezí", texts)
        self.assertTrue(all(x["tone"] == "good" for x in r))

    def test_bad_signals_get_bad_tone(self):
        r = readiness_reasons({"body_battery_at_wake": 30, "resting_hr": 58}, {"sleep_seconds": 5 * 3600}, None, 48.0)
        tones = {x["key"]: x["tone"] for x in r}
        self.assertEqual(tones, {"sleep": "bad", "body_battery": "bad", "resting_hr": "bad"})
        self.assertIn("o 10 výš", " ".join(x["text"] for x in r))

    def test_rule_boundaries(self):
        pick = lambda h: readiness_reasons(None, {"sleep_seconds": int(h * 3600)}, None, None)[0]["tone"]  # noqa: E731
        self.assertEqual(pick(7.5), "good")
        self.assertEqual(pick(7.0), "ok")
        self.assertEqual(pick(6.4), "bad")

    def test_missing_data_means_missing_sentences_not_guesses(self):
        self.assertEqual(readiness_reasons(None, None, None, None), [])
        r = readiness_reasons({"resting_hr": 50}, None, None, None)   # bez základu tepu se o tepu nic neříká
        self.assertEqual(r, [])

    def test_fallback_to_daily_high_battery(self):
        r = readiness_reasons({"body_battery_high": 90}, None, None, None)
        self.assertEqual(r[0]["key"], "body_battery")

    def test_hrv_sentence(self):
        up = readiness_reasons(None, None, {"last_night_avg": 60, "weekly_avg": 55}, None)[0]
        down = readiness_reasons(None, None, {"last_night_avg": 45, "weekly_avg": 55}, None)[0]
        self.assertEqual((up["tone"], down["tone"]), ("good", "bad"))

    def test_every_part_explains_what_it_shows_and_whether_it_is_high(self):
        r = readiness({"body_battery_at_wake": 97, "resting_hr": 54}, {"sleep_seconds": int(7.8 * 3600)}, None, 48.0)
        info = {x["key"]: x for x in r["parts_info"]}
        self.assertEqual(set(info), {"sleep", "body_battery", "resting_hr"})
        self.assertEqual(info["body_battery"]["title"], "Body Battery")
        self.assertIn("Výborná", info["body_battery"]["verdict"])
        self.assertIn("97 ze 100", info["body_battery"]["verdict"])
        self.assertIn("Body Battery máš 97", info["body_battery"]["reason"])
        self.assertTrue(info["sleep"]["what"])
        self.assertIn("Slabší", info["resting_hr"]["verdict"] + readiness({"resting_hr": 70, "body_battery_at_wake": 10}, None, None, 48.0)["parts_info"][0]["verdict"])

    def test_part_verdict_boundaries(self):
        pick = lambda v: [x for x in readiness({"body_battery_at_wake": v}, None, None, None)["parts_info"]][0]["verdict"]  # noqa: E731
        self.assertIn("Výborná", pick(90))
        self.assertIn("Dobrá", pick(75))
        self.assertIn("Průměrná", pick(55))
        self.assertIn("Slabší", pick(30))

    def test_readiness_carries_headline_and_reasons(self):
        r = readiness({"body_battery_at_wake": 97, "resting_hr": 48}, {"sleep_seconds": 28000}, None, 48.0)
        self.assertEqual(r["headline"], "Proč jsi připravený")
        self.assertTrue(r["reasons"])
        low = readiness({"body_battery_at_wake": 20, "resting_hr": 60}, {"sleep_seconds": 15000}, None, 48.0)
        self.assertEqual(low["headline"], "Proč je připravenost nízká")


if __name__ == "__main__":
    unittest.main()
