# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.5] - 2026-12-04

### Fixed
- Boční panel Sborníku: vlastní scroll container (`flex: 1 1 auto; min-height: 0`) a trvale
  viditelný scrollbar (`scrollbar-gutter: stable`), aby bylo vidět, že pod okrajem panelu
  jsou další sady, a šlo do nich dojet kolečkem myši.

## [0.3.4] - 2026-12-03

### Added
- `data.json.template` is now included in GitHub Release assets, so a fresh BRAT install restores the default `MO-ŘMV` set instead of resetting to `{}`.
- `loadSettings()` fallback verified: if `data.json` is missing, plugin copies `data.json.template` into `data.json` before loading settings.
- Updated `manifest.json`, `package.json`, `versions.json` to version 0.3.4.
- `release.yml` now packages `data.json.template` alongside `main.js`, `styles.css`, `manifest.json`, `README.md`.

### Fixed
- Settings persistence across BRAT updates: template is distributed and copied on first load.
- Status bar updates handled by `updateStatusBar()` (previously missing `refreshStatusBar` reference removed).

## [0.3.3] - 2026-12-03

### Added
- Bumped version to **0.3.3** and created tag `v0.3.3`.
- Added `data.json.template` – default configuration that restores user settings when `data.json` is missing (e.g., after a BRAT update).
- Implemented fallback in `loadSettings()`: if `data.json` does not exist, plugin copies the template into `data.json`, preserving all sets.
- Fixed `node --check main.js` issues (missing braces / stray `return.`).
- Updated `manifest.json`, `package.json`, `versions.json` to version 0.3.3.
- Verified right-sidebar open (`openSidebar()` uses `getRightLeaf(false)` + `revealLeaf()`), plugin icon `sbornik-icon.png` present in manifest.

### Fixed
- **Missing `refreshStatusBar`**: status bar updates are handled by `updateStatusBar()` method; previously referenced function was absent.
- **Data persistence across BRAT update**: on startup, if `data.json` is absent, it is regenerated from `data.json.template`. User edits saved via `requestSave()` → `saveData(this.settings)`.
