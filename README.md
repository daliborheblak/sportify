# Sportify

Osobní zobrazovač a trenér nad daty z Garmin Connect (posilovna / streetworkout, běh).
Koncept viz [CONCEPT.md](CONCEPT.md). Data se čtou z oficiálního
[Garmin Connect Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/).

## Jak to funguje

| Část | Kde běží | Co dělá |
|---|---|---|
| Web ([web](web)) | GitHub Pages | statická stránka, na iPhonu přidaná na plochu jako aplikace |
| Databáze ([supabase/schema.sql](supabase/schema.sql)) | Supabase | data, přihlášení, zabezpečení řádků (RLS), týdenní zálohy |
| Synchronizace ([app/cloud.py](app/cloud.py)) | GitHub Actions, každou hodinu ji spouští Supabase ([supabase/cron.sql](supabase/cron.sql)) | stáhne data z Garminu, spočítá doporučení a profil, uloží do Supabase |
| Tlačítko Synchronizovat ([supabase/functions/sync](supabase/functions/sync/index.ts)) | Supabase Edge Function | spustí synchronizaci na GitHubu hned |

Výpočty (skóre, trenér, profil) zůstaly v Pythonu. Synchronizace si data na chvíli stáhne do dočasné SQLite,
spustí stejné výpočty jako dřív a výsledky uloží do tabulky `snapshots`. Web je jen čte, plus zapisuje zpětnou vazbu,
„necítím se dobře“, cíle a osobní údaje. Po změně osobních údajů se doporučení přepočítá do pár minut.

**Repozitář je veřejný, data v něm nejsou.** Klíče jsou jen v GitHub Secrets a v Supabase. Logy GitHub Actions
jsou u veřejného repozitáře veřejné, synchronizace proto vypisuje jen počty a popis chyb. Data vidí jen účty
zapsané v tabulce `owners`, a to ani když se někdo zaregistruje.

## Nastavení (jednou)

### 1. Supabase

1. Na [supabase.com](https://supabase.com) založ projekt (region EU, třeba Frankfurt).
2. **SQL Editor**: vlož celý [supabase/schema.sql](supabase/schema.sql) a spusť.
3. **Authentication > Sign In / Providers**: vypni *Allow new users to sign up*.
4. **Authentication > Users > Add user > Create new user**: e-mail a heslo, zaškrtni *Auto Confirm User*.
5. **SQL Editor**: `insert into owners (user_id) select id from auth.users where email = 'tvuj@email';`
6. Poznamenej si z **Project Settings > API Keys** klíče *publishable* (`sb_publishable_…`) a *secret* (`sb_secret_…`)
   a z **Project Settings > Data API** adresu projektu (`https://xxxx.supabase.co`).

### 2. Přenos dosavadních dat (jednorázově, na počítači s lokální databází)

Doplň do `.env` hodnoty `SUPABASE_URL` a `SUPABASE_SERVICE_KEY` (secret klíč) a spusť:

```
python -m app.cloud --import-db data/sportify.db
```

Vypíše počty řádků. Porovnej je v Supabase (**Table Editor**). Pak secret klíč z `.env` klidně smaž.

### 3. GitHub

1. Založ veřejný repozitář `Sportify` a nahraj do něj tento projekt (větev `main`).
2. **Settings > Secrets and variables > Actions**
   - *Variables*: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`
   - *Secrets*: `SUPABASE_SERVICE_KEY` (secret klíč), `GARMIN_PERSONAL_API_KEY`
3. **Settings > Pages > Build and deployment > Source**: *GitHub Actions*.
4. **Actions > Web > Run workflow** (poprvé ručně). Web pak běží na `https://<uživatel>.github.io/Sportify/`.
5. **Actions > Synchronizace > Run workflow** a ověř, že skončí zeleně. Dál běží sama každou hodinu.

### 4. Tlačítko Synchronizovat

1. Na GitHubu **Settings (profilu) > Developer settings > Fine-grained tokens > Generate new token**:
   jen repozitář Sportify, oprávnění *Actions: Read and write*. Platnost nejvýš rok, pak ho obnov.
2. V Supabase **Edge Functions > Deploy a new function > Via Editor**, název `sync`,
   vlož [supabase/functions/sync/index.ts](supabase/functions/sync/index.ts) a nasaď.
3. **Edge Functions > Secrets**: `GITHUB_TOKEN` (token z bodu 1) a `GITHUB_REPO` (`uživatel/Sportify`).
4. **SQL Editor**: ulož stejný token do trezoru (`select vault.create_secret('…', 'github_token');`)
   a spusť [supabase/cron.sql](supabase/cron.sql). Supabase pak každou hodinu spustí synchronizaci na GitHubu.
   Plánované běhy samotného GitHubu jsou nespolehlivé, v `sync.yml` zůstávají jen jako záloha každých 6 hodin.

### 5. iPhone

Otevři adresu webu v Safari, přihlas se, pak **Sdílet > Přidat na plochu**. Aplikace se otevírá na celou obrazovku
a přihlášení si pamatuje.

## Provoz

| Situace | Co udělat |
|---|---|
| Garmin klíč vypršel (30 dní až rok) | nový klíč z Garmin Connect vlož do secretu `GARMIN_PERSONAL_API_KEY` |
| Synchronizace selhala | GitHub pošle e-mail, detail je v **Actions > Synchronizace** |
| Starší historie | **Actions > Synchronizace > Run workflow**, pole dní např. `365` |
| Záloha | jednou týdně do soukromého úložiště Supabase (**Storage > backups**), drží se 8 posledních. Je to soubor SQLite. |
| Synchronizace neběží každou hodinu | v Supabase zkontroluj `select * from cron.job_run_details order by start_time desc limit 5;` a odpovědi GitHubu v `net._http_response` (204 je v pořádku). Vypršel-li token, vyměň ho v trezoru i ve funkci sync |
| Multisport hlásí chybějící tabulku | v Supabase spusť v **SQL Editoru** [supabase/multisport.sql](supabase/multisport.sql) (jednou, opakování nevadí) |
| Záložní plán na GitHubu se zastavil | GitHub ho vypne po 60 dnech bez commitu. Zapni ho v **Actions > Synchronizace** |
| Supabase projekt usnul | zdarma se uspí po týdnu bez provozu, hodinová synchronizace tomu brání. Probudit jde v dashboardu |

Průběh tepu a tempa se u starších aktivit stahuje postupně,
15 aktivit za synchronizaci.

## Vývoj

```
pip install -r requirements.txt
python -m unittest discover -s tests -t .
```

Testy pokrývají výpočty, synchronizaci se Supabase (bez sítě, s napodobeným API) i datovou vrstvu webu (potřebuje Node).

| Garmin data | Endpoint | Poznámka |
|---|---|---|
| Aktivity, silové souhrny | `/activitylist-service/activities/search/activities` | stránkování po 40 |
| Spánek | `/sleep-service/sleep/dailySleepSummariesByDate` | okna po 31 dnech |
| HRV | `/hrv-service/hrv/daily/{od}/{do}` | okna po 90 dnech |
| Denní souhrn | `/usersummary-service/usersummary/daily` | jeden dotaz na den |
| Průběh aktivity (FIT) | `/download-service/files/activity/{id}` | jednou na aktivitu |

## Skóre připravenosti

Průměr dostupných složek, každá 0 až 100. Konstanty jsou na začátku [app/metrics.py](app/metrics.py).

| Složka | Výpočet |
|---|---|
| Spánek | skóre od Garminu, pokud ho pošle, jinak délka spánku proti 8 hodinám |
| Body Battery | hodnota při probuzení, jinak denní maximum |
| Klidový tep | 85 bodů na úrovni 30denního průměru, každý tep nad průměrem ubere 8, nižší tep až 100 |
| HRV | poměr poslední noci k týdennímu průměru, jen když ho Garmin dává |

Spánek a HRV se berou jen z dneška a včerejška. Průměr klidového tepu se počítá z 30 dnů před posledním dnem a vyžaduje aspoň 7 hodnot.

## Doporučení na dnes (trenér)

Modul [app/coach.py](app/coach.py) skládá doporučení z pravidel a u každého ukáže důvody s čísly. Bere v úvahu:

- skóre připravenosti, klidový tep proti 30dennímu průměru, spánek poslední noci a tří nocí,
- co jsi dělal včera a jestli to bylo náročné, kolik dnů v řadě trénuješ,
- tvůj obvyklý týdenní rytmus běhu a síly za posledních 90 dní a kdy jsi naposledy dělal jaký trénink,
- nárůst kilometrů běhu proti průměru předchozích tří týdnů (nad 130 % běh nepřidává).

Výsledek je jeden z druhů: dnes už hotovo, odpočinek, návrat k běhu, klidný nebo kvalitnější běh, silový trénink (plný nebo lehčí). Konkrétní čísla (kilometry, délka síly, tep) vycházejí z tvých vlastních aktivit.
Není to lékařská rada. Pravidla a prahy jsou konstanty na začátku souboru. Testy: `python -m unittest discover -s tests -t .`

## Profil (záložka Profil)

Modul [app/profile.py](app/profile.py) z posledních 28 dní (trénink z 90 dní) popíše, jak na tom jsi: typ podle pohybu, hodnocení pohybu,
spánku, regenerace a tréninku, co ti jde a na čem zapracovat.

- **Zdroje prahů.** Prahy prošly webovou rešerší a nezávislým ověřením, výsledek je v [docs/BENCHMARKS.md](docs/BENCHMARKS.md). U každé metriky
  aplikace ukazuje, jestli jde o doporučení organizace (WHO, AASM, NSF), orientační pravidlo aplikace, nebo odhad Garminu.
- **Čeho se zdržuje.** Netvrdí diagnózy, osobní riziko, VO2max, HRV, sedavý čas ani riziko zranění. Fáze spánku, stres a Body Battery bere jen jako odhady hodinek.
- **Typ člověka** vychází z rámce McKay 2022 a automaticky se přiřazuje nanejvýš do úrovně „pravidelně trénující". Vyšší úrovně závisejí na soutěžní úrovni, kterou z dat poznat nejde.
- **Věk** je volitelný, nastavuje se tlačítkem Nastavit profil. Bez něj platí normy pro zdravé dospělé do 64 let.
- Garmin intensity minutes se čtou ze surových dat (střední a vysoká intenzita zvlášť, vysoká se počítá dvojnásobně). Garmin je určuje z tepu vůči klidovému tepu, takže u lidí s nízkým klidovým tepem mohou být nadhodnocené.

## Co není ověřené

- Synchronizace z GitHub Actions proti Garminu a Supabase zatím neběžela naostro, ověřená je jen s napodobeným API.

- Kód zatím nebyl spuštěn proti reálnému účtu. Tvar odpovědí vychází ze Swaggeru, ne z ostrých dat.
- Pole `sleepScores` je ve Swaggeru jen obecný objekt. Cesta k celkovému skóre spánku je odhad a může se lišit.
- Garmin nedokumentuje rate limity. Synchronizace proto zpomaluje a při HTTP 429 čeká.
- Podle komunity mají některé endpointy chyby u dlouhých období, proto se dotazy dělí na okna.
- Jednotky: váha a objem v gramech, délka série v milisekundách. Kód je převádí na kg a sekundy.
