# Loom V1 launch review

18 December 2026 · Linux x86_64 · audit baseline based on `b1722ff`

**Ready for code and design review. Hold publication.** Performance and workflow measurements below were taken against local 0.3.0 baseline builds and do not describe the newly versioned 1.0.0 candidate binaries. The published release remains 0.3.0. No tag, upload, update installation or site deployment was performed.

> Update: bundled TinyTeX/TexLab packaging and a Windows installer preview were added locally after this review. Windows remains unvalidated (see [INSTALL.md](INSTALL.md)); native validation is the next check planned by the maintainer.

## What changed

Local measurement files and screenshots are under `artifacts/launch-review/`. The [workflow inventory](WORKFLOW-AUDIT.md) maps the library, file management, editing, recovery, builds, PDF, references, Studio, history, Git, settings, updates and both optional agents to their renderer, IPC, service and test routes. Its last column lists further checks. The Git history highlighted a recent regression involving real TeX on a fixture machine. New performance fixtures explicitly control automatic builds.

- **Protect the paper.** Refuse redirected roots, reserved paths, oversized ZIP inputs and Studio exports into the project or through symlinks. A format preview for one file could overwrite another with identical text. Apply now checks file identity as well as text, and save failures leave an actionable message.
- **Submission.** A missing requested build used to fall back to disk. Loom now refuses that substitution, counts citations across source files while excluding comments and verbatim examples, requires the matching bibliography output and checks the same captured bytes used for the ZIP. Rebuild after edits. Literal checks cannot establish publisher acceptance.
- **Keyboard and feedback.** Build, sidebar and modal shortcuts have distinct behavior. PDF zoom keys use the dropdown values. A keyboard user can place a comment at page center, reopen it from the marker and resolve it. The new live test verifies persistence after renderer reload, exported annotations and archive contents.
- **Security and recovery.** The renderer remains sandboxed, with context isolation enabled and Node integration off. IPC checks the current window, main frame and expected location. The packaged app ignores the development renderer override. Repeated crashes now stop at a bounded retry count with an explanation. Tool supervision cleans up remaining group members when the leader exits. Failed update checks invalidate old download actions. See the [focused security review](SECURITY-AUDIT.md) and [backup guide](EXIT-PATH.md).
- **Distribution.** The workflow scopes the optional key to signing, checks notices and verifies the image, checksums, update metadata and SBOM before creating a release. It no longer overwrites release assets. The installer replaces the AppImage. Keep a verified copy for rollback. See [release instructions](RELEASE.md) and [notices](THIRD-PARTY.md).

## Workflow comparison

These observations use official materials, without claims about relative speed or feature parity.

| Product                                                                                                                                            | What a new author encounters                                                                | Decision in Loom                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Overleaf](https://docs.overleaf.com/getting-started/recompiling-your-project)                                                                     | The Recompile control, automatic compilation option and error logs explain the build cycle. | Show local TeX requirements up front. Explain the sample's automatic update on pause and how to trigger a build.                                  |
| [TeXstudio](https://texstudio-org.github.io/viewing.html)                                                                                          | The embedded viewer documents SyncTeX and Ctrl-click inverse search.                        | Teach Loom's existing double-click action in the sample. Keep PDF zoom and comment controls keyboard accessible.                                  |
| [LaTeX Workshop build](https://github.com/James-Yu/LaTeX-Workshop/wiki/Compile) and [viewer](https://github.com/James-Yu/LaTeX-Workshop/wiki/View) | The palette, build shortcut, recipes and viewer options give users several entry points.    | Preserve Loom's Ctrl+Shift+B. The palette, keyboard help and toolbar now lead to the same build or main-file chooser. Ctrl+B toggles the sidebar. |

**Separate product decisions.** Consider a large-project TexLab control, richer build recipes with an explicit trust model, continuous PDF navigation or an external viewer. Hosted collaboration would change the data model and privacy commitments. None of these additions, new platform commitments, a domain or a host were chosen.

## Performance

On this machine only, Omarchy 4.5, Linux 7.2.15-1-omarchy, Ryzen 9 9955HX, 30.6 GiB total RAM, Wayland, Electron 45.2.1, Node 26.12.0, TexLab 5.26.0, TeX Live 2026 and latexmk 4.88. The unpacked executables used the same 1440 × 900 Playwright harness, isolated profiles and warmed copies in temporary storage. Before is the original packaged application. After includes the fixes and Vite patch. The final repack added notice files. No cold-start, low-end hardware or cross-platform inference is warranted.

Small has 5 TeX files, 415 lines, a 100-line target and 10 BibTeX records. Large has 1,002 TeX files, 111,012 lines, a 10,000-line target and 5,000 records. The harness disables automatic compilation in private copies. One run per build and size, so treat differences as observations. Values are milliseconds unless stated otherwise.

| Measure                              | Small before | Small after | Large before | Large after |
| ------------------------------------ | -----------: | ----------: | -----------: | ----------: |
| Process launch to service ready      |          340 |         331 |          342 |         340 |
| Open folder flow to editor           |          486 |         477 |        1,271 |       1,212 |
| Text search to visible result        |           50 |          40 |          162 |         141 |
| Click result to matching editor text |           96 |         104 |          427 |         413 |
| Bibliography search through UI       |          316 |         300 |          752 |         747 |
| Keystroke to next frame p50 / p95    |    3.6 / 8.6 |   3.6 / 8.9 |   4.6 / 10.0 |   4.1 / 8.4 |
| Settled process tree PSS, MiB        |          554 |         558 |        1,201 |       1,061 |
| Loom processes, % of one core        |         0.75 |        0.67 |         3.80 |        3.57 |
| TexLab, % of one core                |            0 |           0 |        99.78 |       99.79 |

The typing proxy uses 50 keydowns and animation frames. PSS is a snapshot from Linux smaps_rollup. After save and a 3-second pause, the harness compares CPU ticks of surviving processes over one 12-second interval for small and five for large. The ten-second project refresh stays enabled. These measurements cannot show physical display latency, discarded short-lived processes or long-term memory growth.

**What the timings justify.** The initial large-project trace spent 31–33 ms rescanning versus 7–9 ms validating cached file signatures. Local search now uses the existing signature cache, avoids building the project context twice and honors cancellation across refresh. The bibliography parser reuses parsed fields and replaces repeated include lookups with a path map. Paired medians for parsing and resource resolution fell from 0.069 to 0.047 ms small and 47.81 to 30.03 ms large. Three warm-ups and 13 alternating measured pairs, 100 iterations per small batch, deep-equal outputs. The large search UI still took about 0.75 s. Small navigation was slightly slower. There is no evidence of a broad speedup.

**Remaining cost.** The large open and navigation paths still transfer and initialize large document states. TexLab used nearly one core throughout the large idle window. An experiment sending fewer document notifications did not reliably reduce that load and was reverted. In the packaged overlap test with a real gated TeX build and a synthetic OpenCode stream, 50 keypresses measured 29.8 / 35.5 ms p50 / p95. The fixture was unchanged. The gate intentionally holds the engine open, so elapsed build time there is unsuitable for throughput comparisons.

## PDF measurements

Three paired runs of each packaged executable with alternating order on simple 2-page and 200-page documents, no figures. The Linux test records the elapsed `latexmk` subprocess (including pdfLaTeX) with a temporary Bash wrapper that excludes version probes. Other build time is the recorded wall time less the compiler for each run. It includes discovery, staging, scheduling and result handling. The viewer timer starts when the UI reports PDF ready and ends at the text layer. Canvas creation is asserted separately. Each run navigates between the first and last pages ten times and waits for the correct text and idle state.

| Median time, ms   | 2 pages before | 2 pages after | 200 pages before | 200 pages after |
| ----------------- | -------------: | ------------: | ---------------: | --------------: |
| Build wall        |          517.0 |         406.0 |            489.0 |           449.0 |
| Compiler          |          298.2 |         302.5 |            387.2 |           382.4 |
| Other build time  |          213.8 |         105.1 |             95.4 |            68.1 |
| PDF ready to text |           86.9 |          95.2 |            100.7 |            98.4 |
| Page jump         |           15.6 |          12.2 |             12.2 |            12.2 |

Medians are independent and need not sum. Tool startup and frame scheduling varied. The 200-page navigation median was unchanged, and the small document took slightly longer to show text. No PDF speedup is claimed. This exercise does not cover image-heavy documents or long-term memory behavior.

## Reproduce

Run from the repo root after installing dependencies and building the Linux directory package. Use Node 26 for the standalone TypeScript import. The optional baseline module is executable code, so use only a trusted revision. The workload script requires new directories.

```sh
work=$(mktemp -d)
npm run workload:phase8 -- "$work/small" --small
npm run workload:phase8 -- "$work/large"
git show b1722ff:src/domain/bibliography.ts > "$work/before.ts"
node scripts/bench-bibliography.mjs "$work/small" "$work/before.ts"
node scripts/bench-bibliography.mjs "$work/large" "$work/before.ts"
export LOOM_E2E_EXECUTABLE="$PWD/release/linux-unpacked/loom"
LOOM_PHASE8_SMALL=1 LOOM_PHASE8_PROJECT="$work/small" npm run bench:phase8
cp artifacts/phase-8-workload-metrics.json "$work/small.json"
LOOM_PHASE8_EXTENDED=1 LOOM_PHASE8_PROJECT="$work/large" npm run bench:phase8
cp artifacts/phase-8-workload-metrics.json "$work/large.json"
LOOM_TEST_TEX=1 LOOM_BENCH_PDF=1 npm run test:e2e -- tests/e2e/latex.spec.ts -g 'PDF workload'
LOOM_PHASE8_PROJECT="$work/large" LOOM_AGENT_PACKAGED=1 LOOM_TEST_TEX=1 npm run test:e2e -- tests/e2e/agent.spec.ts -g 'packaged large project'
```

Repeat with the baseline executable and separate output paths. Use the current test harness for both executables.

## Verification

- **Repository.** A clean `npm ci` with npm 11.19.0, `npm run check` (format, TypeScript, 489 passed, 36 skipped, production build) and `npm run test:e2e` (83 passed, 20 skipped by default). Default skips include the opt-in checks below. Their results overlap, so do not add the counts.
- **Live desktop.** Ten live LaTeX cases passed using the extracted AppImage. The final executable also launched directly for three cases covering the sample, parent-folder recovery, keyboard PDF review and Studio exports. The default suite includes 720 × 540, missing tools via isolated PATH, delayed saves, renderer and service interruption, Git with temporary repositories, Zotero fixtures and native dialog stubs. Real arXiv lookup, repeated citation and compilation passed. Codex and OpenCode reconnect/disconnect and agent-to-PDF mapping passed. The large gated workload passed after disabling premature automatic compilation in its private copy.
- **Live services.** Thirteen TeX, Studio tooling and accessibility tests passed. Another four targeted suites passed 12 tests with three inference-related skips, including native provider connections, a gated compile, a TikZ build and post-edit scheduling. No model prompts were sent to paid providers.
- **Packaging.** Directory package and AppImage built with publication disabled. The normal Electron download stalled, so the build used the cached matching Electron 45.2.1 distribution. Inspected the extracted updater configuration and notices, including the dictionary, SDK, lazy-val, ms and pdf-lib. SPDX 2.3 contains 473 packages including the root and development dependencies. SHA-256 sidecars, both update metadata hashes, filename, size and version passed `verify:release`. A separate temporary Ed25519 key verified the signing path and was discarded. The review image is unsigned. Its SHA-256 is `90c3c00a0319d237c0e253b8800eeab608ccccdbe6f81c0984b92d1a6895ba68`.
- **Dependencies.** `npm audit --omit=dev` returned zero findings. Refreshed semver and patched [Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) to 8.3.8. The full audit still reports one high (tar) and eleven moderate findings in the development and packaging graph (glob, minimatch and dependents). The compatible lockfile refresh did not clear them. Track upstream packaging fixes and review the build environment before signing. Forcing tar 8 changes its stream API beneath node-gyp and electron-builder. Keep builds on trusted inputs.
- **[Launch page](../website/README.md).** Built locally, checked internal destinations and all six unique external links (HTTP 200 after redirects). Playwright Chromium and axe-core 4.14.1 found no automated violations in the page and open dialog at 320, 390, 768, 820, 1,024 and 1,440 CSS pixels. Tested skip link, Tab, Enter, Space, Escape, focus return, playback, screenshot changes, orbital stills and horizontal overflow. The download goes to the existing GitHub releases page.

## Before publishing

1. Choose the release version and signing arrangements. Verify a clean install, an upgrade from the previous version and recovery from interrupted replacement on a disposable target. This host already has TeX and development tools. No live updater replacement, release key or hosted CI run was used.
2. Decide whether sustained TexLab CPU on the large workload and the remaining development audit findings block release. Assess the native component notices and residual [security limitations](SECURITY-AUDIT.md), including path races, hard links, detached descendants and edits lost before persistence.
3. Manual assistive-technology testing, physical mobile devices, non-Chromium browsers, paid provider inference, other optional remote integrations and other platforms remain unverified. No private manuscript was opened. Keep the documented Linux x86_64 scope unless separately approved. Website domain and hosting remain open.
