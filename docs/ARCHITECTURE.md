# Architecture

Loom is a local-first Electron application with four isolation layers:

```
┌────────────────────────────────────────────────────────────┐
│ Renderer (SolidJS)                                         │
│  CodeMirror 6 · Yjs + IndexedDB · PDF.js · chat            │
└───────────────▲───────────────────────────┬────────────────┘
                │ typed IPC (preload)       │
┌───────────────┴───────────────────────────▼────────────────┐
│ Main process                                               │
│  window lifecycle · native dialogs · path validation       │
│  ServiceController · UpdateController · crash log · exports│
└───────────────▲───────────────────────────┬────────────────┘
                │ utility-process messages  │
┌───────────────┴───────────────────────────▼────────────────┐
│ Local service (utility process)                            │
│  ProjectService · BuildService · AgentService              │
│  ResearchService · GitService · HistoryStore · SQLite      │
└───────────────▲───────────────────────────┬────────────────┘
                │ child processes            │
        latexmk / texlab / synctex      OpenCode / Codex
```

## Data flow

- Project files remain ordinary files on disk. Loom never owns a hidden copy of
  the manuscript.
- The renderer holds one Yjs document per opened tab. IndexedDB is a local
  recovery journal; the service also stores the Yjs state for agent recovery.
- The service serializes project mutations. A recursive filesystem watcher
  coalesces external changes and pushes a `project-changed` notification. The
  renderer falls back to a slow poll if recursive watching is unavailable.
- Every save writes one file through a same-directory temp file, fsync, and
  atomic rename. Renames retry transient Windows `EPERM`/`EBUSY` failures.
- Autosave writes only the edited document. It does not scan or hash the rest
  of the project.
- A refresh returns `null` when its cheap workspace digest matches the
  renderer's last snapshot, so unchanged projects send no payload.
- The SQLite search index is incremental: one edited document updates one row,
  not the whole table.
- History checkpoints run through a serialized queue. File contents are hashed
  into content-addressed blobs, so an unchanged file is stored once across every
  checkpoint.
- Autosave checkpoints wait at least 60 seconds after the previous checkpoint.
  A digest of the path and blob list skips a checkpoint when nothing changed.
- Updates live in the main process. The renderer sends a validated command and
  receives a validated state. The updater never runs in a renderer or in the
  project service.

## Trust boundaries

- The renderer is sandboxed with context isolation. It has no Node access.
- The preload exposes a narrow, validated `window.loom` surface.
- Main validates every renderer command and every native dialog result.
- The service validates every command again and returns schema-checked values.
- Project paths are project-relative, reject `..`, backslashes, NUL and symlink
  traversal, and imports reject `.git` metadata.
- Only one Loom instance may own the metadata database at a time.
- Manuscript-tool commands are schema-checked in the preload, main process and
  service. The renderer cannot choose a template destination; the native save
  dialog owns that path. Review comments are bounded and stored under
  `review:<projectId>` in the metadata database.
- Builds have no wall-clock timer. The user can cancel, and the service process
  supervisor owns the child process tree; short helper tools use bounded
  timeouts so a broken tool cannot hang the workspace.

## Version history

A checkpoint records the path, SHA-256 hash, size and binary flag for every
live project file. Text comes from the in-memory Yjs document. Binary files are
read from disk only when a blob is missing. Restore reads each blob, writes it
through the same atomic replace path as an ordinary save, and refreshes the open
document. Files created after the checkpoint stay in place. Before writing a
restore, the service creates a checkpoint of the current state.

Retention removes the oldest checkpoints after 100 per project or 512 MB,
then deletes blobs that no remaining checkpoint references. The database uses
WAL mode and a schema version. A future version refuses to open rather than
guessing at a migration.

## Updates

`UpdateController` wraps `electron-updater` with a small adapter interface so
the state machine can be tested without the network. Preferences are stored in
`update-preferences.json`: daily check on or off, last check time and a skipped
version. The controller emits states for idle, checking, available, downloading,
downloaded, error and unsupported.

Updates are enabled only when all of these are true:

- `app.isPackaged`
- Linux
- `process.env.APPIMAGE` points at the running AppImage

Development builds and unpacked directories report `unsupported` with a reason.
The updater verifies the SHA-512 value from `latest-linux.yml` before install.
The renderer exposes separate commands for check, download, install, skip and
preference changes, and shows progress without blocking editing.

## Performance invariants

1. Idle must not read project files or write the metadata database.
2. A document save must touch only that document.
3. A no-op refresh must return `null` and send no project payload.
4. The search index update cost is proportional to the changed file.
5. Heavy UI (PDF.js, References, Git, Build dialog) is code-split and mounted
   on demand.
6. Large lists are keyed by primitive IDs, and folder trees rebuild only when
   names or membership change.

## Persistence

- `metadata.sqlite` (WAL, full sync): project records, full-text search index,
  project library, preferences, build and agent recovery state, and review
  comments under `review:<projectId>`. It contains manuscript text, so treat the
  file as private as the project folder.
- `history/history.sqlite` plus `history/blobs/`: content-addressed project
  checkpoints. A checkpoint stores file paths and SHA-256 hashes. A blob is
  written once and reused by every checkpoint that contains the same bytes.
  The newest 100 checkpoints per project are retained within a 512 MB cap.
- `agent-recovery/`: immutable before/after checkpoint copies for reviewable
  agent turns.
- IndexedDB (`loom:<project>:<file>`): renderer crash recovery. Recovery is
  cleared explicitly when the user makes a conflict resolution authoritative.
- `loom-crash.log` in the user-data directory: bounded, local, never uploaded.
- `update-preferences.json`: daily-check setting, last check time and skipped
  version. No telemetry is stored. On packaged AppImage builds,
  `electron-updater` may persist an anonymous updater identifier and send it only
  to GitHub during an update check; see [DATA-FLOW.md](DATA-FLOW.md).
- `review:<projectId>`: review comments anchored to PDF pages or source
  locations. Comments are included in the portable archive and never uploaded.
  The build manifest is stored with the build record and records tools, TeX
  distribution, package versions and source hashes.

## Deliberate choices

- **Electron over Tauri/native:** one Chromium engine, mature filesystem and
  child-process tooling, and the best desktop text/PDF ecosystem. Tauri is a
  credible Windows-first alternative, but it would require porting the service
  layer to Rust or shipping Node again.
- **SolidJS over React/Svelte:** fine-grained reactivity with a very small
  runtime for an editor with many live panels.
- **Yjs:** pays for itself through crash recovery, undo, and conflict-free
  merges with external tools. Snapshotting is optimized to avoid sending full
  state on every refresh.
- **External agent harnesses:** users keep their own authentication, model
  routing, and permissions; Loom does not proxy or store credentials.
