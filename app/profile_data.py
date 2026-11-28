"""Extrakce metrik pro zdravotní profil z databáze. Čistá data, žádné hodnocení a žádné prahy.

Intenzivní minuty a časy spánku nejsou ve vlastních sloupcích, čtou se ze surového JSON,
který sync ukládá vedle zpracovaných sloupců.
"""
from __future__ import annotations

import json
import statistics
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

RUN_TYPES = {"running", "trail_running", "treadmill_running", "track_running", "virtual_run"}
STRENGTH_TYPE = "strength_training"
# Aktivity, které se nepočítají jako trénink (lehký pohyb)
LIGHT_TYPES = {"walking", "yoga"}
# Pod tímto počtem kroků a bez klidového tepu se den bere jako nenošené hodinky
WORN_MIN_STEPS = 1000


def _json(raw: str | None) -> dict:
    """Surový JSON jako slovník. Cokoli jiného než objekt (null, seznam, poškozený text) je prázdný slovník."""
    try:
        data = json.loads(raw) if raw else {}
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _mean(values) -> float | None:
    v = [x for x in values if x is not None]
    return statistics.fmean(v) if v else None


@dataclass
class Period:
    """Okno posledních `days` dní končící včerejškem (dnešek bývá nedokončený)."""

    days: int
    start: date
    end: date  # včetně

    @classmethod
    def last(cls, today: date, days: int) -> "Period":
        return cls(days=days, start=today - timedelta(days=days), end=today - timedelta(days=1))

    @property
    def weeks(self) -> float:
        return self.days / 7


@dataclass
class DailyRow:
    date: date
    steps: int | None
    resting_hr: int | None
    avg_stress: int | None
    bb_wake: int | None
    bb_high: int | None
    moderate_min: int | None
    vigorous_min: int | None

    @property
    def worn(self) -> bool:
        """Den, kdy hodinky nejspíš někdo nosil. Den bez klidového tepu a s minimem kroků je nenošený a nepatří do průměrů."""
        return self.resting_hr is not None or (self.steps or 0) >= WORN_MIN_STEPS

    @property
    def intensity_equiv(self) -> int | None:
        """Minuty ve střední intenzitě, vysoká intenzita se počítá dvojnásobně (konvence WHO i Garminu)."""
        if self.moderate_min is None and self.vigorous_min is None:
            return None
        return (self.moderate_min or 0) + 2 * (self.vigorous_min or 0)


@dataclass
class SleepRow:
    date: date
    seconds: int
    deep: int | None
    light: int | None
    rem: int | None
    awake: int | None
    midpoint_min: float | None  # minuty od poledne předchozího dne, aby noc nepřetékala přes půlnoc
    bed_min: float | None
    wake_min: float | None

    @property
    def hours(self) -> float:
        return self.seconds / 3600


@dataclass
class ActivityRow:
    day: date
    type_key: str
    duration_s: float
    distance_m: float
    avg_hr: int | None
    max_hr: int | None
    aerobic_te: float | None
    zones_s: list[float] = field(default_factory=lambda: [0.0] * 5)

    @property
    def is_run(self) -> bool:
        return self.type_key in RUN_TYPES

    @property
    def is_strength(self) -> bool:
        return self.type_key == STRENGTH_TYPE

    @property
    def is_training(self) -> bool:
        return self.type_key not in LIGHT_TYPES


def load_daily(db, period: Period) -> list[DailyRow]:
    rows = db.execute(
        """SELECT date, steps, resting_hr, avg_stress, body_battery_at_wake, body_battery_high, raw_json
           FROM daily_summary WHERE date >= ? AND date <= ? ORDER BY date""",
        (period.start.isoformat(), period.end.isoformat()),
    ).fetchall()
    out = []
    for r in rows:
        raw = _json(r["raw_json"])
        # Garmin značí chybějící stres hodnotou -1, to není skutečné měření
        stress = r["avg_stress"] if r["avg_stress"] is not None and r["avg_stress"] >= 0 else None
        out.append(
            DailyRow(
                date=date.fromisoformat(r["date"]), steps=r["steps"], resting_hr=r["resting_hr"],
                avg_stress=stress, bb_wake=r["body_battery_at_wake"], bb_high=r["body_battery_high"],
                moderate_min=raw.get("moderateIntensityMinutes"), vigorous_min=raw.get("vigorousIntensityMinutes"),
            )
        )
    return out


def _clock_minutes(epoch_ms: int | None) -> tuple[datetime | None, float | None]:
    """Garmin posílá místní čas jako epoch v milisekundách. Čte se jako UTC, výsledkem je nástěnný čas."""
    if not epoch_ms:
        return None, None
    dt = datetime.fromtimestamp(epoch_ms / 1000, tz=timezone.utc).replace(tzinfo=None)
    return dt, (dt.hour * 60 + dt.minute - 720) % 1440


def load_sleep(db, period: Period) -> list[SleepRow]:
    rows = db.execute(
        """SELECT date, sleep_seconds, deep_seconds, light_seconds, rem_seconds, awake_seconds, raw_json
           FROM sleep WHERE date >= ? AND date <= ? AND sleep_seconds > 0 ORDER BY date""",
        (period.start.isoformat(), period.end.isoformat()),
    ).fetchall()
    out = []
    for r in rows:
        raw = _json(r["raw_json"])
        start, bed = _clock_minutes(raw.get("sleepStartTimestampLocal"))
        end, wake = _clock_minutes(raw.get("sleepEndTimestampLocal"))
        mid = None
        if start and end and end > start:
            _, mid = _clock_minutes(int((start + (end - start) / 2).replace(tzinfo=timezone.utc).timestamp() * 1000))
        out.append(
            SleepRow(
                date=date.fromisoformat(r["date"]), seconds=r["sleep_seconds"], deep=r["deep_seconds"],
                light=r["light_seconds"], rem=r["rem_seconds"], awake=r["awake_seconds"],
                midpoint_min=mid, bed_min=bed, wake_min=wake,
            )
        )
    return out


def load_activities(db, period: Period) -> list[ActivityRow]:
    rows = db.execute(
        """SELECT start_time, type_key, duration_s, distance_m, avg_hr, max_hr, aerobic_te,
                  hr_zone1_s, hr_zone2_s, hr_zone3_s, hr_zone4_s, hr_zone5_s
           FROM activities WHERE start_time >= ? AND start_time < ? ORDER BY start_time""",
        (period.start.isoformat(), (period.end + timedelta(days=1)).isoformat()),
    ).fetchall()
    return [
        ActivityRow(
            day=date.fromisoformat(r["start_time"][:10]), type_key=r["type_key"] or "unknown",
            duration_s=r["duration_s"] or 0, distance_m=r["distance_m"] or 0, avg_hr=r["avg_hr"],
            max_hr=r["max_hr"], aerobic_te=r["aerobic_te"],
            zones_s=[r[f"hr_zone{i}_s"] or 0 for i in range(1, 6)],
        )
        for r in rows
    ]


def circular_std_minutes(values: list[float]) -> float | None:
    """Směrodatná odchylka v minutách. Hodnoty jsou už od poledne, takže stačí obyčejná."""
    v = [x for x in values if x is not None]
    return statistics.pstdev(v) if len(v) >= 5 else None
