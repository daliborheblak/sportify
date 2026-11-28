"""Stav aplikace kolem dat: zdraví synchronizace, zpětná vazba, cíle, týdenní přehled a export."""
from __future__ import annotations

import csv
import io
from datetime import date, datetime, timedelta, timezone

from .coach import NOT_TRAINING, RUN_TYPES, STRENGTH_TYPE

STALE_AFTER_HOURS = 6   # sync běží každou hodinu, šest hodin ticha už je znamení, že aplikace nejede
GOAL_LIMITS = {"sessions": (1, 14), "run_km": (1, 300), "strength": (1, 14)}
EXPORTS = {
    "daily": ("daily_summary", "date, steps, resting_hr, avg_stress, body_battery_high, body_battery_low, body_battery_at_wake, calories", "date"),
    "sleep": ("sleep", "date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, sleep_score", "date"),
    "activities": ("activities", "id, start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, calories, elevation_gain_m, training_load, vo2max, total_sets, total_reps", "start_time"),
}


# --- zdraví synchronizace ---------------------------------------------------
def _parse_utc(text: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(text) if text else None
    except ValueError:
        return None


def sync_health(db, now: datetime | None = None) -> dict:
    """{level: ok|never|stale|warn|error, text}. Text je určený rovnou uživateli."""
    now = now or datetime.now(timezone.utc)
    last = db.execute("SELECT finished_at, ok, message FROM sync_log WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    if last is None:
        return {"level": "never", "text": "Zatím se nic nestáhlo. Klikni na Synchronizovat."}
    message = last["message"] or ""
    if not last["ok"]:
        if message.startswith("Částečně"):
            return {"level": "warn", "text": "Část dat se z Garminu nestáhla. Zbytek je v pořádku.", "detail": message}
        key_problem = any(w in message for w in ("API klíč", "GARMIN_PERSONAL_API_KEY", "Přístup odepřen"))
        text = ("Garmin klíč nejspíš vypršel nebo je neplatný. Vygeneruj nový v Garmin Connect a vlož ho do GitHub Secrets (GARMIN_PERSONAL_API_KEY)."
                if key_problem else "Poslední synchronizace s Garminem selhala. Data nemusí být aktuální.")
        return {"level": "error", "text": text, "detail": message}
    ok_at = _parse_utc(last["finished_at"])
    if ok_at is not None:
        if ok_at.tzinfo is None:
            ok_at = ok_at.replace(tzinfo=timezone.utc)
        hours = (now - ok_at).total_seconds() / 3600
        if hours > STALE_AFTER_HOURS:
            ago = f"{int(hours // 24)} dny" if hours >= 48 else f"{int(hours)} h"
            return {"level": "stale", "text": f"Data se naposledy stahovala před {ago}. Plánovaná synchronizace na GitHubu asi neběží, klikni na Synchronizovat."}
    return {"level": "ok", "text": ""}


# --- zpětná vazba a nemoc ---------------------------------------------------
def set_feedback(db, day: date, rec_kind: str | None, helpful: bool) -> None:
    db.execute(
        "INSERT OR REPLACE INTO feedback (day, rec_kind, helpful, created_at) VALUES (?, ?, ?, ?)",
        (day.isoformat(), rec_kind, 1 if helpful else 0, datetime.now(timezone.utc).isoformat()),
    )
    db.commit()


def feedback_info(db, day: date) -> dict:
    today_row = db.execute("SELECT helpful FROM feedback WHERE day = ?", (day.isoformat(),)).fetchone()
    s = db.execute("SELECT COUNT(*) AS n, COALESCE(SUM(helpful), 0) AS ok FROM feedback WHERE day >= ?", ((day - timedelta(days=90)).isoformat(),)).fetchone()
    return {"today": None if today_row is None else bool(today_row["helpful"]), "total": s["n"], "helpful": s["ok"]}


def set_unwell(db, day: date, on: bool) -> None:
    if on:
        db.execute("INSERT OR IGNORE INTO unwell (day) VALUES (?)", (day.isoformat(),))
    else:
        db.execute("DELETE FROM unwell WHERE day = ?", (day.isoformat(),))
    db.commit()


def is_unwell(db, day: date) -> bool:
    return db.execute("SELECT 1 FROM unwell WHERE day = ?", (day.isoformat(),)).fetchone() is not None


# --- cíle a týdenní přehled -------------------------------------------------
def set_goal(db, key: str, target: float | None) -> None:
    if key not in GOAL_LIMITS:
        raise ValueError("Neznámý cíl")
    if target is None:
        db.execute("DELETE FROM goals WHERE key = ?", (key,))
    else:
        lo, hi = GOAL_LIMITS[key]
        if not lo <= target <= hi:
            raise ValueError(f"Cíl musí být mezi {lo} a {hi}")
        db.execute("INSERT OR REPLACE INTO goals (key, target) VALUES (?, ?)", (key, target))
    db.commit()


def _week_stats(db, start: date, end: date) -> dict:
    """Statistiky za dny od start do end včetně."""
    a, b = start.isoformat(), (end + timedelta(days=1)).isoformat()
    acts = [dict(r) for r in db.execute(
        "SELECT start_time, type_key, duration_s, distance_m FROM activities WHERE start_time >= ? AND start_time < ?", (a, b))]
    train = [x for x in acts if (x["type_key"] or "") not in NOT_TRAINING]
    daily = db.execute(
        "SELECT AVG(steps) AS steps, COUNT(steps) AS n FROM daily_summary WHERE date >= ? AND date <= ? AND steps IS NOT NULL", (a, end.isoformat())).fetchone()
    sleep = db.execute(
        "SELECT AVG(sleep_seconds) AS s, COUNT(sleep_seconds) AS n FROM sleep WHERE date >= ? AND date <= ? AND sleep_seconds IS NOT NULL", (a, end.isoformat())).fetchone()
    return {
        "sessions": len(train),
        "active_days": len({x["start_time"][:10] for x in train}),
        "active_seconds": round(sum(x["duration_s"] or 0 for x in train)),
        "run_km": round(sum((x["distance_m"] or 0) for x in train if x["type_key"] in RUN_TYPES) / 1000, 1),
        "strength": sum(1 for x in train if x["type_key"] == STRENGTH_TYPE),
        "avg_steps": round(daily["steps"]) if daily["n"] else None,
        "avg_sleep_h": round(sleep["s"] / 3600, 1) if sleep["n"] else None,
    }


def week_overview(db, today: date) -> dict:
    monday = today - timedelta(days=today.weekday())
    this = _week_stats(db, monday, today)
    prev = _week_stats(db, monday - timedelta(days=7), monday - timedelta(days=1))
    goals = {r["key"]: r["target"] for r in db.execute("SELECT key, target FROM goals")}
    progress = [{"key": k, "target": t, "value": this[k]} for k, t in goals.items() if k in this]
    return {"week_start": monday.isoformat(), "days_elapsed": today.weekday() + 1, "this": this, "previous": prev, "goals": progress}


# --- export -----------------------------------------------------------------
def export_csv(db, kind: str) -> str:
    table, cols, order = EXPORTS[kind]   # kind se kontroluje v API, SQL tedy nikdy nevidí vstup uživatele
    cur = db.execute(f"SELECT {cols} FROM {table} ORDER BY {order}")
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow([d[0] for d in cur.description])
    w.writerows(tuple(r) for r in cur)
    return buf.getvalue()
