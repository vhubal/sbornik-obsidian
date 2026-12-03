# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

### Changed
- Added `data.json.template` (default config) and removed reliance on an existing `data.json` during install.
- Moved data handling out of pure static defaults so user settings survive vault sync and BRAT re-installation.

## [0.3.2] - 2024-12-03

### Added
- Bumped version to 0.3.2 (package.json, manifest.json, versions.json)
- Updated README with quickstart for BRAT/manual install steps

### Fixed
- None (all previous fixes remain)

### Changed
- Updated version numbers in all configuration files

## [0.3.1] - 2024-12-03

### Added
- Plugin icon (`sbornik-icon.png`) for sidebar and ribbon
- `versions.json` for version compatibility tracking
- Project structure: `package.json`, `CHANGELOG.md`

### Fixed
- **Duplicate H1 prevention**: `buildSection` only adds `# <filename>` when body has no H1; otherwise preserves existing H1.
- **Sidebar opening**: `openSidebar()` opens in the right panel via `getRightLeaf(false)` + `revealLeaf()`.
- Updated `manifest.json` with icon reference
- Raised `minAppVersion` from `1.4.0` to `1.5.12`

## [0.3.0] - 2024-11-30

### Added
- Initial release of Sborník plugin
- Merge multiple markdown files into single output
- YAML frontmatter merging with deduplication
- Auto-merge on file changes (debounced)
- Sidebar view for managing merge sets
- Status bar indicator
- File explorer integration with status badges
- Settings UI for configuring merge sets
- Custom file ordering (drag & drop)
- Preview modal before writing
- Separator options (HR, blank line)
- Heading level handling (shift down, preserve)
- Frontmatter merge strategies
- Recursive folder scanning
- Exclude patterns
