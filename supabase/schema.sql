-- Schéma Sportify pro Supabase (Postgres). Spusť celé jednou v SQL Editoru projektu.
-- Tabulky odpovídají SQLite v app/db.py, aby výpočty v Pythonu zůstaly beze změny.
-- Data vidí jen účty zapsané v tabulce owners (viz konec souboru), ostatní nic, ani když se zaregistrují.

-- --- data z Garminu (zapisuje jen synchronizace přes servisní klíč) ----------
create table if not exists daily_summary (
    date                 text primary key,
    steps                double precision,
    resting_hr           double precision,
    avg_stress           double precision,
    body_battery_high    double precision,
    body_battery_low     double precision,
    body_battery_at_wake double precision,
    calories             double precision,
    raw_json             text
);

create table if not exists sleep (
    date          text primary key,
    sleep_seconds double precision,
    deep_seconds  double precision,
    light_seconds double precision,
    rem_seconds   double precision,
    awake_seconds double precision,
    sleep_score   double precision,
    raw_json      text
);

create table if not exists hrv (
    date           text primary key,
    last_night_avg double precision,
    weekly_avg     double precision,
    status         text,
    raw_json       text
);

create table if not exists activities (
    id                    bigint primary key,
    start_time            text not null,
    type_key              text,
    name                  text,
    duration_s            double precision,
    distance_m            double precision,
    avg_hr                double precision,
    max_hr                double precision,
    calories              double precision,
    avg_speed_mps         double precision,
    elevation_gain_m      double precision,
    aerobic_te            double precision,
    anaerobic_te          double precision,
    training_effect_label text,
    training_load         double precision,
    vo2max                double precision,
    total_sets            double precision,
    active_sets           double precision,
    total_reps            double precision,
    hr_zone1_s            double precision,
    hr_zone2_s            double precision,
    hr_zone3_s            double precision,
    hr_zone4_s            double precision,
    hr_zone5_s            double precision,
    raw_json              text
);
create index if not exists idx_activities_start on activities(start_time);
create index if not exists idx_activities_type on activities(type_key);

create table if not exists exercise_summaries (
    activity_id   bigint not null references activities(id) on delete cascade,
    idx           bigint not null,
    category      text,
    sub_category  text,
    sets          double precision,
    reps          double precision,
    volume_kg     double precision,
    max_weight_kg double precision,
    duration_s    double precision,
    raw_json      text,
    primary key (activity_id, idx)
);

create table if not exists activity_series (
    activity_id bigint primary key references activities(id) on delete cascade,
    series_json text not null
);

create table if not exists sync_log (
    id          bigint primary key,
    started_at  text not null,
    finished_at text,
    ok          bigint,
    message     text
);

-- Hotové výpočty (dnešek, týden, profil, týdenní souhrny). Počítá je synchronizace.
create table if not exists snapshots (
    key         text primary key,
    data        jsonb not null,
    computed_at timestamptz not null default now()
);

-- --- data, která zapisuje uživatel z aplikace ---------------------------------
create table if not exists feedback (
    day        text primary key,
    rec_kind   text,
    helpful    bigint not null,
    created_at text not null
);
create table if not exists goals (
    key    text primary key,
    target double precision not null
);
create table if not exists unwell (
    day text primary key
);
create table if not exists user_profile (
    key   text primary key,
    value text not null
);
-- vstupy na kartu Multisport (studentská karta má 4 vstupy za kalendářní měsíc)
create table if not exists multisport (
    id         bigint generated always as identity primary key,
    day        date not null,
    created_at timestamptz not null default now()
);
create index if not exists multisport_day on multisport (day);
create or replace function public.multisport_limit() returns trigger
language plpgsql set search_path = public as $$
begin
    if (select count(*) from multisport
        where day >= date_trunc('month', new.day)::date
          and day < (date_trunc('month', new.day) + interval '1 month')::date) >= 4 then
        raise exception 'multisport_limit: v tomto měsíci jsou už všechny 4 vstupy využité';
    end if;
    return new;
end $$;
drop trigger if exists multisport_limit on multisport;
create trigger multisport_limit before insert on multisport for each row execute function public.multisport_limit();

-- --- jen pro synchronizaci (cache tokenu Garminu), z aplikace nečitelné ---------
create table if not exists job_state (
    key   text primary key,
    value text not null
);

-- --- kdo smí data vidět ------------------------------------------------------
create table if not exists owners (
    user_id uuid primary key references auth.users(id) on delete cascade
);

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.owners where user_id = auth.uid());
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- --- oprávnění a Row Level Security ------------------------------------------
do $$
declare
    t text;
    read_only text[] := array['daily_summary', 'sleep', 'hrv', 'activities', 'exercise_summaries',
                              'activity_series', 'sync_log', 'snapshots'];
    writable  text[] := array['feedback', 'goals', 'unwell', 'user_profile', 'multisport'];
begin
    foreach t in array read_only || writable || array['job_state', 'owners'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from anon, authenticated', t);
        execute format('grant all on public.%I to service_role', t);
    end loop;

    foreach t in array read_only loop
        execute format('grant select on public.%I to authenticated', t);
        execute format('drop policy if exists owner_read on public.%I', t);
        execute format('create policy owner_read on public.%I for select to authenticated using (public.is_owner())', t);
    end loop;

    foreach t in array writable loop
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('drop policy if exists owner_all on public.%I', t);
        execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
    end loop;
end $$;

grant select on public.owners to authenticated;
drop policy if exists own_row on public.owners;
create policy own_row on public.owners for select to authenticated using (user_id = auth.uid());
-- job_state nemá žádnou politiku: čte a zapisuje ho jen servisní klíč.

-- --- soukromé úložiště pro týdenní zálohy ------------------------------------
insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

-- --- po vytvoření svého účtu (Authentication > Users > Add user) spusť: -------
-- insert into owners (user_id) select id from auth.users where email = 'tvuj@email';
