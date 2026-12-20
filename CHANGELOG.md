# Changelog

## [1.2.0] - 2026-12-20

### Added

- Added editable TikZ flow diagrams, accessible figure checks and a multi-file bibliography sample.
- Added an organized agent file workflow, clearer file navigation and expanded installer verification.

### Improved

- Fixed agent connection supervision, paper tool permissions, auto-accept edits and chat keyboard behavior.
- Improved CLI streaming, project file handling and bibliography detection.
- Added Debian and universal macOS packages to the release workflow.

## [1.1.1] - 2026-12-19

- Restored access to the read-only example from Workspace settings and updated Electron tests for the current workspace.

## [1.1.0] - 2026-12-19

- Redesigned Manuscript Studio and updated Git and history navigation.
- Added project previews, appearance controls and a choice of coding agents.
- Added a tiny interactive TeX beetle to the website.

## [1.0.1] - 2026-12-18

### Added

- Added project file creation, source uploads, folder management and clearer file actions.
- Added a Loom website published through GitHub Pages.

### Improved

- Refined the project sidebar and editor toolbar, including reliable scrolling through open files.
- Improved project rename and safe project deletion from the manager.

All notable changes to Loom are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-18

### Added

- Bundled a basic TeX toolchain (TinyTeX + TexLab) in the Linux AppImage and Windows x64 installer. The older 0.3.0 release remains Linux-only and needs a separate TeX installation. The Windows 1.0.0 installer is unsigned, and native Windows validation is still pending.

### Fixed

- Aligned the PDF build shortcut, added keyboard placement of PDF comments and kept format previews tied to their source files.
- Protected Studio export destinations and checked submission archives against the selected snapshot. Reduced repeated work in bibliography searches.
- Hardened packaged startup, crash recovery, project paths and tool cleanup. Improved release verification, license notices and updater feedback.
- Desktop launches find Codex and OpenCode in their standard per-user install folders even when the desktop PATH differs from the terminal. Both agents use live API checks rather than version gates, including when the CLI does not report a version.

## [0.3.0] - 2026-12-08

### Added

- **Manuscript studio** (`Ctrl/Cmd+Shift+M`): one local workspace for overview, quality, templates, submission, review, references and privacy.
- Word counts for the document, current selection and every section, with reading time, figures, tables, citations and labels.
- Offline spell checking with a bundled English dictionary, high-precision grammar/style checks, and project-aware exclusions for bibliography names.
- Editor hover previews for equations (KaTeX), labels/references and citation records, including retraction warnings.
- `latexindent` formatting with a side-by-side preview and a safe built-in formatter fallback; `chktex` and `lacheck` integration when installed.
- Built-in LaTeX lint for duplicate labels, undefined references, unresolved citations, missing figures or inputs, unbalanced braces/environments, Unicode with pdfLaTeX, missing alt text and deprecated switches.
- TeX magic comments: `% !TEX root`, `% !TEX program`, `% !TEX options`, `% !BIB program`, with an effective-recipe panel and unsafe-option filtering.
- Draft builds, a venue template gallery (IEEE, ACM, Elsevier, Springer Nature, Nature-style, report/memoir thesis, accessible article and clean article), live compliance checks and a reviewable venue switch. When a switch cannot run because the manuscript is missing a document class or body, Loom prepares an assistant brief to fill the gaps and finish the switch.
- One-click arXiv submission ZIP built from the compiled snapshot, including `.bbl` and figures and excluding generated/private files, with preflight checks.
- Accessible PDF preset: LuaLaTeX, `\DocumentMetadata`, PDF/UA-2, tagging and language checks, alt-text audit and optional veraPDF validation.
- Reproducible build manifest: Loom, OS, engine, TeX distribution, tool and package versions, source revision and SHA-256 hashes for every input.
- One-click portable archive containing the paper, review comments, checkpoints, build settings and the manifest.
- PDF comments anchored to page coordinates, source review notes, annotated PDF export with a review-notes page, and checkpoint track changes with per-hunk restore.
- Reference lint for duplicate keys/DOIs, missing fields, invalid DOIs, retractions and orphan citations; Crossref/OpenAlex/DOI lookup with explicit destination disclosure; local Better BibTeX JSON-RPC lookup; CSL-JSON export.
- Privacy panel and documentation that names every network egress point. No telemetry, account, compile timer or quota.
- SBOM generation and signed-release verification scripts, CodeQL and dependency review workflows, and trust/exit-path documentation.
- An update button in the workspace toolbar, sidebar and update center. A check against the latest GitHub release reports when Loom is current and disables the action, including for builds that cannot self-update.
- Source upload from the sidebar Files toolbar. Uploaded references and images are copied into the paper and attached to the current agent request, so the author can name them directly in a prompt.
- A [trademark policy](TRADEMARK.md) covering use of the Loom name, logo and app icon in distributed builds. The GPL does not grant trademark rights; distributed forks must use their own branding.

### Changed

- Build settings record draft and magic-comment preferences; existing projects keep working without migration.
- The editor linter now combines TexLab diagnostics with local prose/LaTeX checks.
- Source statistics use the same offset-preserving prose model as spelling and grammar.
- Loom's source code is now licensed under the GNU General Public License v3.0 or later (GPL-3.0-or-later), replacing the MIT License. Distributed copies and modifications must remain under the GPL with their source code.
- Agent connections no longer reject a provider because of its version number. Loom negotiates the installed OpenCode or Codex protocol at connection time, so newer provider releases work without a matching Loom build.
- Native tool activity is compact by default, with a single-line command preview and a bounded, scroll-free output disclosure.

### Fixed

- `proseMask` now masks every optional argument on citation commands.
- Accessibility alt-text detection no longer borrows a `\Description` from a later figure.
- Section overview schema includes the heading level.
- The PDF preview now updates after a typing pause by default. Automatic updates recover when a previous build or save was busy, and a PDF that already matches the source is not rebuilt unnecessarily.
- Changing the PDF update delay takes effect immediately instead of waiting for the field to lose focus.

## [0.2.1] - 2026-12-05

### Fixed

- Windows CRLF documents now edit, search and save at the correct offsets. Project text is canonical LF internally, original line endings are restored on disk, and existing projects migrate without duplicating content.
- Unsent agent drafts are flushed on reload, close, hidden windows and project switches instead of waiting for the debounce timer.
- A closed agent event stream during initial connection is reported immediately instead of leaving the UI showing “Agent connected”.
- Restoring a checkpoint refreshes the disk first, captures deleted-file recovery bytes and creates a real pre-restore safety checkpoint.
- Version-history blobs are written atomically, verified by SHA-256 on read and repaired if a previous write was truncated. Restore verifies every blob before changing any file.
- The checkpoint being restored is protected from retention pruning, and file changes during a restore abort before they can be overwritten.
- Mixed line-ending files no longer raise a false external-conflict on their first save.
- Checkpoint restores preserve the current file’s line endings, and agent/citation restores no longer convert CRLF papers to LF.
- Closing the app waits for IndexedDB recovery transactions and discards an unconfirmed recovery snapshot so stale text cannot beat the saved disk copy.

### Security

- Agent sessions now require approval for external directories and `grep`, and deny reads, edits and writes to credentials, `.env` files, keys, secret stores and project-internal Git/agent configuration.
- Codex runs with network access disabled by default; full access remains the explicit opt-in.
- Loom’s own paper tools, project structure, diagnostic context, version history and source export exclude sensitive paths. Source preflight still lists excluded credential files without reading or exporting their bytes.
- Unsafe service permissions are scoped to the paper folder and sensitive-file overrides are applied in the correct last-match order.

### Changed

- CI now runs the full Electron end-to-end suite, prepares the Electron sandbox, and uploads Playwright traces on failure or cancellation.
- Release publishes only after the end-to-end suite passes and the tag matches the package version.
- Restore is gated while an agent request or Git mutation is active.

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
