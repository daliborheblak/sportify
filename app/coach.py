"""Pravidlový trenér: z dat v databázi sestaví doporučení na dnešek a vysvětlí ho.

Vychází z toho, co uživatel skutečně dělal (včerejšek, týdenní rytmus, nárůst objemu běhu),
z regenerace (spánek, klidový tep proti vlastnímu průměru) a ze skóre připravenosti.
Není to lékařská rada. Pravidla jsou záměrně jednoduchá a čitelná, aby šla ladit.
"""
from __future__ import annotations

import statistics
from datetime import date, timedelta

from .guidance import coach_goal_tips, max_hr_from_age
from .user_profile import GOALS, age_of

RUN_TYPES = {"running", "trail_running", "treadmill_running", "track_running", "virtual_run"}
STRENGTH_TYPE = "strength_training"
NOT_TRAINING = {"walking", "yoga"}  # lehké aktivity se nepočítají jako zátěž

TYPE_CZ = {
    "running": "Běh", "trail_running": "Trail", "treadmill_running": "Běh na pásu",
    "track_running": "Dráha", "strength_training": "Síla", "cycling": "Kolo",
    "walking": "Chůze", "hiking": "Turistika", "resort_skiing": "Lyžování",
    "resort_snowboarding": "Snowboard", "cross_country_skiing_ws": "Běžky",
    "rowing_v2": "Veslování", "fitness_equipment": "Fitness", "yoga": "Jóga",
}

RAMP_MIN_HISTORY_DAYS = 28  # nárůst objemu hodnotíme až s aspoň čtyřmi týdny historie
RAMP_MIN_CHRONIC_KM = 3.0   # a jen když předchozí objem není zanedbatelný
RHR_SOFT = 5                # klidový tep nad vlastním průměrem: měkký signál od 5 tepů
RHR_STRONG = 10             # a silnější od 10 (trenérská heuristika bez klinické hranice)
RAMP_LIMIT = 1.3          # nárůst týdenních kilometrů nad 130 % třítýdenního průměru: jen orientační varování, ne predikce zranění
QUALITY_MIN_RUNS_28D = 3  # kvalitní běh jen když je za sebou aspoň základ běhání
MAX_CONSECUTIVE = 3       # po třech dnech v řadě je den volna


# --- pomocné funkce ---------------------------------------------------------
def _cz(x: float, d: int = 1) -> str:
    return f"{x:.{d}f}".replace(".", ",")


def _label(a: dict) -> str:
    return TYPE_CZ.get(a.get("type_key") or "", (a.get("type_key") or "Aktivita").replace("_", " "))


def _day(a: dict) -> date:
    return date.fromisoformat(a["start_time"][:10])


def _is_run(a: dict) -> bool:
    return (a.get("type_key") or "") in RUN_TYPES


def _is_strength(a: dict) -> bool:
    return a.get("type_key") == STRENGTH_TYPE


def _km(a: dict) -> float:
    return (a.get("distance_m") or 0) / 1000


def _half(x: float) -> float:
    return round(x * 2) / 2


def _describe(a: dict) -> str:
    parts = [_label(a)]
    if _km(a) >= 0.5:
        parts.append(f"{_cz(_km(a))} km")
    if a.get("duration_s"):
        parts.append(f"{round(a['duration_s'] / 60)} min")
    return ", ".join(parts)


def _is_hard(a: dict) -> bool:
    """Náročná aktivita: vysoký tréninkový efekt, hodně času ve vysokých zónách, nebo velmi dlouhá."""
    if max(a.get("aerobic_te") or 0, a.get("anaerobic_te") or 0) >= 3.5:
        return True
    zones = [a.get(f"hr_zone{i}_s") or 0 for i in range(1, 6)]
    total = sum(zones)
    if total > 0 and (zones[3] + zones[4]) / total >= 0.3:
        return True
    return (a.get("duration_s") or 0) >= 80 * 60


def _typical_max_hr(acts: list[dict]) -> int:
    """Maximální tep očištěný od špiček optického senzoru: 90. percentil z maxim jednotlivých aktivit."""
    peaks = sorted(a["max_hr"] for a in acts if a.get("max_hr") and a["max_hr"] >= 120)
    if not peaks:
        return 0
    if len(peaks) < 3:
        return int(peaks[-1])
    return int(peaks[min(len(peaks) - 1, int(len(peaks) * 0.9))])


def _activities(db, today: date, days: int = 90) -> list[dict]:
    since = (today - timedelta(days=days)).isoformat()
    cur = db.execute(
        """SELECT start_time, type_key, name, duration_s, distance_m, avg_hr, max_hr, aerobic_te, anaerobic_te,
                  hr_zone1_s, hr_zone2_s, hr_zone3_s, hr_zone4_s, hr_zone5_s
           FROM activities WHERE start_time >= ? ORDER BY start_time""",
        (since,),
    )
    return [dict(r) for r in cur]


# --- hlavní funkce ----------------------------------------------------------
INTENSITY_LABELS = {1: "velmi lehká", 2: "lehká", 3: "střední", 4: "vysoká"}
# Výchozí intenzita u doporučení, která sama plán nenesou
DEFAULT_INTENSITY = {"rest": 1, "start": 2}
DEFAULT_INTENSITY_WHY = {
    "rest": "Tělu dnes víc prospěje odpočinek, proto jen velmi lehký pohyb.",
    "start": "Na začátku stačí lehká zátěž, tělo si musí zvyknout.",
}
STRENGTH_INTENSITY_WHY = {
    4: "Jsi odpočatý, takže zvládneš těžší série.",
    3: "Regenerace je v pořádku, proto běžná zátěž.",
    2: "Regenerace teď není ideální, proto lehčí trénink.",
}


def _intensity(level: int) -> dict:
    return {"level": level, "label": INTENSITY_LABELS[level]}


def unwell_recommendation() -> dict:
    """Když se uživatel necítí dobře, platí odpočinek bez ohledu na skóre. Žádné hodnocení tréninku."""
    why = "Když se necítíš dobře, odpočinek je vždy lepší než trénink."
    return {
        "kind": "rest",
        "unwell": True,
        "title": "Dnes si odpočiň",
        "choice": "Dnes žádný trénink.",
        "detail": "Necítíš se dobře, takže dnes vynech trénink a dopřej tělu odpočinek. Se zátěží počkej, až se zase budeš cítit v pořádku.",
        "reasons": ["Sám sis dnes označil, že se necítíš dobře."],
        "tips": ["Při horečce, bolesti na hrudi, dušnosti, závrati nebo potížích, které nepřecházejí, vyhledej lékaře."],
        "plan": {"intensity": _intensity(1), "why": {"intensity": why}},
    }


def _days_word(n: int) -> str:
    return "dny" if 2 <= n <= 4 else "dní"


def recommend(db, today: date, daily: dict | None, sleep: dict | None, readiness: dict, user: dict | None = None) -> dict | None:
    """Vrátí {kind, title, detail, plan, reasons[], tips[]} nebo None, když není z čeho vycházet.

    user: nepovinné osobní údaje a cíl (věk, pohlaví, výška, váha, goal). Bez nich se radí obecně."""
    rec = _recommend(db, today, daily, sleep, readiness, user or {})
    if rec is not None and user and user.get("goal") and rec["kind"] in ("run", "quality_run", "easy_run", "strength", "start"):
        last7 = _activities(db, today, 7)
        last7_min = sum((a.get("duration_s") or 0) for a in last7 if (a.get("type_key") or "") not in NOT_TRAINING) / 60
        light = rec.get("plan", {}).get("intensity", {}).get("level", 2) <= 1
        rec["tips"] = list(rec.get("tips", [])) + coach_goal_tips(user, today, last7_min, 0, light)
    if rec is not None and "plan" not in rec and rec["kind"] in DEFAULT_INTENSITY:
        rec["plan"] = {"intensity": _intensity(DEFAULT_INTENSITY[rec["kind"]]), "why": {"intensity": DEFAULT_INTENSITY_WHY[rec["kind"]]}}
    return rec


def _recommend(db, today: date, daily: dict | None, sleep: dict | None, readiness: dict, user: dict) -> dict | None:
    if readiness.get("score") is None:
        return None
    age = age_of(user, today) if user else None
    goal = user.get("goal") if user else None
    score = readiness["score"]
    acts = _activities(db, today)
    train = [a for a in acts if (a.get("type_key") or "") not in NOT_TRAINING]
    yesterday = today - timedelta(days=1)

    by_day: dict[date, list[dict]] = {}
    for a in train:
        by_day.setdefault(_day(a), []).append(a)

    today_acts = by_day.get(today, [])
    yday_acts = by_day.get(yesterday, [])
    last7 = [a for a in train if today - timedelta(days=7) <= _day(a) < today]
    prev21 = [a for a in train if today - timedelta(days=28) <= _day(a) < today - timedelta(days=7)]
    runs = [a for a in train if _is_run(a)]
    strength = [a for a in train if _is_strength(a)]

    # týdenní rytmus z posledních 90 dní (nebo kratší historie)
    first_train = min((_day(a) for a in train), default=None)
    history_days = (today - first_train).days if first_train else 0
    weeks = max(2.0, min(90, history_days) / 7)
    runs_pw = len(runs) / weeks
    str_pw = len(strength) / weeks

    # Nárůst objemu běhu. Jen s aspoň čtyřmi týdny historie a rozumným základem, jinak by nováčka
    # vyděsilo "600 %" z pár kilometrů. Jde o orientační varování, ne o predikci zranění.
    km7 = sum(_km(a) for a in last7 if _is_run(a))
    chronic = sum(_km(a) for a in prev21 if _is_run(a)) / 3
    ramp = km7 / chronic if history_days >= RAMP_MIN_HISTORY_DAYS and chronic >= RAMP_MIN_CHRONIC_KM else None

    # souvislé dny tréninku končící včerejškem
    consecutive, d = 0, yesterday
    while d in by_day:
        consecutive += 1
        d -= timedelta(days=1)

    def days_since(sel) -> int | None:
        ds = [_day(a) for a in sel]
        return (today - max(ds)).days if ds else None

    since_run, since_str = days_since(runs), days_since(strength)

    # regenerace
    rhr = (daily or {}).get("resting_hr")
    base = readiness.get("rhr_baseline_30d")
    rhr_delta = rhr - base if rhr is not None and base is not None else None
    sleep_h = sleep["sleep_seconds"] / 3600 if sleep and sleep.get("sleep_seconds") else None
    rows = db.execute(
        "SELECT sleep_seconds FROM sleep WHERE date >= ? AND sleep_seconds > 0 ORDER BY date DESC LIMIT 3",
        ((today - timedelta(days=3)).isoformat(),),
    ).fetchall()
    sleep3 = statistics.mean(r["sleep_seconds"] for r in rows) / 3600 if len(rows) >= 2 else None
    rhr_rows = db.execute(
        "SELECT resting_hr FROM daily_summary WHERE date >= ? AND resting_hr IS NOT NULL ORDER BY date DESC LIMIT 3",
        ((today - timedelta(days=3)).isoformat(),),
    ).fetchall()
    rhr_up_3d = bool(base) and len(rhr_rows) == 3 and all(r["resting_hr"] >= base + RHR_SOFT for r in rhr_rows)

    hard_yday = any(_is_hard(a) for a in yday_acts)
    hard_2d = hard_yday or any(_is_hard(a) for a in by_day.get(today - timedelta(days=2), []))

    # --- zdůvodnění (vždy konkrétní čísla) ---
    parts = readiness.get("parts") or {}
    names = {"sleep": "spánek", "body_battery": "Body Battery", "resting_hr": "klidový tep", "hrv": "HRV"}
    human = " ".join(x["text"] for x in (readiness.get("reasons") or []))
    reasons = [f"Připravenost je {score} ze 100." + (f" {human}" if human else "")]
    if rhr_delta is not None:
        reasons.append(f"Klidový tep máš {rhr}, obvykle bývá kolem {_cz(base)}.")
    if sleep_h is not None:
        s = f"Poslední noc jsi podle hodinek spal {_cz(sleep_h)} h"
        s += f", za poslední tři noci v průměru {_cz(sleep3)} h." if sleep3 is not None else "."
        reasons.append(s)
    if yday_acts:
        reasons.append("Včera: " + "; ".join(_describe(a) for a in yday_acts) + (" (náročné)." if hard_yday else "."))
    else:
        reasons.append("Včera jsi netrénoval.")
    reasons.append(
        f"Posledních 7 dní: {sum(_is_run(a) for a in last7)}× běh ({_cz(km7)} km) a "
        f"{sum(_is_strength(a) for a in last7)}× síla. Obvykle {_cz(runs_pw)}× běh a {_cz(str_pw)}× síla týdně."
    )
    if since_str is not None and since_str >= 4:
        reasons.append(f"Poslední silový trénink byl před {since_str} dny.")
    if since_run is not None and since_run >= 4:
        reasons.append(f"Naposledy jsi běžel před {since_run} dny.")
    if ramp is not None and km7 >= 5:
        reasons.append(f"Za poslední týden jsi naběhal zhruba {_cz(ramp, 1)}× víc než v předchozích týdnech.")

    tips: list[str] = []
    if sleep3 is not None and sleep3 < 7:
        tips.append(f"Podle hodinek spíš poslední noci jen {_cz(sleep3)} h, doporučené rozmezí pro dospělé je {'7 až 8' if age is not None and age >= 65 else '7 až 9'} h. "
                    "Zkus jít dnes spát o něco dřív.")
    if rhr_up_3d:
        tips.append("Klidový tep je už tři dny výš než obvykle. Může mít různé příčiny (únava, málo spánku, alkohol, nemoc), "
                    "sleduj to a zbytečně nepřitlačuj.")
    if parts.get("body_battery") is not None and parts["body_battery"] < 60:
        tips.append("Body Battery se ráno nenabil na plno. Zkus dnes méně stresu a víc klidu navečer.")

    # --- 1. dnes už trénoval ---
    if today_acts:
        return {
            "kind": "done",
            "choice": "Dnes jsi už trénoval, proto další trénink nenavrhuji.",
            "title": "Dnešní trénink máš hotový",
            "detail": "Zbytek dne patří regeneraci: klid a včasný spánek.",
            "reasons": ["Dnes: " + "; ".join(_describe(a) for a in today_acts) + "."] + reasons,
            "tips": tips,
        }

    # --- 2. stará data: radit konkrétní zátěž z čísel, která už neplatí, nemá smysl ---
    if daily and daily.get("date") and date.fromisoformat(daily["date"]) < yesterday:
        return {
            "kind": "stale",
            "choice": "Poslední data jsou starší než od včerejška, proto neradím konkrétní zátěž.",
            "title": "Data nejsou aktuální",
            "detail": f"Poslední data jsou z {daily['date']}. Dnes se řiď pocitem, zvol spíš lehčí aktivitu nebo nejdřív spusť synchronizaci.",
            "reasons": reasons,
            "tips": tips,
        }

    # --- 3. zatím žádný trénink v historii ---
    if not train:
        return {
            "kind": "start",
            "choice": "V historii zatím nemám žádný trénink, takže začínáme lehce.",
            "title": "Začni lehce",
            "detail": "Hodinky zatím nezaznamenaly žádný trénink. Začni 20 až 30 minutami svižné chůze nebo velmi lehkého běhu "
                      "a přidávej postupně.",
            "reasons": reasons,
            "tips": tips,
        }

    # --- 4. varovné signály ---
    strong, soft = [], []
    if score < 50:
        strong.append("nízká celková připravenost")
    # Pravidlo "klidový tep nad vlastním průměrem" je trenérská heuristika bez klinicky ověřené hranice
    # (ověřeno rešerší): od 5 tepů jen měkký signál, od 10 silnější.
    if rhr_delta is not None and rhr_delta >= RHR_STRONG:
        strong.append(f"klidový tep o {rhr_delta:.0f} nad průměrem")
    elif rhr_delta is not None and rhr_delta >= RHR_SOFT:
        soft.append(f"klidový tep o {rhr_delta:.0f} nad průměrem")
    elif rhr_up_3d:
        soft.append("klidový tep tři dny výš než obvykle")
    if sleep_h is not None and sleep_h < 5.5:
        strong.append(f"jen {_cz(sleep_h)} h spánku")
    elif sleep_h is not None and sleep_h < 6.5:
        soft.append(f"krátký spánek ({_cz(sleep_h)} h)")
    if consecutive >= MAX_CONSECUTIVE:
        strong.append(f"{consecutive} {_days_word(consecutive)} tréninku v řadě")
    if hard_yday:
        soft.append("včerejší trénink byl náročný")

    if strong or len(soft) >= 2:
        why = ", ".join(strong + soft)
        tips.insert(0, "Pokud se necítíš dobře nebo tě něco bolí, trénink klidně vynech úplně.")
        return {
            "kind": "rest",
            "title": "Dnes odpočinek nebo velmi lehká aktivita",
            "choice": f"Navrhuji volno, protože se sešlo víc signálů slabší regenerace: {why}.",
            "detail": f"Signály ukazují na slabší regeneraci: {why}. Stačí procházka nebo 15 minut mobility.",
            "reasons": reasons,
            "tips": tips,
        }

    # --- 5. volba druhu tréninku ---
    ramp_blocked = ramp is not None and ramp > RAMP_LIMIT and km7 >= 5
    light = bool(soft) or score < 65 or ramp_blocked or (hard_2d and score < 80)

    def gap(since: int | None, per_week: float) -> float:
        if per_week <= 0:
            return -1.0
        return (since if since is not None else 30) / (7 / per_week)

    # Běh se nabízí jen tomu, kdo ho v posledních 90 dnech dělal. Návrat po delší pauze řeší samostatná větev.
    run_ok = runs_pw > 0
    if ramp_blocked:
        run_ok = False
        reasons.append(
            "Běhu je za poslední týden výrazně víc než obvykle. Je to jen orientační varování, protože přesná "
            "pravidla pro nárůst objemu nemají silné důkazy. Dnes proto raději jiný trénink."
        )
    yday_run = any(_is_run(a) for a in yday_acts)
    yday_str = any(_is_strength(a) for a in yday_acts)

    if not run_ok and str_pw <= 0:
        if ramp_blocked:
            detail = "Běhu je za poslední týden hodně a jiný trénink nemáš v rytmu. Dej si chůzi nebo mobilitu."
        else:
            detail = ("Tvoje aktivity jsou jiné než běh a síla. Drž svůj obvyklý rytmus a podle připravenosti trénink zkrať, "
                      "nebo si dej chůzi či mobilitu.")
        return {"kind": "rest", "title": "Dnes lehčí den", "choice": detail, "detail": detail, "reasons": reasons, "tips": tips}

    if yday_run and str_pw <= 0 and runs_pw < 4:
        return {
            "kind": "rest",
            "title": "Dnes lehčí den",
            "detail": "Včera jsi běžel a běháš spíš několikrát týdně. Dej tělu den: svižná chůze nebo mobilita.",
            "choice": "Včera jsi běžel a běháš jen několikrát týdně, proto dnes volnější den a další běh až příště.",
            "reasons": reasons,
            "tips": tips,
        }

    if yday_run and str_pw > 0:
        modality = "strength"
        choice = "Včera jsi běžel, proto dnes střídám na sílu a běh nechávám na další den."
    elif yday_str and run_ok:
        modality = "run"
        choice = "Včera byla síla, proto dnes navrhuji běh."
    elif run_ok and (str_pw <= 0 or gap(since_run, runs_pw) >= gap(since_str, str_pw)):
        modality = "run"
        choice = ("Běh je na řadě" + (f": naposledy jsi běžel před {since_run} dny a obvykle běháš {_cz(runs_pw)}× týdně." if since_run is not None else "."))
    else:
        modality = "strength"
        choice = ("Síla je na řadě" + (f": naposledy jsi ji dělal před {since_str} dny a obvykle ji děláš {_cz(str_pw)}× týdně." if since_str is not None else "."))
        if ramp_blocked:
            choice += " Běh dnes nenavrhuji, protože jsi za poslední týden naběhal výrazně víc než obvykle."
        elif not run_ok:
            choice += " Běh dnes nenavrhuji, protože ho v poslední době neděláš."
        elif since_run is not None:
            choice += f" Běh jsi měl před {since_run} dny, takže může počkat."

    # Cíl nabrat svaly, přibrat nebo shodit tuk: silový trénink má aspoň dva dny týdně (WHO 2020, ACSM). Pokud ho tento týden chybí a
    # včerejšek nebyl silový, dostane přednost před během.
    str_7d = sum(_is_strength(a) for a in last7)
    goal_switch = (goal in ("build_muscle", "gain_weight", "lose_fat") and modality == "run" and str_7d < 2 and not yday_str
                   and not (age is not None and age < 18) and not ramp_blocked)
    if goal_switch:
        modality = "strength"
        choice = (f"Tvůj cíl je {GOALS[goal].lower()}, a za posledních 7 dní máš {str_7d} silových tréninků, doporučení je aspoň 2. "
                  "Proto dnes dávám přednost síle před během.")
        reasons.append(f"Cíl: {GOALS[goal].lower()}. Silový trénink aspoň 2× týdně je základ (WHO 2020, ACSM).")
    elif goal in ("build_muscle", "gain_weight", "lose_fat"):
        reasons.append(f"Cíl: {GOALS[goal].lower()}. Silových tréninků za posledních 7 dní máš {str_7d}, doporučení je aspoň 2.")

    if modality == "strength" and yday_str:
        return {
            "kind": "rest",
            "title": "Dnes lehčí den",
            "detail": "Včera byla síla a dnes by byla další. Dej tělu den: svižná chůze nebo mobilita.",
            "choice": "Včera jsi posiloval a běh v poslední době neděláš, proto dnes raději den volna než další síla.",
            "reasons": reasons,
            "tips": tips,
        }

    # --- 6. konkrétní trénink ---
    if modality == "run":
        recent_runs = [a for a in runs if _day(a) >= today - timedelta(days=60) and _km(a) >= 1]
        median_km = statistics.median(_km(a) for a in recent_runs) if recent_runs else 5.0
        runs_28 = [a for a in runs if _day(a) >= today - timedelta(days=28)]
        max_hr = _typical_max_hr(acts)
        hr_src = "z tvého maxima"
        if max_hr < 150 and age is not None and 18 <= age <= 80:
            max_hr, hr_src = max_hr_from_age(age), "z tvého věku"
        # Pásma podle Garminu: zóna 2 je 60 až 70 % maxima, zóna 4 je 80 až 90 %.
        def zone(lo: float, hi: float) -> str:
            return f"{round(max_hr * lo / 5) * 5}–{round(max_hr * hi / 5) * 5}"
        easy_hint = (f" Tep drž zhruba {zone(0.60, 0.70)} (zóna 2 Garminu, odhad {hr_src}, maximum {max_hr})." if max_hr >= 150 else "")
        if not runs_28:
            return {
                "kind": "run",
                "plan": {"minutes": "15 až 25", "intensity": _intensity(1), "why": {"minutes": "Po měsíci bez běhu začínáme krátce a pozvolna.", "intensity": "Po pauze je nejlepší začít velmi lehce."}},
                "choice": "Běh jsi poslední měsíc nedělal, proto návrat opatrně a krátce.",
                "title": "Návrat k běhu: krátce a lehce",
                "detail": "Poslední měsíc jsi neběhal. Dej 15 až 25 minut velmi lehce a klidně střídej běh s chůzí." + easy_hint,
                "reasons": reasons,
                "tips": tips,
            }
        quality = (
            not light and score >= 75 and not hard_2d and len(runs_28) >= QUALITY_MIN_RUNS_28D
            and (ramp is None or ramp <= 1.1)
        )
        if quality:
            hint = (f" Intenzivní úseky v zóně 4 Garminu (zhruba {zone(0.80, 0.90)}), rozběhání a vyklusání v zóně 2 "
                    f"(zhruba {zone(0.60, 0.70)}), odhad {hr_src}, maximum {max_hr}." if max_hr >= 150 else "")
            return {
                "kind": "quality_run",
                "plan": {"intervals": "4 × 4 min svižně", "intensity": _intensity(4), **({"hr": zone(0.80, 0.90)} if max_hr >= 150 else {}), "why": {"intervals": "Střídání svižných a klidných úseků zlepšuje kondici.", "hr": "Svižné úseky v zóně 4, tedy asi 80 až 90 % tvého maximálního tepu.", "intensity": "Jsi odpočatý a běháš pravidelně, proto dnes kvalitnější běh."}},
                "choice": choice + " Jsi odpočatý a běháš pravidelně, proto je vhodný kvalitnější běh.",
                "title": "Kvalitnější běh",
                "detail": "Rozběhání 10 minut, pak 4 × 4 minuty svižně s 3 minutami klidného poklusu mezi a 10 minut vyklusání." + hint,
                "reasons": reasons,
                "tips": tips,
            }
        lo, hi = (0.6, 0.8) if light else (0.8, 1.0)
        lo_km, hi_km = max(2.0, _half(median_km * lo)), max(3.0, _half(median_km * hi))
        return {
            "kind": "easy_run",
            "plan": {"km": f"{_cz(lo_km)} až {_cz(hi_km)}", "intensity": _intensity(1 if light else 2), **({"hr": zone(0.60, 0.70)} if max_hr >= 150 else {}), "why": {"km": f"Tvůj běžný běh má {_cz(median_km)} km, " + ("dnes o něco míň, protože regenerace není ideální." if light else "dnes zhruba stejně."), "hr": "Zóna 2: klidné tempo, při kterém se dá povídat.", "intensity": ("Regenerace není ideální, proto velmi lehce." if light else "Klidný běh buduje vytrvalost bez velké únavy.")}},
            "choice": choice + (" Zvolil jsem lehčí variantu, protože signály regenerace nejsou ideální." if light else ""),
            "title": "Lehký běh v klidné zóně" if light else "Klidný běh na základní vytrvalost",
            "detail": f"Zhruba {_cz(lo_km)} až {_cz(hi_km)} km (tvůj běžný běh má {_cz(median_km)} km) v tempu, při kterém se dá povídat." + easy_hint,
            "reasons": reasons,
            "tips": tips,
        }

    recent_str = [a for a in strength if _day(a) >= today - timedelta(days=60) and a.get("duration_s")]
    median_min = statistics.median(a["duration_s"] for a in recent_str) / 60 if recent_str else 45
    fresh = score >= 75 and not hard_2d and not ramp_blocked
    if light:
        detail = (f"Zkrať na zhruba {round(median_min * 0.7 / 5) * 5} minut (asi 70 % obvyklého rozsahu) "
                  "a nechoď do selhání.")
        title = "Lehčí silový trénink"
    else:
        detail = f"Obvyklý rozsah, zhruba {round(median_min / 5) * 5} minut."
        if fresh:
            detail += " Podle dat vypadáš odpočatě, takže je dobrý čas na těžší série nebo náročnější variantu cviků."
        title = "Silový trénink"
    if since_str is None or since_str >= 4:
        detail += " Silově jsi nebyl delší dobu, začni rozcvičkou a postupně přidávej zátěž."
    return {"kind": "strength", "plan": {"minutes": round(median_min * (0.7 if light else 1) / 5) * 5, "intensity": _intensity(2 if light else 4 if fresh else 3), "why": {"minutes": (f"Obvykle cvičíš zhruba {round(median_min / 5) * 5} minut, dnes kratší, protože regenerace není ideální." if light else f"Tvůj obvyklý silový trénink trvá zhruba {round(median_min / 5) * 5} minut."), "intensity": STRENGTH_INTENSITY_WHY[2 if light else 4 if fresh else 3]}}, "title": title, "choice": choice + (" Zvolil jsem lehčí variantu, protože signály regenerace nejsou ideální." if light else ""), "detail": detail, "reasons": reasons, "tips": tips}
