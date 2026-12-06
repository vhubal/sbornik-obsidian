"use strict";
// Testovací stub Obsidian API pro jsdom (test4.js)

// --- rozšíření DOM elementů ---
if (typeof Element !== "undefined") {
  Element.prototype.empty = function () { while (this.firstChild) this.removeChild(this.firstChild); return this; };
  Element.prototype.addClass = function (c) { this.classList.add(c); return this; };
  Element.prototype.setText = function (t) { this.textContent = t; return this; };
  Element.prototype.setAttr = function (k, v) { this.setAttribute(k, v); return this; };
  Element.prototype.createEl = function (tag, o) {
    const el = document.createElement(tag);
    if (o) {
      if (o.cls) String(o.cls).split(/\s+/).forEach((c) => c && el.classList.add(c));
      if (o.text !== undefined) el.textContent = o.text;
      if (o.type) el.setAttribute("type", o.type);
      if (o.title) el.title = o.title;
      if (o.value !== undefined) el.value = o.value;
      if (o.placeholder) el.setAttribute("placeholder", o.placeholder);
    }
    this.appendChild(el);
    return el;
  };
  Element.prototype.createDiv = function (o) { return this.createEl("div", o); };
  Element.prototype.createSpan = function (o) { return this.createEl("span", o); };
}

class Base {
  constructor(app, ...rest) { this.app = app; }
}

class Plugin extends Base {
  constructor(app, manifest) { super(app); this.manifest = manifest || { version: "0.0.0" }; }
  registerView(type, factory) { this._viewFactory = factory; }
  addSettingTab(tab) { this.settingTab = tab; }
  addStatusBarItem() { return document.createElement("div"); }
  addRibbonIcon() { return document.createElement("div"); }
  addCommand() {}
  registerEvent() {}
  async loadData() { return this._data || null; }
  async saveData(d) { this._data = d; }
}

class PluginSettingTab extends Base {
  constructor(app, plugin) { super(app); this.plugin = plugin; this.containerEl = document.createElement("div"); }
  display() {}
  hide() {}
}

class ItemView extends Base {
  constructor(leaf) { super(leaf && leaf.app); this.leaf = leaf; this.containerEl = document.createElement("div"); this.contentEl = document.createElement("div"); this.containerEl.appendChild(this.contentEl); }
}

class Setting {
  constructor(containerEl) {
    this.settingEl = document.createElement("div");
    this.settingEl.classList.add("setting-item");
    this.nameEl = document.createElement("div"); this.nameEl.classList.add("setting-item-name");
    this.descEl = document.createElement("div"); this.descEl.classList.add("setting-item-description");
    this.controlEl = document.createElement("div"); this.controlEl.classList.add("setting-item-control");
    this.settingEl.appendChild(this.nameEl); this.settingEl.appendChild(this.descEl); this.settingEl.appendChild(this.controlEl);
    containerEl.appendChild(this.settingEl);
  }
  setName(n) { this.nameEl.textContent = n; return this; }
  setDesc(d) { this.descEl.textContent = d; return this; }
  setClass(c) { this.settingEl.classList.add(c); return this; }
  setHeading() { return this; }
  setTooltip(t) { this.settingEl.title = t; return this; }
  _component(el) {
    this.controlEl.appendChild(el);
    const comp = { inputEl: el, el };
    comp.setValue = (v) => { el.value = v; return comp; };
    comp.getValue = () => el.value;
    comp.onChange = (fn) => { comp._fn = fn; el.addEventListener("change", () => fn(el.value)); return comp; };
    comp.setPlaceholder = (p) => { el.setAttribute("placeholder", p); return comp; };
    comp.setTooltip = (t) => { el.title = t; return comp; };
    comp.setButtonText = (t) => { el.textContent = t; return comp; };
    comp.setIcon = (i) => { el.setAttribute("data-icon", i); return comp; };
    comp.setDisabled = (d) => { el.disabled = d; return comp; };
    comp.onClick = (fn) => { el.addEventListener("click", fn); return comp; };
    comp.setCta = () => comp;
    comp.setWarning = () => comp;
    comp.setLimits = () => comp;
    comp.setDynamicTooltip = () => comp;
    comp.addOption = (v, t) => { const o = document.createElement("option"); o.value = v; o.textContent = t; el.appendChild(o); return comp; };
    comp.addOptions = () => comp;
    return comp;
  }
  addText(fn) { fn(this._component(document.createElement("input"))); return this; }
  addToggle(fn) { const el = document.createElement("input"); el.type = "checkbox"; const c = this._component(el); const origSet = c.setValue; c.setValue = (v) => { el.checked = v; return origSet(v); }; fn(c); return this; }
  addSlider(fn) { fn(this._component(document.createElement("input"))); return this; }
  addDropdown(fn) { fn(this._component(document.createElement("select"))); return this; }
  addButton(fn) { fn(this._component(document.createElement("button"))); return this; }
  addExtraButton(fn) { const el = document.createElement("button"); el.classList.add("clickable-icon"); fn(this._component(el)); return this; }
}

class Notice { constructor(msg) { this.msg = msg; } }
class Modal extends Base {
  constructor(app) { super(app); this.containerEl = document.createElement("div"); this.contentEl = document.createElement("div"); this.containerEl.appendChild(this.contentEl); }
  open() {}
  close() {}
}
class FuzzySuggestModal extends Modal {
  getItems() { return []; }
  getItemText(i) { return String(i); }
  onChooseItem() {}
}
class TFile { constructor(path) { this.path = path; this.name = path.split("/").pop(); this.basename = this.name.replace(/\.md$/i, ""); this.extension = "md"; this.stat = { mtime: 1, size: 1 }; } }
class TFolder { constructor(path) { this.path = path; this.children = []; } }
const Platform = { isDesktopApp: true, isMobile: false };
function normalizePath(p) { return String(p).replace(/\\/g, "/").replace(/\/{2,}/g, "/"); }
function setIcon(el, name) { el.setAttribute("data-icon", name); }

module.exports = { Plugin, PluginSettingTab, Setting, Notice, Modal, FuzzySuggestModal, TFile, TFolder, Platform, normalizePath, ItemView, View: ItemView, setIcon };
