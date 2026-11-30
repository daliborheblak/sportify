-- Počítadlo vstupů na kartu Multisport (studentská karta má 4 vstupy za kalendářní měsíc).
-- Pro databázi založenou dřív: celé to vlož do SQL Editoru v Supabase a spusť. Opakované spuštění nevadí.
-- (Totéž je i v schema.sql, nová instalace tenhle soubor nepotřebuje.)

create table if not exists multisport (
    id         bigint generated always as identity primary key,
    day        date not null,
    created_at timestamptz not null default now()
);
create index if not exists multisport_day on multisport (day);

-- Pojistka v databázi: pátý vstup ve stejném měsíci se nezapíše ani při dvojím klepnutí.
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

-- Kontrola vlastníka (stejná jako v schema.sql). Kdyby v databázi chyběla, vytvoří se tady.
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.owners where user_id = auth.uid());
$$;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

alter table public.multisport enable row level security;
revoke all on public.multisport from anon, authenticated;
grant all on public.multisport to service_role;
grant select, insert, update, delete on public.multisport to authenticated;
drop policy if exists owner_all on public.multisport;
create policy owner_all on public.multisport for all to authenticated using (public.is_owner()) with check (public.is_owner());
