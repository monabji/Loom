<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/brand/loom-logo-white.svg">
    <img src="design/brand/loom-logo-black.svg" alt="Loom" width="260">
  </picture>
</p>

<p align="center">A LaTeX research workspace with agents, references, PDF preview and Git.</p>

![Loom workspace showing TikZ source, a compiled PDF with a diagram, formula, line chart, heatmap and bar chart, and the assistant composer](docs/assets/workspace.png)

Loom is a desktop editor for LaTeX papers. Your manuscript stays an ordinary folder of `.tex`, `.bib` and asset files. Loom adds a local PDF build, reference search, Git review, version control and AI agents on top of that folder. You do not need an account, and Loom does not upload project data on its own.

Download the latest AppImage from [GitHub Releases](https://github.com/monabji/Loom/releases/latest). Linux x86_64 is the tested platform; the current build has run on an Omarchy host. Clean Ubuntu GNOME Wayland and X11 sessions, desktop integration, Windows and macOS remain unvalidated.

## What Loom does

- Edits multi-file LaTeX projects with tabs, quick open, a command palette and a source outline.
- Builds PDFs locally with `latexmk` and moves between source and preview with SyncTeX. The PDF updates after you pause typing by default. There is no compile timer, queue or quota.
- Reads TeX magic comments (`% !TEX root`, `% !TEX program`, `% !BIB program`) and supports draft builds.
- Counts words for the document, selection and every section; shows reading time, figures, tables, citations and labels.
- Checks spelling offline with a bundled dictionary, adds high-precision grammar/style findings, and lints LaTeX structure in the editor.
- Hovers equations with KaTeX and previews labels, references and citation records — including retraction warnings.
- Formats with `latexindent` when installed, or with a safe built-in formatter, and previews the diff before applying.
- Searches arXiv, the project bibliography and an optional local Zotero/Better BibTeX library. Inserts citations and edits BibTeX beside the paper. Reference lint checks DOIs, required fields, duplicates, retractions and orphan citations; Crossref/OpenAlex lookup names the service before sending a query.
- Starts projects from IEEE, ACM, Elsevier, Springer Nature, Nature-style, thesis and accessible templates, with venue compliance checks and a reviewable venue switch. If a switch is blocked by missing document structure, Loom hands the assistant a prepared repair brief instead of failing silently.
- Exports a one-click arXiv ZIP from the compiled snapshot, including `.bbl` and figures, with preflight checks and cleaned auxiliary files.
- Provides an accessible PDF preset (LuaLaTeX, `\DocumentMetadata`, PDF/UA-2), alt-text checks and optional veraPDF validation.
- Records a reproducible build manifest with the TeX distribution, engine, tool/package versions and SHA-256 source hashes.
- Comments on PDF pages and source, exports an annotated review PDF, and compares checkpoints for prose-level track changes with per-hunk restore.
- Uploads reference PDFs, text and images into the paper from the Files toolbar and attaches them to the agent request.
- Checks GitHub Releases for updates, reports when the installed build is current and installs AppImage updates after confirmation.
- Connects OpenCode or Codex with the models, authentication, tools and permissions configured in each program.
- Runs one agent turn at a time per project. Recent conversation context stays available when you switch agents.
- Sends build diagnostics and the relevant source to an agent when you ask it to fix a build.
- Keeps version control with Git. Review diffs, stage files, commit, resolve conflicts with a recovery copy and export a portable source archive.
- Records local checkpoints after opening a project, autosaves, builds, agent turns and manual requests. Restore any checkpoint, and Loom writes a pre-restore checkpoint first.
- Exports one portable ZIP with the paper, review comments, checkpoints, build settings and manifest. No account is required and there is no telemetry.

Agents write files according to their own permission settings. Review their changes before you commit.

Git review shows working-tree and staged changes, a line diff and commit controls.

![Git review showing a changed file, a line diff and commit controls](docs/assets/git-review.png)

Reference search queries arXiv or the project bibliography, reports the available evidence, and inserts a citation into the source.

![Reference search showing arXiv results, an abstract and citation controls](docs/assets/reference-search.png)

## Keyboard shortcuts

| Shortcut             | Action                    |
| -------------------- | ------------------------- |
| `Ctrl/Cmd+K`         | Command palette           |
| `Ctrl/Cmd+P`         | Quick-open a file         |
| `Ctrl/Cmd+S`         | Save the current file     |
| `Ctrl/Cmd+W`         | Close the current tab     |
| `Ctrl/Cmd+B`         | Toggle the sidebar        |
| `Ctrl/Cmd+O`         | Project library           |
| `Ctrl/Cmd+Shift+G`   | Review Git changes        |
| `Ctrl/Cmd+Shift+N`   | New agent conversation    |
| `Ctrl/Cmd+Shift+M`   | Manuscript studio         |
| `Ctrl/Cmd+Shift+F`   | Format the current file   |
| `Ctrl/Cmd+Alt+1/2/3` | Source, PDF or split view |
| `F6` / `Shift+F6`    | Move focus between panels |
| `Ctrl+Tab`           | Next open file            |
| `?`                  | Shortcut sheet            |

## Latest updates

The development branch adds the Manuscript Studio: word and section counts, offline spell and grammar checks, LaTeX lint, `latexindent` previews, equation/reference hovers, venue templates, arXiv and accessible-PDF preflight, reproducible manifests, PDF comments and checkpoint track changes. See [docs/MANUSCRIPT-STUDIO.md](docs/MANUSCRIPT-STUDIO.md) and the [feature plan](docs/FEATURE-PLAN.md).

Loom 0.2.1 fixes line endings, checkpoint restores and agent permissions, and tightens Codex defaults.

- CRLF documents edit and save at the correct offsets. Loom stores LF internally and restores the original line endings on disk.
- Checkpoint restore writes a pre-restore checkpoint, verifies every blob by SHA-256 before it changes a file, and aborts if files change during the restore.
- Agent sessions ask before reading or writing outside the paper folder and before using `grep`. Credentials, `.env` files, keys, secret stores and project Git or agent configuration are denied.
- Codex runs with network access disabled by default.
- Unsent agent drafts survive reload, close and project switches.
- Continuous integration runs the Electron end-to-end suite, and a release publishes only after the suite passes and the tag matches the package version.

Loom 0.2.0 added local checkpoints, a command palette, a shared Git diff viewer, an About panel and faster autosave and project refresh.

See [CHANGELOG.md](CHANGELOG.md) and the [0.2.1 release notes](docs/releases/0.2.1.md).

## Install

### AppImage

1. Download `Loom-<version>.AppImage` and `Loom-<version>.AppImage.sha256` from the [latest release](https://github.com/monabji/Loom/releases/latest).
2. Verify the download.

   ```sh
   sha256sum -c Loom-<version>.AppImage.sha256
   ```

3. Make the file executable and run it.

   ```sh
   chmod +x Loom-<version>.AppImage
   ./Loom-<version>.AppImage
   ```

### Requirements

- Linux x86_64.
- Node.js `^22.13.0`, `^24.0.0` or `>=26.0.0`, with npm 11 or newer. Continuous integration uses Node.js 26.7.0 and npm 11.19.0.
- Git for the Git panel and source exports.
- A LaTeX installation with `latexmk` and `pdflatex`, `xelatex` or `lualatex`. SyncTeX, BibTeX or Biber and TexLab enable navigation, bibliography and language features.
- OpenCode 1.19 or newer, or Codex 0.159 or newer, for agent work. Loom negotiates the native protocol at connection time, so current releases work without a matching Loom version. Each program needs its own installation and authentication.

## Build from source

```sh
git clone https://github.com/monabji/Loom.git
cd Loom
npm ci
npm run dev
```

The renderer development server uses `127.0.0.1:5173`. Choose Create project, Open folder or Try a sample paper to start.

To install a user-local TeX toolchain on Linux x86_64:

```sh
npm run setup:latex
```

The script installs TinyTeX and TexLab under your home directory and leaves existing installations alone. Read [scripts/setup-latex.mjs](scripts/setup-latex.mjs) before running it.

## Development

```sh
npm run check       # formatting, type checks, unit tests and production build
npm run test:e2e    # Electron tests, after a build, in a graphical Linux session
npm run package     # unpacked Linux application in release/linux-unpacked
```

Tests that need a real TeX installation or an authenticated provider are opt-in and skipped by default. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, test switches and the pull request flow.

| Path                          | Contents                                                   |
| ----------------------------- | ---------------------------------------------------------- |
| `src/main`, `src/preload`     | Electron lifecycle, native dialogs and the renderer bridge |
| `src/renderer`                | Workspace, editor, PDF, agent, history and project UI      |
| `src/services`                | Project storage, builds, agents, Git and research services |
| `src/contracts`, `src/domain` | Validated IPC contracts and shared domain logic            |
| `examples`                    | Synthetic LaTeX projects and fixtures                      |
| `tests`                       | Unit, integration and Electron tests                       |
| `design/brand`                | Loom logo, icons and font attribution                      |

The process model, storage rules and performance checks are documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PERFORMANCE.md](docs/PERFORMANCE.md). Current test evidence is in [docs/VERIFICATION.md](docs/VERIFICATION.md). Release gates and packaging notes are in [docs/RELEASE.md](docs/RELEASE.md). The manuscript workflow is in [docs/MANUSCRIPT-STUDIO.md](docs/MANUSCRIPT-STUDIO.md); privacy, trust and exit paths are in [docs/DATA-FLOW.md](docs/DATA-FLOW.md), [docs/TRUST.md](docs/TRUST.md) and [docs/EXIT-PATH.md](docs/EXIT-PATH.md). Release integrity is in [docs/RELEASE-INTEGRITY.md](docs/RELEASE-INTEGRITY.md) and [docs/SBOM.md](docs/SBOM.md).

## Contributing

Loom welcomes bug reports, documentation fixes, tests, accessibility work and code. Open contribution pull requests against `staging`; maintainers promote `staging` to `main` for a release. See [CONTRIBUTING.md](CONTRIBUTING.md), the [roadmap](ROADMAP.md) and the [code of conduct](CODE_OF_CONDUCT.md).

Questions and early ideas belong in [GitHub Discussions](https://github.com/monabji/Loom/discussions). Report security problems through [SECURITY.md](SECURITY.md), not a public issue. The GPL core and the support/institutional offer are described in [docs/COMMERCIAL.md](docs/COMMERCIAL.md).

## License

Copyright (C) 2026 Loom contributors. Loom's source code is free software available under the [GNU General Public License v3.0 or later](LICENSE) (GPL-3.0-or-later): you may redistribute and/or modify it under those terms, and distributed copies and modifications must remain under the GPL with their source code. The Loom name and logo are not covered by the GPL; their use in distributed builds is governed by the [trademark policy](TRADEMARK.md). Third-party assets may use other terms. See the [brand assets](design/brand/README.md), the [bundled font license](design/brand/fonts/OFL.txt) and [provider mark attribution](src/renderer/ui/provider-assets/README.md).
