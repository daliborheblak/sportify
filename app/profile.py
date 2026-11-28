"""Zdravotní a sportovní profil: z dat hodinek popíše člověka a navrhne obecná doporučení.

Orientační přehled, ne lékařská diagnóza. Prahy jsou na jednom místě (BENCH) a každá metrika nese
zdroj a druh opory: `guideline` (doporučení organizace), `heuristic` (orientační pravidlo aplikace)
nebo `vendor` (definice a odhady Garminu). Prahy byly ověřeny rešerší ze zdrojů, viz docs/BENCHMARKS.md.

Co se z dat hodinek poctivě tvrdit nedá, se netvrdí: diagnózy, přesné fáze spánku, VO2max, HRV,
sedavý čas, riziko zranění ani osobní riziko úmrtí. Štítek "doporučení" nese jen to, co doporučení
opravdu je. U orientačních pravidel a odhadů Garminu jsou štítky záměrně neutrální.
"""
from __future__ import annotations

import math
import statistics
from datetime import date, timedelta

from .guidance import build_personal, vo2_band
from .user_profile import GOALS
from .profile_data import (
    ActivityRow,
    DailyRow,
    Period,
    SleepRow,
    circular_std_minutes,
    load_activities,
    load_daily,
    load_sleep,
)

# --- prahy a jejich zdroje ---------------------------------------------------
BENCH = {
    # Pohyb. Zdroj: WHO 2020, CDC (150 až 300 min středně intenzivní, vysoká intenzita se počítá dvojnásobně).
    "intensity_good": 150,
    "intensity_ok": 75,          # orientační: polovina doporučeného minima
    "intensity_extra": 300,
    "strength_days_good": 2,     # WHO 2020: svalově posilující aktivita aspoň 2 dny týdně
    "strength_days_ok": 1,
    # Kroky: Paluch 2022 (do 60 let zplošťování kolem 8 až 10 tisíc, od 60 kolem 6 až 8), Ding 2025 (zhruba 7 tisíc).
    "steps_good": 7000,
    "steps_ok": 5000,
    # Spánek: AASM/SRS 2015 (aspoň 7 h pravidelně), NSF (7 až 9 h, od 65 let 7 až 8 h).
    "sleep_low": 7.0,
    "sleep_high": 9.0,
    "sleep_high_65": 8.0,
    "sleep_ok_low": 6.0,
    "sleep_night_share_good": 0.7,   # orientační: podíl nocí aspoň se 7 h
    # Pravidelnost: číselné prahy ve studiích jsou percentily, v minutách nejsou ověřené. Jen orientačně.
    "regularity_good_min": 45,
    "regularity_ok_min": 75,
    # Účinnost spánku, NSF 2017 (prahy platí pro polysomnografii nebo deník, hodinky ji nadhodnocují).
    "efficiency_good": 85,
    "efficiency_ok": 75,
    # Sociální jet lag: žádný konsenzuální práh, hranice 1 a 2 h jsou jen konvence prezentace.
    "sjl_good_h": 1.0,
    "sjl_ok_h": 2.0,
    "sjl_min_free_nights": 6,
    "rem_range": (18, 23),       # % spánku u zdravých dospělých, jen orientační (Floyd 2007), fáze z hodinek jsou odhad
    # Regenerace. Stres a Body Battery: pásma Garminu. Hranice 50 a 51 jsou odvozené, ne od Garminu.
    "stress_good": 50,
    "stress_ok": 75,
    "bb_good": 51,
    "bb_ok": 26,
    # Změna klidového tepu: trenérská heuristika bez klinicky ověřené hranice (od 5 tepů měkký signál, od 10 silnější).
    "rhr_trend_ok": 5,
    "rhr_trend_low": 10,
    # Trénink
    "consistency_good": 0.75,
    "consistency_ok": 0.5,
}

SRC = {"who": "WHO 2020", "steps": "Paluch 2022, Ding 2025", "sleep": "AASM/SRS 2015, NSF", "garmin": "Garmin"}

PTS = {"good": 100, "ok": 60, "low": 20}
BASIS_CZ = {"guideline": "doporučení", "heuristic": "orientační hranice", "vendor": "odhad hodinek", None: None}
# Štítek "doporučení" a slova o plnění patří jen metrikám, které mají skutečné doporučení.
LABELS_GUIDELINE = {"good": "Splněno", "ok": "Částečně", "low": "Pod doporučením"}
LABELS_NEUTRAL = {"good": "V orientačním rozmezí", "ok": "Na hranici", "low": "Mimo orientační rozmezí"}
LABELS_BASE = {"info": "Informativně", "nodata": "Málo dat"}
DIM_CZ = {"good": "Dobré signály", "ok": "Průměrné", "low": "Slabší", "nodata": "Málo dat"}

MIN_DAYS = 14       # méně dnů s daty a denní metriku nehodnotíme
MIN_NIGHTS = 10
MIN_SPAN_DAYS = 28  # typ člověka a tréninkové metriky se počítají až při aspoň čtyřech týdnech dat


# --- pomocné funkce ---------------------------------------------------------
def _cz(x: float, d: int = 0) -> str:
    return f"{x:.{d}f}".replace(".", ",")


def _dur(seconds: float) -> str:
    m = round(seconds / 60)
    return f"{m // 60} h {m % 60:02d} min" if m >= 60 else f"{m} min"


def status_label(status: str, basis: str | None) -> str:
    if status in LABELS_BASE:
        return LABELS_BASE[status]
    return (LABELS_GUIDELINE if basis == "guideline" else LABELS_NEUTRAL)[status]


def metric(key, label, value=None, display="–", target=None, status="info", note=None, basis=None, source=None):
    return {
        "key": key, "label": label, "value": value, "display": display, "target": target,
        "status": status, "status_label": status_label(status, basis), "note": note,
        "basis": basis, "basis_label": BASIS_CZ[basis], "source": source,
        "heuristic": basis == "heuristic",
    }


def _grade(value: float, good: float, ok: float) -> str:
    return "good" if value >= good else "ok" if value >= ok else "low"


def _rate(metrics: list[dict]) -> tuple[str, int | None]:
    pts = [PTS[m["status"]] for m in metrics if m["status"] in PTS]
    if not pts:
        return "nodata", None
    score = round(sum(pts) / len(pts))
    return ("good" if score >= 80 else "ok" if score >= 50 else "low"), score


def _dimension(key, title, metrics, summary_by_rating):
    rating, score = _rate(metrics)
    return {
        "key": key, "title": title, "rating": rating, "rating_label": DIM_CZ[rating], "score": score,
        "summary": summary_by_rating.get(rating, ""), "metrics": metrics,
    }


def _train(acts: list[ActivityRow]) -> list[ActivityRow]:
    return [a for a in acts if a.is_training]


def _window(today: date, days: int) -> Period:
    return Period(days=days, start=today - timedelta(days=days), end=today - timedelta(days=1))


# --- dimenze ----------------------------------------------------------------
def _movement(daily: list[DailyRow], acts: list[ActivityRow], p: Period, age: int | None, has_acts: bool) -> dict:
    ms = []
    ie = [r.intensity_equiv for r in daily if r.intensity_equiv is not None]
    if len(ie) >= MIN_DAYS:
        week = sum(ie) / (len(ie) / 7)
        if week > BENCH["intensity_extra"]:
            note = "Pohybu máš víc, než se doporučuje. Další pohyb už přidává jen málo, ale neškodí."
        elif week >= BENCH["intensity_good"]:
            note = f"Týdně se svižně hýbeš zhruba {_cz(week)} minut, což doporučení splňuje."
        else:
            note = f"Do doporučených {BENCH['intensity_good']} minut ti zhruba chybí {_cz(BENCH['intensity_good'] - week)} minut týdně."
        note += " Silový trénink s nízkým tepem Garmin do těchto minut často nezapočítá, skutečný pohyb tak může být vyšší."
        ms.append(metric(
            "intensity", "Intenzivní minuty za týden", week, f"{_cz(week)} min",
            f"{BENCH['intensity_good']} až {BENCH['intensity_extra']} min",
            _grade(week, BENCH["intensity_good"], BENCH["intensity_ok"]), note, "guideline", SRC["who"]))
    else:
        ms.append(metric("intensity", "Intenzivní minuty za týden", status="nodata", note="Málo dnů s daty."))

    if has_acts and p.days >= MIN_DAYS:
        sdays = len({a.day for a in _train(acts) if a.is_strength})
        sw = sdays / p.weeks
        ms.append(metric(
            "strength", "Dny se silovým tréninkem za týden", sw, _cz(sw, 1), f"aspoň {BENCH['strength_days_good']}",
            _grade(sw, BENCH["strength_days_good"], BENCH["strength_days_ok"]),
            f"V průměru máš {_cz(sw, 1)} silového dne týdně, doporučují se aspoň dva. Z hodinek nepoznám, jak náročný trénink byl a které svaly jsi zapojil.",
            "guideline", SRC["who"]))
    else:
        ms.append(metric("strength", "Dny se silovým tréninkem za týden", None, "–", status="nodata",
                         note="Hodinky nezaznamenaly žádné aktivity, nebo je dat málo. Zkontroluj synchronizaci."))

    steps = [r.steps for r in daily if r.steps]
    if len(steps) >= MIN_DAYS:
        avg = statistics.fmean(steps)
        note = f"Průměrně uděláš {_cz(avg)} kroků denně. Přínos pro zdraví se zpomaluje kolem 7 tisíc kroků, deset tisíc nepotřebuješ."
        if age is not None and age >= 60:
            note = f"Průměrně uděláš {_cz(avg)} kroků denně. Od 60 let se přínos zpomaluje už kolem 6 až 8 tisíc kroků."
        ms.append(metric(
            "steps", "Kroky za den", avg, _cz(avg), f"{_cz(BENCH['steps_good'])} a více",
            _grade(avg, BENCH["steps_good"], BENCH["steps_ok"]), note, "heuristic", SRC["steps"]))
    else:
        ms.append(metric("steps", "Kroky za den", status="nodata", note="Málo dnů s daty."))
    return _dimension("movement", "Pohyb", ms, {
        "good": "Podle dat splňuješ většinu obecných doporučení pro pohyb.",
        "ok": "Část obecných doporučení pro pohyb je splněná, část ne.",
        "low": "Podle dat je pohybu méně, než se obecně doporučuje.",
    })


def _midpoint_mean(rows: list[SleepRow]) -> float | None:
    v = [r.midpoint_min for r in rows if r.midpoint_min is not None]
    return statistics.fmean(v) if v else None


def _social_jetlag_h(sleep: list[SleepRow]) -> float | None:
    """Rozdíl středu spánku mezi volnými a pracovními dny v hodinách. Volné noci jsou ty, po nichž je sobota nebo neděle."""
    free = [r for r in sleep if r.date.weekday() in (5, 6)]
    work = [r for r in sleep if r.date.weekday() not in (5, 6)]
    if len(free) < BENCH["sjl_min_free_nights"] or len(work) < 10:
        return None
    a, b = _midpoint_mean(free), _midpoint_mean(work)
    return abs(a - b) / 60 if a is not None and b is not None else None


def _sleep(sleep: list[SleepRow], p: Period, age: int | None) -> dict:
    ms = []
    n = len(sleep)
    if n < MIN_NIGHTS:
        ms.append(metric("sleep_hours", "Délka spánku", status="nodata", note=f"Hodinky zaznamenaly jen {n} nocí, na hodnocení je to málo."))
        return _dimension("sleep", "Spánek", ms, {})
    high = BENCH["sleep_high_65"] if age is not None and age >= 65 else BENCH["sleep_high"]
    hours = statistics.fmean(r.hours for r in sleep)
    note = f"Spíš v průměru {_dur(hours * 3600)}. Hodinky délku spánku spíš nadhodnocují, ve skutečnosti to může být o něco míň."
    if hours > high:
        st, note = "info", f"Delší spánek než {_cz(high)} h může být v pořádku, třeba při zotavování. Pokud se ráno necítíš odpočatý, řeš to s lékařem."
    elif hours >= BENCH["sleep_low"]:
        st = "good"
    elif hours >= BENCH["sleep_ok_low"]:
        st = "ok"
    else:
        st = "low"
    ms.append(metric("sleep_hours", "Průměrná délka spánku", hours, f"{_cz(hours, 1)} h",
                     f"{_cz(BENCH['sleep_low'])} až {_cz(high)} h", st, note, "guideline", SRC["sleep"]))
    share = sum(r.hours >= BENCH["sleep_low"] for r in sleep) / n
    ms.append(metric(
        "sleep_share", "Noci aspoň se 7 hodinami", share, f"{round(share * 100)} %",
        f"aspoň {round(BENCH['sleep_night_share_good'] * 100)} %",
        _grade(share, BENCH["sleep_night_share_good"], 0.5),
        f"{round(share * n)} z {n} nocí jsi spal aspoň 7 hodin.", "heuristic"))
    short = sum(r.hours < BENCH["sleep_ok_low"] for r in sleep)
    ms.append(metric("sleep_short", "Krátké noci pod 6 hodin", short, f"{short} z {n}", "co nejméně",
                     "good" if short / n <= 0.1 else "ok" if short / n <= 0.25 else "low", f"{short} z {n} nocí jsi spal méně než 6 hodin.", "heuristic"))

    eff = [r.seconds / (r.seconds + r.awake) * 100 for r in sleep if r.awake is not None and r.seconds + r.awake > 0]
    if len(eff) >= MIN_NIGHTS:
        e = statistics.fmean(eff)
        awake_min = statistics.fmean(r.awake / 60 for r in sleep if r.awake is not None)
        ms.append(metric(
            "efficiency", "Účinnost spánku (odhad hodinek)", e, f"{_cz(e)} %", f"aspoň {BENCH['efficiency_good']} %",
            _grade(e, BENCH["efficiency_good"], BENCH["efficiency_ok"]),
            (f"Podle hodinek jsi v noci vzhůru jen asi {_cz(awake_min)} min, spánek je tedy skoro nepřerušený. " if e >= BENCH["efficiency_good"]
             else f"Podle hodinek jsi v noci vzhůru asi {_cz(awake_min)} min, spánek je tedy spíš přerušovaný. ")
            + "Hodinky noční probouzení vidí hůř, ve skutečnosti jich může být víc.",
            "vendor", "NSF 2017, odhad hodinek"))

    sd = circular_std_minutes([r.midpoint_min for r in sleep])
    if sd is not None:
        ms.append(metric(
            "regularity", "Pravidelnost spánku", sd, f"± {_cz(sd)} min", f"do {BENCH['regularity_good_min']} min",
            "good" if sd <= BENCH["regularity_good_min"] else "ok" if sd <= BENCH["regularity_ok_min"] else "low",
            f"Čas, kdy spíš, se ti mezi nocemi liší zhruba o {_cz(sd)} minut. Pravidelnější režim bývá ve studiích spojený s lepším zdravím.", "heuristic"))
    sjl = _social_jetlag_h(sleep)
    if sjl is not None:
        ms.append(metric(
            "sjl", "Rozdíl spánku o víkendu a ve všední dny", sjl, f"{_cz(sjl, 1)} h", f"do {_cz(BENCH['sjl_good_h'])} h",
            "good" if sjl < BENCH["sjl_good_h"] else "ok" if sjl < BENCH["sjl_ok_h"] else "low",
            f"O víkendu spíš v jiný čas než ve všední dny, rozdíl je zhruba {_cz(sjl, 1)} hodiny. Jasnou hranici, od které by to vadilo, nikdo nestanovil.", "heuristic"))
    deep = [r.deep / r.seconds * 100 for r in sleep if r.deep is not None]
    rem = [r.rem / r.seconds * 100 for r in sleep if r.rem is not None]
    if deep and rem:
        d, r_ = statistics.fmean(deep), statistics.fmean(rem)
        ms.append(metric("stages", "Hluboký spánek a REM (odhad)", None, f"{_cz(d)} % a {_cz(r_)} %",
                         f"REM u zdravých dospělých zhruba {BENCH['rem_range'][0]} až {BENCH['rem_range'][1]} %", "info",
                         "Hodinky jen odhadují, kolik spánku bylo hlubokého a REM. Ber to jako hrubý obraz, ne jako hodnocení spánku.", "vendor"))
    cover = n / p.days
    if cover < 0.7:
        ms.append(metric("sleep_coverage", "Pokrytí nocí daty", cover, f"{n} z {p.days}", None, "info",
                         f"Hodinky zachytily jen {n} nocí z {p.days}, takže čísla nemusí být přesná."))
    return _dimension("sleep", "Spánek", ms, {
        "good": "Podle hodinek spíš dost a poměrně pravidelně.",
        "ok": "Spánek je podle hodinek přijatelný, ale je v něm co zlepšit.",
        "low": "Podle hodinek je spánku málo nebo je nepravidelný.",
    })


def _median(values: list[float]) -> float | None:
    return statistics.median(values) if values else None


def _rhr_note(rhr: float) -> str:
    if rhr > 100:
        return ("Nad běžně uváděným rozmezím dospělých (60 až 100). Na klidový tep působí mnoho věcí, pokud je dlouhodobě vysoký, "
                "poraď se s lékařem.")
    if rhr >= 60:
        return "V běžně uváděném rozmezí dospělých (60 až 100). Klidový tep z hodinek se může lišit od naměřeného u lékaře."
    return ("Nižší než běžný průměr, u pravidelně sportujících lidí časté. Nízký klidový tep sám o sobě nevadí, "
            "ale s točením hlavy nebo mdlobami jdi k lékaři.")


def _recovery(daily: list[DailyRow], p: Period, daily_long: list[DailyRow]) -> dict:
    """`daily` je okno pro úrovně, `daily_long` (35 dní) slouží jen k porovnání posledního týdne s obvyklým stavem."""
    ms = []
    rhr_rows = [r.resting_hr for r in daily if r.resting_hr]
    if len(rhr_rows) >= MIN_DAYS:
        cur = statistics.fmean(rhr_rows)
        ms.append(metric("rhr", "Klidový tep", cur, f"{_cz(cur, 1)} tepů/min", None, "info", _rhr_note(cur), None, "běžně uváděné rozmezí"))
        # Posledních 7 dní proti mediánu předchozích dnů. Heuristika bez klinicky ověřené hranice.
        cut = p.end - timedelta(days=7)
        last7 = [r.resting_hr for r in daily_long if r.resting_hr and r.date > cut]
        base = [r.resting_hr for r in daily_long if r.resting_hr and r.date <= cut]
        if len(last7) >= 4 and len(base) >= 10:
            trend = statistics.fmean(last7) - _median(base)
            st = "good" if trend < BENCH["rhr_trend_ok"] else "ok" if trend < BENCH["rhr_trend_low"] else "low"
            ms.append(metric(
                "rhr_trend", "Klidový tep poslední týden proti obvyklému", trend,
                f"{'+' if trend >= 0 else '−'}{_cz(abs(trend), 1)} tepů/min", "bez trvalého nárůstu", st,
                (f"Poslední týden máš klidový tep o {_cz(abs(trend), 1)} tepů výš než obvykle." if trend >= 2.5
                 else f"Poslední týden máš klidový tep o {_cz(abs(trend), 1)} tepů níž než obvykle." if trend <= -2.5
                 else "Poslední týden máš klidový tep stejný jako obvykle.")
                + " Hýbe s ním únava, nemoc, alkohol, teplo i stres, samo o sobě to proto nic neznamená.", "heuristic"))
    stress = [r.avg_stress for r in daily if r.avg_stress is not None]
    if len(stress) >= MIN_DAYS:
        s = statistics.fmean(stress)
        ms.append(metric("stress", "Průměrný denní stres (odhad Garminu)", s, _cz(s), f"do {BENCH['stress_good']}",
                         "good" if s <= BENCH["stress_good"] else "ok" if s <= BENCH["stress_ok"] else "low",
                         ("Stres je podle Garminu většinu dne nízký. " if s <= 25 else "Stres je podle Garminu nízký až mírný. " if s <= 50
                          else "Stres je podle Garminu střední. " if s <= 75 else "Stres je podle Garminu vysoký. ")
                         + "Garmin ho odhaduje z tepu, neříká nic o tom, jak se cítíš.", "heuristic", SRC["garmin"]))
    bb = [r.bb_wake for r in daily if r.bb_wake is not None]
    if len(bb) >= MIN_DAYS:
        b = statistics.fmean(bb)
        ms.append(metric("body_battery", "Body Battery při probuzení (odhad Garminu)", b, _cz(b), f"{BENCH['bb_good']} a více",
                         _grade(b, BENCH["bb_good"], BENCH["bb_ok"]),
                         ("Ráno se dobíjíš velmi dobře. " if b >= 76 else "Ráno se dobíjíš dobře. " if b >= 51 else "Ráno se dobíjíš jen středně. " if b >= 26
                          else "Ráno se dobíjíš málo. ") + "Body Battery je odhad Garminu, ne měření skutečné energie.", "heuristic", SRC["garmin"]))
    return _dimension("recovery", "Regenerace a zátěž", ms, {
        "good": "Signály regenerace z hodinek vypadají dobře.",
        "ok": "Signály regenerace jsou průměrné.",
        "low": "Několik signálů z hodinek ukazuje na slabší regeneraci nebo vyšší zátěž.",
    })


def _zone_shares(runs: list[ActivityRow]) -> tuple[float, float, float] | None:
    """Podíl času v klidných zónách 1 až 2, střední zóně 3 a intenzivních zónách 4 až 5 (Garminova pásma %HRmax)."""
    total = sum(sum(a.zones_s) for a in runs)
    if total <= 0:
        return None
    easy = sum(a.zones_s[0] + a.zones_s[1] for a in runs) / total
    mid = sum(a.zones_s[2] for a in runs) / total
    hard = sum(a.zones_s[3] + a.zones_s[4] for a in runs) / total
    return easy, mid, hard


def _consistency(train: list[ActivityRow], p: Period) -> float:
    """Podíl týdnů okna, ve kterých byl aspoň jeden trénink."""
    weeks_with = {(a.day - p.start).days // 7 for a in train}
    return min(1.0, len(weeks_with) / max(1, math.ceil(p.weeks)))


def _training(acts: list[ActivityRow], p: Period, has_acts: bool) -> dict:
    ms = []
    train = _train(acts)
    sessions = len(train) / p.weeks
    hours = sum(a.duration_s for a in train) / 3600 / p.weeks
    ms.append(metric("sessions", "Tréninků za týden", sessions, _cz(sessions, 1), None, "info"))
    ms.append(metric("hours", "Hodin tréninku za týden", hours, _cz(hours, 1), None, "info"))
    if has_acts:
        consistency = _consistency(train, p)
        ms.append(metric("consistency", "Týdny s aspoň jedním tréninkem", consistency, f"{round(consistency * 100)} %",
                         f"aspoň {round(BENCH['consistency_good'] * 100)} %",
                         _grade(consistency, BENCH["consistency_good"], BENCH["consistency_ok"]),
                         f"Aspoň jeden trénink jsi měl v {round(consistency * 100)} % týdnů. Pravidelnost je důležitější než jednotlivé velké tréninky.", "heuristic"))
    else:
        ms.append(metric("consistency", "Týdny s aspoň jedním tréninkem", None, "–", status="nodata",
                         note="Hodinky nezaznamenaly žádné aktivity. Zkontroluj synchronizaci."))
    shares = _zone_shares([a for a in train if a.is_run])
    if shares:
        easy, mid, hard = shares
        ms.append(metric(
            "intensity_split", "Běh: rozložení času v zónách", {"easy": easy, "mid": mid, "hard": hard},
            f"klidné {round(easy * 100)} %, střední {round(mid * 100)} %, intenzivní {round(hard * 100)} %", None, "info",
            f"Většinu běhání trávíš v {'klidném' if easy >= max(mid, hard) else 'středním' if mid >= hard else 'intenzivním'} tempu. "
            "Vytrvalci často drží většinu běhů klidně, u rekreačních běžců to ale není nutnost. Zóny vycházejí z tvého nastaveného maximálního tepu.", "heuristic"))
    return _dimension("training", "Trénink", ms, {
        "good": "Trénuješ pravidelně.",
        "ok": "Trénink je v pořádku, ale mohl by být pravidelnější.",
        "low": "Trénink je nárazový nebo ho je málo.",
    })


# --- typ člověka ------------------------------------------------------------
def _archetype(acts: list[ActivityRow], daily90: list[DailyRow], p: Period, span_days: int) -> dict:
    train = _train(acts)
    sessions = len(train) / p.weeks
    hours = sum(a.duration_s for a in train) / 3600 / p.weeks
    ie = [r.intensity_equiv for r in daily90 if r.intensity_equiv is not None]
    intensity = sum(ie) / (len(ie) / 7) if len(ie) >= MIN_DAYS else None
    steps = [r.steps for r in daily90 if r.steps]
    consistency = _consistency(train, p)
    sdays = len({a.day for a in train if a.is_strength}) / p.weeks

    facts = {
        "sessions_per_week": round(sessions, 1), "hours_per_week": round(hours, 1),
        "intensity_per_week": round(intensity) if intensity is not None else None,
        "steps_per_day": round(statistics.fmean(steps)) if steps else None,
        "strength_days_per_week": round(sdays, 1), "window_days": p.days,
    }
    note = ("Rozdělení je orientační. Vyšší úrovně, třeba závodní sportovec, z dat hodinek poznat nejde, protože záleží na soutěžích "
            "a cílech, ne jen na tréninku.")

    if span_days < MIN_SPAN_DAYS:
        return {
            "tier": None, "label": "Zatím málo dat", "mix": None, "facts": facts,
            "description": f"Hodinky mají data za {span_days} dní. Na přiřazení typu je potřeba aspoň {MIN_SPAN_DAYS} dní.",
            "who": {"aerobic": None, "strength": None}, "framework_note": None,
        }

    # Úroveň 2 vyžaduje víc nezávislých signálů. Je to nejvyšší úroveň, kterou z hodinek přiřadíme.
    if sessions >= 3 and hours >= 3 and consistency >= BENCH["consistency_good"]:
        tier, label = 2, "Pravidelně trénující"
        desc = f"Podle dat trénuješ v průměru {_cz(sessions, 1)}× týdně a zhruba {_cz(hours, 1)} h týdně, pravidelně týden co týden."
    elif sessions >= 0.75 or (intensity is not None and intensity >= BENCH["intensity_ok"] and sessions > 0):
        tier, label = 1, "Rekreačně aktivní"
        desc = f"Podle dat trénuješ v průměru {_cz(sessions, 1)}× týdně a zhruba {_cz(hours, 1)} h týdně."
    else:
        tier, label = 0, "Zatím málo zaznamenaného tréninku"
        desc = "Hodinky zaznamenaly zatím málo tréninku. Chůze se do tréninku nepočítá."
        if intensity is not None and intensity >= BENCH["intensity_good"]:
            desc += " Pohybu máš podle Garminu dost, hlavně z chůze a lehčích aktivit."
        else:
            desc += " Pomůže pravidelná chůze a první dva krátké tréninky týdně."

    by_type = {"run": 0.0, "strength": 0.0, "other": 0.0}
    for a in train:
        by_type["run" if a.is_run else "strength" if a.is_strength else "other"] += a.duration_s
    total = sum(by_type.values()) or 1
    share = {k: v / total for k, v in by_type.items()}
    if tier == 0:
        mix = "bez výrazného zaměření"
    elif share["run"] >= 0.25 and share["strength"] >= 0.25:
        mix = "hybridní: běh i síla"
    elif share["other"] >= 0.5:
        mix = "všestranný"
    elif share["run"] > share["strength"]:
        mix = "spíš vytrvalostní, běh"
    else:
        mix = "spíš silový"
    facts["share"] = {k: round(v * 100) for k, v in share.items()}
    return {"tier": tier, "label": label, "description": desc, "mix": mix, "facts": facts,
            "who": {"aerobic": None, "strength": None}, "framework_note": note}


# --- doporučení -------------------------------------------------------------
def _add_vo2(db, dim: dict, today: date, age: int | None, sex: str | None) -> None:
    """VO2max z hodinek jako informace. Odhad má chybu kolem ±10 ml/kg/min, proto bez ostrého hodnocení."""
    rows = db.execute(
        "SELECT vo2max FROM activities WHERE vo2max IS NOT NULL AND start_time >= ? ORDER BY start_time DESC LIMIT 3",
        ((today - timedelta(days=90)).isoformat(),),
    ).fetchall()
    if not rows:
        return
    vo2 = statistics.median(r["vo2max"] for r in rows)
    band = vo2_band(vo2, age, sex)
    note = "Odhad hodinek se může mýlit o 10 i víc jednotek, sleduj spíš trend za týdny."
    if band:
        note = f"Pro tvůj věk a pohlaví vychází {band}. Normy jsou orientační. " + note
    elif age is None or sex is None:
        note = "Po nastavení věku a pohlaví v profilu ho zařadím k vrstevníkům. " + note
    dim["metrics"].append(metric("vo2max", "Kondice (VO2max)", vo2, f"{_cz(vo2, 0)} ml/kg/min", None, "info", note, "vendor", "Garmin odhad"))


def _recommendations(dims: dict[str, dict], daily: list[DailyRow], sleep: list[SleepRow], cut: date, goal: str | None = None) -> tuple[list[dict], list[str]]:
    by_key = {m["key"]: m for d in dims.values() for m in d["metrics"]}
    recs: list[dict] = []

    def add(priority, area, title, detail, why, evidence):
        recs.append({"priority": priority, "area": area, "title": title, "detail": detail, "why": why, "evidence": evidence})

    m = by_key.get("intensity")
    if m and m["status"] in ("low", "ok"):
        gap = BENCH["intensity_good"] - (m["value"] or 0)
        add(1 if m["status"] == "low" else 2, "Pohyb", "Zvaž přidat pohyb střední až vyšší intenzity",
            f"Do doporučeného minima ti zhruba chybí {_cz(max(gap, 0))} intenzivních minut týdně. Pomůže třeba pár svižných procházek "
            "nebo lehkých běhů navíc.",
            f"Garmin napočítal {m['display']} týdně, doporučení pro dospělé je {m['target']}.", "WHO 2020, CDC")
    m = by_key.get("strength")
    if m and m["status"] in ("low", "ok"):
        add(1 if m["status"] == "low" else 2, "Pohyb", "Zvaž silový trénink aspoň dvakrát týdně",
            "Doporučují se aspoň dva dny posilování týdně. Ve studiích byl největší přínos už při 30 až 60 minutách "
            "silového cvičení týdně.",
            f"Silových dnů máš {m['display']} týdně, doporučení je aspoň 2.", "WHO 2020, Momma 2022")
    m = by_key.get("steps")
    if m and m["status"] in ("low", "ok"):
        add(3, "Pohyb", "Zvaž víc kroků během dne", "Krátké procházky nebo cesta pěšky zvednou denní součet bez zvláštního tréninku.",
            f"Průměr {m['display']} kroků za den, orientační cíl {m['target']}.", "Paluch 2022, Ding 2025")
    m = by_key.get("sleep_hours")
    if m and m["status"] in ("low", "ok"):
        add(1 if m["status"] == "low" else 2, "Spánek", "Zvaž prodloužit spánek na 7 až 9 hodin",
            "Zkus chodit spát o něco dřív a vydrž to aspoň týden. Pomáhá pravidelný čas a klidný večer.",
            f"Podle hodinek spíš průměrně {m['display']}, doporučení pro dospělé je {m['target']}.", "AASM/SRS 2015, NSF")
    m = by_key.get("regularity")
    if m and m["status"] in ("low", "ok"):
        add(2, "Spánek", "Zvaž pravidelnější čas spánku", "Choď spát a vstávej každý den v podobnou dobu, i o víkendu.",
            f"Čas spánku se ti mezi nocemi liší zhruba o {m['display'].replace('± ', '')}.", "studie na lidech, orientačně")
    m = by_key.get("sjl")
    if m and m["status"] in ("low", "ok"):
        add(3, "Spánek", "Přibliž víkendový spánek všedním dnům", "Zkus, aby se čas usínání a vstávání o víkendu nelišil o víc než hodinu.",
            f"O víkendu spíš v jiný čas než ve všední dny, rozdíl je {m['display']}.", "studie, souvislost je slabá")
    m = by_key.get("efficiency")
    if m and m["status"] == "low":
        add(3, "Spánek", "Zvaž úpravu spánkového režimu",
            "Obvyklé tipy jsou pravidelný čas, tma a chlad v ložnici. Pokud tě noční probouzení trápí, poraď se s lékařem.",
            f"Podle hodinek jsi v noci často vzhůru, spánek tvoří jen {m['display']} času v posteli.", "NSF 2017, odhad hodinek")
    m = by_key.get("stress")
    if m and m["status"] in ("low", "ok"):
        add(2, "Regenerace", "Zvaž čas na zklidnění", "Někomu pomáhá pomalé dýchání, klidná procházka nebo pauza od obrazovek. Po náročných dnech zařaď lehčí.",
            f"Garmin ti dlouhodobě ukazuje vyšší stres (průměr {m['display']}).", "Garmin, orientačně")

    # Klidový tep samotný nestačí. Doporučení až při více souběžných signálech za stejných posledních 7 dní.
    m = by_key.get("rhr_trend")
    if m and m["status"] in ("low", "ok"):
        recent = [r for r in daily if r.date > cut]
        recent_sleep = [r.hours for r in sleep if r.date > cut]
        stress_vals = [r.avg_stress for r in recent if r.avg_stress is not None]
        bb_vals = [r.bb_wake for r in recent if r.bb_wake is not None]
        signals = []
        if len(recent_sleep) >= 3 and statistics.fmean(recent_sleep) < BENCH["sleep_low"]:
            signals.append("kratší spánek")
        if len(stress_vals) >= 3 and statistics.fmean(stress_vals) > BENCH["stress_good"]:
            signals.append("vyšší stres")
        if len(bb_vals) >= 3 and statistics.fmean(bb_vals) < BENCH["bb_good"]:
            signals.append("nižší Body Battery")
        if signals:
            add(1 if m["status"] == "low" else 3, "Regenerace", "Více signálů ukazuje na slabší regeneraci",
                "Zvaž pár lehčích dnů a víc spánku. Pokud se necítíš dobře, máš příznaky nebo se stav nelepší, poraď se s lékařem.",
                f"Klidový tep máš o {_cz(abs(m['value']), 1)} tepů výš než obvykle a k tomu {', '.join(signals)}.", "orientačně")

    m = by_key.get("consistency")
    if m and m["status"] in ("low", "ok"):
        add(2, "Trénink", "Zvaž pravidelnější trénink", "Raději tři kratší tréninky týdně než jeden dlouhý. Pomůžou fixní dny v týdnu.",
            f"Trénoval jsi jen v {m['display']} týdnů.", "orientačně")
    m = by_key.get("intensity_split")
    if m and isinstance(m["value"], dict):
        mid, easy = round(m["value"]["mid"] * 100), round(m["value"]["easy"] * 100)
        if mid >= 50 and easy < 50:
            add(3, "Trénink", "Zvaž část běhů zpomalit", "Většinu času trávíš ve střední zóně 3. Část běhů můžeš dělat opravdu klidně, tak aby šlo povídat.",
                f"Podle zón Garminu je střední zóna {mid} % běžeckého času a klidné jen {easy} %. U vytrvalců se často doporučuje většina času v klidu, "
                "u rekreačních běžců to ale není prokázané.", "Seiler, Stöggl a Sperlich, orientační")
    if goal:
        label = GOALS[goal].lower()
        boost = {"build_muscle": ("silový",), "gain_weight": ("silový",), "lose_fat": ("silový", "pohyb"), "lose_weight": ("pohyb",)}[goal]
        for r in recs:
            kind = "silový" if "silový" in r["title"] else "pohyb" if "pohyb" in r["title"] else None
            if kind in boost:
                r["priority"] = 1
                r["why"] += f" Tvůj cíl je {label}, proto to patří mezi první věci."
    recs.sort(key=lambda r: (r["priority"], r["area"]))

    strengths = []
    for key, text in [
        ("intensity", "Garmin ti napočítal doporučený týdenní objem pohybu."),
        ("strength", "Silově trénuješ dost často."),
        ("steps", "Denně naděláš podle hodinek dost kroků."),
        ("sleep_hours", "Podle hodinek spíš aspoň 7 hodin."),
        ("efficiency", "Hodinky zaznamenaly málo probuzení v noci."),
        ("regularity", "Čas spánku máš poměrně pravidelný."),
        ("stress", "Odhad stresu podle Garminu je nízký."),
        ("body_battery", "Ráno se podle Garminu dobře dobíjíš."),
        ("consistency", "Trénuješ pravidelně týden co týden."),
    ]:
        if by_key.get(key, {}).get("status") == "good":
            strengths.append(text)
    return recs, strengths


GENERAL_TIPS = [
    "Pravidelnost je důležitější než dokonalost: malé zvyky držené měsíce vyhrávají nad nárazovým úsilím.",
    "Sezení: WHO doporučuje sedět méně a nahrazovat sezení jakýmkoli pohybem, i lehkým. Číselný limit nestanovuje.",
    "Kofein v posledních hodinách před spaním může spánek zkracovat. V malé studii ho zkrátil i kofein vypitý 6 hodin před usnutím.",
    "Alkohol před spaním podle studií s hodinkami zvyšuje noční tep a snižuje variabilitu srdečního tepu. Bezpečný limit z toho odvodit nejde.",
    "Lidé s lepší kondicí mívají ve studiích lepší zdravotní výsledky. Jde o souvislost, ne o záruku.",
    "Hodinky ukazují trendy. Neřiď se jednou hodnotou, ale tím, co se opakuje týdny.",
    "Při bolesti na hrudi, mdlobách, dlouhodobě vysokém klidovém tepu nebo jiných potížích jdi k lékaři, ne k aplikaci.",
]


# --- hlavní funkce ----------------------------------------------------------
def build_profile(db, today: date, birth_year: int | None = None, user: dict | None = None) -> dict:
    user = dict(user) if user else {}
    if birth_year and not user.get("birth_year"):
        user["birth_year"] = birth_year
    birth_year = user.get("birth_year")
    p28, p90, p35 = _window(today, 28), _window(today, 90), _window(today, 35)
    # Dny, kdy hodinky nikdo nenosil, se do průměrů nepočítají.
    daily28 = [r for r in load_daily(db, p28) if r.worn]
    daily90 = [r for r in load_daily(db, p90) if r.worn]
    daily35 = [r for r in load_daily(db, p35) if r.worn]
    sleep28, sleep90 = load_sleep(db, p28), load_sleep(db, p90)
    acts90 = load_activities(db, p90)
    age = today.year - birth_year if birth_year else None

    # Bez dat o člověku nic netvrdíme, ať se nedoporučuje na základě prázdných čísel.
    if len(daily90) < MIN_DAYS and len(sleep28) < MIN_NIGHTS and not acts90:
        return {
            "empty": True,
            "message": "Zatím nemám dost dat na profil. Spusť synchronizaci s Garminem a zkus to znovu.",
            "period_days": 28, "archetype": None, "dimensions": [], "strengths": [], "recommendations": [],
            "general_tips": GENERAL_TIPS, "notes": [], "coverage": None,
        }

    first = min([r.date for r in daily90] + [r.date for r in sleep90] + [a.day for a in acts90], default=today)
    span_days = (today - first).days
    # Efektivní okna: počítá se z délky skutečné historie, ne z pevných 28 a 90 dní, jinak by nový uživatel vycházel podhodnocený.
    p_move = _window(today, max(MIN_DAYS, min(28, span_days)))
    p_train = _window(today, max(MIN_SPAN_DAYS, min(90, span_days)))
    acts_move = [a for a in acts90 if a.day >= p_move.start]
    acts_train = [a for a in acts90 if a.day >= p_train.start]
    has_acts = bool(acts90)

    dims = {
        "movement": _movement(daily28, acts_move, p_move, age, has_acts),
        "sleep": _sleep(sleep28, p_move, age),
        "recovery": _recovery(daily28, p28, daily35),
        "training": _training(acts_train, p_train, has_acts),
    }
    _add_vo2(db, dims["training"], today, age, user.get("sex"))
    recs, strengths = _recommendations(dims, daily28, sleep28, p28.end - timedelta(days=7), user.get("goal"))
    archetype = _archetype(acts_train, daily90, p_train, span_days)
    # Plnění doporučení se bere ze stejných dnů jako karta Pohyb, aby si obě místa neprotiřečila.
    mv = {m["key"]: m for m in dims["movement"]["metrics"]}
    if archetype["tier"] is not None:
        archetype["who"] = {
            "aerobic": None if mv["intensity"]["value"] is None else mv["intensity"]["value"] >= BENCH["intensity_good"],
            "strength": None if mv["strength"]["value"] is None else mv["strength"]["value"] >= BENCH["strength_days_good"],
        }

    nights, days_with = len(sleep28), len(daily28)
    if days_with >= 21 and nights >= 14 and span_days >= 56:
        confidence = "vysoká"
    elif days_with >= MIN_DAYS and nights >= MIN_NIGHTS:
        confidence = "střední"
    else:
        confidence = "nízká"
    # Proč spolehlivost není vysoká, říkáno lidsky a konkrétně
    reasons = []
    if days_with < 21:
        reasons.append("Hodinky poslaly data jen z části posledních 4 týdnů, nejspíš je nenosíš dostatečně často.")
    if nights < 14:
        reasons.append("Spánek se zaznamenal jen u části nocí. Pro spolehlivý obraz je potřeba hodinky nosit i na spaní.")
    if span_days < 56:
        reasons.append("Historie dat je zatím krátká, aplikace zná jen posledních pár týdnů.")
    coverage = {"days_with_data": days_with, "days": p28.days, "nights": nights, "activities_90d": len(acts90), "confidence": confidence,
                "reasons": [] if confidence == "vysoká" else reasons}

    week_min = sum(a.duration_s for a in acts90 if a.day > today - timedelta(days=7) and a.type_key not in ("walking", "yoga")) / 60
    personal = build_personal(user, today, week_min if acts90 else None, mv["strength"]["value"] if mv["strength"]["value"] is not None else None)

    notes = [
        f"Orientační přehled z dat hodinek za posledních 28 dní (trénink za 90 dní), stav k {today.day}. {today.month}. {today.year}. "
        "Není to lékařská diagnóza ani rada.",
        "Hodnotím podle zdravých dospělých do 64 let, protože neznám tvůj věk. Věk si můžeš nastavit tlačítkem Nastavit profil." if age is None
        else f"Normy jsou nastavené pro věk {age} let." + (" Pro starší dospělé jsou některé prahy jiné." if age >= 65 else ""),
        "Spánek, jeho fáze, stres a Body Battery hodinky odhadují z tepu a pohybu a mohou se mýlit. Sleduj trendy za týdny, ne jednotlivé dny.",
        "Doporučení vycházejí z velkých studií na lidech. Ukazují souvislosti, ne jistotu pro tebe osobně.",
    ]
    return {
        "period_days": 28,
        "archetype": archetype,
        "dimensions": list(dims.values()),
        "strengths": strengths,
        "recommendations": recs,
        "general_tips": GENERAL_TIPS,
        "notes": notes,
        "coverage": coverage,
        "personal": personal,
    }
