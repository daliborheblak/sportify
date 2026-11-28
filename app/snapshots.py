"""Hotové výpočty pro webové rozhraní. Počítají se při každé synchronizaci a ukládají do tabulky snapshots.

Logika je stejná jako v původním FastAPI serveru. Co si aplikace mění sama (nemoc, zpětná vazba, cíle),
se tu počítá jen jako základ a webové rozhraní to doplní z vlastních tabulek.
"""
from __future__ import annotations

from datetime import date, timedelta

from .coach import recommend, unwell_recommendation
from .config import settings
from .metrics import MIN_RHR_SAMPLES, readiness
from .profile import build_profile
from .state import week_overview
from .user_profile import load_user

RUNNING_TYPES = ("running", "trail_running", "treadmill_running", "track_running", "virtual_run")
# Týdenní souhrny se počítají pro všechna období, která rozhraní nabízí (2 roky = 105 týdnů).
WEEK_RANGES = (2, 5, 12, 13, 26, 53, 105)


def _since(today: date, days: int) -> str:
    return (today - timedelta(days=days)).isoformat()


def _rows(cur) -> list[dict]:
    return [dict(r) for r in cur.fetchall()]


def today_snapshot(db, today: date) -> dict:
    # Spánek a HRV se berou jen z dneška a včerejška, starší data by skóre zkreslila.
    fresh = _since(today, 1)
    # Nejnovější den, který už má nějaká data (nový den bývá po půlnoci chvíli prázdný).
    daily_row = db.execute(
        """SELECT * FROM daily_summary
           WHERE steps IS NOT NULL OR resting_hr IS NOT NULL OR body_battery_high IS NOT NULL
           ORDER BY date DESC LIMIT 1"""
    ).fetchone()
    sleep_row = db.execute("SELECT * FROM sleep WHERE date >= ? ORDER BY date DESC LIMIT 1", (fresh,)).fetchone()
    hrv_row = db.execute("SELECT * FROM hrv WHERE date >= ? ORDER BY date DESC LIMIT 1", (fresh,)).fetchone()
    daily_d, sleep_d, hrv_d = (dict(r) if r else None for r in (daily_row, sleep_row, hrv_row))
    for d in (daily_d, sleep_d, hrv_d):
        if d:
            d.pop("raw_json", None)

    rhr_baseline = None
    if daily_d:
        # 30denní průměr klidového tepu před posledním dnem, aby se do něj nepočítal sám sebe.
        day = date.fromisoformat(daily_d["date"])
        row = db.execute(
            """SELECT AVG(resting_hr) AS avg_rhr, COUNT(resting_hr) AS n FROM daily_summary
               WHERE date < ? AND date >= ? AND resting_hr IS NOT NULL""",
            (daily_d["date"], (day - timedelta(days=30)).isoformat()),
        ).fetchone()
        if row["n"] >= MIN_RHR_SAMPLES:
            rhr_baseline = row["avg_rhr"]

    ready = readiness(daily_d, sleep_d, hrv_d, rhr_baseline)
    user = load_user(db, settings.profile_birth_year)
    return {
        "day": today.isoformat(),
        "daily": daily_d,
        "sleep": sleep_d,
        "hrv": hrv_d,
        "readiness": ready,
        "recommendation": recommend(db, today, daily_d, sleep_d, ready, user),
        # Rozhraní ji ukáže místo běžného doporučení, když uživatel klikne „Necítím se dobře“.
        "recommendation_unwell": unwell_recommendation(),
    }


def running_weekly(db, today: date, weeks: int) -> list[dict]:
    placeholders = ",".join("?" * len(RUNNING_TYPES))
    rows = _rows(db.execute(
        f"""SELECT strftime('%Y-W%W', start_time) AS week,
                   COUNT(*) AS runs,
                   ROUND(SUM(distance_m) / 1000.0, 2) AS km,
                   ROUND(SUM(duration_s) / 60.0, 1) AS minutes,
                   ROUND(AVG(avg_hr), 0) AS avg_hr
            FROM activities
            WHERE type_key IN ({placeholders}) AND start_time >= ?
            GROUP BY week ORDER BY week""",
        (*RUNNING_TYPES, _since(today, weeks * 7)),
    ))
    for r in rows:
        r["pace_min_per_km"] = round(r["minutes"] / r["km"], 2) if r["km"] else None
    return rows


def strength_volume(db, today: date, weeks: int) -> list[dict]:
    """Týdenní objem podle cviku: série, opakování, objem (váha × opakování) a maximální váha."""
    return _rows(db.execute(
        """SELECT strftime('%Y-W%W', a.start_time) AS week,
                  COALESCE(e.category, 'UNKNOWN') AS exercise,
                  SUM(COALESCE(e.sets, 0)) AS sets,
                  SUM(COALESCE(e.reps, 0)) AS reps,
                  MAX(date(a.start_time)) AS day,
                  ROUND(SUM(COALESCE(e.volume_kg, 0)), 1) AS volume_kg,
                  MAX(e.max_weight_kg) AS max_weight_kg
           FROM exercise_summaries e
           JOIN activities a ON a.id = e.activity_id
           WHERE a.start_time >= ?
           GROUP BY week, exercise ORDER BY week, reps DESC""",
        (_since(today, weeks * 7),),
    ))


def build_all(db, today: date) -> dict[str, object]:
    """Všechny snapshoty jako {klíč: data}."""
    user = load_user(db, settings.profile_birth_year)
    out: dict[str, object] = {
        "today": today_snapshot(db, today),
        "week": week_overview(db, today),
        "profile": build_profile(db, today, settings.profile_birth_year, user),
    }
    for w in WEEK_RANGES:
        out[f"running_weekly_{w}"] = running_weekly(db, today, w)
        out[f"strength_volume_{w}"] = strength_volume(db, today, w)
    return out
