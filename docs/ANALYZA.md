# Analýza Sportify: rizika, stížnosti a jak je aplikace řeší

> Historický dokument z doby, kdy Sportify běžela lokálně. Současné nasazení popisuje README.

Co z analýzy je v aplikaci, a co zůstává vědomě mimo.

## Co je hotové

| Riziko nebo nápad | Řešení | Kde |
|---|---|---|
| Klíč Garminu vyprší, data tiše stárnou | Pruh nahoře: „Garmin klíč nejspíš vypršel…“, „Data se naposledy stahovala před X h“, „Část dat se nestáhla“ | `app/state.py` (`sync_health`), `web/app.js` (`showBanner`) |
| Chyby syncu se polykají | Stav a text poslední chyby je vidět v pruhu i v tooltipu | totéž |
| Žádná záloha | Týdenní záloha SQLite do `data/backups`, 8 posledních, `python -m app.backup` | `app/backup.py` |
| Aplikace neběží po restartu PC | `scripts/autostart.ps1` (zástupce ve složce Po spuštění) | `scripts/`, `Sportify.cmd` |
| Pevná cesta k Pythonu | Launcher hledá `%USERPROFILE%\Python314`, jinak `python` z PATH | `Sportify.cmd` |
| DNS rebinding a cizí jména serveru | Povolená jména jen `localhost`, `127.0.0.1`, `SITE_ADDRESS`, `ALLOWED_HOSTS` | `app/main.py` |
| Skóre je ze včerejška bez upozornění | Poznámka „Poslední data jsou ze dne…“ (už dříve) plus pruh při zastaralém syncu | `web/app.js` |
| „Doporučení mi ublížilo“ | Patička s upozorněním, že to není lékařská rada. Volba „Necítím se dobře“ změní dnešek na odpočinek a připomene lékaře | `web/index.html`, `app/coach.py` (`unwell_recommendation`) |
| Zpětná vazba | „Sedí mi / Nesedí mi“ jednou za den, souhrn za 90 dní v Profilu. Zatím se nic samo neladí, jen se sbírá | `app/state.py`, tabulka `feedback` |
| Týdenní přehled | Karta „Tento týden“ proti minulému týdnu | `/api/week` |
| Cíle | Až tři týdenní cíle (tréninky, km běhu, silové tréninky), plnění v kartě týdne | `/api/goals`, tabulka `goals` |
| Silový progres | Karta „Silový pokrok“ po výběru kategorie Síla: opakování za 4 týdny proti předchozím 4, max. váha, objem | `web/app.js` (`strengthProgressCard`) |
| Export a přenositelnost | CSV denních dat, spánku a aktivit v Profilu | `/api/export/{kind}` |
| Tooltipy na dotyku | Tooltip zůstane po klepnutí, zmizí klepnutím jinam | `web/app.js` |
| Testy | API, stav syncu, týden, cíle, export, záloha, kontrola Host, syntaxe frontendu | `tests/test_api.py` |

## Vědomě mimo

- **Veřejná verze pro ostatní.** Zdravotní údaje jsou citlivé osobní údaje (GDPR, čl. 9). Pro další uživatele by byl potřeba souhlas, zásady zpracování, výmaz a export. Aplikace je proto jen osobní.
- **Sociální funkce, odznaky, AI chat, predikce výkonu.** Zbytečný balast a u predikcí vyšší riziko špatné rady.
- **Samoladění prahů ze zpětné vazby.** Až bude dost hodnocení. Dnes se jen sbírají.
- **Token na localhostu.** `APP_API_TOKEN` zůstává volitelný. Před zveřejněním na serveru je povinný (`REQUIRE_API_TOKEN=1`).

## Co zůstává na uživateli

- Po vypršení Garmin klíče vygenerovat nový v Garmin Connect a vložit ho do `.env`.
- Zapnout automatický start, pokud má aplikace běžet sama.
- Chránit počítač (šifrovaný disk), protože `.env` a databáze jsou čitelné pro každého, kdo má přístup k účtu ve Windows.
