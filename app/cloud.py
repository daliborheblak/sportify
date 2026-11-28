"""Synchronizace v GitHub Actions: Supabase -> dočasná SQLite -> Garmin + výpočty -> Supabase.

Výpočetní moduly pracují nad SQLite, proto se data na chvíli stáhnou do dočasné databáze,
proběhne stávající synchronizace a výpočty a změněné řádky se zapíšou zpět.

Použití:
    python -m app.cloud                     # běžná synchronizace (posledních SYNC_DAYS dní)
    python -m app.cloud --days 365          # delší období
    python -m app.cloud --import-db data/sportify.db   # jednorázový přenos lokální databáze

Potřebné proměnné prostředí: SUPABASE_URL, SUPABASE_SERVICE_KEY, GARMIN_PERSONAL_API_KEY.
Pozor: logy GitHub Actions jsou u veřejného repozitáře veřejné. Nic osobního se proto nevypisuje.
"""
from __future__ import annotations

import argparse
import logging
import os
import sqlite3
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx

from . import db as dbmod
from .config import settings

log = logging.getLogger("sportify.cloud")

# Tabulky a jejich primární klíče. Pořadí je pořadí zápisu (rodiče před potomky).
KEYS: dict[str, tuple[str, ...]] = {
    "daily_summary": ("date",),
    "sleep": ("date",),
    "hrv": ("date",),
    "activities": ("id",),
    "exercise_summaries": ("activity_id", "idx"),
    "activity_series": ("activity_id",),
    "sync_log": ("id",),
    "feedback": ("day",),
    "goals": ("key",),
    "unwell": ("day",),
    "user_profile": ("key",),
}
# Co zapisuje synchronizace. Tabulky uživatele (zpětná vazba, cíle, nemoc, profil) se jen čtou,
# aby synchronizace nepřepsala, co uživatel mezitím změnil v telefonu.
SYNC_TABLES = ("daily_summary", "sleep", "hrv", "activities", "exercise_summaries", "activity_series", "sync_log")
USER_TABLES = ("feedback", "goals", "unwell", "user_profile")

BATCH = 200
PAGE = 1000
KEEP_SYNC_LOG = 1000
BACKUP_BUCKET = "backups"
BACKUP_EVERY_DAYS = 7
BACKUP_KEEP = 8


class Supabase:
    """Tenký klient REST API Supabase (PostgREST a Storage) se servisním klíčem."""

    def __init__(self, url: str, key: str, timeout: float = 60.0):
        if not url or not key:
            raise SystemExit("Chybí SUPABASE_URL nebo SUPABASE_SERVICE_KEY.")
        headers = {"apikey": key}
        # Starší klíč service_role je JWT a posílá se i jako Bearer. Nový sb_secret_ klíč stačí v hlavičce apikey.
        if key.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {key}"
        self.http = httpx.Client(base_url=url.rstrip("/"), headers=headers, timeout=timeout)

    @staticmethod
    def _check(resp: httpx.Response, what: str) -> httpx.Response:
        if resp.status_code >= 400:
            # Text chyby od Supabase neobsahuje data řádků, jen popis problému.
            raise RuntimeError(f"Supabase {what}: HTTP {resp.status_code} {resp.text[:300]}")
        return resp

    def select_all(self, table: str, order: str) -> list[dict]:
        rows: list[dict] = []
        while True:
            resp = self._check(self.http.get(
                f"/rest/v1/{table}", params={"select": "*", "order": order, "limit": PAGE, "offset": len(rows)}), f"čtení {table}")
            page = resp.json()
            rows.extend(page)
            if len(page) < PAGE:
                return rows

    def select_eq(self, table: str, column: str, value: str) -> list[dict]:
        return self._check(self.http.get(f"/rest/v1/{table}", params={"select": "*", column: f"eq.{value}"}), f"čtení {table}").json()

    def upsert(self, table: str, rows: list[dict], on_conflict: tuple[str, ...]) -> None:
        for i in range(0, len(rows), BATCH):
            self._check(self.http.post(
                f"/rest/v1/{table}", params={"on_conflict": ",".join(on_conflict)}, json=rows[i:i + BATCH],
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"}), f"zápis {table}")

    def delete(self, table: str, filters: dict[str, str]) -> None:
        self._check(self.http.delete(f"/rest/v1/{table}", params=filters, headers={"Prefer": "return=minimal"}), f"mazání {table}")

    def storage_list(self, bucket: str) -> list[dict]:
        resp = self._check(self.http.post(f"/storage/v1/object/list/{bucket}",
                                          json={"prefix": "", "limit": 1000, "sortBy": {"column": "name", "order": "asc"}}), "výpis záloh")
        return resp.json()

    def storage_upload(self, bucket: str, name: str, data: bytes) -> None:
        self._check(self.http.post(f"/storage/v1/object/{bucket}/{name}", content=data,
                                   headers={"Content-Type": "application/octet-stream", "x-upsert": "true"}), "nahrání zálohy")

    def storage_delete(self, bucket: str, names: list[str]) -> None:
        self._check(self.http.request("DELETE", f"/storage/v1/object/{bucket}", json={"prefixes": names}), "mazání záloh")


def from_env() -> Supabase:
    return Supabase(os.getenv("SUPABASE_URL", ""), os.getenv("SUPABASE_SERVICE_KEY", ""))


# --- SQLite <-> Supabase -------------------------------------------------------
def _columns(conn: sqlite3.Connection, table: str) -> list[str]:
    return [r[1] for r in conn.execute(f"PRAGMA table_info({table})")]


def table_state(conn: sqlite3.Connection, table: str) -> dict[tuple, tuple]:
    """{primární klíč: celý řádek} pro porovnání před a po synchronizaci."""
    cols = _columns(conn, table)
    key_idx = [cols.index(k) for k in KEYS[table]]
    out = {}
    for row in conn.execute(f"SELECT * FROM {table}"):
        row = tuple(row)
        out[tuple(row[i] for i in key_idx)] = row
    return out


def pull(sb: Supabase, conn: sqlite3.Connection) -> None:
    for table, keys in KEYS.items():
        cols = _columns(conn, table)
        rows = sb.select_all(table, ",".join(keys))
        conn.executemany(
            f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
            [tuple(r.get(c) for c in cols) for r in rows],
        )
        log.info("Načteno %s: %d řádků", table, len(rows))
    conn.commit()


def push_changes(sb: Supabase, conn: sqlite3.Connection, before: dict[str, dict], tables=SYNC_TABLES) -> None:
    """Zapíše nové a změněné řádky, smaže zmizelé. Potomci se mažou před rodiči."""
    after = {t: table_state(conn, t) for t in tables}
    for table in reversed(tables):
        gone = set(before.get(table, {})) - set(after[table])
        for key in gone:
            sb.delete(table, {k: f"eq.{v}" for k, v in zip(KEYS[table], key)})
        if gone:
            log.info("Smazáno %s: %d řádků", table, len(gone))
    for table in tables:
        cols = _columns(conn, table)
        old = before.get(table, {})
        changed = [dict(zip(cols, row)) for key, row in after[table].items() if old.get(key) != row]
        if changed:
            sb.upsert(table, changed, KEYS[table])
            log.info("Zapsáno %s: %d řádků", table, len(changed))


def push_snapshots(sb: Supabase, conn: sqlite3.Connection, today: date) -> None:
    from .snapshots import build_all   # import až tady: výpočty nejsou potřeba pro import databáze
    now = datetime.now(timezone.utc).isoformat()
    rows = [{"key": k, "data": v, "computed_at": now} for k, v in build_all(conn, today).items()]
    sb.upsert("snapshots", rows, ("key",))
    log.info("Uloženo %d výpočtů", len(rows))


def prune_sync_log(sb: Supabase, conn: sqlite3.Connection) -> None:
    row = conn.execute("SELECT MAX(id) FROM sync_log").fetchone()
    if row[0] and row[0] > KEEP_SYNC_LOG:
        sb.delete("sync_log", {"id": f"lt.{row[0] - KEEP_SYNC_LOG}"})


# --- token Garminu (platí asi 24 hodin, aby se klíč neměnil za token při každém běhu) -------
def restore_token(sb: Supabase) -> None:
    data = sb.select_eq("job_state", "key", "garmin_token")
    if data:
        settings.token_file.write_text(data[0]["value"], encoding="utf-8")


def save_token(sb: Supabase) -> None:
    try:
        value = settings.token_file.read_text(encoding="utf-8")
    except OSError:
        return
    sb.upsert("job_state", [{"key": "garmin_token", "value": value}], ("key",))


# --- týdenní záloha do soukromého úložiště Supabase ------------------------------------------
def weekly_backup(sb: Supabase, conn: sqlite3.Connection, today: date, workdir: Path) -> str | None:
    names = sorted(o["name"] for o in sb.storage_list(BACKUP_BUCKET) if o.get("name", "").endswith(".db"))
    if names:
        try:
            last = date.fromisoformat(names[-1].removeprefix("sportify-").removesuffix(".db"))
            if today - last < timedelta(days=BACKUP_EVERY_DAYS):
                return None
        except ValueError:
            pass
    path = workdir / f"sportify-{today.isoformat()}.db"
    dest = sqlite3.connect(path)
    with dest:
        conn.backup(dest)
    dest.close()
    sb.storage_upload(BACKUP_BUCKET, path.name, path.read_bytes())
    names.append(path.name)
    old = sorted(set(names))[:-BACKUP_KEEP]
    if old:
        sb.storage_delete(BACKUP_BUCKET, old)
    return path.name


# --- hlavní běhy -------------------------------------------------------------------------------
def _use_workdir(workdir: Path) -> None:
    object.__setattr__(settings, "db_path", workdir / "sportify.db")
    object.__setattr__(settings, "token_file", workdir / "personal_api_token.json")


def run_job(days: int | None = None) -> int:
    from .sync import run_sync
    sb = from_env()
    today = date.today()
    with tempfile.TemporaryDirectory() as tmp:
        workdir = Path(tmp)
        _use_workdir(workdir)
        dbmod.init_db()
        conn = dbmod.connect()
        try:
            pull(sb, conn)
            before = {t: table_state(conn, t) for t in SYNC_TABLES}
            restore_token(sb)
            message = run_sync(days)
            ok = not message.startswith("Chyba")
            # Text výsledku obsahuje jen počty a popis chyby, ne data.
            log.info("Výsledek: %s", message.split(" | ")[0] if ok else message)
            save_token(sb)
            push_changes(sb, conn, before)
            push_snapshots(sb, conn, today)
            prune_sync_log(sb, conn)
            name = weekly_backup(sb, conn, today, workdir)
            if name:
                log.info("Záloha uložena: %s", name)
        finally:
            conn.close()
    # Neúspěšný běh skončí chybou, GitHub o tom pošle e-mail.
    return 0 if ok else 1


def import_db(path: Path) -> int:
    """Jednorázově nahraje lokální SQLite (včetně cílů, zpětné vazby a profilu) do Supabase."""
    if not path.is_file():
        raise SystemExit(f"Soubor {path} neexistuje.")
    sb = from_env()
    src = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    with tempfile.TemporaryDirectory() as tmp:
        _use_workdir(Path(tmp))
        dbmod.init_db()
        conn = dbmod.connect()
        try:
            src.backup(conn)          # kopie, ať se do původního souboru nic nezapíše
            dbmod.init_db()           # doplní tabulky, které starší databáze ještě neměla
            counts = {}
            for table in KEYS:
                if table == "sync_log":
                    continue   # čísla záznamů by se srazila s historií synchronizací v cloudu, stará historie není potřeba
                cols = _columns(conn, table)
                rows = [dict(zip(cols, tuple(r))) for r in conn.execute(f"SELECT * FROM {table}")]
                if rows:
                    sb.upsert(table, rows, KEYS[table])
                counts[table] = len(rows)
            for t, n in counts.items():
                print(f"{t}: {n}")
        finally:
            conn.close()
            src.close()
        # Výpočty z toho, co je teď v Supabase (stará data plus to, co už stáhla synchronizace).
        fresh = Path(tmp) / "fresh"
        fresh.mkdir()
        _use_workdir(fresh)
        dbmod.init_db()
        conn = dbmod.connect()
        try:
            pull(sb, conn)
            push_snapshots(sb, conn, date.today())
        finally:
            conn.close()
    print("Hotovo. Počty řádků porovnej v Supabase (Table Editor).")
    return 0


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")   # čeština i v konzoli Windows
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)   # nevypisovat adresy dotazů do veřejného logu
    parser = argparse.ArgumentParser(description="Synchronizace Sportify se Supabase")
    parser.add_argument("--days", type=int, default=None, help="Kolik posledních dní stáhnout z Garminu")
    parser.add_argument("--import-db", type=Path, default=None, help="Nahrát lokální SQLite do Supabase")
    args = parser.parse_args(argv)
    if args.import_db:
        return import_db(args.import_db)
    return run_job(args.days)


if __name__ == "__main__":
    sys.exit(main())
