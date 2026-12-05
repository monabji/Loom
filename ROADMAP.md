# Roadmap

Loom is early software. This page lists work that would improve it, not a schedule. Priorities change with user reports and available maintainer time.

## Editing and LaTeX

- Faster completion for citations, labels and references across large projects.
- Better multi-root project handling when a paper includes files outside its folder.
- Clearer SyncTeX behavior when the PDF and source are edited at the same time.
- More build diagnostics mapped to source locations.
- Optional project templates for journals and conferences.

## Agents

- Add harnesses beyond OpenCode and Codex without weakening the permission model.
- Show which files an agent can read or write before a turn starts.
- Improve recovery when an agent exits during a file change.
- Add tests for provider upgrades and protocol changes.

## Collaboration

- A guided conflict view for files changed by Git and by an agent.
- Review comments that survive a checkpoint restore.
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

## Performance and reliability

- Keep large projects responsive above 2,000 files.
- Reduce memory held by the PDF viewer and long agent conversations.
- Add crash recovery tests that kill the service process during a save.
- Measure startup, save and build latency in CI on a fixed fixture.

## Documentation and community

- Add short guides for common research workflows.
- Record a contribution walkthrough for first-time pull requests.
- Keep issue labels and good first issues current.
- Translate the interface and documentation when there are maintainers who can review translations.

## Take an item

Open or comment on an issue before starting. For a large item, write a short plan in the issue so maintainers can confirm the scope. Do not assume an item is available because it appears here; the issue tracker is the source of truth.
