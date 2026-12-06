const fs = require("fs");
const src = fs.readFileSync(
  "/Users/vash/Library/Mobile Documents/iCloud~md~obsidian/Documents/Smaragd/.obsidian/plugins/sbornik/main.js",
  "utf8"
);
function grab(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  // najít konec funkce: řádek začínající } na úrovni 0
  let i = src.indexOf("\n}", start);
  return src.slice(start, i + 2);
}
eval(grab("demoteExtraH1s"));
eval(grab("firstHeadingLevel"));
eval(grab("buildSection"));

const body = [
  "[abstract]",
  "",
  "> [!info] Maturitní otázka č. 1",
  "",
  "# MO-ŘMV01 OÚV C_D – Kontrola vozidla před jízdou",
  "",
  "## 1. Význam kontroly",
  "",
  "### Podbod",
  "",
  "# Maturitní tahák",
  "",
  "## Mluvená verze",
  "",
  "```",
  "# v kódu se neřeší",
  "```",
  "",
  "# Související karty",
].join("\n");

const headings = (s) => s.split("\n").filter((l) => /^#{1,6}\s/.test(l)).join("\n");

console.log("=== auto (vlastní H1) ===");
console.log(headings(buildSection("MO-ŘMV01", body, "auto")));
console.log("=== auto (bez H1) ===");
console.log(headings(buildSection("bezH1", "## Sekce\n\n# Tahák", "auto")));
console.log("=== always ===");
console.log(headings(buildSection("X", body, "always")));
console.log("=== none ===", buildSection("X", body, "none") === body ? "beze změny OK" : "CHYBA");
