# Verification

This page records the checks run for the manuscript-studio program. Re-run the
commands on the commit you are reviewing; numbers change as tests are added.

## Static checks

```text
$ npm run format:check
Checking formatting...
All matched files use Prettier code style!

$ npm run typecheck
> tsc --noEmit -p tsconfig.json
(no diagnostics)

$ npm audit --omit=dev
found 0 vulnerabilities
```

## Unit and integration tests

```text
$ npm test
 Test Files  50 passed | 12 skipped (62)
      Tests  450 passed | 36 skipped (486)
```

New suites:

- `tests/prose-domain.test.ts` — 27 tests for masking, counts, sections, spelling, grammar and hover targets.
- `tests/latex-quality-domain.test.ts` — 39 tests for magic recipes, LaTeX/BibTeX lint, reference lookup parsing, venue switching and assistant repair planning.
- `tests/manuscript-services.test.ts` — 8 tests for templates, quality, PDF annotations, comments and checkpoint revisions.
- `tests/submission-service.test.ts` — 6 tests for arXiv preflight/archive, `.bbl`, manifest, accessibility and no-build fallback.
- `tests/manuscript-workflow.test.ts` — 7 tests for venue preview, blocked-switch assistant briefs, template compliance, revision apply, Crossref and Better BibTeX lookup, and portable archive.
- `tests/manuscript-regressions.test.ts` — 6 tests for one-line BibTeX, root-relative paths, verbatim masking, typographic punctuation, BibTeX escaping and multi-figure compliance.
- `tests/manuscript-tools-live.test.ts` — 2 opt-in tests for live latexindent/chktex/latexdiff/kpsewhich.
- `tests/manuscript-accessibility-live.test.ts` — 2 opt-in tests for a real LuaLaTeX PDF/UA-2 build, veraPDF and an arXiv bundle.

## Production build and package

```text
$ npm run check
(format, typecheck, unit tests and production build — exit 0)

$ npm run package
• packaging platform=linux arch=x64 electron=45.2.1 appOutDir=release/linux-unpacked
(exit 0)

$ npm run package:appimage
• building target=AppImage arch=x64 file=release/Loom-0.2.1.AppImage
(exit 0)

$ npx asar list release/linux-unpacked/resources/app.asar | grep dictionary-en/index
/node_modules/dictionary-en/index.aff
/node_modules/dictionary-en/index.dic
/node_modules/dictionary-en/index.js
```

The packaged application was launched from `release/linux-unpacked/loom`; a
lint request with `tset` returned a spelling finding for `tset`, proving the CJS
utility process can dynamically load the ESM `dictionary-en` package.

## Live TeX and accessibility validation

A user-local TeX Live 2026 installation was created with `npm run setup:latex`
(TinyTeX-2, LuaHBTeX 1.24.0, latexmk 4.88, Biber 2.22, SyncTeX 1.5). The
following live checks passed:

```text
$ LOOM_TEST_TEX=1 npx vitest run tests/latex-live.test.ts
Test Files  1 passed (1)
     Tests  9 passed (9)

$ LOOM_TEST_TEX=1 npx vitest run tests/manuscript-tools-live.test.ts tests/manuscript-accessibility-live.test.ts
Test Files  2 passed (2)
     Tests  4 passed (4)

$ LOOM_TEST_TEX=1 npx playwright test tests/e2e/latex.spec.ts
  10 passed
   2 skipped
   0 failed
```

The live checks compiled real multi-file projects, exercised SyncTeX and
BibTeX/Biber, formatted with `latexindent 4.0.3`, reported live `chktex 1.7.9`
findings, and confirmed `latexdiff 1.4.0` and `kpsewhich 6.4.2` detection. The
accessible-article template built with LuaLaTeX and `\DocumentMetadata`; the
result passed veraPDF 1.30.4 PDF/UA-2 validation. A real article build also
produced an arXiv ZIP containing `main.tex`, `references.bib` and the generated
`main.bbl` while excluding `main.aux`.

`veraPDF 1.30.4` and a portable Temurin JRE 21 are installed under
`~/.local/share/loom` for this validation. A user who does not install veraPDF
still gets the structural accessibility checks and an explicit "not installed"
message; the app does not download Java or veraPDF on its own.

## Electron end-to-end

```text
$ npm run test:e2e
  80 passed
   1 flaky (passed on retry)
  17 skipped
   0 failed
```

The full Electron suite is green (one retry is configured for the occasional
Electron/Xvfb focus or polling race). The earlier agent-suite failures were
traced to a real PDF.js race: a render effect could call `getPage()` after the
document had been destroyed during a build refresh. The viewer now guards
synchronous `getPage()` failures and ignores stale page requests, and the
text layer renders through `getTextContent()`. `tests/e2e/agent.spec.ts` passed
four consecutive repeat runs after the fix. New end-to-end coverage that passes:

- `manuscript studio exposes local quality, templates and privacy`
- `venue switch offers the assistant when the manuscript is incomplete`
- `native template creation writes a real project through the service bridge`
- `portable archive and build manifest export through the native save dialog`

The desktop isolation test also asserts the exact preload API list, including
`manuscript`, `exportManuscript` and `chooseTemplate`. The studio test passed
five consecutive repeat runs after the project-snapshot reset fix. The full
suite (80 passed, 1 flaky passed on retry) and the studio/template/venue/portable
tests are green after the review fixes.

## Release integrity

```text
$ node scripts/sbom.mjs --output /tmp/loom-sbom-test.json
Wrote 469 packages (including root loom@0.2.1) to /tmp/loom-sbom-test.json

$ node scripts/verify-release.mjs
verify-release: an AppImage path is required
(usage text; exit 2)
```

A local AppImage was built and the complete integrity path was exercised with an
ephemeral Ed25519 test key:

```text
Checksum: PASS sha256:c0db6b8b64a7b7d2ea6c1d15315edcae921fbac4df9db70a9db241cb72e33262
Signature: PASS Ed25519 (sha256:07e171607b3db6ceb3137bf9571423ea510b514bd41d243f737bce40899aa45b)
SBOM: release/loom-sbom.spdx.json
Release verification passed.
```

The test key is not a Loom release identity and is not committed. The production
workflow uses the protected `RELEASE_SIGNING_KEY` secret described in
[RELEASE-INTEGRITY.md](RELEASE-INTEGRITY.md); until that key and an independent
audit exist, no build should be described as officially signed or audited.

`scripts/sbom.mjs` reads only `package-lock.json` and produces deterministic SPDX
2.3 JSON. `scripts/verify-release.mjs` checks SHA-256 and optional Ed25519
signatures offline. The release workflow generates the SBOM, optionally signs the
AppImage, and attaches both assets.

## Manual checks

- Opened the Manuscript Studio from the toolbar and `Ctrl+Shift+M`.
- Ran Overview against the sample paper: words, sections, citations, issue counts.
- Ran Quality on `main.tex`: offline dictionary loaded; undefined reference and typo findings appear with source locations.
- Opened Templates: nine cards, class requirements and compliance checklists visible.
- Opened Privacy: zero telemetry endpoints, every network destination named, portable export present.
- Created an `article` project through the native save dialog and confirmed `main.tex`, `sections/introduction.tex` and `loom.build.json` exist.
- Exported a portable ZIP and a build manifest through the native dialog and parsed both.

## Known limitations

- External `chktex`, `lacheck`, `latexindent`, `veraPDF` and `latexdiff` are optional; the test machine does not have a TeX installation, so their process adapters are covered by synthetic tool tests, not a live TeX run.
- PDF/UA-2 conformance requires a real TeX Live 2025 build and veraPDF; the structural checks and the optional runner are tested, but a formal conformance certificate is not claimed.
- Windows and macOS remain unvalidated.
- Loom is not externally security-audited. The audit scope and evidence checklist are in [SECURITY-AUDIT.md](SECURITY-AUDIT.md).
