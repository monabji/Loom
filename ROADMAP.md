# Roadmap

Loom is early software. This page lists work that would improve it, not a schedule. Priorities change with user reports and available maintainer time.

## Recently completed

- Manuscript studio: word and section counts, reading time, offline spelling, grammar/style checks, LaTeX lint, formatting preview and per-hunk track changes.
- Hover equation, reference and citation previews.
- Build recipes from TeX magic comments, draft builds and a reproducible manifest.
- Venue template gallery, compliance checks and venue switching.
- arXiv submission bundle with `.bbl`, figures and preflight checks.
- Accessible PDF preset, alt-text audit and veraPDF integration.
- Reference lint, DOI/Crossref/OpenAlex lookup, retraction checks and CSL-JSON export.
- PDF comments, annotated review PDF export and checkpoint track changes.
- Portable archive, privacy panel, SBOM script and signed-release verification.

## Editing and LaTeX

- Faster completion for citations, labels and references across large projects.
- Better multi-root project handling when a paper includes files outside its folder.
- Clearer SyncTeX behavior when the PDF and source are edited at the same time.
- More build diagnostics mapped to source locations.
- Venue-specific front-matter rewriting for author blocks, abstracts and keywords.
- RevTeX, NeurIPS, ACL and university-specific thesis classes after maintainers can test them.
- Optional Typst export without making it the project format.

## Agents

- Add harnesses beyond OpenCode and Codex without weakening the permission model.
- Show the exact file-access plan before a turn starts.
- Compile-verify every agent edit and show the build result beside the diff.
- Improve recovery when an agent exits during a file change.
- Add tests for provider upgrades and protocol changes.
- Optional local-model routing with the same review loop.

## Collaboration

- A guided conflict view for files changed by Git and by an agent.
- Review comments that survive a checkpoint restore and a Git merge.
- Optional self-hosted CRDT relay for real-time coauthoring; no vendor-hosted default.
- Source archive import that validates a project before replacing files.
- Optional signed commits for users who already have a signing key.

## Platforms

- Validate Windows and macOS builds on clean hardware.
- Add platform-specific packaging and update channels.
- Document TeX installation paths for each platform.
- Test display scaling and input methods on Wayland and X11.

## Accessibility

- Complete a screen-reader pass for the editor, file tree, command palette and dialogs.
- Add high-contrast themes that meet WCAG AA.
- Verify every action has a keyboard path.
- Test at 200% zoom and at 720 by 540 pixels.
- Add a veraPDF CI job once a pinned TeX Live fixture is available.

## Performance and reliability

- Keep large projects responsive above 2,000 files.
- Reduce memory held by the PDF viewer and long agent conversations.
- Add crash recovery tests that kill the service process during a save.
- Measure startup, save and build latency in CI on a fixed fixture.
- Publish a 300-page / 2,000-file benchmark.

## Trust and release

- Commission an independent security audit and publish the report.
- Sign every release with an offline Ed25519 key and publish the fingerprint.
- Attach an SBOM to every release and verify it in CI.
- Move from an AppImage-only update path to signed packages for each supported platform.
- Document an institutional deployment and data-processing agreement.

## Documentation and community

- Add short guides for common research workflows.
- Record a contribution walkthrough for first-time pull requests.
- Keep issue labels and good first issues current.
- Translate the interface and documentation when there are maintainers who can review translations.

## Take an item

Open or comment on an issue before starting. For a large item, write a short plan in the issue so maintainers can confirm the scope. Do not assume an item is available because it appears here; the issue tracker is the source of truth.
