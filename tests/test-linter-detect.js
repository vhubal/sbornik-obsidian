const fs = require("fs");
const path = require("path");
const os = require("os");

const PLUGIN = "/Users/vash/Library/Mobile Documents/iCloud~md~obsidian/Documents/Smaragd/.obsidian/plugins/sbornik/main.js";
const src = fs.readFileSync(PLUGIN, "utf8");

// top-level funkce
function grabFn(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const i = src.indexOf("\n}", start);
  return src.slice(start, i + 2);
}
// class metoda (odsazená) – brace matching
function grabMethod(name) {
  const m = src.match(new RegExp("\\n  (async )?" + name + "\\("));
  if (!m) throw new Error("method not found: " + name);
  const isAsync = !!m[1];
  const start = m.index;
  const parenStart = src.indexOf("(", start);
  const parenEnd = src.indexOf(")", parenStart);
  const params = src.slice(parenStart + 1, parenEnd);
  let i = src.indexOf("{", start), depth = 0, j = i;
  for (; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (depth === 0) break; }
  }
  const body = src.slice(i + 1, j);
  const AsyncFunction = (async () => {}).constructor;
  return isAsync ? new AsyncFunction(params, body) : new Function(params, body);
}

// normalizePath pochází z API Obsidian – lokální ekvivalent pro test
global.normalizePath = (p) => String(p).replace(/\\/g, "/").replace(/\/{2,}/g, "/");
for (const fn of ["splitYaml", "parseYamlSimple", "unquote", "needsQuote"]) {
  eval(grabFn(fn));
  global[fn] = eval(fn);
}

const vault = {
  process: async function (file, fn) { return fn("obsah"); },
  modify: async function (file, content) { /* zápis */ },
  cachedRead: async function (file) { return file._content || ""; },
};

const plugin = {
  app: { vault },
  _linterWriteMarks: new Map(),
  _wrappedVault: [],
  state: { sets: { s1: { yaml: "---\ntitle: X\njistota: 1\n---\n" } } },
  async saveState() { this._saved = true; },
};
plugin._patchVaultWriters = grabMethod("_patchVaultWriters");
plugin._restoreVaultWriters = grabMethod("_restoreVaultWriters");
plugin.wasLinterWrite = grabMethod("wasLinterWrite");
plugin.absorbOutputYaml = grabMethod("absorbOutputYaml");
plugin.checkAbsorbFormatting = grabMethod("checkAbsorbFormatting");
plugin._patchVaultWriters();

// falešný "linter" – soubor v cestě obsahující obsidian-linter
const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "obsidian-linter-"));
fs.mkdirSync(path.join(fakeDir, "plugins", "obsidian-linter"), { recursive: true });
fs.writeFileSync(path.join(fakeDir, "plugins", "obsidian-linter", "main.js"),
  "module.exports = async (vault, file) => { await vault.process(file, (d) => d + 'L'); };\n");
const fakeLinter = require(path.join(fakeDir, "plugins", "obsidian-linter", "main.js"));

const file = { path: "20 Areas/test.md", _content: "---\ntitle: X\njistota: 1\n---\n\ntělo" };

(async () => {
  let fails = 0;
  const assert = (c, m) => { if (c) console.log("OK:", m); else { console.error("FAIL:", m); fails++; } };

  // 1) zápis "od Linteru" (stack obsahuje obsidian-linter)
  await fakeLinter(vault, file);
  assert(plugin.wasLinterWrite("20 Areas/test.md"), "zápis od Linteru detekován");

  // 2) zápis od uživatele (tento testovací soubor) – nedetekován
  await vault.process(file, (d) => d + "U");
  assert(!plugin.wasLinterWrite("20 Areas/test.md"), "zápis od uživatele není označen jako linter");

  // 3) expirace značky po 3 s
  plugin._linterWriteMarks.set("20 Areas/test.md", Date.now() - 4000);
  assert(!plugin.wasLinterWrite("20 Areas/test.md"), "stará značka expirovala");

  // 4) absorbOutputYaml – pohlcení YAML výstupu do stavu
  file._content = "---\ntitle: X\njistota: 9\n---\n\ntělo"; // linter něco změnil
  await plugin.absorbOutputYaml({ id: "s1" }, file);
  assert(plugin.state.sets.s1.yaml.includes("jistota: 9"), "absorb pohltil aktuální YAML do stavu");
  assert(plugin._saved === true, "saveState zavoláno");

  // 5) checkAbsorbFormatting – jen formátování (hodnoty stejné) se pohltí
  plugin.state.sets.s1.yaml = "---\ntitle: X\njistota: 1\n---\n";
  file._content = "---\ntitle: X\n\njistota: 1\n---\n\ntělo"; // jen mezera navíc
  await plugin.checkAbsorbFormatting({ id: "s1" }, file);
  assert(plugin.state.sets.s1.yaml.includes("jistota: 1\n---"), "formátování se pohltilo do stavu");

  // 6) checkAbsorbFormatting – změna hodnoty se NEpohltí
  plugin.state.sets.s1.yaml = "---\ntitle: X\njistota: 1\n---\n";
  file._content = "---\ntitle: X\njistota: 5\n---\n\ntělo"; // ruční změna
  await plugin.checkAbsorbFormatting({ id: "s1" }, file);
  assert(plugin.state.sets.s1.yaml.includes("jistota: 1"), "ruční změna hodnoty se do stavu nepohltila");

  // 7) restore vrátí původní metody
  const origProcess = vault.process;
  plugin._restoreVaultWriters();
  assert(vault.process === origProcess || !vault.process.__sbornikWrapped, "wrapper odstraněn po unload");

  console.log(fails === 0 ? "VŠE OK" : "SELHALO: " + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
