# Sborník

Sloučí vybrané složky a poznámky z vaultu do jednoho souboru, sjednotí YAML hlavičky a udržuje výstup aktuální. Výsledek se hodí jako jeden ucelený zdroj pro čtení, export i nahrání do jiných nástrojů.

## Co plugin dělá

- **Slučuje** vybrané složky a poznámky do jednoho výstupního souboru (vždy s koncovkou `.md`)
- **Sleduje změny** v reálném čase přes události vaultu, v klidu nezatěžuje počítač
- **Sjednocuje YAML** – hlavičky nemaže, ale posbírá je ze všech poznámek, zbaví duplicit a složí do jedné společné hlavičky nahoru
- **Jeden H1 na poznámku** – každá poznámka ve výstupu má právě jeden H1 (její název); další H1 uvnitř poznámky se posunou na H2, takže je poznat, kde jedna poznámka končí a druhá začíná
- **Ruční úpravy YAML výstupu se zachovají** – při dalším sloučení se přepíšou jen klíče, které jsi ručně nezměnil, přidal nebo smazal
- **Detekce úprav od Linteru** – zápisy Linteru do výstupního souboru se nepočítají jako ruční úpravy (Linter nevysílá žádnou událost; plugin pozná jeho zápisy podle cesty v zásobníku volání `vault.process`/`vault.modify`)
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
(`.obsidian/plugins/sbornik/`).

- `data.json` je v `.gitignore` a **není součástí aktualizace** – BRAT ho při update nechá být. Když chybí nebo má prázdné sady, plugin ho obnoví z `.obsidian/sbornik-settings-backup.json`, případně z `data.json.template` (prázdná šablona).
- **Záloha** `.obsidian/sbornik-settings-backup.json` leží mimo složku pluginu, zapisuje se při každém uložení a přežije reinstalaci přes BRAT; synchronizuje se přes iCloud mezi počítačem a mobilem. V nastavení jsou tlačítka **Zálohovat nastavení** / **Obnovit ze zálohy**.
- **Stav „naposledy vygenerované YAML“** každé sady se ukládá do `.obsidian/sbornik-state.json` – podle něj plugin pozná, které klíče YAML výstupu jsi změnil ručně.
- Před velkou aktualizací doporučujeme ruční kopii `data.json` na bezpečné místo.

## Instalace

Plugin běží na počítači i mobilu (používá jen Vault API, žádné Node.js/Electron API), proto `isDesktopOnly: false`.

### Přes BRAT (doporučeno – funguje na PC i mobilu)

1. Nainstalujte komunitní plugin **BRAT** (Beta Reviewers Auto-update Tester) z Community plugins.
2. V BRATu: **Add beta plugin** → `vhubal/sbornik-obsidian`.
3. BRAT stáhne nejnovější release (`main.js`, `styles.css`, `manifest.json`) a aktualizace dorazí automaticky.

### Ručně

1. Stáhněte z [releases](https://github.com/vhubal/sbornik-obsidian/releases) soubory `main.js`, `styles.css`, `manifest.json`.
2. Vytvořte `<vault>/.obsidian/plugins/sbornik/` a soubory do ní zkopírujte.
3. V Obsidianu: **Nastavení → Komunitní moduly** → povolte **Sborník**.

### Požadavky

- Obsidian 1.5.12+ (`minAppVersion`), otestováno na 1.16.
- Sady se nastavují v **Nastavení → Sborník**.

**Pozor:** Výstupní soubor musí být cesta relativní k vaultu (např. `Sloučeno/Projekt.md`). Absolutní cesty mimo vault (např. `~/Google Drive/...`) fungují jen na počítači.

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

### Ruční úpravy YAML ve výstupním souboru

Výstupní soubor můžeš otevřít a upravit jeho YAML hlavičku. Při dalším sloučení:

- klíč, jehož hodnota se **liší** od naposledy vygenerované → bere se jako ruční úprava a **zachová se**
- klíč, který jsi **přidal** → zachová se
- klíč, který jsi **smazal** → nevrátí se
- všechny ostatní klíče se seskupí a aktualizují ze zdrojových poznámek jako obvykle

Tělo výstupního souboru se vždy přegeneruje ze zdrojů – ručně upravuj jen YAML hlavičku.
Úpravy provedené **Linterem** se do stavu pohlcují automaticky (detekce přes zásobník volání),
takže formátování od Linteru není bráno jako ruční změna. Pokud Linter mění hodnoty sémanticky,
doporučujeme výstupní soubory v Linteru vyloučit.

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

- Obsidian API: `Vault.process` místo read+modify, `cachedRead` pro čtení, `normalizePath` pro cesty, `ItemView.contentEl` pro scrollovatelný panel
- Žádné smyčky: výstupní soubory jsou vyloučeny z `vault.on('modify')` a zápis se přeskočí, když je obsah stejný
- Debounce přes `setTimeout` + vlastní cache podle mtime/size
- Cesty řešit přes `vault.configDir` (funguje i na mobilu, kde `adapter.getBasePath()` neexistuje)
- Testy lokálně mimo vault (stub `obsidian` API + jsdom), `node --check` před releasem

## Testy

V `tests/` jsou izolované testy logiky (bez běžícího Obsidianu):

```
node tests/test-headings.js      # hierarchie nadpisů (jeden H1 na poznámku)
node tests/test-yaml-override.js # ruční YAML úpravy ve výstupu
node tests/test-linter-detect.js # detekce zápisů od Linteru (stack wrapper)

UI test potřebuje `npm i jsdom` a stub API (uložený jako `tests/obsidian-stub.js`):

```
mkdir -p node_modules/obsidian && cp tests/obsidian-stub.js node_modules/obsidian/index.js
NODE_PATH=$PWD/node_modules node tests/test-ui.js   # render nastavení + sidebaru, přejmenování
```
```

Testy si natáhnou funkce přímo ze `../main.js` a testují je na syntetických vstupech.
Před releasem vždy `node --check main.js`.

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

MIT License – viz [LICENSE](LICENSE).
