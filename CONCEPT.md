# Sportify – koncept

Osobní webová aplikace, která z dat Garmin Connect dělá trenéra, rádce a pomocníka
pro zdraví a sport. Zaměření: **posilovna / streetworkout** a **běh**.
Běží na vlastním serveru, ovládá se z prohlížeče (PWA, použitelná i na mobilu).

## Vize

Nejen grafy. Každé ráno aplikace řekne, jak na tom jsem a co dnes dělat.
Tři role: zobrazovač dat, trenér, rádce.

## Data z Garminu

- Zdroj je oficiální **Garmin Connect Personal API**: osobní API klíč z Garmin Connect, jen čtení (GET), pull model.
  Klíč se vymění za token s platností asi 24 hodin. Klíč sám expiruje (30 dní až rok) a po vypršení se vygeneruje nový.
- Dostupná data: aktivity (JSON i FIT), spánek, HRV, Body Battery, stres, tep, SpO2, kroky, váha, výživa, zóny tepu.
- U silových aktivit vrací Garmin souhrn za cvik (série, opakování, objem, maximální váha), ne jednotlivé série.
- Neoficiální knihovny přes e-mail a heslo se nepoužívají.
- Použité endpointy a známé limity jsou popsané v README.

## Moduly

1. **Dnes** – skóre připravenosti (HRV, spánek, Body Battery, klidový tep, stres) a jedna věta doporučení.
2. **Běh** – týdenní objem, tempo, tepové zóny, VO2max, porovnání podobných běhů, plán na závod.
3. **Síla / streetworkout** – série a opakování z Garminu (strength activities), objem podle cviku, progres (výdrže, opakování, přidaná váha), rozložení partií, doporučení dalšího tréninku podle regenerace.
4. **Regenerace a spánek** – fáze, noční HRV, konzistence, vztah spánku a výkonu.
5. **Zdraví** – trendy klidového tepu, HRV, váhy, SpO2; upozornění na odchylky od osobní normy.
6. **Trenér (AI)** – chat nad daty přes Claude API s nástroji pro dotazy do databáze; týdenní plán kombinující běh a sílu, úprava podle aktuálního stavu.
7. **Deník** – pocit, vnímaná námaha, bolest, nemoc, alkohol, cestování. Garmin tohle nemá, trenér to potřebuje.
8. **Reporty** – týdenní a měsíční shrnutí, nalezené souvislosti.

## Architektura

- **Sync služba** (Python) – periodicky stáhne nová data, umí i počáteční import historie.
- **SQLite** → později PostgreSQL. Surové JSON z Garminu se ukládá vedle zpracovaných sloupců, aby šlo model rozšiřovat bez nového stahování.
- **FastAPI backend** – odvozené metriky a REST API, volitelný bearer token.
- **Frontend** – webová aplikace (React/Next.js, PWA). Zatím není součástí kostry.
- **AI vrstva** – Claude API s nástroji nad databází.
- **Nasazení** – Docker na vlastním serveru za reverzní proxy s HTTPS.

## Fáze

1. **MVP (kostra hotová):** sync, SQLite, REST API (dnešek, aktivity, sety, spánek, HRV, týdenní běh a objem síly).
2. **Frontend (hotový):** Dnes s doporučením od pravidlového trenéra, Aktivity s detailem, Trendy s průměry, Profil (typ člověka, hodnocení pohybu, spánku a regenerace, obecná doporučení). Dál deník a AI trenér.
3. **Analýza:** tréninková zátěž, zóny, osobní normy, deník.
4. **Trenér:** AI chat, denní doporučení, týdenní plán, reporty.
5. **Rozšíření:** notifikace, výživa, závodní kalendář.
