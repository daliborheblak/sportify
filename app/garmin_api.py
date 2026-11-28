"""Tenký klient oficiálního Garmin Connect Personal API (jen čtení, GET).

Postup podle dokumentace a oficiálního klienta:
1. POST na token endpoint s hlavičkou `Authorization: ApiKey <klíč>`.
   Tělo odpovědi je přímo JWT (ne JSON), jeho platnost je v poli `exp`.
2. Data se čtou přes GET s hlavičkou `Authorization: Bearer <token>`.
"""
import base64
import hashlib
import json
import logging
import time
from pathlib import Path

import httpx

from .config import settings

log = logging.getLogger("sportify.garmin")

TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token"
# Token obnovujeme dřív, než vyprší.
REFRESH_MARGIN_S = 300


class GarminApiError(RuntimeError):
    pass


class AuthError(GarminApiError):
    """Klíč je neplatný, vypršel nebo byl zrušen."""


def _jwt_expiration(token: str) -> float:
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return float(json.loads(base64.urlsafe_b64decode(payload))["exp"])
    except (IndexError, KeyError, TypeError, ValueError) as exc:
        raise GarminApiError("Odpověď na výměnu klíče za token nemá očekávaný tvar (JWT).") from exc


class PersonalApiClient:
    def __init__(self, api_key: str, base_url: str, token_file: Path, timeout: float = 30.0):
        if not api_key:
            raise AuthError("Chybí GARMIN_PERSONAL_API_KEY. Doplň ho do souboru .env.")
        self.api_key = api_key
        self.token_file = token_file
        self.http = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout)
        self._fingerprint = hashlib.sha256(f"{base_url}|{api_key}".encode()).hexdigest()
        self._token: str | None = None
        self._exp = 0.0
        self._load_cache()

    # --- token -----------------------------------------------------------------
    def _load_cache(self) -> None:
        try:
            data = json.loads(self.token_file.read_text(encoding="utf-8"))
            if data.get("fingerprint") == self._fingerprint and data["expires_at"] - time.time() > 3600:
                self._token, self._exp = data["access_token"], float(data["expires_at"])
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def _save_cache(self) -> None:
        try:
            self.token_file.parent.mkdir(parents=True, exist_ok=True)
            self.token_file.write_text(
                json.dumps({"fingerprint": self._fingerprint, "access_token": self._token, "expires_at": self._exp}),
                encoding="utf-8",
            )
        except OSError as exc:
            log.warning("Token se nepodařilo uložit do cache: %s", exc)

    def refresh_token(self) -> None:
        resp = self.http.post(TOKEN_PATH, headers={"Accept": "*/*", "Authorization": f"ApiKey {self.api_key}"})
        if resp.status_code in (401, 403):
            raise AuthError(f"Garmin odmítl API klíč (HTTP {resp.status_code}). Je klíč platný a neexpirovaný?")
        if resp.status_code >= 400:
            raise GarminApiError(f"Výměna klíče za token selhala: HTTP {resp.status_code}")
        token = resp.text.strip()
        self._token, self._exp = token, _jwt_expiration(token)
        self._save_cache()

    def _ensure_token(self) -> str:
        if not self._token or self._exp - time.time() < REFRESH_MARGIN_S:
            self.refresh_token()
        assert self._token
        return self._token

    @property
    def token_expires_at(self) -> float:
        self._ensure_token()
        return self._exp

    # --- požadavky -------------------------------------------------------------
    def get(self, path: str, params: dict | None = None):
        """GET s jedním obnovením tokenu při 401 a opakováním při 429 a 5xx. 404 a 204 vrací None."""
        refreshed = False
        for attempt in range(4):
            resp = self.http.get(
                path,
                params=params,
                headers={"Accept": "application/json", "Authorization": f"Bearer {self._ensure_token()}"},
            )
            if resp.status_code == 401 and not refreshed:
                refreshed = True
                self.refresh_token()
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt < 3:
                    wait = float(resp.headers.get("Retry-After", 0) or 0) or 2 ** (attempt + 1)
                    log.warning("HTTP %s na %s, čekám %.0f s", resp.status_code, path, wait)
                    time.sleep(wait)
                    continue
            if resp.status_code in (204, 404):
                return None
            if resp.status_code in (401, 403):
                raise AuthError(f"Přístup odepřen (HTTP {resp.status_code}) na {path}")
            if resp.status_code >= 400:
                raise GarminApiError(f"HTTP {resp.status_code} na {path}: {resp.text[:200]}")
            return resp.json() if resp.content else None
        raise GarminApiError(f"Požadavek na {path} se nepodařilo dokončit.")


def login() -> PersonalApiClient:
    return PersonalApiClient(settings.garmin_api_key, settings.garmin_base_url, settings.token_file)
