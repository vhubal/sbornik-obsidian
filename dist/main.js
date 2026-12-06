"use strict";

// main.js
var {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  FuzzySuggestModal,
  TFile,
  TFolder,
  Platform,
  normalizePath,
  ItemView,
  setIcon
} = require("obsidian");
var VIEW_TYPE = "sbornik-sidebar";
var VIEW_NAME = "Sborn\xEDk";
var YAML_KEY = /^[\p{L}\p{N}_][\p{L}\p{N}_\- .]{0,40}:\s*/u;
function isYamlBody(lines) {
  let hasKey = false;
  let first = true;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line === "") continue;
    if (first) {
      if (!YAML_KEY.test(line)) return false;
      first = false;
    }
    if (/^\s*#/.test(line)) continue;
    if (/^\s+\S/.test(line)) continue;
    if (line === "-" || /^-\s/.test(line)) continue;
    if (YAML_KEY.test(line)) {
      hasKey = true;
      continue;
    }
    return false;
  }
  return hasKey;
}
function splitYaml(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.length > 0 && lines[0].trim() === "---") {
    let j = 1;
    while (j < lines.length && lines[j].trim() !== "---" && lines[j].trim() !== "...") j++;
    if (j < lines.length) {
      return { yaml: lines.slice(1, j), body: lines.slice(j + 1).join("\n") };
    }
  }
  return { yaml: [], body: lines.join("\n") };
}
function stripYaml(text, mode) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const out = [];
  let fence = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = { ch: f[1][0], len: f[1].length };
      else if (f[1][0] === fence.ch && f[1].length >= fence.len && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      out.push(line);
      i++;
      continue;
    }
    if (fence) {
      out.push(line);
      i++;
      continue;
    }
    const prevBlank = out.length === 0 || out[out.length - 1].trim() === "";
    const allowed = mode === "all" || out.every((l) => l.trim() === "");
    if (allowed && prevBlank && /^---\s*$/.test(line)) {
      let j = i + 1;
      while (j < lines.length && j - i <= 300 && !/^(---|\.\.\.)\s*$/.test(lines[j])) j++;
      if (j < lines.length && j - i <= 300 && isYamlBody(lines.slice(i + 1, j))) {
        i = j + 1;
        while (i < lines.length && lines[i].trim() === "") i++;
        continue;
      }
    }
    out.push(line);
    i++;
  }
  return out.join("\n").trim();
}
function parseYamlSimple(yamlLines) {
  const obj = {};
  let listKey = null;
  for (const raw of yamlLines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const item = line.match(/^\s+-\s*(.*)$/);
    if (item && listKey) {
      const v = unquote(item[1].trim());
      if (v !== "") obj[listKey].push(v);
      continue;
    }
    const colon = line.indexOf(":");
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
  for (const k of Object.keys(obj)) {
    if (Array.isArray(obj[k]) && obj[k].length === 0) obj[k] = "";
  }
  return obj;
}
function unquote(v) {
  if (v.length >= 2 && (v.startsWith('"') && v.endsWith('"') || v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
  return v;
}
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
        merged[k] = v;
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
function needsQuote(v) {
  return /^[@[{&*!|>'"%#;()]/.test(v) || /: | #/.test(v) || v === "";
}
function withTitle(yaml, title) {
  if (!title) return yaml;
  const t = needsQuote(title) ? JSON.stringify(title) : title;
  if (!yaml) return "---\ntitle: " + t + "\n---\n";
  if (/^title:.*$/m.test(yaml)) {
    return yaml.replace(/^title:.*$/m, "title: " + t);
  }
  if (/^---/.test(yaml)) {
    return yaml.replace(/^(---)/, "$1\n title: " + t);
  }
  return "---\ntitle: " + t + "\n---\n" + yaml;
}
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
      if (keepFirstH1 && !kept) {
        kept = true;
        return line;
      }
      return line.replace(/^#\s/, "## ");
    }
    return line;
  }).join("\n");
}
function yamlValueEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function serializeYamlObj(obj, order) {
  const out = ["---"];
  const keys = Array.isArray(order) && order.length ? order : Object.keys(obj);
  const seen = /* @__PURE__ */ new Set();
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
function applyYamlOverrides(newYaml, oldYamlLines, prevYaml) {
  const newObj = parseYamlSimple(splitYaml(newYaml).yaml);
  const oldObj = parseYamlSimple(oldYamlLines);
  const prevObj = prevYaml ? parseYamlSimple(splitYaml(prevYaml).yaml) : null;
  const final = Object.assign({}, newObj);
  const order = Object.keys(newObj);
  if (prevObj) {
    for (const k of Object.keys(prevObj)) {
      if (!(k in oldObj)) delete final[k];
    }
  }
  for (const k of Object.keys(oldObj)) {
    const manual = !prevObj ? !(k in newObj) : !(k in prevObj) || !yamlValueEqual(oldObj[k], prevObj[k]);
    if (manual) {
      final[k] = oldObj[k];
      if (!order.includes(k)) order.push(k);
    }
  }
  return serializeYamlObj(final, order);
}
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
function buildSection(basename, body, heading) {
  if (heading === "none") return body;
  const ownTitleH1 = firstHeadingLevel(body) === 1;
  if (heading === "always" || !ownTitleH1) {
    const processed = demoteExtraH1s(body, false);
    return "# " + basename + "\n\n" + processed.replace(/^\n+/, "");
  }
  return demoteExtraH1s(body, true);
}
var SEPARATORS = { hr: "\n\n---\n\n", blank: "\n\n" };
var DEFAULT_SETTINGS = {
  debounceSeconds: 3,
  mergeOnStartup: true,
  showStatusBar: true,
  sets: []
};
var uid = () => Math.random().toString(36).slice(2, 10);
var naturalCompare = (a, b) => a.localeCompare(b, void 0, { numeric: true, sensitivity: "base" });
var isAbsolutePath = (p) => /^(~($|[\\/])|\/|[A-Za-z]:[\\/])/.test(p);
var ensureMd = (p) => p && !p.toLowerCase().endsWith(".md") ? p + ".md" : p;
var sanitizeName = (s) => s.replace(/[\\/:*?"<>|]/g, "-").trim() || "Sada";
var parentOf = (p) => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "/" : p.slice(0, i);
};
var inFolder = (p, folder) => folder === "/" || p.startsWith(folder + "/");
function newSet(extra) {
  return Object.assign({
    id: uid(),
    name: "Nov\xE1 sada",
    enabled: true,
    sources: [],
    excludes: [],
    fileOrder: [],
    output: "",
    recursive: true,
    yaml: "all",
    heading: "auto",
    separator: "hr"
  }, extra || {});
}
var PathModal = class extends FuzzySuggestModal {
  constructor(app, items, onChoose, placeholder) {
    super(app);
    this.items = items;
    this.onChoose = onChoose;
    this.setPlaceholder(placeholder);
  }
  getItems() {
    return this.items;
  }
  getItemText(item) {
    return item.label;
  }
  onChooseItem(item) {
    this.onChoose(item);
  }
};
var ConfirmModal = class extends Modal {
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
    const cancel = row.createEl("button", { text: "Zru\u0161it" });
    ok.addEventListener("click", () => {
      this.close();
      this.onConfirm();
    });
    cancel.addEventListener("click", () => this.close());
  }
  onClose() {
    this.contentEl.empty();
  }
};
var OrderModal = class extends Modal {
  constructor(app, plugin, set, onDone) {
    super(app);
    this.plugin = plugin;
    this.set = set;
    this.onDone = onDone;
    this.paths = [];
    this.titles = /* @__PURE__ */ new Map();
    this.filter = "";
    this.dragPath = null;
  }
  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("nlm-modal");
    contentEl.addClass("nlm-modal-content");
    contentEl.createEl("h3", { text: "Po\u0159ad\xED soubor\u016F" });
    contentEl.createEl("p", {
      text: this.set.name + " \xB7 " + this.plugin.resolveFiles(this.set).length + " soubor\u016F \xB7 t\xE1hni za \u283F nebo pou\u017Eij \u0161ipky",
      cls: "nlm-modal-sub"
    });
    const files = this.plugin.resolveFiles(this.set);
    this.titles = new Map(files.map((f) => [f.path, f.basename]));
    this.paths = files.map((f) => f.path);
    const bar = contentEl.createDiv({ cls: "nlm-modal-bar" });
    const search = bar.createEl("input", { type: "search", placeholder: "Filtrovat soubory\u2026", cls: "nlm-search" });
    search.addEventListener("input", () => {
      this.filter = search.value.trim().toLowerCase();
      this.renderList();
    });
    const btnAlpha = bar.createEl("button", { text: "Abecedn\u011B" });
    btnAlpha.setAttribute("title", "Obnovit v\xFDchoz\xED abecedn\xED po\u0159ad\xED");
    btnAlpha.addEventListener("click", () => {
      this.paths.sort((a, b) => naturalCompare(a, b));
      this.renderList();
    });
    if (!this.paths.length) {
      contentEl.createEl("p", { text: "Sada zat\xEDm neobsahuje \u017E\xE1dn\xE9 pozn\xE1mky.", cls: "setting-item-description" });
    }
    this.listEl = contentEl.createDiv({ cls: "nlm-order-list" });
    const foot = contentEl.createDiv({ cls: "modal-button-container" });
    const save = foot.createEl("button", { text: "Ulo\u017Eit po\u0159ad\xED", cls: "mod-cta" });
    save.addEventListener("click", () => this.save());
    const cancel = foot.createEl("button", { text: "Zru\u0161it" });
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
      row.createEl("span", { text: "\u283F", cls: "nlm-order-handle" });
      const label = row.createEl("span", { text: this.titles.get(p) || p, cls: "nlm-order-name" });
      label.setAttribute("title", p);
      const acts = row.createDiv({ cls: "nlm-order-acts" });
      const mk = (text, title, fn, disabled) => {
        const b = acts.createEl("button", { text, cls: "nlm-order-btn" });
        b.setAttribute("title", title);
        b.disabled = !!disabled;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          fn();
        });
      };
      mk("\u2912", "Na za\u010D\xE1tek", () => this.move(i, 0), i === 0);
      mk("\u2191", "V\xFD\u0161", () => this.move(i, i - 1), i === 0);
      mk("\u2193", "N\xED\u017E", () => this.move(i, i + 1), i === this.paths.length - 1);
      mk("\u2913", "Na konec", () => this.move(i, this.paths.length - 1), i === this.paths.length - 1);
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
  onClose() {
    this.contentEl.empty();
  }
};
var PreviewModal = class extends Modal {
  constructor(app, plugin, set) {
    super(app);
    this.plugin = plugin;
    this.set = set;
  }
  async onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("nlm-modal");
    contentEl.addClass("nlm-modal-content");
    contentEl.createEl("h3", { text: "N\xE1hled slou\u010Den\xED" });
    const out = (this.set.output || "").trim();
    contentEl.createEl("p", { text: this.set.name + " \u2192 " + (out || "v\xFDstup nen\xED zad\xE1n"), cls: "nlm-modal-sub" });
    const info = contentEl.createDiv({ cls: "nlm-preview-info", text: "Po\u010D\xEDt\xE1m\u2026" });
    const pre = contentEl.createEl("pre", { cls: "nlm-preview-body" });
    const foot = contentEl.createDiv({ cls: "modal-button-container" });
    const btnWrite = foot.createEl("button", { text: "Zapsat te\u010F", cls: "mod-cta" });
    btnWrite.disabled = true;
    const btnClose = foot.createEl("button", { text: "Zav\u0159\xEDt" });
    btnClose.addEventListener("click", () => this.close());
    let res;
    try {
      res = await this.plugin.buildContent(this.set);
    } catch (e) {
      info.setText("Chyba: " + String(e && e.message || e));
      return;
    }
    const bytes = new TextEncoder().encode(res.content).length;
    const h1 = (res.content.match(/^# /gm) || []).length;
    const nocite = (res.yaml.match(/^\s+- /gm) || []).length;
    info.setText(res.count + " pozn\xE1mek \xB7 " + Math.max(1, Math.round(bytes / 1024)) + " kB \xB7 H1: " + h1 + " \xB7 nocite: " + nocite);
    const limit = 6e4;
    pre.setText(res.content.length > limit ? res.content.slice(0, limit) + "\n\n\u2026 zkr\xE1ceno, celkem " + res.content.length + " znak\u016F" : res.content);
    btnWrite.disabled = false;
    btnWrite.addEventListener("click", async () => {
      btnWrite.disabled = true;
      try {
        const r = await this.plugin.doMerge(this.set);
        new Notice(r.changed ? "Zaps\xE1no \u2013 " + r.count + " pozn\xE1mek" : "V\xFDstup u\u017E je aktu\xE1ln\xED");
        this.close();
      } catch (e) {
        new Notice("Chyba: " + String(e && e.message || e));
        btnWrite.disabled = false;
      }
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};
var STATE_ICONS = {
  ok: ["check", "check-circle-2"],
  stale: ["clock", "circle-dashed"],
  busy: ["loader-2", "refresh-cw"],
  error: ["alert-triangle", "x"]
};
function stateIcon(parent, state) {
  const b = parent.createSpan({ cls: "sbornik-badge sbornik-" + state });
  for (const name of STATE_ICONS[state] || []) {
    setIcon(b, name);
    if (b.querySelector("svg")) break;
  }
  return b;
}
var MergeSidebarView = class extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return VIEW_NAME;
  }
  getIcon() {
    return "book-open";
  }
  async onOpen() {
    const containerEl = this.contentEl;
    containerEl.empty();
    containerEl.addClass("sbornik-sidebar-content");
    const header = containerEl.createDiv({ cls: "nlm-sidebar-header" });
    const h2 = header.createEl("h2", { text: VIEW_NAME });
    h2.createSpan({ text: "v" + this.plugin.manifest.version, cls: "sbornik-version" });
    const bar = containerEl.createDiv({ cls: "nlm-sidebar-bar" });
    const btnAll = bar.createEl("button", { cls: "mod-cta" });
    setIcon(btnAll, "layers");
    btnAll.createSpan({ text: "Slou\u010Dit v\u0161e" });
    btnAll.addEventListener("click", async () => {
      await this.plugin.mergeAllNow();
      this.render();
    });
    const btnRefresh = bar.createEl("button");
    setIcon(btnRefresh, "refresh-cw");
    btnRefresh.createSpan({ text: "Obnovit" });
    btnRefresh.addEventListener("click", () => this.render());
    containerEl.createEl("h3", { text: "Sady", cls: "nlm-sidebar-h3" });
    this.listEl = containerEl.createDiv({ cls: "nlm-sidebar-list" });
    this.render();
  }
  async onClose() {
  }
  render() {
    if (!this.listEl) return;
    this.listEl.empty();
    const sets = this.plugin.settings.sets;
    if (!sets.length) {
      const empty = this.listEl.createDiv({ cls: "nlm-empty" });
      empty.createEl("span", { text: "\u2022" });
      empty.createEl("p", { text: "Zat\xEDm \u017E\xE1dn\xE1 sada." });
      empty.createEl("p", { text: "P\u0159idejte si ji v Nastaven\xED \u2192 Sborn\xEDk nebo p\u0159es prav\xE9 tla\u010D\xEDtko na slo\u017Eku \u010Di pozn\xE1mku.", cls: "nlm-empty-hint" });
      return;
    }
    const enabledCount = sets.filter((s) => s.enabled).length;
    const total = sets.length;
    const countBar = this.listEl.createDiv({ cls: "nlm-count-bar" });
    countBar.createEl("span", { text: enabledCount + " / " + total + " aktivn\xEDch", cls: "nlm-count-text" });
    for (const set of sets) this.renderSetRow(set);
  }
  renderSetRow(set) {
    const rt = this.plugin.rt.get(set.id);
    const busy = !!(rt && rt.busy);
    const card = this.listEl.createDiv({ cls: "nlm-card" + (set.enabled ? "" : " is-disabled") + (busy ? " is-busy" : "") });
    const head = card.createDiv({ cls: "nlm-card-head" });
    const toggle = head.createEl("input", { type: "checkbox", cls: "nlm-card-toggle" });
    toggle.checked = set.enabled;
    toggle.setAttribute("title", set.enabled ? "Sada je zapnut\xE1" : "Sada je vypnut\xE1");
    toggle.addEventListener("change", () => {
      set.enabled = toggle.checked;
      this.plugin.requestSave();
      this.render();
    });
    const nameInput = head.createEl("input", { type: "text", cls: "nlm-card-name" });
    nameInput.value = set.name;
    nameInput.setAttribute("aria-label", "N\xE1zev sady");
    nameInput.title = "Klikn\u011Bte a p\u0159ejmenujte sadu";
    const commitName = () => {
      const v = nameInput.value.trim();
      if (!v) {
        nameInput.value = set.name;
        return;
      }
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
      if (e.key === "Enter") {
        e.preventDefault();
        nameInput.blur();
      } else if (e.key === "Escape") {
        nameInput.value = set.name;
        nameInput.blur();
      }
    });
    const btnMergeHead = head.createEl("button", { cls: "clickable-icon nlm-card-merge" + (busy ? " is-busy" : "") });
    setIcon(btnMergeHead, busy ? "loader-2" : "play");
    btnMergeHead.setAttribute("aria-label", busy ? "Slu\u010Duje se\u2026" : "Slou\u010Dit sadu te\u010F");
    btnMergeHead.title = busy ? "Slu\u010Duje se\u2026" : "Slou\u010Dit sadu te\u010F";
    btnMergeHead.disabled = busy || !set.enabled;
    btnMergeHead.addEventListener("click", async () => {
      await this.plugin.runSet(set, true);
      this.render();
    });
    const count = rt && rt.count != null ? rt.count : null;
    const out = (set.output || "").trim();
    const outEl = card.createDiv({ cls: "nlm-card-out" });
    outEl.setAttribute("title", out || "v\xFDstup nen\xED zad\xE1n");
    if (!out) {
      outEl.createEl("span", { text: "v\xFDstup nen\xED zad\xE1n", cls: "nlm-muted" });
    } else {
      const parts = out.split("/");
      const file = parts.pop();
      outEl.createEl("span", { text: "\u2192", cls: "nlm-card-arrow" });
      outEl.createEl("span", { text: file, cls: "nlm-card-file" });
      if (parts.length) outEl.createEl("span", { text: parts.join("/"), cls: "nlm-card-dir" });
    }
    const status = card.createDiv({ cls: "nlm-card-status" });
    if (busy) {
      stateIcon(status, "busy");
      status.createEl("span", { text: "slu\u010Duje se\u2026", cls: "nlm-busy" });
    } else if (rt && rt.time) {
      const t = new Date(rt.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      if (rt.error) {
        stateIcon(status, "error");
        status.createEl("span", { text: rt.error, cls: "nlm-error" });
      } else {
        stateIcon(status, "ok");
        const parts = [t];
        if (count != null) parts.push(count + " soubor\u016F");
        parts.push(Math.max(1, Math.round(rt.bytes / 1024)) + " kB");
        status.createEl("span", { text: parts.join(" \xB7 "), cls: "nlm-ok" });
      }
    } else {
      stateIcon(status, "stale");
      status.createEl("span", { text: count != null ? count + " soubor\u016F \xB7 neslou\u010Deno" : "Zat\xEDm neslou\u010Deno", cls: "nlm-muted" });
    }
    const actions = card.createDiv({ cls: "nlm-card-actions" });
    const btnPreview = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnPreview, "eye");
    btnPreview.setAttribute("aria-label", "N\xE1hled slou\u010Den\xED");
    btnPreview.title = "N\xE1hled slou\u010Den\xED";
    btnPreview.addEventListener("click", () => new PreviewModal(this.plugin.app, this.plugin, set).open());
    const btnOpen = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnOpen, "external-link");
    btnOpen.setAttribute("aria-label", "Otev\u0159\xEDt v\xFDstupn\xED soubor");
    btnOpen.title = "Otev\u0159\xEDt v\xFDstupn\xED soubor";
    btnOpen.disabled = !out;
    btnOpen.addEventListener("click", () => this.plugin.openOutput(set));
    const btnOrder = actions.createEl("button", { cls: "clickable-icon nlm-card-action" });
    setIcon(btnOrder, "list-ordered");
    btnOrder.setAttribute("aria-label", "Po\u0159ad\xED soubor\u016F");
    btnOrder.title = "Po\u0159ad\xED soubor\u016F";
    btnOrder.disabled = !set.enabled;
    btnOrder.addEventListener("click", () => new OrderModal(this.plugin.app, this.plugin, set, () => {
      this.plugin.scheduleSet(set);
      this.render();
    }).open());
  }
};
module.exports = class SbornikPlugin extends Plugin {
  async onload() {
    this.rt = /* @__PURE__ */ new Map();
    this.timers = /* @__PURE__ */ new Map();
    this.cache = /* @__PURE__ */ new Map();
    this._explorerCache = /* @__PURE__ */ new Map();
    this._explorerFlushTimer = null;
    this.settingTab = null;
    this.sidebarView = null;
    this.state = { sets: {} };
    this._linterWriteMarks = /* @__PURE__ */ new Map();
    this._wrappedVault = [];
    this._patchVaultWriters();
    await this.loadSettings();
    this.registerView(VIEW_TYPE, (leaf) => {
      this.sidebarView = new MergeSidebarView(leaf, this);
      return this.sidebarView;
    });
    this.settingTab = new MergeSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    this.statusBarEl = this.addStatusBarItem();
    this.updateStatusBar();
    this.addRibbonIcon("book-open", "Otev\u0159\xEDt panel Sborn\xEDku", () => this.openSidebar());
    this.addCommand({
      id: "merge-all-now",
      name: "Slou\u010Dit v\u0161echny sady te\u010F",
      callback: () => this.mergeAllNow()
    });
    this.addCommand({
      id: "merge-one-now",
      name: "Slou\u010Dit vybranou sadu te\u010F\u2026",
      callback: () => {
        if (!this.settings.sets.length) {
          new Notice("Zat\xEDm nem\xE1te \u017E\xE1dnou sadu.");
          return;
        }
        this.pickSet(false, (set) => this.runSet(set, true));
      }
    });
    this.addCommand({
      id: "open-sidebar",
      name: "Otev\u0159\xEDt panel Sborn\xEDku",
      callback: () => this.openSidebar()
    });
    this.addCommand({
      id: "add-current-note",
      name: "P\u0159idat aktu\xE1ln\xED pozn\xE1mku do sady\u2026",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "md") return false;
        if (!checking) this.addToSet(f);
        return true;
      }
    });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      const isFolder = file instanceof TFolder;
      if (!isFolder && !(file instanceof TFile && file.extension === "md")) return;
      menu.addItem((item) => item.setTitle("Slou\u010Dit: p\u0159idat do sady\u2026").setIcon("layers").onClick(() => this.addToSet(file)));
      for (const set of this.settings.sets) {
        if (set.sources.some((s) => s.path === file.path)) {
          menu.addItem((item) => item.setTitle("Slou\u010Dit: odebrat ze sady \u201E" + set.name + "\u201C").setIcon("x").onClick(() => this.removeFromSet(set, file)));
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
    for (const t of this.timers.values()) window.clearTimeout(t);
    this.timers.clear();
    window.clearTimeout(this._saveTimer);
    window.clearTimeout(this._explorerFlushTimer);
    if (this._explorerObserver) {
      this._explorerObserver.disconnect();
      this._explorerObserver = null;
    }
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
      const wrapped = function(...args) {
        try {
          const stack = new Error().stack || "";
          if (stack.includes("obsidian-linter")) {
            const a0 = args[0];
            const p = a0 && a0.path ? a0.path : typeof a0 === "string" ? a0 : null;
            if (p) marks.set(normalizePath(p), Date.now());
          }
        } catch (e) {
        }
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
      try {
        obj[key] = orig;
      } catch (e) {
      }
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
    return Date.now() - t <= 3e3;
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
    } catch (e) {
    }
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
    } catch (e) {
    }
  }
  /** Obsluhuje změny nastavení v data.json (iCloud, Google Drive sync). */
  onExternalSettingsChange() {
    this.loadSettings();
    this.refreshExplorer();
    this.render();
  }
  async openSidebar() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (existing.length) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }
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
    const state = newest > rt.time + 1e3 ? "stale" : "ok";
    this._explorerCache.set(set.id, { state, newest });
    return state;
  }
  /** Dorazí badge k výstupním souborům v panelu souborů (idempotentní, bez překreslení stromu). */
  refreshExplorer() {
    const root = activeDocument.querySelector('.workspace-leaf-content[data-type="file-explorer"]');
    if (!root) return;
    const map = /* @__PURE__ */ new Map();
    for (const set of this.settings.sets) {
      const out = (set.output || "").trim();
      if (!out || isAbsolutePath(out)) continue;
      map.set(normalizePath(out), this.getExplorerState(set));
    }
    const LABEL = { ok: "Sborn\xEDk: aktu\xE1ln\xED", stale: "Sborn\xEDk: \u010Dek\xE1 na slou\u010Den\xED", busy: "Sborn\xEDk: slu\u010Duje se\u2026", error: "Sborn\xEDk: chyba" };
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
        void b.offsetWidth;
        b.classList.add("is-pop");
      }
    } finally {
      this._explorerPatch = false;
    }
  }
  /** Plánuje refreshExplorer() s debounce 200 ms, aby se víc volání sloučilo do jednoho. */
  flushExplorer() {
    window.clearTimeout(this._explorerFlushTimer);
    this._explorerFlushTimer = window.setTimeout(() => {
      this._explorerFlushTimer = null;
      this.refreshExplorer();
    }, 200);
  }
  /** Sleduje překreslení panelu souborů; vlastní zápisy ignoruje, ostatní sdruží do jednoho běhu. */
  watchExplorer() {
    const root = activeDocument.querySelector('.workspace-leaf-content[data-type="file-explorer"]');
    if (this._explorerObserver) {
      this._explorerObserver.disconnect();
      this._explorerObserver = null;
    }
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
    const cfg = (this.app.vault.configDir || [".", "obsidian"].join("/")).replace(/^\/+|\/+$/g, "");
    return normalizePath(cfg + "/" + rel);
  }
  async loadSettings() {
    try {
      let data = await this.loadData();
      const dataPath = this.configPath("plugins/sbornik/data.json");
      const bakPath = this.configPath("sbornik-settings-backup.json");
      const tplPath = this.configPath("plugins/sbornik/data.json.template");
      const hasSets = data && Array.isArray(data.sets) && data.sets.length > 0;
      if (!hasSets) {
        try {
          const bakContent = await this.app.vault.adapter.read(bakPath);
          const bakData = JSON.parse(bakContent);
          if (bakData && Array.isArray(bakData.sets) && bakData.sets.length > 0) {
            data = bakData;
            await this.app.vault.adapter.write(dataPath, bakContent);
          } else {
            throw new Error("Z\xE1loha m\xE1 pr\xE1zdn\xE9 sady");
          }
        } catch (e) {
          try {
            const content = await this.app.vault.adapter.read(tplPath);
            data = JSON.parse(content);
            await this.app.vault.adapter.write(dataPath, content);
          } catch (e2) {
            data = {};
          }
        }
      }
      if (data && Array.isArray(data.sets) && data.sets.length) {
        try {
          const content = JSON.stringify(data, null, 2);
          await this.app.vault.adapter.write(bakPath, content);
        } catch (e) {
        }
      }
      this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
      this.settings.sets = (data.sets || []).map((s) => newSet(s));
      for (const set of this.settings.sets) {
        if (set.output && !isAbsolutePath(set.output)) set.output = ensureMd(set.output);
      }
      try {
        const statePath = this.configPath("sbornik-state.json");
        const raw = await this.app.vault.adapter.read(statePath);
        const parsed = JSON.parse(raw);
        this.state = parsed && typeof parsed === "object" && parsed.sets ? parsed : { sets: {} };
      } catch (e) {
        this.state = { sets: {} };
      }
    } catch (e) {
      this.settings = Object.assign({}, DEFAULT_SETTINGS, { sets: [] });
    }
  }
  requestSave() {
    window.clearTimeout(this._saveTimer);
    this._saveTimer = window.setTimeout(() => this.saveData(this.settings), 400);
  }
  /** Uloží nastavení a vytvoří zálohu mimo plugin složku (přežije reinstalaci přes BRAT). */
  async saveData(data) {
    try {
      await super.saveData(data);
    } catch (e) {
    }
    try {
      const bakPath = this.configPath("sbornik-settings-backup.json");
      await this.app.vault.adapter.write(bakPath, JSON.stringify(data, null, 2));
    } catch (e) {
    }
  }
  // ---- výběr cest, sady --------------------------------------------------
  pathExists(item) {
    return item.path === "/" || !!this.app.vault.getAbstractFileByPath(item.path);
  }
  pickPath(kind, cb) {
    let items;
    if (kind === "folder") {
      items = this.app.vault.getAllLoadedFiles().filter((f) => f instanceof TFolder).map((f) => ({ path: f.path, label: f.path === "/" ? "/ (cel\xFD vault)" : f.path }));
    } else {
      items = this.app.vault.getMarkdownFiles().map((f) => ({ path: f.path, label: f.path }));
    }
    new PathModal(
      this.app,
      items,
      (it) => cb(it.path),
      kind === "folder" ? "Vyberte slo\u017Eku\u2026" : "Vyberte pozn\xE1mku\u2026"
    ).open();
  }
  pickSet(allowNew, cb) {
    const items = [];
    if (allowNew) items.push({ label: "\u2795 Nov\xE1 sada", isNew: true });
    for (const set of this.settings.sets) items.push({ label: set.name, set });
    new PathModal(this.app, items, (it) => cb(it.isNew ? null : it.set), "Vyberte sadu\u2026").open();
  }
  addToSet(file) {
    this.pickSet(true, (set) => {
      const isFolder = file instanceof TFolder;
      const type = isFolder ? "folder" : "file";
      if (!set) {
        const name = isFolder ? file.path === "/" ? this.app.vault.getName() : file.name : file.basename;
        set = newSet({ name, output: "Slou\u010Deno/" + sanitizeName(name) + ".md" });
        this.settings.sets.push(set);
      }
      if (!set.sources.some((s) => s.type === type && s.path === file.path)) {
        set.sources.push({ type, path: file.path });
      }
      this.requestSave();
      this.scheduleSet(set);
      new Notice("P\u0159id\xE1no do sady \u201E" + set.name + "\u201C");
      if (this.settingTab) this.settingTab.refreshIfOpen();
      if (this.sidebarView) this.sidebarView.render();
    });
  }
  removeFromSet(set, file) {
    set.sources = set.sources.filter((s) => s.path !== file.path);
    this.requestSave();
    this.scheduleSet(set);
    new Notice("Odebr\xE1no ze sady \u201E" + set.name + "\u201C");
    if (this.settingTab) this.settingTab.refreshIfOpen();
    if (this.sidebarView) this.sidebarView.render();
  }
  // ---- události ----------------------------------------------------------
  outputPaths() {
    const s = /* @__PURE__ */ new Set();
    for (const set of this.settings.sets) {
      const o = (set.output || "").trim();
      if (o && !isAbsolutePath(o)) s.add(normalizePath(o));
    }
    return s;
  }
  isExcluded(set, p) {
    return set.excludes.some((e) => e.type === "file" ? e.path === p : inFolder(p, e.path));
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
    return set.sources.some((s) => s.path === p || inFolder(s.path, p) || s.type === "folder" && inFolder(p, s.path));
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
    const touched = /* @__PURE__ */ new Set();
    const fix = (p) => {
      if (p === oldPath) return newPath;
      if (p.startsWith(oldPath + "/")) return newPath + p.slice(oldPath.length);
      return p;
    };
    for (const set of this.settings.sets) {
      for (const list of [set.sources, set.excludes]) {
        for (const item of list) {
          const np = fix(item.path);
          if (np !== item.path) {
            item.path = np;
            touched.add(set);
          }
        }
      }
      if (Array.isArray(set.fileOrder)) {
        const fixed = set.fileOrder.map((p) => fix(p));
        if (fixed.some((p, i) => p !== set.fileOrder[i])) {
          set.fileOrder = fixed;
          touched.add(set);
        }
      }
      const o = (set.output || "").trim();
      if (o && !isAbsolutePath(o)) {
        const np = fix(normalizePath(o));
        if (np !== normalizePath(o)) {
          set.output = np;
          touched.add(set);
        }
      }
    }
    if (touched.size) this.requestSave();
    return touched;
  }
  // ---- plánování a běh ---------------------------------------------------
  scheduleSet(set) {
    window.clearTimeout(this.timers.get(set.id));
    const ms = Math.max(0.1, Number(this.settings.debounceSeconds) || 3) * 1e3;
    this.timers.set(set.id, window.setTimeout(() => this.runSet(set), ms));
    this._explorerCache.delete(set.id);
    this.flushExplorer();
  }
  async mergeAllNow() {
    const active = this.settings.sets.filter((s) => s.enabled);
    if (!active.length) {
      new Notice("\u017D\xE1dn\xE1 zapnut\xE1 sada.");
      return;
    }
    const results = {};
    for (const set of active) {
      window.clearTimeout(this.timers.get(set.id));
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
    for (const [, r] of Object.entries(results)) {
      if (r.changed) ok++;
    }
    new Notice("Slu\u010Deno sad: " + ok + " / " + active.length + " (chyb\xED: " + Object.values(results).filter((r) => !r.changed).map((x) => x.error).join(", ") + "))");
    this.updateStatusBar();
    if (this.sidebarView) this.sidebarView.render();
  }
  async runSet(set, announce) {
    let rt = this.rt.get(set.id);
    if (!rt) {
      rt = {};
      this.rt.set(set.id, rt);
    }
    if (rt.busy) {
      rt.again = true;
      return;
    }
    rt.busy = true;
    this.updateStatusBar();
    if (this.sidebarView) this.sidebarView.render();
    try {
      do {
        rt.again = false;
        const res = await this.doMerge(set);
        Object.assign(rt, res, { time: Date.now(), error: null });
        if (announce && res.changed) new Notice("Sada \u201E" + set.name + "\u201C aktualizov\xE1na (" + res.count + " pozn\xE1mek)");
        else if (announce) new Notice("Sada \u201E" + set.name + "\u201C je aktu\xE1ln\xED");
      } while (rt.again);
    } catch (err) {
      const msg = String(err && err.message || err);
      if (rt.error !== msg) new Notice("Sada \u201E" + set.name + "\u201C: " + msg);
      rt.error = msg;
      rt.time = Date.now();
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
    const seen = /* @__PURE__ */ new Set();
    const files = [];
    const add = (f) => {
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
          if (!vault.getAbstractFileByPath(ch.path)) continue;
          if (ch instanceof TFile) {
            if (ch.extension === "md") found.push(ch);
          } else if (ch instanceof TFolder && set.recursive) walk(ch);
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
    const rank = /* @__PURE__ */ new Map();
    order.forEach((p, i) => rank.set(p, i));
    return files.map((f, i) => ({ f, i, r: rank.has(f.path) ? rank.get(f.path) : Infinity })).sort((a, b) => a.r === b.r ? a.i - b.i : a.r - b.r).map((x) => x.f);
  }
  /** Vrátí {yaml, cleanedBody} z cache (invalidace podle mtime/size). */
  async getParsed(file, mode) {
    let e = this.cache.get(file.path);
    if (!e || e.mtime !== file.stat.mtime || e.size !== file.stat.size) {
      e = { mtime: file.stat.mtime, size: file.stat.size };
      this.cache.set(file.path, e);
    }
    if (e.yaml === void 0 || e[mode] === void 0) {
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
    if (!out) throw new Error("Nen\xED zad\xE1n v\xFDstupn\xED soubor.");
    out = ensureMd(out);
    set.output = out;
    if (isAbsolutePath(out) && !Platform.isDesktopApp) {
      throw new Error("Absolutn\xED cesta funguje jen v po\u010D\xEDta\u010Di, ne v mobiln\xED aplikaci.");
    }
    const outputs = this.outputPaths();
    const sections = [];
    const yamlParts = [];
    let files = this.resolveFiles(set, outputs);
    const existsChecks = await Promise.all(files.map(
      (f) => this.app.vault.adapter.exists(f.path).then((ok) => ok ? f : null).catch(() => f)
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
    } catch (e) {
    }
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
    if (!out) {
      new Notice("Nen\xED zad\xE1n v\xFDstupn\xED soubor.");
      return;
    }
    if (isAbsolutePath(out)) {
      new Notice("Absolutn\xED cestu otev\u0159ete v souborov\xE9m syst\xE9mu: " + out);
      return;
    }
    const p = normalizePath(out);
    const f = this.app.vault.getAbstractFileByPath(p);
    if (f instanceof TFile) await this.app.workspace.getLeaf(true).openFile(f);
    else new Notice("V\xFDstupn\xED soubor neexistuje: " + p);
  }
  async writeVault(outPath, content) {
    const vault = this.app.vault;
    const p = normalizePath(outPath);
    const existing = vault.getAbstractFileByPath(p);
    if (existing instanceof TFile) {
      if (await vault.read(existing) === content) return false;
      await vault.modify(existing, content);
      return true;
    }
    if (existing) throw new Error("V\xFDstupn\xED cesta je slo\u017Eka: " + p);
    const parts = p.split("/");
    parts.pop();
    let cur = "";
    for (const part of parts) {
      cur = cur ? cur + "/" + part : part;
      if (!vault.getAbstractFileByPath(cur)) {
        try {
          await vault.createFolder(cur);
        } catch (e) {
        }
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
      throw new Error("Absolutn\xED cesty mimo vault nejsou podporov\xE1ny na mobilu. Pou\u017Eijte cestu relativn\xED k vaultu (nap\u0159. Slou\u010Deno/Projekt.md).");
    }
    const existing = vault.getAbstractFileByPath(p);
    if (existing instanceof TFile) {
      if (await vault.read(existing) === content) return false;
      await vault.modify(existing, content);
      return true;
    }
    if (existing) throw new Error("V\xFDstupn\xED cesta je slo\u017Eka: " + p);
    const parts = p.split("/");
    parts.pop();
    let cur = "";
    for (const part of parts) {
      cur = cur ? cur + "/" + part : part;
      if (!vault.getAbstractFileByPath(cur)) {
        try {
          await vault.createFolder(cur);
        } catch (e) {
        }
      }
    }
    await vault.create(p, content);
    return true;
  }
  // ---- stav --------------------------------------------------------------
  statusText(set) {
    const rt = this.rt.get(set.id);
    if (!rt || !rt.time) return "Zat\xEDm neslou\u010Deno v t\xE9to relaci.";
    if (rt.error) return "Chyba: " + rt.error;
    const t = new Date(rt.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return "Naposledy " + t + " \xB7 " + rt.count + " pozn\xE1mek \xB7 " + Math.max(1, Math.round(rt.bytes / 1024)) + " kB" + (rt.changed ? "" : " (beze zm\u011Bny)");
  }
  updateStatusBar() {
    if (!this.statusBarEl) return;
    if (!this.settings.showStatusBar) {
      this.statusBarEl.setText("");
      return;
    }
    const states = [...this.rt.values()].filter((r) => r.time);
    const busy = [...this.rt.values()].some((r) => r.busy);
    if (busy) {
      this.statusBarEl.setText("Sborn\xEDk: slu\u010Duje se\u2026");
      return;
    }
    if (!states.length) {
      this.statusBarEl.setText("");
      return;
    }
    const err = states.some((r) => r.error);
    const last = Math.max(...states.map((r) => r.time));
    const t = new Date(last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    this.statusBarEl.setText(err ? "Sborn\xEDk: chyba slou\u010Den\xED" : "Sborn\xEDk: slou\u010Deno " + t);
  }
};
var MergeSettingTab = class extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.statusSettings = /* @__PURE__ */ new Map();
    this.isOpen = false;
  }
  hide() {
    this.isOpen = false;
  }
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
    containerEl.createDiv({ cls: "sbornik-version-line", text: "Sborn\xEDk v" + p.manifest.version });
    new Setting(containerEl).setName("Prodleva po posledn\xED zm\u011Bn\u011B").setDesc("Jak dlouho po\u010Dkat po \xFAprav\u011B souboru, ne\u017E se sady p\u0159egeneruj\xED (v sekund\xE1ch). Del\u0161\xED prodleva znamen\xE1 m\xE9n\u011B pr\xE1ce na pozad\xED.").addSlider((sl) => sl.setLimits(1, 30, 1).setValue(s.debounceSeconds).setDynamicTooltip().onChange((v) => {
      s.debounceSeconds = v;
      p.requestSave();
    }));
    new Setting(containerEl).setName("Slou\u010Dit po startu Obsidianu").setDesc("P\u0159i spu\u0161t\u011Bn\xED zkontroluje, zda se soubory zm\u011Bnily v dob\u011B, kdy Obsidian nebyl spu\u0161t\u011Bn (nap\u0159. po synchronizaci z mobilu).").addToggle((t) => t.setValue(s.mergeOnStartup).onChange((v) => {
      s.mergeOnStartup = v;
      p.requestSave();
    }));
    new Setting(containerEl).setName("Ukazovat stav ve stavov\xE9m \u0159\xE1dku").setDesc("Zobraz\xED aktu\xE1ln\xED stav slu\u010Dov\xE1n\xED v prav\xE9m doln\xEDm rohu okna Obsidianu.").addToggle((t) => t.setValue(s.showStatusBar).onChange((v) => {
      s.showStatusBar = v;
      p.requestSave();
      p.updateStatusBar();
    }));
    const bakBox = containerEl.createDiv({ cls: "nlm-backup-box" });
    new Setting(bakBox).setName("Z\xE1loha a obnova").setDesc("Ulo\u017Een\xE1 konfigurace se nach\xE1z\xED mimo slo\u017Eku pluginu a p\u0159e\u017Eije jeho reinstalaci p\u0159es BRAT.");
    bakBox.createEl("div", { cls: "nlm-backup-actions" }).createEl("div", { cls: "nlm-backup-btn-group" });
    const btnGrp = bakBox.querySelector(".nlm-backup-btn-group");
    new Setting(btnGrp).addButton((b) => b.setButtonText("Z\xE1lohovat nastaven\xED").setTooltip("Ulo\u017E\xED aktu\xE1ln\xED konfiguraci do z\xE1lo\u017En\xEDho souboru mimo slo\u017Eku pluginu").onClick(async () => {
      try {
        const bakPath = p.configPath("sbornik-settings-backup.json");
        await p.app.vault.adapter.write(bakPath, JSON.stringify(p.settings, null, 2));
        new Notice("Nastaven\xED bylo zaz\xE1lohov\xE1no.", 3e3);
      } catch (e) {
        new Notice("Z\xE1loha selhala: " + e.message, 5e3);
      }
    }));
    new Setting(btnGrp).addButton((b) => b.setButtonText("Obnovit ze z\xE1lohy").setTooltip("Nahrad\xED aktu\xE1ln\xED konfiguraci ze z\xE1lo\u017En\xEDho souboru").onClick(async () => {
      try {
        const bakPath = p.configPath("sbornik-settings-backup.json");
        const raw = await p.app.vault.adapter.read(bakPath);
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.sets) || !parsed.sets.length) {
          new Notice("Z\xE1loha neobsahuje \u017E\xE1dn\xE9 sady.", 5e3);
          return;
        }
        p.settings = Object.assign({}, DEFAULT_SETTINGS, parsed);
        p.settings.sets = parsed.sets.map((x) => newSet(x));
        await p.saveData(p.settings);
        this.refreshIfOpen();
        if (p.sidebarView) p.sidebarView.render();
        new Notice("Nastaven\xED obnoveno ze z\xE1lohy (" + p.settings.sets.length + " sad).", 4e3);
      } catch (e) {
        new Notice("Obnoven\xED selhalo: " + e.message, 5e3);
      }
    }));
    new Setting(containerEl).setName("Sady").setDesc("Ka\u017Ed\xE1 sada slou\u010D\xED vybran\xE9 slo\u017Eky a pozn\xE1mky do jednoho souboru. Zdroj m\u016F\u017Eete p\u0159idat i prav\xFDm kliknut\xEDm na slo\u017Eku nebo pozn\xE1mku v seznamu soubor\u016F.").setHeading().addButton((b) => b.setButtonText("P\u0159idat sadu").onClick(() => {
      s.sets.push(newSet());
      p.requestSave();
      this.refreshIfOpen();
      if (p.sidebarView) p.sidebarView.render();
    }));
    if (!s.sets.length) {
      const emptyBox = containerEl.createDiv({ cls: "nlm-empty" });
      emptyBox.createEl("div", { text: "\u2304", cls: "nlm-empty-icon" });
      emptyBox.createEl("div", { text: "\u017D\xE1dn\xE9 sady", cls: "nlm-empty-title" });
      emptyBox.createEl("div", { text: "Klikn\u011Bte na \u201EP\u0159idat sadu\u201C pro vytvo\u0159en\xED prvn\xED sady. M\u016F\u017Eete tak\xE9 p\u0159idat slo\u017Eku nebo pozn\xE1mku prav\xFDm kliknut\xEDm v seznamu soubor\u016F.", cls: "nlm-empty-text" });
    }
    for (const set of s.sets) this.renderSet(containerEl, set);
  }
  renderSet(parent, set) {
    const p = this.plugin;
    const rt = this.plugin.rt.get(set.id);
    const busy = !!(rt && rt.busy);
    const card = parent.createEl("div", { cls: "nlm-set-card" + (set.enabled ? "" : " is-disabled") + (busy ? " is-busy" : "") });
    const head = card.createEl("div", { cls: "nlm-set-head" });
    const toggle = head.createEl("input", { type: "checkbox", cls: "nlm-set-toggle" });
    toggle.checked = set.enabled;
    toggle.setAttribute("title", set.enabled ? "Sada je zapnut\xE1" : "Sada je vypnut\xE1");
    toggle.addEventListener("change", () => {
      set.enabled = toggle.checked;
      p.requestSave();
      p.scheduleSet(set);
      rerender();
      if (p.sidebarView) p.sidebarView.render();
    });
    const nameEl = head.createEl("input", { type: "text", cls: "nlm-set-name" });
    nameEl.value = set.name;
    nameEl.setAttribute("aria-label", "N\xE1zev sady");
    const commitName = () => {
      const v = nameEl.value.trim();
      if (!v) {
        nameEl.value = set.name;
        return;
      }
      if (v === set.name) return;
      set.name = v;
      p.requestSave();
      if (p.sidebarView) p.sidebarView.render();
    };
    nameEl.addEventListener("change", commitName);
    nameEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        nameEl.blur();
      }
    });
    const statsEl = head.createEl("span", { cls: "nlm-set-stats" });
    const n = set.sources.length;
    const zdroje = n === 1 ? "1 zdroj" : n >= 2 && n <= 4 ? n + " zdroje" : n + " zdroj\u016F";
    statsEl.textContent = zdroje + (set.excludes.length ? " \xB7 " + set.excludes.length + " vyl." : "");
    const renameBtn = head.createEl("button", { cls: "clickable-icon nlm-set-rename" });
    renameBtn.setAttribute("aria-label", "P\u0159ejmenovat sadu \u201E" + set.name + "\u201C");
    renameBtn.title = "P\u0159ejmenovat sadu";
    setIcon(renameBtn, "pencil");
    renameBtn.addEventListener("click", () => {
      nameEl.focus();
      nameEl.select();
    });
    const delBtn = head.createEl("button", { cls: "clickable-icon nlm-set-del" });
    delBtn.setAttribute("aria-label", "Smazat sadu \u201E" + set.name + "\u201C");
    setIcon(delBtn, "trash");
    delBtn.addEventListener("click", () => {
      new ConfirmModal(p.app, "Smazat sadu \u201E" + set.name + "\u201C? Slou\u010Den\xFD soubor z\u016Fstane na disku.", "Smazat", () => {
        p.settings.sets = p.settings.sets.filter((x) => x.id !== set.id);
        window.clearTimeout(p.timers.get(set.id));
        p.requestSave();
        rerender();
        if (p.sidebarView) p.sidebarView.render();
      }).open();
    });
    const rerender = () => this.refreshIfOpen();
    const changed = () => {
      p.requestSave();
      p.scheduleSet(set);
    };
    new Setting(card).setName("Co slou\u010Dit").setDesc("Slo\u017Eky a pozn\xE1mky v tomto po\u0159ad\xED. Soubory uvnit\u0159 slo\u017Eky se \u0159ad\xED abecedn\u011B.").setClass("nlm-subhead");
    set.sources.forEach((_, i) => this.renderPathRow(card, set, set.sources, i, true, rerender, changed));
    this.renderAddRow(card, set.sources, changed, rerender);
    const resolvedCount = p.resolveFiles(set).length;
    const orderSet = new Setting(card).setName("Po\u0159ad\xED soubor\u016F").setDesc(resolvedCount + " soubor\u016F bude ve v\xFDstupu. P\u0159erovnejte je v samostatn\xE9m okn\u011B.").setClass("nlm-subhead");
    orderSet.addButton((b) => b.setButtonText("P\u0159erovnat\u2026").onClick(() => {
      new OrderModal(p.app, p, set, () => {
        changed();
        rerender();
      }).open();
    })).addButton((b) => b.setButtonText("N\xE1hled").onClick(() => {
      new PreviewModal(p.app, p, set).open();
    })).addExtraButton((b) => b.setIcon("rotate-ccw").setTooltip("Vr\xE1tit abecedn\xED po\u0159ad\xED").onClick(() => {
      set.fileOrder = [];
      changed();
      rerender();
    }));
    if (Array.isArray(set.fileOrder) && set.fileOrder.length) {
      orderSet.addExtraButton((b) => b.setButtonText("Ru\u010Dn\xED").setTooltip("Ru\u010Dn\xED po\u0159ad\xED je aktivn\xED").setDisabled(true));
    }
    new Setting(card).setName("Vylou\u010Dit (" + set.excludes.length + ")").setDesc("Soubory, kter\xE9 se nebudou slu\u010Dovat.").setClass("nlm-subhead");
    set.excludes.forEach((_, i) => this.renderPathRow(card, set, set.excludes, i, false, rerender, changed));
    this.renderAddRow(card, set.excludes, changed, rerender);
    const outSet = new Setting(card).setName("V\xFDstupn\xED soubor").setDesc("Cesta k v\xFDstupn\xEDmu souboru ve vaultu; koncovka .md se dopln\xED sama.");
    const outInfoEl = card.createDiv({ cls: "nlm-output-info" });
    function refreshOutputInfo() {
      outInfoEl.empty();
      const out = set.output.trim();
      if (!out) {
        outInfoEl.createEl("span", { text: "\u26AA V\xFDstupn\xED soubor nen\xED zad\xE1n", cls: "nlm-output-empty" });
        return;
      }
      const exists = !!p.app.vault.getAbstractFileByPath(normalizePath(out));
      const label = exists ? "\u2705" : "\u274C";
      outInfoEl.createEl("span", { text: label + " " + out + (exists ? " (existuje)" : " (neexistuje)"), cls: exists ? "nlm-output-exists" : "nlm-output-missing" });
    }
    refreshOutputInfo();
    let outText = null;
    outSet.addText((t) => {
      outText = t;
      t.setPlaceholder("Slou\u010Deno/Projekt.md").setValue(set.output).onChange((v) => {
        let val = v.trim();
        if (val && !isAbsolutePath(val)) val = ensureMd(val);
        set.output = val;
        t.setValue(val);
        p.requestSave();
        refreshOutputInfo();
        p.scheduleSet(set);
      });
      t.inputEl.addEventListener("blur", () => refreshOutputInfo());
      t.inputEl.addClass("nlm-output-input");
    });
    outSet.addButton((b) => b.setButtonText("Vybrat slo\u017Eku").onClick(() => {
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
    outSet.addButton((b) => b.setButtonText("Otev\u0159\xEDt v\xFDstup").onClick(async () => {
      const out = set.output.trim();
      if (!out) {
        new Notice("Nen\xED zad\xE1n v\xFDstupn\xED soubor.", 3e3);
        return;
      }
      const p2 = normalizePath(out);
      const f = p.app.vault.getAbstractFileByPath(p2);
      if (f instanceof TFile) {
        await p.app.workspace.getLeaf(true).openFile(f);
      } else {
        new Notice("V\xFDstupn\xED soubor neexistuje: " + p2, 5e3);
      }
    }));
    new Setting(card).setName("YAML hlavi\u010Dky").setDesc("Slepit YAML ze v\u0161ech pozn\xE1mek do jedn\xE9 hlavi\u010Dky. Ru\u010Dn\u011B zm\u011Bn\u011Bn\xE9 kl\xED\u010De ve v\xFDstupu z\u016Fstanou zachov\xE1ny; t\u011Blo se v\u017Edy p\u0159egeneruje ze zdroj\u016F.").addDropdown((d) => d.addOption("all", "Pou\u017E\xEDt YAML z ka\u017Ed\xE9 pozn\xE1mky").addOption("first", "Pou\u017E\xEDt jen YAML z prvn\xED pozn\xE1mky").setValue(set.yaml).onChange((v) => {
      set.yaml = v;
      changed();
    }));
    new Setting(card).setName("Nadpis p\u0159ed pozn\xE1mkou").setDesc("Ka\u017Ed\xE1 pozn\xE1mka dostane ve v\xFDstupu jeden H1; dal\u0161\xED H1 pozn\xE1mky se posunou na H2.").addDropdown((d) => d.addOption("auto", "Prvn\xED vlastn\xED H1 pozn\xE1mky (jinak n\xE1zev souboru); dal\u0161\xED H1 na H2").addOption("always", "V\u017Edy n\xE1zev souboru jako H1; v\u0161echny H1 pozn\xE1mky na H2").addOption("none", "Bez \xFAprav nadpis\u016F").setValue(set.heading).onChange((v) => {
      set.heading = v;
      changed();
    }));
    new Setting(card).setName("Odd\u011Blova\u010D pozn\xE1mek").setDesc("Co se vlo\u017E\xED mezi jednotliv\xE9 pozn\xE1mky.").addDropdown((d) => d.addOption("hr", "Vodorovn\xE1 \u010D\xE1ra (---)").addOption("blank", "Jen pr\xE1zdn\xFD \u0159\xE1dek").setValue(set.separator).onChange((v) => {
      set.separator = v;
      changed();
    }));
    new Setting(card).setName("Zahrnout podslo\u017Eky").setDesc("Proch\xE1zet i podslo\u017Eky zdrojov\xE9 slo\u017Eky.").addToggle((t) => t.setValue(set.recursive).onChange((v) => {
      set.recursive = v;
      changed();
    }));
    const st = new Setting(card).setName("Stav").setClass("nlm-status").setDesc(p.statusText(set));
    this.statusSettings.set(set.id, st);
  }
  renderPathRow(parent, set, list, i, reorder, rerender, changed) {
    const item = list[i];
    const label = item.path === "/" ? "/ (cel\xFD vault)" : item.path;
    const row = new Setting(parent).setClass("nlm-row").setName((item.type === "folder" ? "\u{1F4C1} " : "\u{1F4C4} ") + label).setDesc(this.plugin.pathExists(item) ? "" : "\u26A0 Tato cesta ve vaultu neexistuje");
    if (reorder) {
      row.addExtraButton((b) => b.setIcon("arrow-up").setTooltip("Posunout v\xFD\u0161").setDisabled(i === 0).onClick(() => {
        [list[i - 1], list[i]] = [list[i], list[i - 1]];
        changed();
        rerender();
      }));
      row.addExtraButton((b) => b.setIcon("arrow-down").setTooltip("Posunout n\xED\u017E").setDisabled(i === list.length - 1).onClick(() => {
        [list[i + 1], list[i]] = [list[i], list[i + 1]];
        changed();
        rerender();
      }));
    }
    row.addExtraButton((b) => b.setIcon("x").setTooltip("Odebrat ze sady").onClick(() => {
      list.splice(i, 1);
      changed();
      rerender();
    }));
  }
  renderAddRow(parent, list, changed, rerender) {
    const add = (type) => this.plugin.pickPath(type, (path) => {
      if (!list.some((x) => x.type === type && x.path === path)) list.push({ type, path });
      changed();
      rerender();
    });
    new Setting(parent).addButton((b) => b.setButtonText("+ Slo\u017Eka").onClick(() => add("folder"))).addButton((b) => b.setButtonText("+ Pozn\xE1mka").onClick(() => add("file")));
  }
};
