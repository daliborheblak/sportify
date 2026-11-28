import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

_db_path = Path(os.getenv("DB_PATH", "data/sportify.db"))


def _optional_int(name: str, lo: int, hi: int) -> int | None:
    """Nevyplněná nebo nesmyslná hodnota se ignoruje, aplikace kvůli ní nespadne."""
    try:
        value = int(os.getenv(name, "").strip())
    except ValueError:
        return None
    return value if lo <= value <= hi else None


@dataclass(frozen=True)
class Settings:
    # Klíč z Garmin Connect, Nastavení, Personal API Key. Chovat jako heslo.
    garmin_api_key: str = os.getenv("GARMIN_PERSONAL_API_KEY", "")
    garmin_base_url: str = os.getenv("GARMIN_BASE_URL", "https://personal.connectapi.garmin.com")
    # Přístupový token (platí asi 24 hodin) se ukládá vedle databáze.
    token_file: Path = Path(os.getenv("GARMIN_TOKEN_FILE", str(_db_path.parent / "personal_api_token.json")))
    db_path: Path = _db_path
    # Volitelný rok narození pro profil. Bez něj se použijí normy pro zdravé dospělé do 64 let.
    profile_birth_year: int | None = _optional_int("PROFILE_BIRTH_YEAR", 1900, 2100)
    sync_days: int = int(os.getenv("SYNC_DAYS", "") or "7")


settings = Settings()
