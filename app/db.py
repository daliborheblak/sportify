import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS daily_summary (
    date                TEXT PRIMARY KEY,
    steps               INTEGER,
    resting_hr          INTEGER,
    avg_stress          INTEGER,
    body_battery_high   INTEGER,
    body_battery_low    INTEGER,
    body_battery_at_wake INTEGER,
    calories            INTEGER,
    raw_json            TEXT
);

CREATE TABLE IF NOT EXISTS sleep (
    date          TEXT PRIMARY KEY,
    sleep_seconds INTEGER,
    deep_seconds  INTEGER,
    light_seconds INTEGER,
    rem_seconds   INTEGER,
    awake_seconds INTEGER,
    sleep_score   INTEGER,
    raw_json      TEXT
);

CREATE TABLE IF NOT EXISTS hrv (
    date            TEXT PRIMARY KEY,
    last_night_avg  INTEGER,
    weekly_avg      INTEGER,
    status          TEXT,
    raw_json        TEXT
);

CREATE TABLE IF NOT EXISTS activities (
    id                    INTEGER PRIMARY KEY,
    start_time            TEXT NOT NULL,
    type_key              TEXT,
    name                  TEXT,
    duration_s            REAL,
    distance_m            REAL,
    avg_hr                INTEGER,
    max_hr                INTEGER,
    calories              INTEGER,
    avg_speed_mps         REAL,
    elevation_gain_m      REAL,
    aerobic_te            REAL,
    anaerobic_te          REAL,
    training_effect_label TEXT,
    training_load         REAL,
    vo2max                REAL,
    total_sets            INTEGER,
    active_sets           INTEGER,
    total_reps            INTEGER,
    hr_zone1_s            REAL,
    hr_zone2_s            REAL,
    hr_zone3_s            REAL,
    hr_zone4_s            REAL,
    hr_zone5_s            REAL,
    raw_json              TEXT
);
CREATE INDEX IF NOT EXISTS idx_activities_start ON activities(start_time);
CREATE INDEX IF NOT EXISTS idx_activities_type  ON activities(type_key);

-- Personal API vrací u silových aktivit souhrn za cvik, ne jednotlivé série.
CREATE TABLE IF NOT EXISTS exercise_summaries (
    activity_id   INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    idx           INTEGER NOT NULL,
    category      TEXT,
    sub_category  TEXT,
    sets          INTEGER,
    reps          INTEGER,
    volume_kg     REAL,
    max_weight_kg REAL,
    duration_s    REAL,
    raw_json      TEXT,
    PRIMARY KEY (activity_id, idx)
);

-- Průběh tepu a tempa z FIT souboru, stahuje se líně při otevření detailu aktivity.
CREATE TABLE IF NOT EXISTS activity_series (
    activity_id INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
    series_json TEXT NOT NULL
);

-- Zpětná vazba k doporučení (jedna za den), cíle a dny, kdy se uživatel necítil dobře.
CREATE TABLE IF NOT EXISTS feedback (
    day        TEXT PRIMARY KEY,
    rec_kind   TEXT,
    helpful    INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS goals (
    key    TEXT PRIMARY KEY,
    target REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS unwell (
    day TEXT PRIMARY KEY
);

-- Osobní údaje a cíl nastavené uživatelem (nepovinné, jen lokálně).
CREATE TABLE IF NOT EXISTS user_profile (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    ok          INTEGER,
    message     TEXT
);
"""


def connect() -> sqlite3.Connection:
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(settings.db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(SCHEMA)
