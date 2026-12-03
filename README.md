# Sborník

Sloučí vybrané složky a poznámky z vaultu do jednoho souboru, sjednotí YAML hlavičky a udržuje výstup aktuální. Výsledek se hodí jako jeden ucelený zdroj pro čtení, export i nahrání do jiných nástrojů.

## Co plugin dělá

- **Slučuje** vybrané složky a poznámky do jednoho výstupního souboru (vždy s koncovkou `.md`)
- **Sleduje změny** v reálném čase přes události vaultu, v klidu nezatěžuje počítač
- **Sjednocuje YAML** – hlavičky nemaže, ale posbírá je ze všech poznámek, zbaví duplicit a složí do jedné společné hlavičky nahoru
- **Jeden H1 na poznámku** – název souboru se stane H1, původní nadpisy se posunou o úroveň níž
- **Hlídá zacyklení** – výstupní soubor se nikdy neslučuje sám do sebe
- **Ukazuje stav** – v panelu souborů, v bočním panelu i ve stavovém řádku

## Soubory pluginu

| Soubor | Účel |
|--------|------|
| `main.js` | Logika slučování, YAML, UI, boční panel, nastavení, indikátory |
| `styles.css` | Styly panelu, modálů a indikátorů |
| `manifest.json` | Manifest (id `sbornik`, název, verze) |
| `data.json` | Uložená nastavení (sady, cesty, volby) |
| `README.md` | Tato dokumentace |
| `data.json.bak` | Záloha nastavení – vytváří se automaticky, uživatelský soubor, není v distribuci |

## Záloha a obnova nastavení

Nastavení (sady, cesty, volby) se ukládají do `data.json` v adresáři pluginu
`/Users/vash/Library/Mobile Documents/iCloud~md~obsidian/Documents/Smaragd/.obsidian/plugins/sbornik/`.

- `data.json` je v `.gitignore` a **není součástí aktualizace** – aktualizace pluginu přes BRAT ho nechá být, ale pokud by byl smazán (ruční odstranění, reinstalace), plugin ho automaticky obnoví z `data.json.template` (výchozí sada MO-ŘMV) nebo z `data.json.bak` (poslední uložená konfigurace).
- Záloha `data.json.bak` se zapisuje při každém uložení nastavení.
- Pokud si chcete nastavení uchovat bezpečně i mimo plugin, zkopírujte si `data.json` (popř. `data.json.bak`) do bezpečné složky (např. `80 Machine/`).
- Před velkou aktualizací pluginu doporučujeme ruční kopii `data.json` na bezpečné místo.

## Instalace

### Na počítači (PC / Mac)

1. Složka pluginu je `.obsidian/plugins/sbornik/`
2. V Obsidianu: **Nastavení → Komunitní moduly** → povolit **Sborník**
3. Sady se nastavují v **Nastavení → Sborník**

### Na mobilu (Obsidian mobile)

Plugin **není** v Community Centru, ale lze ho nainstalovat přes **BRAT** (Beta Reviewers Auto-update Tool):

1. Nahrajte složku pluginu (`main.js`, `styles.css`, `manifest.json`) na GitHub (např. soukromý repo `vasylhubal/sbornik-obsidian`)
2. V Obsidianu na počítači i mobilu nainstalujte komunitní plugin **BRAT**
3. V BRATu přidejte repo: `vasylhubal/sbornik-obsidian` (vaše uživatelské jméno / název repo)
4. Na obou zařízeních restartujte Obsidian

Plugin používá výhradně Obsidian Vault API – není závislý na Node.js a proto běží i na mobilu.

**Pozor:** Výstupní soubor musí být cesta relativní k vaultu (např. `Sloučeno/Projekt.md`). Absolutní cesty mimo vault (např. `~/Google Drive/...`) nefungují na mobilu.

## Použití

### Vytvoření sady

1. **Nastavení → Sborník → + Nová sada**
2. Pojmenujte sadu a přidejte zdroje (složky nebo poznámky)
3. Zvolte výstupní soubor, např. `Sloučeno/Projekt.md`

### Boční panel

Otevřete ho ikonou v pásu karet nebo příkazem **Otevřít panel Sborníku**.

Panel ukazuje pro každou sadu:

- název a přepínač zapnutí
- výstupní soubor (název souboru + zkrácenou složku)
- stav: čas posledního sloučení, počet souborů, velikost
- tlačítka **Sloučit**, **Náhled**, **Otevřít**, **Pořadí…**

### Indikátor v panelu souborů

U výstupního souboru se zobrazuje malý stavový bod:

| Ikona | Stav | Význam |
|-------|------|--------|
| fajfka v zeleném čipu | `ok` | výstup je aktuální |
| hodiny v jantarovém čipu (pulzují) | `stale` | zdroje se změnily, čeká na sloučení |
| rotující načítač v akcentovém čipu | `busy` | právě se slučuje |
| výstražný trojúhelník v červeném čipu | `error` | poslední sloučení selhalo |

Ikony se kreslí přes `setIcon()` (Lucide) a mají barevný průhledný čip. Při každé změně stavu se čip znovu objeví krátkou pružinovou animací; rotace a pulz běží jen na `transform`/`opacity`, respektují `prefers-reduced-motion` a nic nepřekreslují – doplňuje se jen jedna třída a jeden `span` k řádku souboru.

### Přidání poznámky do sady

Pravé tlačítko na složku nebo poznámku → **Sloučit: přidat do sady…**

## Nastavení sady

| Nastavení | Popis |
|-----------|-------|
| **Název sady** | Zobrazovaný název v panelu i v nastavení |
| **Povoleno** | Zapíná automatické sledování a slučování |
| **Co sloučit** | Složky a poznámky; pořadí lze měnit šipkami |
| **Pořadí souborů** | Ruční pořadí výsledných souborů (drag & drop, filtr, Abecedně) |
| **Vyloučit** | Cesty vynechané ze slučování |
| **Výstupní soubor** | Cesta k výslednému `.md` (koncovka se doplní) |
| **YAML hlavičky** | `all` = sjednotit ze všech; `first` = jen z první poznámky |
| **Nadpis před poznámkou** | `always` / `auto` / `none` |
| **Oddělovač poznámek** | `hr` (vodorovná čára) nebo `blank` (prázdný řádek) |
| **Zahrnout podsložky** | Procházet i podsložky zdrojové složky |

## Jak se slučuje YAML

| Typ klíče | Pravidlo |
|-----------|----------|
| skalár (`title`, `author`, `status`…) | první neprázdná hodnota vyhrává, pořadí podle prvního výskytu |
| seznam (`nocite`…) | sjednocení všech položek ze všech poznámek, bez duplicit |
| `title` | vždy přepsán názvem výstupního souboru (bez `.md`) |

Prázdné klíče a vnořené seznamy (`nocite:` s odrážkami `- "@citace"`) parser zvládá.

## Pořadí souborů

- **Přerovnat…** otevře seznam výsledných souborů
- táhněte za úchyt `⠿` nebo použijte `⤒ ↑ ↓ ⤓`
- filtr rychle najde soubor, **Abecedně** vrátí přirozené řazení
- pořadí se ukládá do sady (`fileOrder`); prázdné pole = abecedně
- tlačítko ↺ v nastavení pořadí resetuje

## Náhled (dry-run)

Tlačítko **Náhled** sestaví výstup v paměti a ukáže:

- počet poznámek, velikost, počet H1 a počet `nocite`
- náhled obsahu (prvních 60 000 znaků)
- tlačítko **Zapsat teď** bez čekání na debounce

## Efektivita

- **Události vaultu** místo pollingu – žádný externí proces, žádné periodické skenování
- **Debounce** 3 s (nastavitelné 1–30 s) – dávka změn = jedno sloučení
- **Per-set lock** – souběžné sloučení téže sady se nepustí (`rt.busy` + `rt.again`)
- **`cachedRead()`** – čtení zdrojů z vault cache, méně I/O
- **Parsed cache** – `getParsed(file, mode)` cachuje `splitYaml` + `stripYaml` podle `mtime/size`; dvojité čtení a strippování se provádí jen při změně souboru
- **Explorer state cache** – `getExplorerState(set)` cachuje stav výstupu (`busy|error|stale|ok`); `refreshExplorer()` se volá přes `flushExplorer()` (debounce 200 ms) místo přímo
- **MutationObserver** – sleduje pouze `.nav-file-title[data-path]` v file exploreru, `subtree: false`, sdružuje do 250 ms
- **Stabilita souboru** – čeká se na ustálení velikosti (300 ms, max 3 s)
- **`onLayoutReady`** – události se registrují až po načtení workspace
- **`onExternalSettingsChange`** – reaguje na změny `data.json` (iCloud/Google Drive sync) bez restartu

## Best practices a zdroje

Pro další vývoj a údržbu viz studijní poznámka:
`20 Areas/05 Samostudium/Obsidian plugin development - best practices a poznatky.md`

Obsahuje:
- Performance checklist (debounce, cache, MutationObserver, onLayoutReady)
- YAML parser edge cases (skaláry vs seznamy, multiline, anchors)
- Lifecycle management (`onload`, `onunload`, `onExternalSettingsChange`, `registerEvent`)
- Obsidian API patterns (`cachedRead`, `normalizePath`, `setIcon`, `View`, `Modal`)
- Testing: `test-merge.js` + `run.js` v `/private/var/folders/ll/l10l_8dx2wgfld1tnl9x10cw0000gn/T/opencode/`

## Vývoj

## Řešení problémů

| Problém | Řešení |
|---------|--------|
| Výstup nemá `.md` | Doplnění je automatické při uložení nastavení |
| Duplicitní H1 | Nadpisy se posouvají, původní H1 se odstraní |
| Chybí YAML | Zkontrolujte volbu „YAML hlavičky“ |
| `nocite` je prázdné | Musí být nastaveno `all`; parser čte i vnořené seznamy |
| Soubor se neaktualizuje | Sada musí být povolená a výstupní cesta platná |
| Indikátor chybí | Otevřete panel souborů; obnoví se při další změně |

## Vývoj

Plugin je v čistém JavaScriptu (CommonJS) bez build kroku.

1. Upravte `main.js`
2. `node --check main.js`
3. V Obsidianu plugin vypněte a zapněte

Pro produkční vývoj doporučuji TypeScript + esbuild (viz [Obsidian Sample Plugin](https://github.com/obsidianmd/obsidian-sample-plugin)).

## Licence

Lokální plugin pro vault Smaragd – osobní použití.
