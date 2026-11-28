"""Osobní údaje a cíl, které si uživatel nastaví sám. Nic z toho není povinné a všechno zůstává jen v lokální databázi.

Údaje slouží jen tam, kde mají podklad: věk (odhad maximálního tepu, normy spánku a kroků, normy VO2max),
pohlaví (normy VO2max), výška a váha (BMI, množství bílkovin) a cíl (úprava doporučení).
"""
from __future__ import annotations

from datetime import date

GOALS = {
    "build_muscle": "Nabrat svaly",
    "lose_fat": "Shodit tuk",
    "gain_weight": "Přibrat na váze",
    "lose_weight": "Zhubnout",
}
SEXES = {"male": "Muž", "female": "Žena"}
LIMITS = {"height_cm": (120, 230), "weight_kg": (30, 250)}
MIN_AGE, MAX_AGE = 14, 100

EMPTY = {"birth_year": None, "sex": None, "height_cm": None, "weight_kg": None, "goal": None}


def load_user(db, env_birth_year: int | None = None) -> dict:
    """Údaje z databáze. Rok narození z .env se použije jen tehdy, když ho uživatel v aplikaci nenastavil."""
    out = dict(EMPTY)
    for row in db.execute("SELECT key, value FROM user_profile"):
        k, v = row["key"], row["value"]
        if k in ("birth_year",):
            out[k] = int(v)
        elif k in ("height_cm", "weight_kg"):
            out[k] = float(v)
        elif k in out:
            out[k] = v
    if out["birth_year"] is None:
        out["birth_year"] = env_birth_year
    return out


def validate(data: dict, today: date | None = None) -> dict:
    """Vrátí vyčištěné hodnoty (None = smazat). Neplatná hodnota vyvolá ValueError s textem pro uživatele."""
    today = today or date.today()
    clean: dict = {}
    for key in EMPTY:
        if key not in data:
            continue
        v = data[key]
        if v in (None, ""):
            clean[key] = None
        elif key == "birth_year":
            v = int(v)
            if not today.year - MAX_AGE <= v <= today.year - MIN_AGE:
                raise ValueError(f"Rok narození musí být mezi {today.year - MAX_AGE} a {today.year - MIN_AGE}.")
            clean[key] = v
        elif key == "sex":
            if v not in SEXES:
                raise ValueError("Pohlaví může být muž, žena, nebo nevyplněné.")
            clean[key] = v
        elif key == "goal":
            if v not in GOALS:
                raise ValueError("Neznámý cíl.")
            clean[key] = v
        else:
            v = float(v)
            lo, hi = LIMITS[key]
            if not lo <= v <= hi:
                raise ValueError(f"Hodnota musí být mezi {lo} a {hi}.")
            clean[key] = v
    return clean


def save_user(db, data: dict, today: date | None = None) -> dict:
    clean = validate(data, today)
    for k, v in clean.items():
        if v is None:
            db.execute("DELETE FROM user_profile WHERE key = ?", (k,))
        else:
            db.execute("INSERT OR REPLACE INTO user_profile (key, value) VALUES (?, ?)", (k, str(v)))
    db.commit()
    return clean


def age_of(user: dict, today: date) -> int | None:
    return today.year - user["birth_year"] if user.get("birth_year") else None


def bmi_of(user: dict) -> float | None:
    h, w = user.get("height_cm"), user.get("weight_kg")
    return round(w / ((h / 100) ** 2), 1) if h and w else None
