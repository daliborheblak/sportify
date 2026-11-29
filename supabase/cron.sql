-- Spolehlivé hodinové spouštění synchronizace.
-- Plánované běhy na GitHubu jsou jen "best effort" a u nových repozitářů se často zpozdí nebo vynechají.
-- Supabase proto každou hodinu sám požádá GitHub o spuštění workflow Synchronizace (sync.yml).
--
-- Postup (SQL Editor v Supabase):
-- 1. Jednou ulož GitHub token do trezoru (Vault). Použij stejný fine-grained token jako pro funkci sync
--    (jen repozitář sportify, oprávnění Actions: Read and write). Token sem do souboru nikdy nepiš,
--    vlož ho jen do SQL Editoru:
--
--      select vault.create_secret('SEM_VLOZ_TOKEN', 'github_token');
--
--    Výměna tokenu později:
--      select vault.update_secret((select id from vault.secrets where name = 'github_token'), 'NOVY_TOKEN');
--
-- 2. Pak spusť zbytek tohoto souboru.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Funkce, která pošle GitHubu žádost o spuštění workflow. Token čte z trezoru, nikde jinde není.
create or replace function public.trigger_github_sync() returns bigint
language plpgsql security definer set search_path = public as $$
declare
    token text;
begin
    select decrypted_secret into token from vault.decrypted_secrets where name = 'github_token';
    if token is null then
        raise exception 'V trezoru chybí github_token (viz začátek supabase/cron.sql)';
    end if;
    return net.http_post(
        url := 'https://api.github.com/repos/daliborheblak/sportify/actions/workflows/sync.yml/dispatches',
        headers := jsonb_build_object(
            'Authorization', 'Bearer ' || token,
            'Accept', 'application/vnd.github+json',
            'X-GitHub-Api-Version', '2022-11-28',
            'User-Agent', 'sportify-cron',
            'Content-Type', 'application/json'),
        body := '{"ref": "main"}'::jsonb
    );
end $$;
revoke all on function public.trigger_github_sync() from public, anon, authenticated;

-- Každou hodinu v 7. minutě. Případný starší plán stejného jména se přepíše.
select cron.schedule('sportify-sync', '7 * * * *', $$ select public.trigger_github_sync(); $$);

-- Kontrola:
--   select public.trigger_github_sync();   -- spustí synchronizaci hned, na GitHubu v Actions se objeví nový běh
--   select status_code, left(content::text, 200), created from net._http_response order by created desc limit 5;
--     (204 = GitHub žádost přijal)
--   select status, start_time, return_message from cron.job_run_details order by start_time desc limit 5;
-- Vypnutí:
--   select cron.unschedule('sportify-sync');
