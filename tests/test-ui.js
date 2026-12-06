"use strict";
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>");
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.Element = dom.window.Element;
global.Node = dom.window.Node;
global.Event = dom.window.Event;
global.activeDocument = dom.window.document;

const MAIN = "/Users/vash/Library/Mobile Documents/iCloud~md~obsidian/Documents/Smaragd/.obsidian/plugins/sbornik/main.js";
const { TFile, TFolder } = require("obsidian");

const writes = {};
const data = {
  debounceSeconds: 3,
  mergeOnStartup: false,
  showStatusBar: true,
  sets: [
    { id: "a1", name: "MO-ŘMV", enabled: true, sources: [{ type: "folder", path: "neexistuje/A" }], excludes: [], fileOrder: [], output: "vystup/a.md", recursive: false, yaml: "all", heading: "auto", separator: "hr" },
    { id: "b2", name: "DP-SS-podpůrné", enabled: false, sources: [{ type: "folder", path: "neexistuje/B" }], excludes: [], fileOrder: [], output: "vystup/b.md", recursive: false, yaml: "all", heading: "auto", separator: "hr" },
    { id: "c3", name: "PDP-SS-podpůrné", enabled: true, sources: [{ type: "folder", path: "neexistuje/C" }], excludes: [], fileOrder: [], output: "vystup/c.md", recursive: true, yaml: "all", heading: "auto", separator: "hr" },
  ],
};

const adapter = {
  read: async (p) => {
    if (writes[p] !== undefined) return writes[p];
    throw new Error("ENOENT: " + p);
  },
  write: async (p, c) => { writes[p] = c; },
  exists: async () => false,
};
const vault = {
  configDir: ".obsidian",
  adapter,
  getAbstractFileByPath: () => null,
  getRoot: () => new TFolder("/"),
  on: () => ({ unsubscribe() {} }),
};
const workspace = {
  on: () => ({}),
  onLayoutReady: (cb) => cb(),
  getActiveFile: () => null,
  getRightLeaf: () => ({ setViewState: async () => {} }),
  revealLeaf: () => {},
  getLeaf: () => ({ openFile: async () => {} }),
  getLeavesOfType: () => [],
};
const app = { vault, workspace, metadataCache: { on: () => ({}) } };

(async () => {
  const SbornikPlugin = require(MAIN);
  const plugin = new SbornikPlugin(app, { version: "0.5.4" });
  plugin._data = JSON.parse(JSON.stringify(data));
  await plugin.onload();
  for (const t of plugin.timers.values()) clearTimeout(t);

  let fails = 0;
  const ok = (cond, msg) => { console.log((cond ? "OK   " : "FAIL ") + msg); if (!cond) fails++; };

  // ---- nastavení ----
  const tab = plugin.settingTab;
  tab.display();
  const c = tab.containerEl;
  ok(c.classList.contains("sbornik-settings"), "nastavení má class sbornik-settings (scroll)");
  ok(!!c.querySelector(".sbornik-version-line"), "nastavení zobrazuje verzi");
  const cards = c.querySelectorAll(".nlm-set-card");
  ok(cards.length === 3, "nastavení vykreslilo 3 karty (má " + cards.length + ")");
  const nameInputs = c.querySelectorAll("input.nlm-set-name");
  ok(nameInputs.length === 3, "nastavení má 3 inputy názvů (má " + nameInputs.length + ")");
  ok(!!c.querySelector(".nlm-set-rename"), "nastavení má tlačítko Přejmenovat");

  // přejmenování v nastavení
  const inp = nameInputs[0];
  inp.value = "Nový název A";
  inp.dispatchEvent(new dom.window.Event("change"));
  ok(plugin.settings.sets[0].name === "Nový název A", "přejmenování v nastavení funguje (" + plugin.settings.sets[0].name + ")");

  // prázdný název se vrátí
  inp.value = "   ";
  inp.dispatchEvent(new dom.window.Event("change"));
  ok(plugin.settings.sets[0].name === "Nový název A", "prázdný název se neuloží");

  // ---- sidebar ----
  const view = plugin._viewFactory({ app });
  await view.onOpen();
  const sc = view.contentEl;
  ok(sc.classList.contains("sbornik-sidebar-content"), "sidebar používá scrollovatelný contentEl");
  ok(view.containerEl.children.length === 1 && view.containerEl.firstElementChild === sc, "sidebar vykresluje jen do contentEl");
  ok(sc.querySelectorAll(".nlm-card").length === 3, "sidebar vykreslil 3 karty (má " + sc.querySelectorAll(".nlm-card").length + ")");
  const sideInputs = sc.querySelectorAll("input.nlm-card-name");
  ok(sideInputs.length === 3, "sidebar má 3 inputy názvů (má " + sideInputs.length + ")");

  const si = sideInputs[1];
  si.value = "Přejmenováno v panelu";
  si.dispatchEvent(new dom.window.Event("change"));
  ok(plugin.settings.sets[1].name === "Přejmenováno v panelu", "přejmenování v panelu funguje (" + plugin.settings.sets[1].name + ")");

  console.log(fails ? "\n" + fails + " FAIL" : "\nVŠE OK");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("ERROR:", e); process.exit(2); });
