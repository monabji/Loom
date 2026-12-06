# Loom 1.0 — the deadline-safe LaTeX workspace

**Status:** implementation plan for the 2026 feature program
**Goal:** every feature in the product brief is implemented, tested and documented; Loom must be
unmistakably the best LaTeX editor for individual researchers and privacy-sensitive teams.

This document is the contract between the implementation tracks. It defines the product surface,
the shared modules and the quality gates. Read it before changing a module.

## Product promise

> **The deadline-safe, privacy-safe LaTeX workspace where AI shows its work — no account, no
> compile timer, no seat tax.**

- Local `latexmk`, no quota, no queue, no compile timeout.
- Ordinary folders; no account; no telemetry; no hidden upload.
- Reviewable AI: file-access plan → diff → compile result → checkpoint → undo.
- Verifiable history: Git review + SHA-256 checkpoints + review comments.
- Submission-ready output: venue templates, arXiv bundle, reference lint, accessible PDF,
  revision diff, reproducible manifest.

## Feature inventory (must all ship)

### Editor parity

1. Word count: document, section, selection, reading time, characters, figures, tables.
2. Offline spell check (nspell + dictionary-en) and high-precision grammar/style checks.
3. Hover previews: equations (KaTeX), `\ref`/`\eqref` labels, `\cite` bibliography records.
4. `latexindent` formatting with a safe built-in fallback; preview before applying.
5. `chktex`/`lacheck` integration plus built-in LaTeX lint: duplicate labels, undefined refs,
   missing citations, unbalanced environments/braces, missing figures, label placement.
6. Build recipes and magic comments: `% !TEX root`, `% !TEX program`, `% !TEX options`,
   `% !BIB program`, draft mode, clean build, reproducible manifest.
7. Template gallery: IEEE, ACM, Elsevier, Springer Nature, Nature-style, thesis (report/memoir),
   accessible article, minimal article. Compliance checklist per venue.
8. Venue switching with a preview diff; revision diff with `latexdiff` when installed.
9. PDF comments anchored to page coordinates and optional SyncTeX source; resolve, reply,
   export an annotated review packet.
10. Prose-level track changes over checkpoints/Git diffs with per-hunk keep/revert and a
    checkpoint safety net.

### Research

11. Reference lint: missing required fields, duplicate keys/DOIs, DOI validation, orphan
    citations, unused entries, retraction checks.
12. Crossref / OpenAlex / DOI lookup with explicit network disclosure.
13. Better BibTeX-compatible export and stable citation keys (export `.bib`; import is via the
    existing Zotero local library / project `.bib`).

### Submission

14. One-click arXiv ZIP: root source, `\input`/`\included` files, figures, `.bbl`, cleaned aux,
    no `.git`/`.loom`/secrets, preflight report.
15. Accessible PDF preset: TeX Live 2025+, LuaLaTeX, `\DocumentMetadata`, tagged PDF/UA-2,
    alt-text prompts and `veraPDF` check when installed.
16. Reproducible build manifest: Loom version, OS, TeX distribution, engine and package/tool
    versions, source revision, build settings.
17. One-click portable archive: project files, checkpoints, review comments, build settings and
    manifest in a single ZIP; documented exit path.

### Trust

18. No telemetry by default; a Privacy panel documents every network egress point.
19. SBOM generation script (SPDX JSON), release signing/verification guide, security audit
    template and threat model.
20. GPL core, paid support/institutional edition; no paywall on compile, offline or AI.

## Architecture

```
renderer
  ManuscriptStudio (tabbed dialog)      editor hover / diagnostics / review
  domain/prose.ts                       word counts, spell, grammar (pure)
  domain/latexLint.ts                   LaTeX lint + magic comments (pure)
  domain/references.ts                  BibTeX quality (pure)
  domain/templates.ts                   template catalogue (pure data)
  domain/mathPreview.ts                 expression/reference extraction (pure)

service (utility process)
  services/manuscript/service.ts        facade, validates every command
  services/manuscript/quality.ts        latexindent/chktex/lacheck, built-in lint
  services/manuscript/templates.ts      create project from template, compliance
  services/manuscript/submission.ts     arXiv bundle, accessible checks, manifest
  services/manuscript/review.ts         comments storage, annotated PDF (pdf-lib)
  services/manuscript/revision.ts       latexdiff + checkpoint comparison
  services/manuscript/portable.ts       portable archive
  services/latex/builds.ts              magic-comment recipe resolution, manifest
  services/research/providers.ts        Crossref/OpenAlex/DOI + retraction
```

- New IPC channel `loom:manuscript:command`; schema-checked at preload, main and service.
- Review comments live in `metadata.sqlite` under `review:<projectId>`; they never enter the
  project folder, and the portable archive includes them.
- Template creation and file exports are native dialogs in main; the renderer never sees a
  filesystem path.
- No new background work runs while idle. Analysis is on demand. Spell/grammar runs on the
  current document with a debounce.

## Quality gates

- `npm run format:check`
- `npm run typecheck`
- `npm test` (every new module has tests; existing suite stays green)
- `npm run build`
- `npm run test:e2e` where a display is available
- Manual checks recorded in `docs/VERIFICATION.md` with command output.

## Non-negotiables

- No telemetry, no analytics SDK, no account.
- No compile timer, quota or seat check, ever.
- Every network feature names its destination before the request.
- Every file-changing action is atomic, path-validated and undoable.
- New UI follows the existing Loom design tokens, keyboard paths and ARIA patterns.

## Implementation status

| Feature                                            | Code                                                                                                          | Tests                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Word count, reading time, section balance          | `src/domain/prose.ts`, `src/renderer/editor/SourceEditor.tsx`, `src/renderer/manuscript/ManuscriptStudio.tsx` | `tests/prose-domain.test.ts`, `tests/manuscript-services.test.ts`         |
| Offline spelling and grammar                       | `src/domain/prose.ts`, `src/services/manuscript/quality.ts`                                                   | `tests/prose-domain.test.ts`, `tests/manuscript-services.test.ts`         |
| Hover equations, labels and citations              | `src/renderer/latex/quality.ts`, `src/domain/prose.ts`                                                        | `tests/prose-domain.test.ts`, `tests/manuscript-services.test.ts`         |
| latexindent, chktex, lacheck, built-in format/lint | `src/services/manuscript/quality.ts`, `src/domain/latexLint.ts`                                               | `tests/manuscript-services.test.ts`, `tests/latex-quality-domain.test.ts` |
| Magic comments and draft builds                    | `src/domain/recipes.ts`, `src/services/latex/builds.ts`                                                       | `tests/latex-quality-domain.test.ts`, `tests/builds.test.ts`              |
| Template gallery and venue switch                  | `src/domain/templates.ts`, `src/domain/venue.ts`, `src/services/manuscript/templates.ts`                      | `tests/latex-quality-domain.test.ts`, `tests/manuscript-services.test.ts` |
| arXiv bundle, accessibility, manifest              | `src/services/manuscript/submission.ts`                                                                       | `tests/submission-service.test.ts`                                        |
| PDF comments and track changes                     | `src/services/manuscript/review.ts`, `src/services/manuscript/revision.ts`, `src/renderer/manuscript/diff.ts` | `tests/manuscript-services.test.ts`, `tests/manuscript-workflow.test.ts`  |
| Reference lint and lookup                          | `src/domain/latexLint.ts`, `src/domain/referencesQuality.ts`, `src/services/manuscript/service.ts`            | `tests/latex-quality-domain.test.ts`, `tests/manuscript-workflow.test.ts` |
| Portable archive and exit path                     | `src/services/manuscript/portable.ts`, `docs/EXIT-PATH.md`                                                    | `tests/manuscript-workflow.test.ts`                                       |
| Privacy, SBOM and signed releases                  | `docs/DATA-FLOW.md`, `scripts/sbom.mjs`, `scripts/verify-release.mjs`, `.github/workflows/release.yml`        | script smoke runs, CI                                                     |
| GPL core and support model                         | `docs/COMMERCIAL.md`                                                                                          | documentation review                                                      |

See [MANUSCRIPT-STUDIO.md](MANUSCRIPT-STUDIO.md) for the user workflow and
[VERIFICATION.md](VERIFICATION.md) for the latest command output.
