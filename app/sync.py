"""Stahování dat z Garmin Connect Personal API do SQLite.

Použití:
    python -m app.sync --check      # ověří klíč a ukáže, dokdy platí token
    python -m app.sync              # posledních SYNC_DAYS dní
    python -m app.sync --days 365   # prvotní import historie
"""
import argparse
import json
import logging
import threading
import time
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone

from .config import settings
from .db import get_conn, init_db
from .fit_series import parse_fit_zip, to_json
from .garmin_api import AuthError, PersonalApiClient, login

log = logging.getLogger("sportify.sync")

ACTIVITY_PAGE = 40  # komunitní testy hlásí chyby serveru při stránkách nad ~45
SLEEP_CHUNK_DAYS = 31  # limit Garminu na jeden dotaz
HRV_CHUNK_DAYS = 90
PAUSE_S = 0.3  # šetrné tempo, rate limity Garmin nedokumentuje

_sync_lock = threading.Lock()


def _dump(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)


def _get(d, *path):
    for key in path:
        if not isinstance(d, dict):
            return None
        d = d.get(key)
    return d


def _chunks(start: date, end: date, size: int) -> Iterator[tuple[date, date]]:
    """Souvislá okna po `size` dnech včetně obou konců."""
    cur = start
    while cur <= end:
        stop = min(cur + timedelta(days=size - 1), end)
        yield cur, stop
        cur = stop + timedelta(days=1)


def _scaled(value, divisor: float):
    return value / divisor if value is not None else None


# --- aktivity ----------------------------------------------------------------
def sync_activities(client: PersonalApiClient, start: date, end: date) -> int:
    count, offset = 0, 0
    while True:
        time.sleep(PAUSE_S)
        page = client.get(
            "/activitylist-service/activities/search/activities",
            {"start": offset, "limit": ACTIVITY_PAGE, "startDate": start.isoformat(), "endDate": end.isoformat()},
        )
        if not isinstance(page, list) or not page:
            break
        with get_conn() as conn:
            for a in page:
                _store_activity(conn, a)
        count += len(page)
        if len(page) < ACTIVITY_PAGE:
            break
        offset += ACTIVITY_PAGE
    return count


def _store_activity(conn, a: dict) -> None:
    conn.execute(
        """INSERT OR REPLACE INTO activities
           (id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, calories,
            avg_speed_mps, elevation_gain_m, aerobic_te, anaerobic_te, training_effect_label,
            training_load, vo2max, total_sets, active_sets, total_reps,
            hr_zone1_s, hr_zone2_s, hr_zone3_s, hr_zone4_s, hr_zone5_s, raw_json)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            a["activityId"],
            a.get("startTimeLocal"),
            _get(a, "activityType", "typeKey"),
            a.get("activityName"),
            a.get("duration"),
            a.get("distance"),
            a.get("averageHR"),
            a.get("maxHR"),
            a.get("calories"),
            a.get("averageSpeed"),
            a.get("elevationGain"),
            a.get("aerobicTrainingEffect"),
            a.get("anaerobicTrainingEffect"),
            a.get("trainingEffectLabel"),
            a.get("activityTrainingLoad"),
            a.get("vO2MaxValue"),
            a.get("totalSets"),
            a.get("activeSets"),
            a.get("totalReps"),
            a.get("hrTimeInZone_1"),
            a.get("hrTimeInZone_2"),
            a.get("hrTimeInZone_3"),
            a.get("hrTimeInZone_4"),
            a.get("hrTimeInZone_5"),
            _dump(a),
        ),
    )
    conn.execute("DELETE FROM exercise_summaries WHERE activity_id = ?", (a["activityId"],))
    for i, s in enumerate(a.get("summarizedExerciseSets") or []):
        conn.execute(
            """INSERT INTO exercise_summaries
               (activity_id, idx, category, sub_category, sets, reps, volume_kg, max_weight_kg, duration_s, raw_json)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (
                a["activityId"],
                i,
                s.get("category"),
                s.get("subCategory"),
                s.get("sets"),
                s.get("reps"),
                _scaled(s.get("volume"), 1000),  # Garmin: gramy
                _scaled(s.get("maxWeight"), 1000),  # Garmin: gramy
                _scaled(s.get("duration"), 1000),  # Garmin: milisekundy
                _dump(s),
            ),
        )


# --- spánek a HRV ------------------------------------------------------------
def sync_sleep(client: PersonalApiClient, start: date, end: date) -> int:
    count = 0
    for cs, ce in _chunks(start, end, SLEEP_CHUNK_DAYS):
        time.sleep(PAUSE_S)
        data = client.get(
            "/sleep-service/sleep/dailySleepSummariesByDate",
            {"startDate": cs.isoformat(), "endDate": ce.isoformat()},
        )
        if not isinstance(data, list):
            continue
        with get_conn() as conn:
            for dto in data:
                if not dto.get("calendarDate") or not dto.get("sleepTimeSeconds"):
                    continue
                conn.execute(
                    """INSERT OR REPLACE INTO sleep
                       (date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, sleep_score, raw_json)
                       VALUES (?,?,?,?,?,?,?,?)""",
                    (
                        dto["calendarDate"],
                        dto.get("sleepTimeSeconds"),
                        dto.get("deepSleepSeconds"),
                        dto.get("lightSleepSeconds"),
                        dto.get("remSleepSeconds"),
                        dto.get("awakeSleepSeconds"),
                        _get(dto, "sleepScores", "overall", "value"),
                        _dump(dto),
                    ),
                )
                count += 1
    return count


def sync_hrv(client: PersonalApiClient, start: date, end: date) -> int:
    count = 0
    for cs, ce in _chunks(start, end, HRV_CHUNK_DAYS):
        time.sleep(PAUSE_S)
        data = client.get(f"/hrv-service/hrv/daily/{cs.isoformat()}/{ce.isoformat()}")
        with get_conn() as conn:
            for s in _get(data, "hrvSummaries") or []:
                if not s.get("calendarDate"):
                    continue
                conn.execute(
                    "INSERT OR REPLACE INTO hrv (date, last_night_avg, weekly_avg, status, raw_json) VALUES (?,?,?,?,?)",
                    (s["calendarDate"], s.get("lastNightAvg"), s.get("weeklyAvg"), s.get("status"), _dump(s)),
                )
                count += 1
    return count


# --- denní souhrn ------------------------------------------------------------
def sync_daily(client: PersonalApiClient, start: date, end: date) -> int:
    """Jeden dotaz na den. Rozsahový endpoint v2 má podle komunity chyby u delších období."""
    count = 0
    day = start
    while day <= end:
        time.sleep(PAUSE_S)
        s = client.get("/usersummary-service/usersummary/daily", {"calendarDate": day.isoformat()})
        # Začátek dne vrací objekt s prázdnými poli. Takový den neukládáme, aby nepřepsal
        # existující data a nezkresloval grafy a skóre.
        has_data = isinstance(s, dict) and any(
            s.get(k) is not None for k in ("totalSteps", "restingHeartRate", "bodyBatteryHighestValue", "averageStressLevel")
        )
        if has_data:
            with get_conn() as conn:
                conn.execute(
                    """INSERT OR REPLACE INTO daily_summary
                       (date, steps, resting_hr, avg_stress, body_battery_high, body_battery_low,
                        body_battery_at_wake, calories, raw_json)
                       VALUES (?,?,?,?,?,?,?,?,?)""",
                    (
                        day.isoformat(),
                        s.get("totalSteps"),
                        s.get("restingHeartRate"),
                        s.get("averageStressLevel"),
                        s.get("bodyBatteryHighestValue"),
                        s.get("bodyBatteryLowestValue"),
                        s.get("bodyBatteryAtWakeTime"),
                        s.get("totalKilocalories"),
                        _dump(s),
                    ),
                )
            count += 1
        day += timedelta(days=1)
    return count


# --- průběh aktivit (FIT) ------------------------------------------------------
SERIES_PER_RUN = 15  # kolik chybějících průběhů se stáhne za jednu synchronizaci
EMPTY_SERIES = {"duration_s": 0, "hr": [], "pace": []}


def sync_series(client: PersonalApiClient, limit: int = SERIES_PER_RUN) -> int:
    """Stáhne průběh tepu a tempa u aktivit, které ho ještě nemají (nejnovější první)."""
    with get_conn() as conn:
        ids = [r["id"] for r in conn.execute(
            """SELECT a.id FROM activities a LEFT JOIN activity_series s ON s.activity_id = a.id
               WHERE s.activity_id IS NULL ORDER BY a.start_time DESC LIMIT ?""", (limit,))]
    count = 0
    for activity_id in ids:
        time.sleep(PAUSE_S)
        resp = client.http.get(
            f"/download-service/files/activity/{activity_id}",
            headers={"Authorization": f"Bearer {client._ensure_token()}", "Accept": "application/x-zip-compressed"},
        )
        if resp.status_code in (204, 404):
            series = EMPTY_SERIES       # aktivita bez souboru (třeba zadaná ručně), už se nezkouší
        elif resp.status_code == 200:
            try:
                series = parse_fit_zip(resp.content)
            except Exception:  # noqa: BLE001
                log.warning("FIT aktivity %s se nepodařilo přečíst", activity_id)
                series = EMPTY_SERIES
        elif resp.status_code in (401, 403):
            raise AuthError(f"Přístup odepřen (HTTP {resp.status_code}) při stahování průběhu aktivity")
        else:
            log.warning("Průběh aktivity %s: HTTP %s, zkusí se příště", activity_id, resp.status_code)
            continue
        with get_conn() as conn:
            conn.execute("INSERT OR REPLACE INTO activity_series (activity_id, series_json) VALUES (?, ?)",
                         (activity_id, to_json(series)))
        count += 1
    return count


# --- orchestrace -------------------------------------------------------------
def run_sync(days: int | None = None) -> str:
    """Stáhne posledních `days` dní. Souběžné spuštění se přeskočí."""
    if not _sync_lock.acquire(blocking=False):
        return "Synchronizace už běží."
    days = days or settings.sync_days
    ok, message, log_id = 0, "", None
    try:
        init_db()
        with get_conn() as conn:
            log_id = conn.execute(
                "INSERT INTO sync_log (started_at) VALUES (?)", (datetime.now(timezone.utc).isoformat(),)
            ).lastrowid

        client = login()
        end = date.today()
        start = end - timedelta(days=days)
        stages = [
            ("aktivit", sync_activities),
            ("nocí", sync_sleep),
            ("HRV", sync_hrv),
            ("dnů", sync_daily),
            ("průběhů", lambda c, _s, _e: sync_series(c)),
        ]
        parts, errors = [], []
        for label, fn in stages:
            try:
                parts.append(f"{fn(client, start, end)} {label}")
            except AuthError:
                raise
            except Exception as exc:  # noqa: BLE001
                log.exception("Krok %s selhal", label)
                errors.append(f"{label}: {exc}")
        ok = 0 if errors else 1
        message = ("OK: " if ok else "Částečně: ") + ", ".join(parts)
        if errors:
            message += " | chyby: " + "; ".join(errors)
    except Exception as exc:  # noqa: BLE001
        log.exception("Sync selhal")
        message = f"Chyba: {exc}"
    finally:
        try:
            if log_id is not None:
                with get_conn() as conn:
                    conn.execute(
                        "UPDATE sync_log SET finished_at=?, ok=?, message=? WHERE id=?",
                        (datetime.now(timezone.utc).isoformat(), ok, message, log_id),
                    )
        finally:
            _sync_lock.release()
    return message


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Synchronizace dat z Garmin Connect Personal API")
    parser.add_argument("--days", type=int, default=None, help="Kolik posledních dní stáhnout")
    parser.add_argument("--check", action="store_true", help="Jen ověřit klíč a výměnu za token")
    args = parser.parse_args()
    if args.check:
        try:
            client = login()
            expires = datetime.fromtimestamp(client.token_expires_at).strftime("%Y-%m-%d %H:%M")
        except Exception as exc:  # noqa: BLE001
            raise SystemExit(f"Kontrola klíče selhala: {exc}") from None
        print(f"Klíč je v pořádku, token platí do {expires}.")
        return
    print(run_sync(args.days))


if __name__ == "__main__":
    main()
