# Changelog

All notable changes to Loom are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-05

### Added

- Version history with checkpoints after opening a project, autosave, builds, agent turns, restores and manual requests.
- A history dialog with a checkpoint timeline, changed file list, line diff and restore action.
- Content-addressed history storage with a 100 checkpoint and 512 MB limit per project.
- A pre-restore checkpoint so every restore can be reversed.
- An update center in Settings with daily GitHub Releases checks, release notes, download progress and install confirmation.
- An About panel with the application version, Electron version, service status and a diagnostics shortcut.
- A command palette for commands and quick file open.
- A recovery screen for renderer errors, with the error details available for copying.
- Tab overflow handling and a shortcut sheet.
- A Git diff viewer shared by the Git panel and version history.
- A release workflow that verifies the tag, runs checks, builds the AppImage, writes a checksum and publishes the release.
- Project change notifications from the filesystem watcher, with a slower poll as a fallback.

### Changed

- Autosave now reads, merges and writes only the edited document instead of scanning every project file.
- Opening a tab no longer scans the full project.
- Idle refresh uses a recursive filesystem watcher and a cheap workspace digest. An unchanged project returns no file payload.
- PDF, references, Git and build dialogs load on demand.
- Agent turns hold an admission lock so a file change and a turn cannot overlap.
- Language requests have a queue limit and return a clear busy result.
- Saves use a same-directory temporary file, fsync and an atomic rename. Transient Windows rename failures are retried.
- The README, contribution guide and release checklist describe the current workflow.

### Fixed

- The Merge Changes card now clips its sticky heading inside the rounded border.
- External file changes no longer overwrite an unsaved local buffer without a conflict state.
- Restoring a checkpoint writes text and binary files, then refreshes the open document.
- OpenCode model selection and reference uploads handle the current SDK response shape.
- The PDF preview keeps its page state when the panel is resized.

### Security

- Dependency audit and packaging jobs run in CI.
- The release workflow uses the repository token with `contents: write` and no other permissions.
- The update center verifies the SHA-512 value from `latest-linux.yml` and installs only after confirmation.

## [0.1.0] - 2026-11-05

First public AppImage. Multi-file LaTeX editing, local PDF builds, SyncTeX, arXiv and BibTeX search, OpenCode and Codex connections, Git review and source export.
