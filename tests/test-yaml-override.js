const fs = require("fs");
const src = fs.readFileSync(
  "/Users/vash/Library/Mobile Documents/iCloud~md~obsidian/Documents/Smaragd/.obsidian/plugins/sbornik/main.js",
  "utf8"
);
function grab(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const i = src.indexOf("\n}", start);
  return src.slice(start, i + 2);
}
for (const fn of ["splitYaml", "parseYamlSimple", "unquote", "needsQuote", "yamlValueEqual", "serializeYamlObj", "applyYamlOverrides"]) {
  eval(grab(fn));
}

// nově vygenerovaná hlavička (ze zdrojů)
const newYaml = "---\ntitle: MO-ŘMV\nupraveno: 06. 12. 2026\njistota: 2\nnocite:\n  - \"@RMVTeorie\"\n---\n";
// výstupní soubor: uživatel změnil jistota na 5, přidal poznamka, smazal nocite
const oldYamlLines = ["title: MO-ŘMV", "upraveno: 06. 12. 2026", "jistota: 5", "poznamka: ručně dopsáno"];
// naposledy vygenerováno pluginem
const prevYaml = "---\ntitle: MO-ŘMV\nupraveno: 05. 12. 2026\njistota: 2\nnocite:\n  - \"@RMVTeorie\"\n---\n";

const out = applyYamlOverrides(newYaml, oldYamlLines, prevYaml);
console.log("=== výsledek ===");
console.log(out);
const obj = parseYamlSimple(splitYaml(out).yaml);
const assert = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exit(1); } else console.log("OK:", msg); };
assert(obj.jistota === "5", "ruční změna jistota zachována");
assert(obj.poznamka === "ručně dopsáno", "ručně přidaný klíč zachován");
assert(!("nocite" in obj), "ručně smazaný klíč se nevrátil");
assert(obj.upraveno === "06. 12. 2026", "nezměněný klíč se aktualizoval ze zdrojů");
assert(obj.title === "MO-ŘMV", "title zůstal");

// první běh bez state: klíč mimo novou hlavičku se zachová, ostatní převezme nová
const out2 = applyYamlOverrides(newYaml, oldYamlLines, null);
const obj2 = parseYamlSimple(splitYaml(out2).yaml);
assert(obj2.poznamka === "ručně dopsáno", "bez state: přidaný klíč zachován");
assert(obj2.jistota === "2", "bez state: sporný klíč převezme nová hodnota");
console.log("VŠE OK");
