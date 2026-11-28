"""Jednoduché odvozené metriky. První verze, ladí se na reálných datech."""

SLEEP_TARGET_S = 8 * 3600  # 8 hodin spánku = 100 bodů
RHR_POINTS_PER_BPM = 8  # každý tep nad osobním průměrem ubere 8 bodů
RHR_NEUTRAL_SCORE = 85  # klidový tep přesně na průměru
MIN_RHR_SAMPLES = 7  # méně dní nestačí na rozumný průměr


def _clamp(value: float) -> float:
    return max(0.0, min(100.0, value))


def sleep_component(sleep: dict | None) -> float | None:
    """Hotové skóre spánku, pokud ho Garmin poslal, jinak z délky spánku."""
    if not sleep:
        return None
    if sleep.get("sleep_score") is not None:
        return _clamp(float(sleep["sleep_score"]))
    seconds = sleep.get("sleep_seconds")
    if seconds:
        return _clamp(seconds / SLEEP_TARGET_S * 100)
    return None


def resting_hr_component(resting_hr: int | None, baseline: float | None) -> float | None:
    """Klidový tep proti vlastnímu průměru: na průměru 85, nižší je lepší, vyšší hůř."""
    if resting_hr is None or baseline is None:
        return None
    return _clamp(RHR_NEUTRAL_SCORE - (resting_hr - baseline) * RHR_POINTS_PER_BPM)


# --- Vysvětlení skóre lidskou řečí. Pravidla jsou zapsaná zde, nic se negeneruje. ---
# Každé pravidlo: (spodní hranice hodnoty, tón, věta). Bere se první, jehož hranice hodnota splňuje.
# Tón: good = přispívá k připravenosti, ok = neutrální, bad = ubírá.
SLEEP_RULES = [  # hodiny spánku
    (7.5, "good", "Dobře ses vyspal ({v})."),
    (6.5, "ok", "Spal jsi {v}, o trochu míň, než by bylo ideální."),
    (0.0, "bad", "Spal jsi jen {v}, to je málo."),
]
BATTERY_RULES = [  # Body Battery ráno
    (85, "good", "Body Battery máš {v}, ráno ses dobil skoro naplno."),
    (65, "good", "Body Battery máš {v}, energie je dobrá."),
    (45, "ok", "Body Battery máš jen {v}, energie je střední."),
    (0, "bad", "Body Battery máš {v}, tělo se přes noc moc nedobilo."),
]
RHR_RULES = [  # klidový tep minus tvůj průměr, hodnoty od nejlepší po nejhorší (horní hranice)
    (-1.5, "good", "Klidový tep {v} je pod tvým obvyklým ({b}), tělo je odpočaté."),
    (2.5, "good", "Klidový tep {v} je v tvém obvyklém rozmezí."),
    (5.0, "ok", "Klidový tep {v} je o {d} výš než obvykle."),
    (999.0, "bad", "Klidový tep {v} je o {d} výš než obvykle, tělo může být unavené."),
]


def _cz(x: float, d: int = 0) -> str:
    return f"{x:.{d}f}".replace(".", ",")


def _dur(seconds: float) -> str:
    m = round(seconds / 60)
    return f"{m // 60} h {m % 60:02d} min" if m >= 60 else f"{m} min"


def readiness_reasons(daily: dict | None, sleep: dict | None, hrv: dict | None, rhr_baseline: float | None) -> list[dict]:
    """Krátké věty, proč je skóre takové, jaké je. Pořadí: spánek, energie, klidový tep, HRV."""
    out: list[dict] = []
    if sleep and sleep.get("sleep_seconds"):
        hours = sleep["sleep_seconds"] / 3600
        for low, tone, text in SLEEP_RULES:
            if hours >= low:
                out.append({"tone": tone, "key": "sleep", "text": text.format(v=_dur(sleep["sleep_seconds"]))})
                break
    if daily:
        battery = daily.get("body_battery_at_wake")
        if battery is None:
            battery = daily.get("body_battery_high")
        if battery is not None:
            for low, tone, text in BATTERY_RULES:
                if battery >= low:
                    out.append({"tone": tone, "key": "body_battery", "text": text.format(v=round(battery))})
                    break
        rhr = daily.get("resting_hr")
        if rhr is not None and rhr_baseline is not None:
            delta = rhr - rhr_baseline
            for upper, tone, text in RHR_RULES:
                if delta < upper:
                    out.append({"tone": tone, "key": "resting_hr", "text": text.format(v=rhr, b=_cz(rhr_baseline, 1), d=f"{abs(delta):.0f}".replace(".0", ""))})
                    break
    if hrv and hrv.get("last_night_avg") and hrv.get("weekly_avg"):
        up = hrv["last_night_avg"] >= hrv["weekly_avg"]
        out.append({"tone": "good" if up else "bad", "key": "hrv",
                    "text": "HRV je dnes nad tvým týdenním průměrem." if up else "HRV je dnes pod tvým týdenním průměrem."})
    return out


# Co která složka skóre ukazuje a jak číst její hodnotu (0 až 100).
PART_INFO = {
    "sleep": ("Spánek", "Jak moc ses vyspal. Plný počet bodů znamená aspoň osm hodin spánku."),
    "body_battery": ("Body Battery", "Kolik energie sis přes noc dobil podle hodinek. 100 je plná baterie."),
    "resting_hr": ("Klidový tep", "Jak odpočaté je tělo podle klidového tepu. Nižší nebo obvyklý tep znamená odpočatost, vyšší tep únavu."),
    "hrv": ("HRV", "Jak dobře se tělo zotavilo podle kolísání tepu. Vyšší hodnota než obvykle je dobrá."),
}
VERDICT_RULES = [  # (spodní hranice, věta)
    (85, "Výborná hodnota, víc už moc nejde."),
    (70, "Dobrá hodnota."),
    (50, "Průměrná hodnota, je kam růst."),
    (0, "Slabší hodnota, tělo se nedobilo."),
]


def readiness_parts_info(parts: dict, reasons: list[dict]) -> list[dict]:
    """Ke každé složce skóre: co ukazuje, jestli je hodnota vysoká, a věta o tom, proč je taková."""
    by_key = {r["key"]: r["text"] for r in reasons}
    out = []
    for key, value in parts.items():
        title, what = PART_INFO.get(key, (key, ""))
        verdict = next(text for low, text in VERDICT_RULES if value >= low)
        out.append({"key": key, "title": title, "what": what, "value": value,
                    "verdict": f"{value} ze 100: {verdict}", "reason": by_key.get(key, "")})
    return out


def readiness_headline(score: int) -> str:
    if score >= 75:
        return "Proč jsi připravený"
    if score >= 50:
        return "Proč je připravenost střední"
    return "Proč je připravenost nízká"


def readiness(
    daily: dict | None,
    sleep: dict | None,
    hrv: dict | None,
    rhr_baseline: float | None = None,
) -> dict:
    """Skóre připravenosti 0-100 jako průměr dostupných složek.

    Složky: HRV (když ho Garmin dává), spánek (skóre nebo délka), Body Battery při
    probuzení a klidový tep proti 30dennímu průměru.
    """
    parts: dict[str, float] = {}

    if hrv and hrv.get("last_night_avg") and hrv.get("weekly_avg"):
        ratio = hrv["last_night_avg"] / hrv["weekly_avg"]
        # 100 % týdenního průměru = 75 bodů, každé procento navíc či méně = 2,5 bodu
        parts["hrv"] = _clamp(75 + (ratio - 1) * 250)

    sleep_part = sleep_component(sleep)
    if sleep_part is not None:
        parts["sleep"] = sleep_part

    if daily:
        # Body Battery při probuzení je lepší ukazatel ranní připravenosti než denní maximum.
        battery = daily.get("body_battery_at_wake")
        if battery is None:
            battery = daily.get("body_battery_high")
        if battery is not None:
            parts["body_battery"] = float(battery)

        rhr_part = resting_hr_component(daily.get("resting_hr"), rhr_baseline)
        if rhr_part is not None:
            parts["resting_hr"] = rhr_part

    if not parts:
        return {"score": None, "parts": {}, "advice": "Zatím nemám dost dat. Spusť synchronizaci."}

    score = round(sum(parts.values()) / len(parts))
    if score >= 75:
        advice = "Jsi připravený. Vhodný je náročnější trénink: těžší série nebo kvalitní běh."
    elif score >= 50:
        advice = "Střední připravenost. Udělej běžný trénink nebo lehčí běh v klidné zóně."
    else:
        advice = "Nízká připravenost. Zvol odpočinek, mobilitu nebo velmi lehkou aktivitu."

    reasons = readiness_reasons(daily, sleep, hrv, rhr_baseline)
    return {
        "score": score,
        "headline": readiness_headline(score),
        "reasons": reasons,
        "parts": {k: round(v) for k, v in parts.items()},
        "parts_info": readiness_parts_info({k: round(v) for k, v in parts.items()}, reasons),
        "rhr_baseline_30d": round(rhr_baseline, 1) if rhr_baseline is not None else None,
        "advice": advice,
    }
