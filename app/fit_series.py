"""Časový průběh aktivity (tep, tempo) z FIT souboru, který Garmin Personal API nabízí ke stažení.

Série se stáhne při prvním otevření detailu aktivity a uloží do databáze, takže se dál nestahuje.
Pro graf se zredukuje na pár desítek bodů průměrováním po úsecích.
"""
from __future__ import annotations

import io
import json
import zipfile
from datetime import datetime

import fitdecode

MAX_POINTS = 120
MIN_MOVING_SPEED = 0.8  # m/s, pod tím se tempo nepočítá (stání)


def _bucket(values: list[tuple[float, float]], n: int) -> list[tuple[float, float]]:
    """Průměr po n stejně dlouhých úsecích času. Vstup je seřazený seznam (čas v sekundách, hodnota)."""
    if len(values) <= n:
        return values
    t0, t1 = values[0][0], values[-1][0]
    width = (t1 - t0) / n or 1
    buckets: dict[int, list[tuple[float, float]]] = {}
    for t, v in values:
        buckets.setdefault(min(n - 1, int((t - t0) / width)), []).append((t, v))
    out = []
    for i in sorted(buckets):
        pts = buckets[i]
        out.append((sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)))
    return out


def parse_fit_zip(content: bytes) -> dict:
    """Vrátí {"duration_s", "hr": [[t, bpm]], "pace": [[t, min/km]]} nebo prázdné řady, když ve FIT nic není."""
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".fit")]
        if not names:
            return {"duration_s": 0, "hr": [], "pace": []}
        data = z.read(names[0])

    start: datetime | None = None
    hr: list[tuple[float, float]] = []
    speed: list[tuple[float, float]] = []
    with fitdecode.FitReader(io.BytesIO(data)) as fit:
        for frame in fit:
            if not isinstance(frame, fitdecode.FitDataMessage) or frame.name != "record":
                continue
            ts = frame.get_value("timestamp", fallback=None)
            if not isinstance(ts, datetime):
                continue
            start = start or ts
            t = (ts - start).total_seconds()
            h = frame.get_value("heart_rate", fallback=None)
            if isinstance(h, (int, float)) and 30 <= h <= 230:
                hr.append((t, float(h)))
            sp = frame.get_value("enhanced_speed", fallback=None)
            if sp is None:
                sp = frame.get_value("speed", fallback=None)
            if isinstance(sp, (int, float)) and sp >= MIN_MOVING_SPEED:
                speed.append((t, float(sp)))

    # tempo v minutách na kilometr z průměrné rychlosti úseku, ne z okamžitých hodnot
    pace = [(t, 1000 / v / 60) for t, v in _bucket(speed, MAX_POINTS)]
    pace = [(t, p) for t, p in pace if 2 <= p <= 20]  # nesmyslné hodnoty z chyb GPS se vyhodí
    duration = max([t for t, _ in hr] + [t for t, _ in speed] + [0])
    return {
        "duration_s": duration,
        "hr": [[round(t), round(v)] for t, v in _bucket(hr, MAX_POINTS)],
        "pace": [[round(t), round(v, 2)] for t, v in pace],
    }


def to_json(series: dict) -> str:
    return json.dumps(series, ensure_ascii=False)
