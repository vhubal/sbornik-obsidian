"use strict";

const {
  Plugin, PluginSettingTab, Setting, Notice, Modal,
  FuzzySuggestModal, TFile, TFolder, Platform, normalizePath,
  ItemView, setIcon,
} = require("obsidian");

const VIEW_TYPE = "sbornik-sidebar";
const VIEW_NAME = "Sborník";

// ┌─────────────────────────────────────────────────────────────────────┐
// │  YAML – extrakce, sjednocení a výstup (nemazat, ale slepit nahoru) │
// └─────────────────────────────────────────────────────────────────────┘

const YAML_KEY = /^[\p{L}\p{N}_][\p{L}\p{N}_\- .]{0,40}:\s*/u;

function isYamlBody(lines) {
  let hasKey = false;
  let first = true;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line === "") continue;
    if (first) { if (!YAML_KEY.test(line)) return false; first = false; }
    if (/^\s*#/.test(line)) continue;
    if (/^\s+\S/.test(line)) continue;
    if (line === "-" || /^-\s/.test(line)) continue;
    if (YAML_KEY.test(line)) { hasKey = true; continue; }
    return false;
  }
  return hasKey;
}

/** Vrátí { yaml: string[], body: string } – první YAML blok na začátku souboru. */
function splitYaml(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.length > 0 && lines[0].trim() === "---") {
    let j = 1;
    while (j < lines.length && lines[j].trim() !== "---" && lines[j].trim() !== "...") j++;
    if (j < lines.length) {
      return { yaml: lines.slice(1, j), body: lines.slice(j + 1).join("\n") };
    }
  }
  return { yaml: [], body: lines.join("\n") };
}

/** Odstraní YAML blok z těla poznámky (používá se pro tělo ve výstupu). */
function stripYaml(text, mode) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const out = [];
  let fence = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = { ch: f[1][0], len: f[1].length };
      else if (f[1][0] === fence.ch && f[1].length >= fence.len && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      out.push(line); i++; continue;
    }
    if (fence) { out.push(line); i++; continue; }
    const prevBlank = out.length === 0 || out[out.length - 1].trim() === "";
    const allowed = mode === "all" || out.every(l => l.trim() === "");
    if (allowed && prevBlank && /^---\s*$/.test(line)) {
      let j = i + 1;
      while (j < lines.length && j - i <= 300 && !/^(---|\.\.\.)\s*$/.test(lines[j])) j++;
      if (j < lines.length && j - i <= 300 && isYamlBody(lines.slice(i + 1, j))) {
        i = j + 1;
        while (i < lines.length && lines[i].trim() === "") i++;
        continue;
      }
    }
    out.push(line); i++;
  }
  return out.join("\n").trim();
}

/** Jednoduchý YAML parser.
 * Zvládá: skaláry, prázdné hodnoty, vnořené seznamy (odrážky -), inline seznamy [a,b].
 * Multiline skaláry (|, >) NEjsou podporovány – to je samostatná feature. */
function parseYamlSimple(yamlLines) {
  const obj = {};
  let listKey = null;
  for (const raw of yamlLines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || /^\s*#/.test(line)) continue;

    // položka seznamu pod předchozím klíčem:  - hodnota
    const item = line.match(/^\s+-\s*(.*)$/);
    if (item && listKey) {
      const v = unquote(item[1].trim());
      if (v !== "") obj[listKey].push(v);
      continue;
    }

    // inline seznam: klíč: [a, b]
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();

    if (rest === "") {
      listKey = key;
      obj[key] = [];
      continue;
    }
    if (rest.startsWith("[") && rest.endsWith("]")) {
      listKey = null;
      obj[key] = rest.slice(1, -1).split(",").map((s) => unquote(s.trim())).filter((s) => s !== "");
      continue;
    }
    listKey = null;
    obj[key] = unquote(rest);
  }
  // prázdný klíč bez položek -> prázdný řetězec (kvůli výstupu)
  for (const k of Object.keys(obj)) {
    if (Array.isArray(obj[k]) && obj[k].length === 0) obj[k] = "";
  }
  return obj;
}

function unquote(v) {
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) return v.slice(1, -1);
  return v;
}

/** Sjednotí více YAML hlaviček do jedné.
 * - skaláry: první neprázdná hodnota vyhrává (pořadí klíčů = první výskyt)
 * - seznamy: sjednocení všech položek bez duplicit, v pořadí výskytu
 * - multiline scalary (|, >): zachovává původní formát, pokud je řádek vícenácti znaků nebo pokud je uvozován závěrem */
function mergeYamls(yamlArrays) {
  const merged = {};
  const order = [];
  for (const yarr of yamlArrays) {
    const obj = parseYamlSimple(yarr);
    for (const [k, v] of Object.entries(obj)) {
      const isList = Array.isArray(v);
      if (!(k in merged)) {
        order.push(k);
        merged[k] = isList ? v.slice() : v;
        continue;
      }
      if (isList) {
        if (!Array.isArray(merged[k])) merged[k] = [];
        for (const item of v) if (!merged[k].includes(item)) merged[k].push(item);
      } else if ((merged[k] === "" || merged[k] == null) && v !== "") {
        merged[k] = v; // doplnit chybějící skalár z pozdější poznámky
      }
    }
  }
  if (!order.length) return "";
  const out = ["---"];
  for (const k of order) {
    const v = merged[k];
    if (Array.isArray(v)) {
      out.push(k + ":");
      for (const item of v) out.push("  - " + (needsQuote(item) ? JSON.stringify(item) : item));
    } else {
      out.push(k + ": " + String(v));
    }
  }
  out.push("---");
  return out.join("\n") + "\n";
}

/** Hodnota seznamu potřebuje uvozovky (začíná @, obsahuje : apod.). */
function needsQuote(v) {
  return /^[@\[{&*!|>'"%#;()]/.test(v) || /: | #/.test(v) || v === "";
}

/** Nastaví `title` ve sloučené YAML hlavičce podle názvu výstupního souboru. */
function withTitle(yaml, title) {
  if (!title) return yaml;
  const t = needsQuote(title) ? JSON.stringify(title) : title;
  if (!yaml) return "---\ntitle: " + t + "\n---\n";
  // Replace only an existing 'title:' line; if none exists, insert one right after the opening '---'.
  if (/^title:.*$/m.test(yaml)) {
    return yaml.replace(/^title:.*$/m, "title: " + t);
  }
  if (/^---/.test(yaml)) {
    return yaml.replace(/^(---)/, "$1\n title: " + t);
  }
  // Fallback: prepend a fresh YAML block.
  return "---\ntitle: " + t + "\n---\n" + yaml;
}

/** V každém úseku (poznámce) smí být jen jeden H1 – název poznámky.
 * Všechny další H1 posune na H2, aby vnořené sekce (např. „Maturitní tahák“)
 * vypadaly jako podřízené názvu poznámky, ne jako samostatné poznámky.
 * Nadpisy uvnitř kódových bloků (``` / ~~~) se neupravují. */
function demoteExtraH1s(text, keepFirstH1) {
  const lines = text.split("\n");
  let fence = null;
  let kept = false;
  return lines.map((line) => {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = { ch: f[1][0], len: f[1].length };
      else if (f[1][0] === fence.ch && f[1].length >= fence.len && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      return line;
    }
    if (fence) return line;
    if (/^#\s/.test(line)) {
      if (keepFirstH1 && !kept) { kept = true; return line; }
      return line.replace(/^#\s/, "## ");
    }
    return line;
  }).join("\n");
}

/** Porovnání dvou hodnot z parseYamlSimple (skalár nebo seznam). */
function yamlValueEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Serializuje objekt do YAML textu (--- … ---) podle daného pořadí klíčů. */
function serializeYamlObj(obj, order) {
  const out = ["---"];
  const keys = Array.isArray(order) && order.length ? order : Object.keys(obj);
  const seen = new Set();
  const emit = (k) => {
    if (seen.has(k) || !(k in obj)) return;
    seen.add(k);
    const v = obj[k];
    if (Array.isArray(v)) {
      out.push(k + ":");
      for (const item of v) out.push("  - " + (needsQuote(item) ? JSON.stringify(item) : item));
    } else {
      out.push(k + ": " + String(v));
    }
  };
  for (const k of keys) emit(k);
  for (const k of Object.keys(obj)) emit(k);
  out.push("---");
  return out.join("\n") + "\n";
}

/** Aplikuje ruční úpravy YAML uživatele z existujícího výstupního souboru.
 *  newYaml – nově vygenerovaná hlavička; oldYamlLines – řádky YAML z výstupu;
 *  prevYaml – naposledy vygenerovaná hlavička (state). Klíč je „ruční“, když se jego
 *  hodnota v výstupu liší od naposledy vygenerované (nebo klíč ve výstupu přibyl).
 *  Ručně změněné/přidané klíče se zachovají; ručně smazané klíče se nevrátí.
 *  Ostatní klíče se převezmou z nově vygenerované hlavičky. */
function applyYamlOverrides(newYaml, oldYamlLines, prevYaml) {
  const newObj = parseYamlSimple(splitYaml(newYaml).yaml);
  const oldObj = parseYamlSimple(oldYamlLines);
  const prevObj = prevYaml ? parseYamlSimple(splitYaml(prevYaml).yaml) : null;
  const final = Object.assign({}, newObj);
  const order = Object.keys(newObj);
  // ručně smazané klíče (v prev, chybí v old) – neobnovovat
  if (prevObj) {
    for (const k of Object.keys(prevObj)) {
      if (!(k in oldObj)) delete final[k];
    }
  }
  for (const k of Object.keys(oldObj)) {
    const manual = !prevObj ? !(k in newObj) : (!(k in prevObj) || !yamlValueEqual(oldObj[k], prevObj[k]));
    if (manual) {
      final[k] = oldObj[k];
      if (!order.includes(k)) order.push(k);
    }
  }
  return serializeYamlObj(final, order);
}

/** Úroveň prvního nadpisu v textu (1–6), nadpisy v kódových blocích se přeskakují. 0 = žádný nadpis. */
function firstHeadingLevel(text) {
  const lines = text.split("\n");
  let fence = null;
  for (const line of lines) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = { ch: f[1][0], len: f[1].length };
      else if (f[1][0] === fence.ch && f[1].length >= fence.len && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (fence) continue;
    const h = line.match(/^(#{1,6})\s/);
    if (h) return h[1].length;
  }
  return 0;
}

/** Jeden H1 na poznámku ve výstupu: buď první vlastní H1 poznámky (režim auto),
 *  nebo vždy název souboru (režim always). Všechny další H1 v poznámce se posunou
 *  na H2, takže hranice mezi jednotlivými poznámkami jsou jasné a vnořené sekce
 *  nezůstávají na úrovni H1. Režim none: bez úprav. */
function buildSection(basename, body, heading) {
  if (heading === "none") return body;
  const ownTitleH1 = firstHeadingLevel(body) === 1;
  if (heading === "always" || !ownTitleH1) {
    // Přidáme H1 (název souboru) → všechny H1 v těle posuneme na H2.
    const processed = demoteExtraH1s(body, false);
    return "# " + basename + "\n\n" + processed.replace(/^\n+/, "");
  }
  // auto + vlastní H1 jako první nadpis: zůstává názvem poznámky, další H1 → H2
  return demoteExtraH1s(body, true);
}

// ┌─────────────────────────────────────────────────────────────────────┐
// │  Pomocné funkce                                                     │
// └─────────────────────────────────────────────────────────────────────┘

const SEPARATORS = { hr: "\n\n---\n\n", blank: "\n\n" };

const DEFAULT_SETTINGS = {
  debounceSeconds: 3,
  mergeOnStartup: true,
  showStatusBar: true,
  sets: [],
};

const uid = () => Math.random().toString(36).slice(2, 10);
const naturalCompare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const isAbsolutePath = (p) => /^(~($|[\\/])|\/|[A-Za-z]:[\\/])/.test(p);
const ensureMd = (p) => p && !p.toLowerCase().endsWith(".md") ? p + ".md" : p;
const sanitizeName = (s) => s.replace(/[\\/:*?"<>|]/g, "-").trim() || "Sada";
const parentOf = (p) => { const i = p.lastIndexOf("/"); return i < 0 ? "/" : p.slice(0, i); };
const inFolder = (p, folder) => folder === "/" || p.startsWith(folder + "/");

function newSet(extra) {
  return Object.assign({
    id: uid(),
    name: "Nová sada",
    enabled: true,
    sources: [],
    excludes: [],
    fileOrder: [],
    output: "",
    recursive: true,
    yaml: "all",
    heading: "auto",
    separator: "hr",
  }, extra || {});
}

// ┌─────────────────────────────────────────────────────────────────────┐
// │  Okna                                                               │
// └─────────────────────────────────────────────────────────────────────┘

class PathModal extends FuzzySuggestModal {
  constructor(app, items, onChoose, placeholder) {
    super(app);
    this.items = items;
    this.onChoose = onChoose;
    this.setPlaceholder(placeholder);
  }
  getItems() { return this.items; }
  getItemText(item) { return item.label; }
  onChooseItem(item) { this.onChoose(item); }
}

class ConfirmModal extends Modal {
  constructor(app, text, confirmLabel, onConfirm) {
    super(app);
    this.text = text;
    this.confirmLabel = confirmLabel;
    this.onConfirm = onConfirm;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("p", { text: this.text });
    const row = contentEl.createDiv({ cls: "modal-button-container" });
    const ok = row.createEl("button", { text: this.confirmLabel, cls: "mod-warning" });
    const cancel = row.createEl("button", { text: "Zrušit" });
    ok.addEventListener("click", () => { this.close(); this.onConfirm(); });
    cancel.addEventListener("click", () => this.close());
  }
  onClose() { this.contentEl.empty(); }
}

/** Modál pro ruční přerovnání výsledných souborů sady (drag & drop + šipky). */
class OrderModal extends Modal {
  constructor(app, plugin, set, onDone) {
    super(app);
    this.plugin = plugin;
    this.set = set;
    this.onDone = onDone;
    this.paths = [];
    this.titles = new Map();
    this.filter = "";
    this.dragPath = null;
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("nlm-modal");
    contentEl.addClass("nlm-modal-content");
    contentEl.createEl("h3", { text: "Pořadí souborů" });
    contentEl.createEl("p", {
      text: this.set.name + " · " + this.plugin.resolveFiles(this.set).length + " souborů · táhni za ⠿ nebo použij šipky",
      cls: "nlm-modal-sub",
    });

    const files = this.plugin.resolveFiles(this.set);
    this.titles = new Map(files.map((f) => [f.path, f.basename]));
    this.paths = files.map((f) => f.path);

    const bar = contentEl.createDiv({ cls: "nlm-modal-bar" });
    const search = bar.createEl("input", { type: "search", placeholder: "Filtrovat soubory…", cls: "nlm-search" });
    search.addEventListener("input", () => {
      this.filter = search.value.trim().toLowerCase();
      this.renderList();
    });
    const btnAlpha = bar.createEl("button", { text: "Abecedně" });
    btnAlpha.setAttribute("title", "Obnovit výchozí abecední pořadí");
    btnAlpha.addEventListener("click", () => {
      this.paths.sort((a, b) => naturalCompare(a, b));
      this.renderList();
    });

    if (!this.paths.length) {
      contentEl.createEl("p", { text: "Sada zatím neobsahuje žádné poznámky.", cls: "setting-item-description" });
    }

    this.listEl = contentEl.createDiv({ cls: "nlm-order-list" });

    const foot = contentEl.createDiv({ cls: "modal-button-container" });
    const save = foot.createEl("button", { text: "Uložit pořadí", cls: "mod-cta" });
    save.addEventListener("click", () => this.save());
    const cancel = foot.createEl("button", { text: "Zrušit" });
    cancel.addEventListener("click", () => this.close());

    this.renderList();
  }

  renderList() {
    if (!this.listEl) return;
    this.listEl.empty();
    const visible = this.paths.filter((p) => {
      if (!this.filter) return true;
      const name = (this.titles.get(p) || p).toLowerCase();
      return name.includes(this.filter) || p.toLowerCase().includes(this.filter);
    });
    if (!visible.length) {
      this.listEl.createEl("p", { text: "Nic nenalezeno.", cls: "setting-item-description" });
      return;
    }
    for (const p of visible) {
      const i = this.paths.indexOf(p);
      const row = this.listEl.createDiv({ cls: "nlm-order-row" });
      row.setAttribute("draggable", "true");
      row.createEl("span", { text: String(i + 1), cls: "nlm-order-num" });
      row.createEl("span", { text: "⠿", cls: "nlm-order-handle" });
      const label = row.createEl("span", { text: this.titles.get(p) || p, cls: "nlm-order-name" });
      label.setAttribute("title", p);

      const acts = row.createDiv({ cls: "nlm-order-acts" });
      const mk = (text, title, fn, disabled) => {
        const b = acts.createEl("button", { text, cls: "nlm-order-btn" });
        b.setAttribute("title", title);
        b.disabled = !!disabled;
        b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      };
      mk("⤒", "Na začátek", () => this.move(i, 0), i === 0);
      mk("↑", "Výš", () => this.move(i, i - 1), i === 0);
      mk("↓", "Níž", () => this.move(i, i + 1), i === this.paths.length - 1);
      mk("⤓", "Na konec", () => this.move(i, this.paths.length - 1), i === this.paths.length - 1);

      row.addEventListener("dragstart", (e) => {
        this.dragPath = p;
        row.addClass("is-dragging");
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", () => {
        this.dragPath = null;
        this.listEl.querySelectorAll(".nlm-order-row").forEach((el) => {
          el.removeClass("is-dragging");
          el.removeClass("is-drop-target");
        });
      });
      row.addEventListener("dragover", (e) => {
        if (!this.dragPath || this.dragPath === p) return;
        e.preventDefault();
        row.addClass("is-drop-target");
      });
      row.addEventListener("dragleave", () => {
        this.listEl.querySelectorAll(".nlm-order-row").forEach((el) => {
          el.removeClass("is-drop-target");
        });
      });
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        row.removeClass("is-drop-target");
        if (!this.dragPath || this.dragPath === p) return;
        const from = this.paths.indexOf(this.dragPath);
        const to = this.paths.indexOf(p);
        if (from < 0 || to < 0) return;
        this.paths.splice(from, 1);
        this.paths.splice(to, 0, this.dragPath);
        this.dragPath = null;
        this.renderList();
      });
    }
  }

  move(from, to) {
    if (to < 0 || to >= this.paths.length || from === to) return;
    const [item] = this.paths.splice(from, 1);
    this.paths.splice(to, 0, item);
    this.renderList();
  }

  save() {
    const def = this.plugin.defaultOrderPaths(this.set);
    const same = this.paths.length === def.length && this.paths.every((p, i) => p === def[i]);
    this.set.fileOrder = same ? [] : this.paths.slice();
    this.plugin.requestSave();
    if (this.onDone) this.onDone();
    this.close();
  }

  onClose() { this.contentEl.empty(); }
}

/** Náhled sloučeného souboru bez zápisu (dry-run). */
class PreviewModal extends Modal {
  constructor(app, plugin, set) {
    super(app);
    this.plugin = plugin;
    this.set = set;
  }

  async onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("nlm-modal");
    contentEl.addClass("nlm-modal-content");
    contentEl.createEl("h3", { text: "Náhled sloučení" });
    const out = (this.set.output || "").trim();
    contentEl.createEl("p", { text: this.set.name + " → " + (out || "výstup není zadán"), cls: "nlm-modal-sub" });

    const info = contentEl.createDiv({ cls: "nlm-preview-info", text: "Počítám…" });
    const pre = contentEl.createEl("pre", { cls: "nlm-preview-body" });

    const foot = contentEl.createDiv({ cls: "modal-button-container" });
    const btnWrite = foot.createEl("button", { text: "Zapsat teď", cls: "mod-cta" });
    btnWrite.disabled = true;
    const btnClose = foot.createEl("button", { text: "Zavřít" });
    btnClose.addEventListener("click", () => this.close());

    let res;
    try {
      res = await this.plugin.buildContent(this.set);
    } catch (e) {
      info.setText("Chyba: " + String((e && e.message) || e));
      return;
    }
    const bytes = new TextEncoder().encode(res.content).length;
    const h1 = (res.content.match(/^# /gm) || []).length;
    const nocite = (res.yaml.match(/^\s+- /gm) || []).length;
    info.setText(res.count + " poznámek · " + Math.max(1, Math.round(bytes / 1024)) + " kB · H1: " + h1 + " · nocite: " + nocite);

    const limit = 60000;
    pre.setText(res.content.length > limit
      ? res.content.slice(0, limit) + "\n\n… zkráceno, celkem " + res.content.length + " znaků"
      : res.content);

    btnWrite.disabled = false;
    btnWrite.addEventListener("click", async () => {
      btnWrite.disabled = true;
      try {
        const r = await this.plugin.doMerge(this.set);
        new Notice(r.changed ? "Zapsáno – " + r.count + " poznámek" : "Výstup už je aktuální");
        this.close();
      } catch (e) {
        new Notice("Chyba: " + String((e && e.message) || e));
        btnWrite.disabled = false;
      }
    });
  }

  onClose() { this.contentEl.empty(); }
}

// ┌─────────────────────────────────────────────────────────────────────┐
// │  Boční panel (sidebar)                                              │
// └─────────────────────────────────────────────────────────────────────┘

const STATE_ICONS = {
  ok: ["check", "check-circle-2"],
  stale: ["clock", "circle-dashed"],
  busy: ["loader-2", "refresh-cw"],
  error: ["alert-triangle", "x"],
};

/** Vloží ikonkový čip stavu (stejný jazyk jako v panelu souborů). */
function stateIcon(parent, state) {
  const b = parent.createSpan({ cls: "sbornik-badge sbornik-" + state });
  for (const name of STATE_ICONS[state] || []) {
    setIcon(b, name);
    if (b.querySelector("svg")) break;
  }
  return b;
}

class MergeSidebarView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return VIEW_NAME; }
  getIcon() { return "book-open"; }

  async onOpen() {
    // contentEl je scrollovatelná oblast panelu – containerEl obsahuje i hlavičku
    // panelu, proto se obsah musí vkládat sem, jinak se seznam neposouvá.
    const containerEl = this.contentEl;
    containerEl.empty();
    containerEl.addClass("sbornik-sidebar-content");

    // Hlavička
    const header = containerEl.createDiv({ cls: "nlm-sidebar-header" });
    const h2 = header.createEl("h2", { text: VIEW_NAME });
    h2.createSpan({ text: "v" + this.plugin.manifest.version, cls: "sbornik-version" });

    // globální akce
    const bar = containerEl.createDiv({ cls: "nlm-sidebar-bar" });
    const btnAll = bar.createEl("button", { cls: "mod-cta" });
    setIcon(btnAll, "layers");
    btnAll.createSpan({ text: "Sloučit vše" });
    btnAll.addEventListener("click", async () => { await this.plugin.mergeAllNow(); this.render(); });

    const btnRefresh = bar.createEl("button");
    setIcon(btnRefresh, "refresh-cw");
    btnRefresh.createSpan({ text: "Obnovit" });
    btnRefresh.addEventListener("click", () => this.render());

    // seznam sad
    containerEl.createEl("h3", { text: "Sady", cls: "nlm-sidebar-h3" });

    this.listEl = containerEl.createDiv({ cls: "nlm-sidebar-list" });
    this.render();
  }

  async onClose() { /* nic */ }

  render() {
    if (!this.listEl) return;
    this.listEl.empty();
    const sets = this.plugin.settings.sets;
    if (!sets.length) {
      const empty = this.listEl.createDiv({ cls: "nlm-empty" });
      empty.createEl("span", { text: "•" });
      empty.createEl("p", { text: "Zatím žádná sada." });
      empty.createEl("p", { text: "Přidejte si ji v Nastavení → Sborník nebo přes pravé tlačítko na složku či poznámku.", cls: "nlm-empty-hint" });
      return;
    }

    // celkový počet
    const enabledCount = sets.filter((s) => s.enabled).length;
    const total = sets.length;
    const countBar = this.listEl.createDiv({ cls: "nlm-count-bar" });
    countBar.createEl("span", { text: enabledCount + " / " + total + " aktivních", cls: "nlm-count-text" });

    for (const set of sets) this.renderSetRow(set);
  }

  renderSetRow(set) {
    const rt = this.plugin.rt.get(set.id);
    const busy = !!(rt && rt.busy);
    const card = this.listEl.createDiv({ cls: "nlm-card" + (set.enabled ? "" : " is-disabled") + (busy ? " is-busy" : "") });

    // hlavička: přepínač + název
    const head = card.createDiv({ cls: "nlm-card-head" });
    const toggle = head.createEl("input", { type: "checkbox", cls: "nlm-card-toggle" });
    toggle.checked = set.enabled;
    toggle.setAttribute("title", set.enabled ? "Sada je zapnutá" : "Sada je vypnutá");
    toggle.addEventListener("change", () => { set.enabled = toggle.checked; this.plugin.requestSave(); this.render(); });
    // název sady – přímo editovatelný, aby šlo přejmenovat i z panelu
    const nameInput = head.createEl("input", { type: "text", cls: "nlm-card-name" });
    nameInput.value = set.name;
    nameInput.setAttribute("aria-label", "Název sady");
    nameInput.title = "Klikněte a přejmenujte sadu";
    const commitName = () => {
      const v = nameInput.value.trim();
      if (!v) { nameInput.value = set.name; return; }
      if (v === set.name) return;
      set.name = v;
      nameInput.value = v;
      this.plugin.requestSave();
      this.plugin.scheduleSet(set);
      if (this.plugin.settingTab) this.plugin.settingTab.refreshIfOpen();
    };
    nameInput.addEventListener("change", commitName);
    nameInput.addEventListener("blur", commitName);
    nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); nameInput.blur(); }
      else if (e.key === "Escape") { nameInput.value = set.name; nameInput.blur(); }
    });

    // tlačítko sloučit – kompaktní ikona v pravém horním rohu karty
    const btnMergeHead = head.createEl("button", { cls: "clickable-icon nlm-card-merge" + (busy ? " is-busy" : "") });
    setIcon(btnMergeHead, busy ? "loader-2" : "play");
    btnMergeHead.setAttribute("aria-label", busy ? "Slučuje se…" : "Sloučit sadu teď");
    btnMergeHead.title = busy ? "Slučuje se…" : "Sloučit sadu teď";
    btnMergeHead.disabled = busy || !set.enabled;
    btnMergeHead.addEventListener("click", async () => { await this.plugin.runSet(set, true); this.render(); });

    const count = rt && rt.count != null ? rt.count : null;

    // výstup – název souboru + zkrácená složka (bez RTL hacku)
    const out = (set.output || "").trim();
    const outEl = card.createDiv({ cls: "nlm-card-out" });
    outEl.setAttribute("title", out || "výstup není zadán");
    if (!out) {
      outEl.createEl("span", { text: "výstup není zadán", cls: "nlm-muted" });
    } else {
      const parts = out.split("/");
      const file = parts.pop();
      outEl.createEl("span", { text: "→", cls: "nlm-card-arrow" });
      outEl.createEl("span", { text: file, cls: "nlm-card-file" });
      if (parts.length) outEl.createEl("span", { text: parts.join("/"), cls: "nlm-card-dir" });
    }

    // stav
    const status = card.createDiv({ cls: "nlm-card-status" });
    if (busy) {
      stateIcon(status, "busy");
      status.createEl("span", { text: "slučuje se…", cls: "nlm-busy" });
    } else if (rt && rt.time) {
      const t = new Date(rt.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (rt.error) {
        stateIcon(status, "error");
        status.createEl("span", { text: rt.error, cls: "nlm-error" });
      } else {
        stateIcon(status, "ok");
        const parts = [t];
        if (count != null) parts.push(count + " souborů");
        parts.push(Math.max(1, Math.round(rt.bytes / 1024)) + " kB");
        status.createEl("span", { text: parts.join(" · "), cls: "nlm-ok" });
      }
    } else {
      stateIcon(status, "stale");
      status.createEl("span", { text: count != null ? count + " souborů · nesloučeno" : "Zatím nesloučeno", cls: "nlm-muted" });
    }

    // akce – tři kompaktní ikony na jednom řádku (náhled / otevřít / pořadí)
    const actions = card.createDiv({ cls: "nlm-card-actions" });
    const btnPreview = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnPreview, "eye");
    btnPreview.setAttribute("aria-label", "Náhled sloučení");
    btnPreview.title = "Náhled sloučení";
    btnPreview.addEventListener("click", () => new PreviewModal(this.plugin.app, this.plugin, set).open());

    const btnOpen = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnOpen, "external-link");
    btnOpen.setAttribute("aria-label", "Otevřít výstupní soubor");
    btnOpen.title = "Otevřít výstupní soubor";
    btnOpen.disabled = !out;
    btnOpen.addEventListener("click", () => this.plugin.openOutput(set));

    const btnOrder = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnOrder, "list-ordered");
    btnOrder.setAttribute("aria-label", "Pořadí souborů");
    btnOrder.title = "Pořadí souborů";
    btnOrder.disabled = !set.enabled;
    btnOrder.addEventListener("click", () => new OrderModal(this.plugin.app, this.plugin, set, () => {
      this.plugin.scheduleSet(set);
      this.render();
    }).open());
  }
}

// ┌─────────────────────────────────────────────────────────────────────┐
//  Plugin                                                               │
// └─────────────────────────────────────────────────────────────────────┘

module.exports = class SbornikPlugin extends Plugin {
  async onload() {
    this.rt = new Map();
    this.timers = new Map();
    this.cache = new Map();
    this._explorerCache = new Map();
    this._explorerFlushTimer = null;
    this.settingTab = null;
    this.sidebarView = null;
    this.state = { sets: {} };
    // detekce úprav od Linteru (viz _patchVaultWriters)
    this._linterWriteMarks = new Map();
    this._wrappedVault = [];
    this._patchVaultWriters();

    await this.loadSettings();

    // registrace bočního panelu
    this.registerView(VIEW_TYPE, (leaf) => {
      this.sidebarView = new MergeSidebarView(leaf, this);
      return this.sidebarView;
    });

    this.settingTab = new MergeSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.statusBarEl = this.addStatusBarItem();
    this.updateStatusBar();

    // tlačítko v pásu karet – otevře boční panel
    this.addRibbonIcon("book-open", "Otevřít panel Sborníku", () => this.openSidebar());

    this.addCommand({
      id: "merge-all-now",
      name: "Sloučit všechny sady teď",
      callback: () => this.mergeAllNow(),
    });
    this.addCommand({
      id: "merge-one-now",
      name: "Sloučit vybranou sadu teď…",
      callback: () => {
        if (!this.settings.sets.length) { new Notice("Zatím nemáte žádnou sadu."); return; }
        this.pickSet(false, (set) => this.runSet(set, true));
      },
    });
    this.addCommand({
      id: "open-sidebar",
      name: "Otevřít panel Sborníku",
      callback: () => this.openSidebar(),
    });
    this.addCommand({
      id: "add-current-note",
      name: "Přidat aktuální poznámku do sady…",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "md") return false;
        if (!checking) this.addToSet(f);
        return true;
      },
    });

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      const isFolder = file instanceof TFolder;
      if (!isFolder && !(file instanceof TFile && file.extension === "md")) return;
      menu.addItem((item) => item
        .setTitle("Sloučit: přidat do sady…")
        .setIcon("layers")
        .onClick(() => this.addToSet(file)));
      for (const set of this.settings.sets) {
        if (set.sources.some((s) => s.path === file.path)) {
          menu.addItem((item) => item
            .setTitle("Sloučit: odebrat ze sady „" + set.name + "“")
            .setIcon("x")
            .onClick(() => this.removeFromSet(set, file)));
        }
      }
    }));

    this.app.workspace.onLayoutReady(() => {
      this.closeDuplicateSidebars();
      this.registerEvent(this.app.vault.on("modify", (f) => this.onFileEvent(f)));
      this.registerEvent(this.app.vault.on("create", (f) => this.onFileEvent(f)));
      this.registerEvent(this.app.vault.on("delete", (f) => this.onFileEvent(f)));
      this.registerEvent(this.app.vault.on("rename", (f, oldPath) => this.onRename(f, oldPath)));
      this.registerEvent(this.app.workspace.on("layout-change", () => this.watchExplorer()));
      this.watchExplorer();
      if (this.settings.mergeOnStartup) {
        for (const set of this.settings.sets) if (set.enabled) this.scheduleSet(set);
      }
    });
  }

  onunload() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    clearTimeout(this._saveTimer);
    clearTimeout(this._explorerFlushTimer);
    if (this._explorerObserver) { this._explorerObserver.disconnect(); this._explorerObserver = null; }
    this._restoreVaultWriters();
    this.saveData(this.settings);
  }

  // ── detekce úprav od Linteru ──────────────────────────────────────────────
  // Linter nevysílá žádnou veřejnou událost (viz issue platers/obsidian-linter#1215),
  // zapisuje ale přes vault.process / vault.modify. Obsidian načítá pluginy přes
  // require(<cesta k main.js>), takže stack volání obsahuje cestu pluginu – podle
  // „obsidian-linter“ ve stacku poznáme, že zápis přišel od Linteru.
  _patchVaultWriters() {
    const wrap = (obj, key) => {
      const orig = obj[key];
      if (typeof orig !== "function" || orig.__sbornikWrapped) return;
      const marks = this._linterWriteMarks;
      const wrapped = function (...args) {
        try {
          const stack = new Error().stack || "";
          if (stack.includes("obsidian-linter")) {
            const a0 = args[0];
            const p = a0 && a0.path ? a0.path : (typeof a0 === "string" ? a0 : null);
            if (p) marks.set(normalizePath(p), Date.now());
          }
        } catch (e) { /* nikdy nesmí shodit zápis */ }
        return orig.apply(this, args);
      };
      wrapped.__sbornikWrapped = true;
      obj[key] = wrapped;
      this._wrappedVault.push([obj, key, orig]);
    };
    wrap(this.app.vault, "process");
    wrap(this.app.vault, "modify");
  }

  _restoreVaultWriters() {
    for (const [obj, key, orig] of this._wrappedVault) {
      try { obj[key] = orig; } catch (e) { /* ignore */ }
    }
    this._wrappedVault = [];
  }

  /** true, pokud poslední zápis do souboru přišel od Linteru (platí ~3 s).
   *  Značka se při přečtení spotřebuje, aby jeden zápis Linteru neoznačil další. */
  wasLinterWrite(path) {
    const key = normalizePath(path || "");
    const t = this._linterWriteMarks.get(key);
    if (t == null) return false;
    this._linterWriteMarks.delete(key);
    return Date.now() - t <= 3000;
  }

  /** Pohltí aktuální YAML výstupního souboru do stavu jako „vygenerovanou“ –
   *  používá se, když výstup změnil Linter (nebo jen formátování): taková změna
   *  se pak nepočítá jako ruční úprava uživatele. */
  async absorbOutputYaml(set, file) {
    try {
      const text = await this.app.vault.cachedRead(file);
      const { yaml } = splitYaml(text);
      if (!yaml.length) return;
      const cur = "---\n" + yaml.join("\n") + "\n---\n";
      if (!this.state.sets[set.id]) this.state.sets[set.id] = { yaml: cur };
      else this.state.sets[set.id].yaml = cur;
      await this.saveState();
    } catch (e) { /* stav není kritický */ }
  }

  /** Formátování výstupu bez změny hodnot (např. Linter jen přeuspořádal řádky):
   *  když se hodnoty rovnají naposledy vygenerovaným, pohlť je do stavu. */
  async checkAbsorbFormatting(set, file) {
    try {
      const text = await this.app.vault.cachedRead(file);
      const { yaml } = splitYaml(text);
      if (!yaml.length) return;
      const prev = this.state.sets[set.id] && this.state.sets[set.id].yaml;
      if (!prev) return;
      const a = JSON.stringify(parseYamlSimple(yaml));
      const b = JSON.stringify(parseYamlSimple(splitYaml(prev).yaml));
      if (a === b) await this.absorbOutputYaml(set, file);
    } catch (e) { /* ignore */ }
  }

  /** Obsluhuje změny nastavení v data.json (iCloud, Google Drive sync). */
  onExternalSettingsChange() {
    this.loadSettings();
    this.refreshExplorer();
    this.render();
  }

  async openSidebar() {
    // Pokud už panel existuje, jen ho odhalíme – nikdy neotevíráme duplicitní záložku.
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    // Open in right sidebar instead of creating a new tab
    const leaf = this.app.workspace.getRightLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  /** Zavře všechny panely Sborníku kromě prvního (úklid duplicit po reloadu). */
  closeDuplicateSidebars() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    for (let i = 1; i < leaves.length; i++) leaves[i].detach();
  }

  // ---- indikátor ve file exploreru --------------------------------------
  /** Stav výstupu sady: busy | error | stale | ok (s cache). */
  getExplorerState(set) {
    const cached = this._explorerCache.get(set.id);
    if (cached) return cached.state;
    const rt = this.rt.get(set.id);
    if (rt && rt.busy) return "busy";
    if (rt && rt.error) return "error";
    if (!rt || !rt.time) return "stale";
    let newest = 0;
    for (const f of this.resolveFiles(set)) {
      if (f.stat && f.stat.mtime > newest) newest = f.stat.mtime;
    }
    const state = newest > rt.time + 1000 ? "stale" : "ok";
    this._explorerCache.set(set.id, { state, newest });
    return state;
  }

  /** Dorazí badge k výstupním souborům v panelu souborů (idempotentní, bez překreslení stromu). */
  refreshExplorer() {
    const root = document.querySelector('.workspace-leaf-content[data-type="file-explorer"]');
    if (!root) return;
    const map = new Map();
    for (const set of this.settings.sets) {
      const out = (set.output || "").trim();
      if (!out || isAbsolutePath(out)) continue;
      map.set(normalizePath(out), this.getExplorerState(set));
    }
    const LABEL = { ok: "Sborník: aktuální", stale: "Sborník: čeká na sloučení", busy: "Sborník: slučuje se…", error: "Sborník: chyba" };
    const ICONS = STATE_ICONS;
    this._explorerPatch = true;
    try {
      for (const el of root.querySelectorAll(".nav-file-title[data-path]")) {
        const p = el.getAttribute("data-path");
        const state = map.get(p);
        const badge = el.querySelector(".sbornik-badge");
        if (!state) {
          if (badge) badge.remove();
          if (el.hasAttribute("data-sbornik")) el.removeAttribute("data-sbornik");
          continue;
        }
        if (badge && el.getAttribute("data-sbornik") === state) continue;
        el.setAttribute("data-sbornik", state);
        const b = badge || el.createSpan({ cls: "sbornik-badge" });
        b.className = "sbornik-badge sbornik-" + state;
        b.empty();
        for (const name of ICONS[state]) {
          setIcon(b, name);
          if (b.querySelector("svg")) break;
        }
        b.setAttribute("aria-label", LABEL[state]);
        b.setAttribute("title", LABEL[state]);
        // znovu spustit náběh čipu při každé změně stavu
        void b.offsetWidth;
        b.classList.add("is-pop");
      }
    } finally {
      this._explorerPatch = false;
    }
  }

  /** Plánuje refreshExplorer() s debounce 200 ms, aby se víc volání sloučilo do jednoho. */
  flushExplorer() {
    clearTimeout(this._explorerFlushTimer);
    this._explorerFlushTimer = setTimeout(() => {
      this._explorerFlushTimer = null;
      this.refreshExplorer();
    }, 200);
  }

  /** Sleduje překreslení panelu souborů; vlastní zápisy ignoruje, ostatní sdruží do jednoho běhu. */
  watchExplorer() {
    const root = document.querySelector('.workspace-leaf-content[data-type="file-explorer"]');
    if (this._explorerObserver) { this._explorerObserver.disconnect(); this._explorerObserver = null; }
    if (!root) return;
    this._explorerObserver = new MutationObserver(() => {
      if (this._explorerPatch) return;
      this.flushExplorer();
    });
    this._explorerObserver.observe(root, { childList: true, subtree: true });
    this.refreshExplorer();
  }

  // ---- nastavení ---------------------------------------------------------
  /** Vault-relativní cesta do konfigurační složky (funguje na desktopu i mobilu). */
  configPath(rel) {
    const cfg = (this.app.vault.configDir || ".obsidian").replace(/^\/+|\/+$/g, "");
    return normalizePath(cfg + "/" + rel);
  }

  async loadSettings() {
    try {
      let data = await this.loadData();
      // Vault-relativní cesty přes configDir fungují na desktopu i na mobilu.
      // getBasePath() na mobilním adaptéru neexistuje a shodí celé načtení nastavení.
      const dataPath = this.configPath("plugins/sbornik/data.json");
      const bakPath = this.configPath("sbornik-settings-backup.json");
      const tplPath = this.configPath("plugins/sbornik/data.json.template");

      const hasSets = data && Array.isArray(data.sets) && data.sets.length > 0;

      if (!hasSets) {
        // data.json chybí nebo má prázdné sady – zkus zálohu (mimo plugin složku), pak šablonu
        try {
          const bakContent = await this.app.vault.adapter.read(bakPath);
          const bakData = JSON.parse(bakContent);
          if (bakData && Array.isArray(bakData.sets) && bakData.sets.length > 0) {
            // záloha má sady – použij ji a obnoví i data.json
            data = bakData;
            await this.app.vault.adapter.write(dataPath, bakContent);
            console.log("[Sborník] Nastavení obnoveno ze zálohy:", bakData.sets.length, "sad");
          } else {
            throw new Error("Záloha má prázdné sady");
          }
        } catch (e) {
          try {
            const content = await this.app.vault.adapter.read(tplPath);
            data = JSON.parse(content);
            // zkopírovat do data.json, aby se nastavení zachránilo i po restartu
            await this.app.vault.adapter.write(dataPath, content);
            console.log("[Sborník] Načtena šablona nastavení");
          } catch (e2) {
            data = {};
            console.warn("[Sborník] Nelze načíst ani zálohu, ani šablonu:", e2.message);
          }
        }
      } else {
        console.log("[Sborník] Načteno", data.sets.length, "sad z data.json");
      }

      // Udržovat zálohu nastavení mimo plugin složku (přežije smazání data.json při aktualizaci pluginu).
      // Zapisovat ji jen když načtená data obsahují sady – jinak by prázdný stav přepsal dobrou zálohu
      // (např. když iCloud ještě nestačil stáhnout data.json).
      if (data && Array.isArray(data.sets) && data.sets.length) {
        try {
          const content = JSON.stringify(data, null, 2);
          await this.app.vault.adapter.write(bakPath, content);
        } catch (e) { /* záloha není kritická */ }
      }

      this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
      this.settings.sets = (data.sets || []).map((s) => newSet(s));
      // zajistit .md koncovku u výstupu
      for (const set of this.settings.sets) {
        if (set.output && !isAbsolutePath(set.output)) set.output = ensureMd(set.output);
      }
      // stav „naposledy vygenerované YAML“ pro zachování ručních úprav ve výstupu
      try {
        const statePath = this.configPath("sbornik-state.json");
        const raw = await this.app.vault.adapter.read(statePath);
        const parsed = JSON.parse(raw);
        this.state = (parsed && typeof parsed === "object" && parsed.sets) ? parsed : { sets: {} };
      } catch (e) {
        this.state = { sets: {} };
      }
    } catch (e) {
      // Kritická chyba při načítání nastavení – použít výchozí hodnoty, aby plugin mohl běžet
      console.warn("[Sborník] Chyba při načítání nastavení:", e);
      this.settings = Object.assign({}, DEFAULT_SETTINGS, { sets: [] });
    }
  }

  requestSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveData(this.settings), 400);
  }

  /** Uloží nastavení a vytvoří zálohu mimo plugin složku (přežije reinstalaci přes BRAT). */
  async saveData(data) {
    try {
      await super.saveData(data); // zápis data.json přes základní třídu
    } catch (e) {
      console.warn("[Sborník] super.saveData selhalo:", e);
    }
    try {
      const bakPath = this.configPath("sbornik-settings-backup.json");
      await this.app.vault.adapter.write(bakPath, JSON.stringify(data, null, 2));
    } catch (e) {
      console.warn("[Sborník] záloha nastavení selhala:", e);
    }
  }

  // ---- výběr cest, sady --------------------------------------------------
  pathExists(item) {
    return item.path === "/" || !!this.app.vault.getAbstractFileByPath(item.path);
  }

  pickPath(kind, cb) {
    let items;
    if (kind === "folder") {
      items = this.app.vault.getAllLoadedFiles()
        .filter((f) => f instanceof TFolder)
        .map((f) => ({ path: f.path, label: f.path === "/" ? "/ (celý vault)" : f.path }));
    } else {
      items = this.app.vault.getMarkdownFiles().map((f) => ({ path: f.path, label: f.path }));
    }
    new PathModal(this.app, items, (it) => cb(it.path),
      kind === "folder" ? "Vyberte složku…" : "Vyberte poznámku…").open();
  }

  pickSet(allowNew, cb) {
    const items = [];
    if (allowNew) items.push({ label: "➕ Nová sada", isNew: true });
    for (const set of this.settings.sets) items.push({ label: set.name, set });
    new PathModal(this.app, items, (it) => cb(it.isNew ? null : it.set), "Vyberte sadu…").open();
  }

  addToSet(file) {
    this.pickSet(true, (set) => {
      const isFolder = file instanceof TFolder;
      const type = isFolder ? "folder" : "file";
      if (!set) {
        const name = isFolder ? (file.path === "/" ? this.app.vault.getName() : file.name) : file.basename;
        set = newSet({ name, output: "Sloučeno/" + sanitizeName(name) + ".md" });
        this.settings.sets.push(set);
      }
      if (!set.sources.some((s) => s.type === type && s.path === file.path)) {
        set.sources.push({ type, path: file.path });
      }
      this.requestSave();
      this.scheduleSet(set);
      new Notice("Přidáno do sady „" + set.name + "“");
      if (this.settingTab) this.settingTab.refreshIfOpen();
      if (this.sidebarView) this.sidebarView.render();
    });
  }

  removeFromSet(set, file) {
    set.sources = set.sources.filter((s) => s.path !== file.path);
    this.requestSave();
    this.scheduleSet(set);
    new Notice("Odebráno ze sady „" + set.name + "“");
    if (this.settingTab) this.settingTab.refreshIfOpen();
    if (this.sidebarView) this.sidebarView.render();
  }

  // ---- události ----------------------------------------------------------
  outputPaths() {
    const s = new Set();
    for (const set of this.settings.sets) {
      const o = (set.output || "").trim();
      if (o && !isAbsolutePath(o)) s.add(normalizePath(o));
    }
    return s;
  }

  isExcluded(set, p) {
    return set.excludes.some((e) => (e.type === "file" ? e.path === p : inFolder(p, e.path)));
  }

  /** Patří soubor na cestě p do sady? */
  matches(set, p, outputs) {
    if (!p || !p.toLowerCase().endsWith(".md")) return false;
    if ((outputs || this.outputPaths()).has(p)) return false;
    if (this.isExcluded(set, p)) return false;
    return set.sources.some((s) => {
      if (s.type === "file") return s.path === p;
      if (!inFolder(p, s.path)) return false;
      return set.recursive || parentOf(p) === s.path;
    });
  }

  onFileEvent(file) {
    if (!file) return;
    const outputs = this.outputPaths();
    const p = normalizePath(file.path || "");
    if (file instanceof TFile) {
      this.cache.delete(file.path);
      const isLinter = this.wasLinterWrite(file.path);
      for (const set of this.settings.sets) {
        if (!set.enabled) continue;
        const out = normalizePath((set.output || "").trim());
        if (out && p === out) {
          // změna výstupního souboru nikdy nespustí sloučení; úpravu od Linteru
          // (příp. jen formátování) pohlť do stavu, ať se nepočítá jako ruční
          if (isLinter) this.absorbOutputYaml(set, file);
          else this.checkAbsorbFormatting(set, file);
          continue;
        }
        if (this.matches(set, file.path, outputs)) this.scheduleSet(set);
      }
      return;
    }
    for (const set of this.settings.sets) {
      if (set.enabled && this.overlaps(set, file.path)) this.scheduleSet(set);
    }
  }

  overlaps(set, p) {
    return set.sources.some((s) =>
      s.path === p || inFolder(s.path, p) || (s.type === "folder" && inFolder(p, s.path)));
  }

  onRename(file, oldPath) {
    const touched = this.updatePathsOnRename(oldPath, file.path);
    this.cache.delete(oldPath);
    this.cache.delete(file.path);
    const outputs = this.outputPaths();
    for (const set of this.settings.sets) {
      if (!set.enabled) continue;
      if (touched.has(set) || this.matches(set, file.path, outputs) || this.matches(set, oldPath, outputs)) {
        this.scheduleSet(set);
      }
    }
    if (touched.size && this.settingTab) this.settingTab.refreshIfOpen();
    if (touched.size && this.sidebarView) this.sidebarView.render();
  }

  updatePathsOnRename(oldPath, newPath) {
    const touched = new Set();
    const fix = (p) => {
      if (p === oldPath) return newPath;
      if (p.startsWith(oldPath + "/")) return newPath + p.slice(oldPath.length);
      return p;
    };
    for (const set of this.settings.sets) {
      for (const list of [set.sources, set.excludes]) {
        for (const item of list) {
          const np = fix(item.path);
          if (np !== item.path) { item.path = np; touched.add(set); }
        }
      }
      if (Array.isArray(set.fileOrder)) {
        const fixed = set.fileOrder.map((p) => fix(p));
        if (fixed.some((p, i) => p !== set.fileOrder[i])) { set.fileOrder = fixed; touched.add(set); }
      }
      const o = (set.output || "").trim();
      if (o && !isAbsolutePath(o)) {
        const np = fix(normalizePath(o));
        if (np !== normalizePath(o)) { set.output = np; touched.add(set); }
      }
    }
    if (touched.size) this.requestSave();
    return touched;
  }

  // ---- plánování a běh ---------------------------------------------------
  scheduleSet(set) {
    clearTimeout(this.timers.get(set.id));
    const ms = Math.max(0.1, Number(this.settings.debounceSeconds) || 3) * 1000;
    this.timers.set(set.id, setTimeout(() => this.runSet(set), ms));
    this._explorerCache.delete(set.id);
    this.flushExplorer();
  }

  async mergeAllNow() {
    const active = this.settings.sets.filter((s) => s.enabled);
    if (!active.length) { new Notice("Žádná zapnutá sada."); return; }
    // Aggreguj chyby pro každou sadu
    const results = {};
    for (const set of active) {
      clearTimeout(this.timers.get(set.id));
      try {
        await this.runSet(set, true);
        const rt = this.rt.get(set.id);
        results.set(set.id, { changed: !rt.error, error: rt.error });
      } catch (e) {
        results.set(set.id, { changed: false, error: String(e.message) });
      }
      if (!results[set.id].changed) continue;
    }
    let ok = 0;
    for (const [id, r] of Object.entries(results)) {
      if (r.changed) ok++;
    }
    new Notice("Slučeno sad: " + ok + " / " + active.length + " (chybí: " + Object.values(results).filter(r => !r.changed).map(x => x.error).join(", ") + "))");
    this.updateStatusBar();
    if (this.sidebarView) this.sidebarView.render();
  }

  async runSet(set, announce) {
    let rt = this.rt.get(set.id);
    if (!rt) { rt = {}; this.rt.set(set.id, rt); }
    if (rt.busy) { rt.again = true; return; }
    rt.busy = true;
    this.updateStatusBar();
    if (this.sidebarView) this.sidebarView.render();
    try {
      do {
        rt.again = false;
        const res = await this.doMerge(set);
        Object.assign(rt, res, { time: Date.now(), error: null });
        if (announce && res.changed) new Notice("Sada „" + set.name + "“ aktualizována (" + res.count + " poznámek)");
        else if (announce) new Notice("Sada „" + set.name + "“ je aktuální");
      } while (rt.again);
    } catch (err) {
      const msg = String((err && err.message) || err);
      if (rt.error !== msg) new Notice("Sada „" + set.name + "“: " + msg);
      rt.error = msg;
      rt.time = Date.now();
      console.error("[Sborník]", err);
    } finally {
      rt.busy = false;
      this.updateStatusBar();
      this._explorerCache.delete(set.id);
      this.flushExplorer();
      if (this.settingTab) this.settingTab.refreshStatus(set);
      if (this.sidebarView) this.sidebarView.render();
    }
  }

  resolveFiles(set, outputs) {
    const vault = this.app.vault;
    if (!outputs) outputs = this.outputPaths();
    const seen = new Set();
    const files = [];
    const add = (f) => {
      // explicitní pojistka: výstupní soubor téže sady se nesmí sám do sebe slučovat (zacyklení)
      if (f.path === normalizePath(set.output)) return;
      if (f.extension !== "md" || outputs.has(f.path) || seen.has(f.path) || this.isExcluded(set, f.path)) return;
      seen.add(f.path);
      files.push(f);
    };
    for (const src of set.sources) {
      if (src.type === "file") {
        const f = vault.getAbstractFileByPath(src.path);
        if (f instanceof TFile) add(f);
        continue;
      }
      const folder = src.path === "/" ? vault.getRoot() : vault.getAbstractFileByPath(src.path);
      if (!(folder instanceof TFolder)) continue;
      const found = [];
      const walk = (fd) => {
        for (const ch of fd.children) {
          // pojistka proti zastaralým children po smazání (např. přes iCloud/sync): soubor musí opravdu existovat
          if (!vault.getAbstractFileByPath(ch.path)) continue;
          if (ch instanceof TFile) { if (ch.extension === "md") found.push(ch); }
          else if (ch instanceof TFolder && set.recursive) walk(ch);
        }
      };
      walk(folder);
      found.sort((a, b) => naturalCompare(a.path, b.path));
      found.forEach(add);
    }
    return this.applyFileOrder(set, files);
  }

  /** Použije vlastní pořadí souborů (set.fileOrder). Soubory mimo seznam zůstanou na konci. */
  applyFileOrder(set, files) {
    const order = Array.isArray(set.fileOrder) ? set.fileOrder : [];
    if (!order.length) return files;
    const rank = new Map();
    order.forEach((p, i) => rank.set(p, i));
    return files
      .map((f, i) => ({ f, i, r: rank.has(f.path) ? rank.get(f.path) : Infinity }))
      .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r))
      .map((x) => x.f);
  }

  /** Vrátí {yaml, cleanedBody} z cache (invalidace podle mtime/size). */
  async getParsed(file, mode) {
    let e = this.cache.get(file.path);
    if (!e || e.mtime !== file.stat.mtime || e.size !== file.stat.size) {
      e = { mtime: file.stat.mtime, size: file.stat.size };
      this.cache.set(file.path, e);
    }
    if (e.yaml === undefined || e[mode] === undefined) {
      const text = await this.app.vault.cachedRead(file);
      const { yaml, body } = splitYaml(text);
      e.yaml = yaml;
      e[mode] = stripYaml(body, mode);
    }
    return { yaml: e.yaml, cleaned: e[mode] };
  }

  /** Sestaví obsah sloučeného souboru bez zápisu (používá náhled i sloučení). */
  async buildContent(set) {
    let out = (set.output || "").trim();
    if (!out) throw new Error("Není zadán výstupní soubor.");
    out = ensureMd(out);
    set.output = out;
    if (isAbsolutePath(out) && !Platform.isDesktopApp) {
      throw new Error("Absolutní cesta funguje jen v počítači, ne v mobilní aplikaci.");
    }

    const outputs = this.outputPaths();
    const sections = [];
    const yamlParts = [];
    let files = this.resolveFiles(set, outputs);
    // ghost soubory: smazané mimo Obsidian (např. přes iCloud sync) mohou zůstat ve
    // stromu složky – ověřit existenci na disku, jinak by se slučovaly mrtvé poznámky
    const existsChecks = await Promise.all(files.map((f) =>
      this.app.vault.adapter.exists(f.path).then((ok) => (ok ? f : null)).catch(() => f)
    ));
    files = existsChecks.filter(Boolean);
    for (const file of files) {
      const { yaml, cleaned } = await this.getParsed(file, set.yaml);
      if (set.yaml === "first") {
        if (yaml.length && !yamlParts.length) yamlParts.push(yaml);
      } else {
        if (yaml.length) yamlParts.push(yaml);
      }
      if (cleaned) sections.push(buildSection(file.basename, cleaned, set.heading));
    }

    const mergedYaml = mergeYamls(yamlParts);
    const outName = out.replace(/\.md$/i, "").split("/").pop();
    const generatedYaml = withTitle(mergedYaml, outName);
    // zachovat ruční úpravy YAML ve výstupním souboru (viz applyYamlOverrides)
    const finalYaml = await this.applyYamlOverrides(set, generatedYaml);
    const content = finalYaml + sections.join(SEPARATORS[set.separator] || SEPARATORS.hr) + (sections.length ? "\n" : "");
    return { out, content, count: sections.length, files, yaml: finalYaml };
  }

  /** Přečte YAML z existujícího výstupního souboru a zachová ručně změněné klíče.
   *  Stav „naposledy vygenerované YAML“ se drží v .obsidian/sbornik-state.json. */
  async applyYamlOverrides(set, newYaml) {
    try {
      const out = (set.output || "").trim();
      if (!out || isAbsolutePath(out)) return newYaml;
      const f = this.app.vault.getAbstractFileByPath(normalizePath(out));
      if (!(f instanceof TFile)) return newYaml;
      const text = await this.app.vault.cachedRead(f);
      const { yaml } = splitYaml(text);
      if (!yaml.length) return newYaml;
      const prev = this.state && this.state.sets && this.state.sets[set.id] ? this.state.sets[set.id].yaml : null;
      return applyYamlOverrides(newYaml, yaml, prev);
    } catch (e) {
      console.warn("[Sborník] Zachování ruční YAML selhalo:", e);
      return newYaml;
    }
  }

  /** Zapamatuje si vygenerovanou YAML hlavičku sady (do .obsidian/sbornik-state.json). */
  recordYamlState(setId, yaml) {
    if (!this.state || !this.state.sets) this.state = { sets: {} };
    this.state.sets[setId] = { yaml };
    this.saveState();
  }

  async saveState() {
    try {
      const statePath = this.configPath("sbornik-state.json");
      await this.app.vault.adapter.write(statePath, JSON.stringify(this.state || { sets: {} }, null, 2));
    } catch (e) { /* stav není kritický */ }
  }

  async doMerge(set) {
    const { out, content, count, yaml } = await this.buildContent(set);
    const changed = isAbsolutePath(out) ? await this.writeAbsolute(out, content) : await this.writeVault(out, content);
    if (yaml) this.recordYamlState(set.id, yaml);
    return { changed, count, bytes: new TextEncoder().encode(content).length };
  }

  /** Výchozí (abecední) pořadí cest bez ohledu na set.fileOrder. */
  defaultOrderPaths(set) {
    const saved = set.fileOrder;
    try {
      set.fileOrder = [];
      return this.resolveFiles(set).map((f) => f.path);
    } finally {
      set.fileOrder = saved;
    }
  }

  /** Otevře výstupní soubor sady v novém panelu. */
  async openOutput(set) {
    const out = (set.output || "").trim();
    if (!out) { new Notice("Není zadán výstupní soubor."); return; }
    if (isAbsolutePath(out)) {
      new Notice("Absolutní cestu otevřete v souborovém systému: " + out);
      return;
    }
    const p = normalizePath(out);
    const f = this.app.vault.getAbstractFileByPath(p);
    if (f instanceof TFile) await this.app.workspace.getLeaf(true).openFile(f);
    else new Notice("Výstupní soubor neexistuje: " + p);
  }

  async writeVault(outPath, content) {
    const vault = this.app.vault;
    const p = normalizePath(outPath);
    const existing = vault.getAbstractFileByPath(p);
    if (existing instanceof TFile) {
      if ((await vault.read(existing)) === content) return false;
      await vault.modify(existing, content);
      return true;
    }
    if (existing) throw new Error("Výstupní cesta je složka: " + p);
    const parts = p.split("/");
    parts.pop();
    let cur = "";
    for (const part of parts) {
      cur = cur ? cur + "/" + part : part;
      if (!vault.getAbstractFileByPath(cur)) {
        try { await vault.createFolder(cur); } catch (e) { /* mohla vzniknout mezitím */ }
      }
    }
    await vault.create(p, content);
    return true;
  }

  /** Zápis do souboru pomocí Obsidian Vault API – funguje na PC i mobilu. */
  async writeAbsolute(outPath, content) {
    const vault = this.app.vault;
    const p = normalizePath(outPath);
    if (isAbsolutePath(p)) {
      throw new Error("Absolutní cesty mimo vault nejsou podporovány na mobilu. Použijte cestu relativní k vaultu (např. Sloučeno/Projekt.md).");
    }
    const existing = vault.getAbstractFileByPath(p);
    if (existing instanceof TFile) {
      if ((await vault.read(existing)) === content) return false;
      await vault.modify(existing, content);
      return true;
    }
    if (existing) throw new Error("Výstupní cesta je složka: " + p);
    const parts = p.split("/");
    parts.pop();
    let cur = "";
    for (const part of parts) {
      cur = cur ? cur + "/" + part : part;
      if (!vault.getAbstractFileByPath(cur)) {
        try { await vault.createFolder(cur); } catch (e) { /* mohla vzniknout mezitím */ }
      }
    }
    await vault.create(p, content);
    return true;
  }

  // ---- stav --------------------------------------------------------------
  statusText(set) {
    const rt = this.rt.get(set.id);
    if (!rt || !rt.time) return "Zatím nesloučeno v této relaci.";
    if (rt.error) return "Chyba: " + rt.error;
    const t = new Date(rt.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return "Naposledy " + t + " · " + rt.count + " poznámek · " + Math.max(1, Math.round(rt.bytes / 1024)) + " kB" +
      (rt.changed ? "" : " (beze změny)");
  }

  updateStatusBar() {
    if (!this.statusBarEl) return;
    if (!this.settings.showStatusBar) { this.statusBarEl.setText(""); return; }
    const states = [...this.rt.values()].filter((r) => r.time);
    const busy = [...this.rt.values()].some((r) => r.busy);
    if (busy) { this.statusBarEl.setText("Sborník: slučuje se…"); return; }
    if (!states.length) { this.statusBarEl.setText(""); return; }
    const err = states.some((r) => r.error);
    const last = Math.max(...states.map((r) => r.time));
    const t = new Date(last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    this.statusBarEl.setText(err ? "Sborník: chyba sloučení" : "Sborník: sloučeno " + t);
  }
};

// ┌─────────────────────────────────────────────────────────────────────┐
//  Nastavení                                                            │
// └─────────────────────────────────────────────────────────────────────┘

class MergeSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.statusSettings = new Map();
    this.isOpen = false;
  }

  hide() { this.isOpen = false; }

  refreshIfOpen() {
    if (!this.isOpen) return;
    const y = this.containerEl.scrollTop;
    this.display();
    this.containerEl.scrollTop = y;
  }

  refreshStatus(set) {
    const st = this.statusSettings.get(set.id);
    if (st) st.setDesc(this.plugin.statusText(set));
  }

  display() {
    this.isOpen = true;
    const { containerEl } = this;
    const p = this.plugin;
    const s = p.settings;
    containerEl.empty();
    containerEl.addClass("sbornik-settings");
    this.statusSettings.clear();

    containerEl.createDiv({ cls: "sbornik-version-line", text: "Sborník v" + p.manifest.version });

    new Setting(containerEl)
      .setName("Prodleva po poslední změně")
      .setDesc("Jak dlouho počkat po úpravě souboru, než se sady přegenerují (v sekundách). Delší prodleva znamená méně práce na pozadí.")
      .addSlider((sl) => sl.setLimits(1, 30, 1).setValue(s.debounceSeconds).setDynamicTooltip()
        .onChange((v) => { s.debounceSeconds = v; p.requestSave(); }));

    new Setting(containerEl)
      .setName("Sloučit po startu Obsidianu")
      .setDesc("Při spuštění zkontroluje, zda se soubory změnily v době, kdy Obsidian nebyl spuštěn (např. po synchronizaci z mobilu).")
      .addToggle((t) => t.setValue(s.mergeOnStartup).onChange((v) => { s.mergeOnStartup = v; p.requestSave(); }));

    new Setting(containerEl)
      .setName("Ukazovat stav ve stavovém řádku")
      .setDesc("Zobrazí aktuální stav slučování v pravém dolním rohu okna Obsidianu.")
      .addToggle((t) => t.setValue(s.showStatusBar).onChange((v) => { s.showStatusBar = v; p.requestSave(); p.updateStatusBar(); }));

    // ── záloha / obnovení nastavení ──
    const bakBox = containerEl.createDiv({ cls: "nlm-backup-box" });
    new Setting(bakBox)
      .setName("Záloha nastavení")
      .setDesc("Uložená konfigurace se nachází mimo složku pluginu a přežije jeho reinstalaci přes BRAT.");
    bakBox.createEl("div", { cls: "nlm-backup-actions" }).createEl("div", { cls: "nlm-backup-btn-group" });
    const btnGrp = bakBox.querySelector(".nlm-backup-btn-group");
    new Setting(btnGrp)
      .addButton((b) => b.setButtonText("Zálohovat nastavení")
        .setTooltip("Uloží aktuální konfiguraci do .obsidian/sbornik-settings-backup.json")
        .onClick(async () => {
          try {
            // Zapíše aktuální stav z paměti. Nikdy nečte data.json, takže nemůže
            // selhat na ENOENT, když soubor na mobilu ještě neexistuje.
            const bakPath = p.configPath("sbornik-settings-backup.json");
            await p.app.vault.adapter.write(bakPath, JSON.stringify(p.settings, null, 2));
            new Notice("Nastavení bylo zazálohováno.", 3000);
          } catch (e) {
            new Notice("Záloha selhala: " + e.message, 5000);
          }
        }));
    new Setting(btnGrp)
      .addButton((b) => b.setButtonText("Obnovit ze zálohy")
        .setTooltip("Nahradí aktuální konfiguraci ze záložního souboru")
        .onClick(async () => {
          try {
            const bakPath = p.configPath("sbornik-settings-backup.json");
            const raw = await p.app.vault.adapter.read(bakPath);
            const parsed = JSON.parse(raw);
            if (!parsed || !Array.isArray(parsed.sets) || !parsed.sets.length) {
              new Notice("Záloha neobsahuje žádné sady.", 5000);
              return;
            }
            p.settings = Object.assign({}, DEFAULT_SETTINGS, parsed);
            p.settings.sets = parsed.sets.map((x) => newSet(x));
            await p.saveData(p.settings);
            this.refreshIfOpen();
            if (p.sidebarView) p.sidebarView.render();
            new Notice("Nastavení obnoveno ze zálohy (" + p.settings.sets.length + " sad).", 4000);
          } catch (e) {
            new Notice("Obnovení selhalo: " + e.message, 5000);
          }
        }));

    new Setting(containerEl)
      .setName("Sady")
      .setDesc("Každá sada sloučí vybrané složky a poznámky do jednoho souboru. Zdroj můžete přidat i pravým kliknutím na složku nebo poznámku v seznamu souborů.")
      .setHeading()
      .addButton((b) => b.setButtonText("Přidat sadu").onClick(() => {
        s.sets.push(newSet());
        p.requestSave();
        this.refreshIfOpen();
        if (p.sidebarView) p.sidebarView.render();
      }));

    if (!s.sets.length) {
      const emptyBox = containerEl.createDiv({ cls: "nlm-empty" });
      emptyBox.createEl("div", { text: "⌄", cls: "nlm-empty-icon" });
      emptyBox.createEl("div", { text: "Žádné sady", cls: "nlm-empty-title" });
      emptyBox.createEl("div", { text: "Klikněte na „Přidat sadu“ pro vytvoření první sady. Můžete také přidat složku nebo poznámku pravým kliknutím v seznamu souborů.", cls: "nlm-empty-text" });
    }
    for (const set of s.sets) this.renderSet(containerEl, set);
  }

  renderSet(parent, set) {
    const p = this.plugin;
    const rt = this.plugin.rt.get(set.id);
    const busy = !!(rt && rt.busy);
    const count = rt && rt.count != null ? rt.count : null;

    // Karta sady – stejný vizuál jako v bočním panelu (nlm-card)
    const card = parent.createEl("div", { cls: "nlm-set-card" + (set.enabled ? "" : " is-disabled") + (busy ? " is-busy" : "") });

    // Hlavička: přepínač + název + akce
    const head = card.createEl("div", { cls: "nlm-set-head" });
    const toggle = head.createEl("input", { type: "checkbox", cls: "nlm-set-toggle" });
    toggle.checked = set.enabled;
    toggle.setAttribute("title", set.enabled ? "Sada je zapnutá" : "Sada je vypnutá");
    toggle.addEventListener("change", () => {
      set.enabled = toggle.checked;
      p.requestSave();
      p.scheduleSet(set);
      rerender();
      if (p.sidebarView) p.sidebarView.render();
    });

    // Název sady – přímo editovatelný v hlavičce karty
    const nameEl = head.createEl("input", { type: "text", cls: "nlm-set-name" });
    nameEl.value = set.name;
    nameEl.setAttribute("aria-label", "Název sady");
    const commitName = () => {
      const v = nameEl.value.trim();
      if (!v) { nameEl.value = set.name; return; }
      if (v === set.name) return;
      set.name = v;
      p.requestSave();
      if (p.sidebarView) p.sidebarView.render();
    };
    nameEl.addEventListener("change", commitName);
    nameEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); nameEl.blur(); }
    });

    const statsEl = head.createEl("span", { cls: "nlm-set-stats" });
    const n = set.sources.length;
    const zdroje = n === 1 ? "1 zdroj" : (n >= 2 && n <= 4 ? n + " zdroje" : n + " zdrojů");
    statsEl.textContent = zdroje + (set.excludes.length ? " · " + set.excludes.length + " vyl." : "");

    // Přejmenovat – ikona pro rychlý vstup do pole s názvem
    const renameBtn = head.createEl("button", { cls: "clickable-icon nlm-set-rename" });
    renameBtn.setAttribute("aria-label", "Přejmenovat sadu „" + set.name + "“");
    renameBtn.title = "Přejmenovat sadu";
    setIcon(renameBtn, "pencil");
    renameBtn.addEventListener("click", () => { nameEl.focus(); nameEl.select(); });

    // Smazat sadu – ikonové tlačítko
    const delBtn = head.createEl("button", { cls: "clickable-icon nlm-set-del" });
    delBtn.setAttribute("aria-label", "Smazat sadu „" + set.name + "“");
    setIcon(delBtn, "trash");
    delBtn.addEventListener("click", () => {
      new ConfirmModal(p.app, "Smazat sadu „" + set.name + "“? Sloučený soubor zůstane na disku.", "Smazat", () => {
        p.settings.sets = p.settings.sets.filter((x) => x.id !== set.id);
        clearTimeout(p.timers.get(set.id));
        p.requestSave();
        rerender();
        if (p.sidebarView) p.sidebarView.render();
      }).open();
    });

    const rerender = () => this.refreshIfOpen();
    const changed = () => { p.requestSave(); p.scheduleSet(set); };

    // --- zdroje
    new Setting(card)
      .setName("Co sloučit")
      .setDesc("Složky a poznámky v tomto pořadí. Soubory uvnitř složky se řadí abecedně.")
      .setClass("nlm-subhead");
    set.sources.forEach((_, i) => this.renderPathRow(card, set, set.sources, i, true, rerender, changed));
    this.renderAddRow(card, set.sources, changed, rerender);

    // --- pořadí výsledných souborů
    const resolvedCount = p.resolveFiles(set).length;
    const orderSet = new Setting(card)
      .setName("Pořadí souborů")
      .setDesc(resolvedCount + " souborů bude ve výstupu. Přerovnejte je v samostatném okně.")
      .setClass("nlm-subhead");
    orderSet
      .addButton((b) => b.setButtonText("Přerovnat…").onClick(() => {
        new OrderModal(p.app, p, set, () => { changed(); rerender(); }).open();
      }))
      .addButton((b) => b.setButtonText("Náhled").onClick(() => {
        new PreviewModal(p.app, p, set).open();
      }))
      .addExtraButton((b) => b.setIcon("rotate-ccw").setTooltip("Vrátit abecední pořadí").onClick(() => {
        set.fileOrder = [];
        changed();
        rerender();
      }));
    if (Array.isArray(set.fileOrder) && set.fileOrder.length) {
      orderSet.addExtraButton((b) => b.setButtonText("Ruční").setTooltip("Ruční pořadí je aktivní").setDisabled(true));
    }

    // --- vyloučené
    new Setting(card)
      .setName("Vyloučit (" + set.excludes.length + ")")
      .setDesc("Soubory, které se nebudou slučovat.")
      .setClass("nlm-subhead");
    set.excludes.forEach((_, i) => this.renderPathRow(card, set, set.excludes, i, false, rerender, changed));
    this.renderAddRow(card, set.excludes, changed, rerender);

    // --- výstupní soubor
    const outSet = new Setting(card)
      .setName("Výstupní soubor")
      .setDesc("Cesta k výslednému souboru ve vaultu. Koncovka .md se doplní automaticky.");
    const outInfoEl = card.createDiv({ cls: "nlm-output-info" });
    function refreshOutputInfo() {
      outInfoEl.empty();
      const out = set.output.trim();
      if (!out) {
        outInfoEl.createEl("span", { text: "⚪ Výstupní soubor není zadán", cls: "nlm-output-empty" });
        return;
      }
      const exists = !!p.app.vault.getAbstractFileByPath(normalizePath(out));
      const label = exists ? "✅" : "❌";
      outInfoEl.createEl("span", { text: label + " " + out + (exists ? " (existuje)" : " (neexistuje)"), cls: exists ? "nlm-output-exists" : "nlm-output-missing" });
    }
    refreshOutputInfo();

    let outText = null;
    outSet.addText((t) => {
      outText = t;
      t.setPlaceholder("Sloučeno/Projekt.md").setValue(set.output).onChange((v) => {
        let val = v.trim();
        if (val && !isAbsolutePath(val)) val = ensureMd(val);
        set.output = val;
        t.setValue(val);
        p.requestSave();
        refreshOutputInfo();
        p.scheduleSet(set);
      });
      t.inputEl.addEventListener("blur", () => refreshOutputInfo());
      t.inputEl.style.width = "55%";
    });
    outSet.addButton((b) => b.setButtonText("Vybrat složku").onClick(() => {
      p.pickPath("folder", (folderPath) => {
        const name = sanitizeName(set.name || "sada");
        set.output = ensureMd(normalizePath(folderPath + "/" + name + ".md"));
        if (outText) outText.setValue(set.output);
        p.requestSave();
        refreshOutputInfo();
        p.scheduleSet(set);
      });
    }));
    outSet.addButton((b) => b.setButtonText("Vybrat soubor").onClick(() => {
      p.pickPath("file", (filePath) => {
        set.output = ensureMd(normalizePath(filePath));
        if (outText) outText.setValue(set.output);
        p.requestSave();
        refreshOutputInfo();
        p.scheduleSet(set);
      });
    }));
    outSet.addButton((b) => b.setButtonText("Otevřít výstup").onClick(async () => {
      const out = set.output.trim();
      if (!out) { new Notice("Není zadán výstupní soubor.", 3000); return; }
      const p2 = normalizePath(out);
      const f = p.app.vault.getAbstractFileByPath(p2);
      if (f instanceof TFile) {
        await p.app.workspace.getLeaf(true).openFile(f);
      } else {
        new Notice("Výstupní soubor neexistuje: " + p2, 5000);
      }
    }));

    // --- volby
    new Setting(card)
      .setName("YAML hlavičky")
      .setDesc("Posbírat YAML z poznámek a slepit do jedné. Ruční úpravy YAML ve výstupním souboru se zachovají (přepíšou se jen klíče, které jsi nezměnil). Pozor: tělo výstupu se vždy přegeneruje ze zdrojů – ručně upravuj jen YAML hlavičku. Linter přepisující výstupní soubor může být vnímán jako ruční úprava; výstup můžeš v Linteru vyloučit.")
      .addDropdown((d) => d
        .addOption("all", "Použít YAML z každé poznámky")
        .addOption("first", "Použít jen YAML z první poznámky")
        .setValue(set.yaml).onChange((v) => { set.yaml = v; changed(); }));

    new Setting(card)
      .setName("Nadpis před poznámkou")
      .setDesc("Každá poznámka ve výstupu dostane jeden H1; další H1 uvnitř poznámky se posunou na H2, aby bylo poznat, kde jedna poznámka končí a druhá začíná.")
      .addDropdown((d) => d
        .addOption("auto", "První vlastní H1 poznámky (jinak název souboru); další H1 na H2")
        .addOption("always", "Vždy název souboru jako H1; všechny H1 poznámky na H2")
        .addOption("none", "Bez úprav nadpisů")
        .setValue(set.heading).onChange((v) => { set.heading = v; changed(); }));

    new Setting(card)
      .setName("Oddělovač poznámek")
      .setDesc("Co se vloží mezi jednotlivé poznámky.")
      .addDropdown((d) => d
        .addOption("hr", "Vodorovná čára (---)")
        .addOption("blank", "Jen prázdný řádek")
        .setValue(set.separator).onChange((v) => { set.separator = v; changed(); }));

    new Setting(card)
      .setName("Zahrnout podsložky")
      .setDesc("Procházet i podsložky zdrojové složky.")
      .addToggle((t) => t.setValue(set.recursive).onChange((v) => { set.recursive = v; changed(); }));

    // Stav v bočním panelu
    const st = new Setting(card).setName("Stav").setClass("nlm-status").setDesc(p.statusText(set));
    this.statusSettings.set(set.id, st);
  }

  renderPathRow(parent, set, list, i, reorder, rerender, changed) {
    const item = list[i];
    const label = item.path === "/" ? "/ (celý vault)" : item.path;
    const row = new Setting(parent)
      .setClass("nlm-row")
      .setName((item.type === "folder" ? "📁 " : "📄 ") + label)
      .setDesc(this.plugin.pathExists(item) ? "" : "⚠ Tato cesta ve vaultu neexistuje");
    if (reorder) {
      row.addExtraButton((b) => b.setIcon("arrow-up").setTooltip("Posunout výš").setDisabled(i === 0).onClick(() => {
        [list[i - 1], list[i]] = [list[i], list[i - 1]]; changed(); rerender();
      }));
      row.addExtraButton((b) => b.setIcon("arrow-down").setTooltip("Posunout níž").setDisabled(i === list.length - 1).onClick(() => {
        [list[i + 1], list[i]] = [list[i], list[i + 1]]; changed(); rerender();
      }));
    }
    row.addExtraButton((b) => b.setIcon("x").setTooltip("Odebrat ze sady").onClick(() => {
      list.splice(i, 1); changed(); rerender();
    }));
  }

  renderAddRow(parent, list, changed, rerender) {
    const add = (type) => this.plugin.pickPath(type, (path) => {
      if (!list.some((x) => x.type === type && x.path === path)) list.push({ type, path });
      changed();
      rerender();
    });
    new Setting(parent)
      .addButton((b) => b.setButtonText("+ Složka").onClick(() => add("folder")))
      .addButton((b) => b.setButtonText("+ Poznámka").onClick(() => add("file")));
  }
}
