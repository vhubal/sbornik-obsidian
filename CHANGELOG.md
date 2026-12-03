# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.2] - 2024-12-03

### Added
- Bumped version to 0.3.2 (package.json, manifest.json, versions.json)
- Updated README with quickstart for BRAT and manual install steps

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
- **Duplicate H1 prevention**: `buildSection` now only adds `# <filename>` when the note body has no H1. If body already has H1, it's preserved and no duplicate is created.
- **Sidebar opening**: `openSidebar()` now opens in the right sidebar via `getRightLeaf(false)` + `revealLeaf()` instead of creating a new tab.

### Changed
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