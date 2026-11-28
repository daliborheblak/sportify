"""Doporučení podle osobních údajů a cíle. Čísla vycházejí z rešerše v docs/BENCHMARKS.md (sekce goals).

U každé položky je řečeno, jak silný je podklad: guideline (oficiální doporučení), consensus (shoda odborníků nebo přehledový článek)
a heuristic (orientační pravidlo bez přesného prahu). Nic z toho není lékařská rada.
"""
from __future__ import annotations

from .user_profile import GOALS, age_of, bmi_of

# --- čísla (zdroje v docs/BENCHMARKS.md) --------------------------------------
PROTEIN_GAIN = (1.6, 2.2)      # g/kg/den: Morton 2018 (bod zlomu 1,62, CI 1,03 až 2,20), ISSN 2017 (1,4 až 2,0), Iraki 2019
PROTEIN_LOSS = (1.6, 2.4)      # g/kg/den při hubnutí: syntéza ISSN 2017, Helms 2014, Morton 2018 (střední jistota)
PROTEIN_OLDER_MIN = 1.2        # g/kg/den od 65 let při cvičení: PROT-AGE, Bauer 2013
LOSS_RATE_PCT = (0.5, 1.0)     # % váhy týdně: Helms 2014, ISSN 2017 (Garthe 2011: pomalejší lépe šetří svaly)
GAIN_RATE_PCT = (0.25, 0.5)    # % váhy týdně: Iraki 2019
SURPLUS_PCT = (10, 20)         # % nad udržovací příjem pro začátečníky a středně pokročilé: Iraki 2019
ACSM_MODERATE_MIN = 150        # min/týden: ACSM 2009 (prevence přibírání, malý úbytek)
ACSM_CLINICAL_MIN = 250        # min/týden: ACSM 2009 (klinicky významný úbytek)
UNDERWEIGHT_BMI = 18.5

BMI_LABELS = [(18.5, "podváha"), (25, "zdravé rozmezí"), (30, "nadváha"), (999, "obezita")]


def bmi_label(bmi: float) -> str:
    return next(label for limit, label in BMI_LABELS if bmi < limit)


def _cz(x: float, d: int = 1) -> str:
    s = f"{x:.{d}f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s.replace(".", ",")


def _item(title: str, detail: str, basis: str, source: str) -> dict:
    return {"title": title, "detail": detail, "basis": basis, "source": source}


def _protein(lo: float, hi: float, weight: float | None, age: int | None, bmi: float | None) -> str:
    if age is not None and age >= 65:
        lo, hi = max(lo, PROTEIN_OLDER_MIN), max(PROTEIN_OLDER_MIN, min(hi, 1.6))
    if bmi is not None and bmi >= 30:
        hi = lo      # u vyšší váhy stačí spodní hranice, jinak by číslo vycházelo zbytečně velké
    if weight:
        grams = f"{round(weight * lo / 5) * 5} až {round(weight * hi / 5) * 5} g" if hi > lo else f"zhruba {round(weight * lo / 5) * 5} g"
        return f"{grams} bílkovin denně ({_cz(lo)}{'' if hi == lo else ' až ' + _cz(hi)} g na kg váhy)"
    return f"{_cz(lo)}{'' if hi == lo else ' až ' + _cz(hi)} g bílkovin na kg váhy denně (po zadání váhy to přepočítám na gramy)"


def build_personal(user: dict, today, weekly_active_min: float | None = None, strength_days: float | None = None) -> dict | None:
    """Karta 'Tvůj cíl a údaje'. None, když uživatel nic nenastavil."""
    if not any(user.get(k) for k in ("birth_year", "sex", "height_cm", "weight_kg", "goal")):
        return None
    age = age_of(user, today)
    bmi = bmi_of(user)
    goal = user.get("goal")
    weight = user.get("weight_kg")
    warnings: list[str] = []
    items: list[dict] = []
    notes = ["Pokud jsi těhotná nebo kojíš, tato doporučení pro tebe neplatí. Poraď se s lékařem.",
             "BMI je jen orientační screening a posuzuje se spolu s dalšími údaji (CDC)."]

    if age is not None and age < 18:
        warnings.append("Doporučení k hmotnosti a jídlu jsou pro dospělé. Do 18 let se o nich poraď s lékařem.")
        goal_items = False
    else:
        goal_items = goal is not None
    if goal in ("lose_fat", "lose_weight") and bmi is not None and bmi < UNDERWEIGHT_BMI:
        warnings.append("Podle výšky a váhy máš BMI pod 18,5 (podváha), proto hubnutí nedoporučujeme. Poraď se s lékařem nebo nutričním terapeutem.")
        goal_items = False
    if goal == "gain_weight" and bmi is not None and bmi >= 30:
        warnings.append("Podle výšky a váhy máš BMI nad 30. Cíl přibrat na váze zvaž s lékařem, často dává smysl spíš nabírat svaly při stabilní váze.")

    if goal_items:
        gain_prot = _protein(*PROTEIN_GAIN, weight, age, bmi)
        loss_prot = _protein(*PROTEIN_LOSS, weight, age, bmi)
        strength_now = f" Teď máš v průměru {_cz(strength_days)} silového dne týdně." if strength_days is not None else ""
        if goal in ("build_muscle", "gain_weight"):
            items.append(_item("Silový trénink aspoň 2× týdně",
                               "Každou svalovou skupinu trénuj aspoň dvakrát týdně, ať už celotělově, nebo v rozdělení." + strength_now,
                               "consensus", "WHO 2020, Schoenfeld 2016"))
            items.append(_item("Bílkoviny", f"Cíl je {gain_prot}. Rozlož je do několika jídel.", "consensus", "Morton 2018, ISSN 2017, Iraki 2019"))
            rate = f"{_cz(weight * GAIN_RATE_PCT[0] / 100, 2)} až {_cz(weight * GAIN_RATE_PCT[1] / 100, 2)} kg týdně" if weight else "0,25 až 0,5 % váhy týdně"
            items.append(_item("Mírný přebytek energie",
                               f"Stačí jíst zhruba {SURPLUS_PCT[0]} až {SURPLUS_PCT[1]} % nad svůj udržovací příjem. Přibývat by mělo asi {rate}. "
                               "Hlídej váhu v průměru za 2 až 3 týdny a podle toho uprav jídlo. Větší přebytek znamená hlavně víc tuku.",
                               "consensus", "Iraki 2019, Slater 2019 (přehledové články, ne pokusy)"))
            if goal == "build_muscle":
                items.append(_item("Objem tréninku",
                                   "Víc sérií na svalovou skupinu znamená víc růstu, s klesajícím výnosem. Často se uvádí zhruba 10 sérií týdně a víc, "
                                   "pokud to regenerace dovolí. Přesný práh studie nepotvrdily.",
                                   "heuristic", "Schoenfeld 2017"))
            items.append(_item("Běh a svaly",
                               "Podle novější metaanalýzy běh svalům růst nebrzdí. Těžké nohy a výbušné cviky ale dej aspoň 3 hodiny od náročného běhu, "
                               "nebo na jiný den.", "heuristic", "Schumann 2022 (pro výbušnou sílu), Wilson 2012"))
        else:   # lose_fat, lose_weight
            rate = (f"{_cz(weight * LOSS_RATE_PCT[0] / 100, 2)} až {_cz(weight * LOSS_RATE_PCT[1] / 100, 2)} kg týdně" if weight
                    else "0,5 až 1 % váhy týdně")
            items.append(_item("Hubni pomalu",
                               f"Rozumné tempo je asi {rate}. U štíhlejších bývá lepší spíš pomalejší, protože lépe šetří svaly. "
                               "Hlídej váhu v průměru za 2 až 3 týdny a podle toho uprav jídlo.",
                               "consensus", "Helms 2014, ISSN 2017, Garthe 2011"))
            minutes = (f" Teď máš za posledních 7 dní zhruba {round(weekly_active_min)} minut." if weekly_active_min is not None else "")
            items.append(_item("Pohyb",
                               f"Pro mírný úbytek se uvádí {ACSM_MODERATE_MIN} až {ACSM_CLINICAL_MIN} minut středně intenzivního pohybu týdně, "
                               f"pro výraznější přes {ACSM_CLINICAL_MIN} minut.{minutes}",
                               "consensus", "ACSM 2009"))
            items.append(_item("Silový trénink drží svaly",
                               "Při hubnutí zařaď silový trénink 2× až 3× týdně. Pomáhá zbavovat se tuku, ne svalů." + strength_now,
                               "consensus", "Cava 2017, ISSN 2017 (část důkazů je z jiných skupin lidí)"))
            items.append(_item("Bílkoviny", f"Při hubnutí pomáhá {loss_prot}. Pomáhají šetřit svaly.", "consensus", "ISSN 2017, Helms 2014, Morton 2018"))
            items.append(_item("Žádné extrémní diety",
                               "Velmi nízký příjem energie není pro zdravé sportující lidi vhodný. Dlouhodobě nízký příjem může zhoršit regeneraci i zdraví.",
                               "consensus", "ISSN 2017, IOC (RED-S) 2018"))
    if age is not None and age >= 65:
        notes.append("Od 65 let se u bílkovin uvádí aspoň 1,2 g na kg váhy při cvičení. Při onemocnění ledvin se o bílkovinách poraď s lékařem.")

    return {
        "goal": goal, "goal_label": GOALS.get(goal), "age": age, "sex": user.get("sex"),
        "height_cm": user.get("height_cm"), "weight_kg": weight,
        "bmi": bmi, "bmi_label": bmi_label(bmi) if bmi else None,
        "missing": [name for name, key in (("váhu", "weight_kg"), ("výšku", "height_cm")) if goal and not user.get(key)],
        "items": items, "warnings": warnings, "notes": notes,
    }


# --- krátké věty pro denního trenéra -----------------------------------------
def coach_goal_tips(user: dict, today, last7_min: float, last7_strength: int, light: bool) -> list[str]:
    """Nejvýš pár vět, které trenér přidá do tooltipu. Žádná nová čísla, jen ta z build_personal."""
    goal = user.get("goal")
    age = age_of(user, today)
    bmi = bmi_of(user)
    if not goal or (age is not None and age < 18):
        return []
    if goal in ("lose_fat", "lose_weight") and bmi is not None and bmi < UNDERWEIGHT_BMI:
        return []
    weight = user.get("weight_kg")
    tips: list[str] = []
    if goal in ("build_muscle", "gain_weight"):
        tips.append(f"Cíl {GOALS[goal].lower()}: dnes nezapomeň na dost jídla. Cílem je {_protein(*PROTEIN_GAIN, weight, age, bmi)}.")
    if goal in ("lose_fat", "lose_weight"):
        if light:
            tips.append("Při hubnutí se regenerace zhoršuje. Pokud ti signály říkají lehčí den, nenahrazuj ho dalším cvičením.")
        if goal == "lose_weight" and last7_min < ACSM_MODERATE_MIN:
            tips.append(f"Za posledních 7 dní máš {round(last7_min)} minut pohybu, pro úbytek se uvádí {ACSM_MODERATE_MIN} až {ACSM_CLINICAL_MIN}.")
        if goal == "lose_fat":
            tips.append(f"Cíl shodit tuk: drž silový trénink a bílkoviny, ať ubývá tuk a ne svaly. Cílem je {_protein(*PROTEIN_LOSS, weight, age, bmi)}.")
    return tips


# --- VO2max normy -----------------------------------------------------------
# FRIEND registr, treadmill, aktualizace 2022 (Kaminsky, Mayo Clin Proc 2022). POZOR: čísla jsem měl jen ze sekundárního zdroje
# a potvrdila se jediná hodnota (muži 30 až 39, medián 39,7). Proto se používají jen jako hrubé pásmo. P20, P50, P80.
VO2_NORMS = {
    "male": {20: (35.2, 46.5, 54.5), 30: (29.8, 39.7, 50.0), 40: (26.7, 35.3, 45.2), 50: (22.2, 29.2, 38.3), 60: (18.5, 24.6, 32.0), 70: (15.9, 20.6, 25.9)},
    "female": {20: (27.2, 36.6, 44.8), 30: (21.9, 28.3, 37.0), 40: (19.7, 25.7, 33.0), 50: (18.5, 22.9, 28.4), 60: (15.4, 19.6, 24.3), 70: (14.0, 17.2, 20.8)},
}


def vo2_band(vo2: float, age: int | None, sex: str | None) -> str | None:
    """Hrubé pásmo pro věk a pohlaví, nebo None, když chybí údaje nebo věk mimo 20 až 79."""
    if age is None or sex not in VO2_NORMS or not 20 <= age <= 79:
        return None
    p20, _p50, p80 = VO2_NORMS[sex][age // 10 * 10]
    return "nižší než u většiny vrstevníků" if vo2 < p20 else "nadprůměrná" if vo2 >= p80 else "běžná pro tvůj věk"


def max_hr_from_age(age: int) -> int:
    """Tanaka 2001: 208 − 0,7 × věk. Průměr pro skupinu, u jednotlivce se může lišit o 10 a víc tepů."""
    return round(208 - 0.7 * age)
