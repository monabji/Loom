# Performance notes

These are measured or structural changes, not benchmark marketing. Absolute
numbers depend on project size, filesystem and hardware.

See [the launch review](LAUNCH-REVIEW.md) for the latest desktop measurements and remaining costs.

## Earlier measurements

| Artifact                    |            Before |                       After |
| --------------------------- | ----------------: | --------------------------: |
| Initial renderer JavaScript |       2,567.67 kB |                 1,761.44 kB |
| PDF.js viewer chunk         | in initial bundle | 804.68 kB, loaded on demand |
| Initial CSS                 |         123.15 kB |                   133.16 kB |
| Unit/integration suite      |         245 tests |                   253 tests |

The initial JavaScript reduction is about 31% by code-splitting PDF.js,
References, Git and the build dialog. The CSS grew with the history, update and
recovery surfaces. The PDF worker is a separate 1.27 MB asset and was always
worker-loaded.

## Structural work removed

- **Autosave:** previously rescanned and re-hashed the entire project and ran a
  save pass over every document. Now it reads/merges/writes only the edited
  document and updates one search-index row.
- **Tab open:** no longer scans the project. It sets the loaded document and
  returns a snapshot.
- **Idle project refresh:** 1 s full scan → 10 s fallback plus a recursive
  filesystem watcher that pushes changes immediately; 60 s while hidden.
- **No-op refresh:** returns `null` when a cheap workspace digest matches the
  renderer's snapshot, so no file list crosses IPC.
- **Search index:** any edit previously deleted and rewrote every indexed file;
  now only changed rows are upserted.
- **Project scan:** filesystem work runs in a bounded 32-way pool, and parent
  directory symlink checks are no longer repeated for every file.
- **Agent status:** 750 ms polling while connected → running-only fast polling,
  with a ~10.5 s idle liveness check. Agent binding no longer hashes/copies the
  whole project before an identity check.
- **Agent change observation:** no longer performs a full refresh plus a second
  full `buildContext` copy on every tick.
- **Build status:** five full-project context passes per tick → one.
- **Build snapshot revisions:** binary assets use the same bigint stat
  revision as project scanning, removing a false "input changed" failure.
- **Project structure:** O(matches × file length) prefix slicing → one newline
  scan plus binary search per match.
- **PDF validation:** reads five header bytes instead of the whole PDF.
- **Search hits:** sorting moved out of the per-file loop; line numbers use a
  newline index rather than slicing the prefix per match.
- **History checkpoints:** blobs are content-addressed, so a checkpoint stores
  only bytes that differ from every retained checkpoint. Autosave checkpoints
  are throttled to one per minute and skipped when the path and hash digest is
  unchanged. Text hashes come from the in-memory document revision cache.
- **History retention:** pruning runs after insert, removes old checkpoint rows
  and then deletes unreferenced blobs. The store never scans the project folder
  to enforce its budget.

## Deliberate limits

The pilot limits remain 2,000 files, 32 MiB indexed text, 100 retained agent
turns and 8 MiB per text file. Raising them without an FTS/inverted index and
binary IPC would move the bottleneck, not remove it.

## What was not changed

- Electron, SolidJS, CodeMirror 6, Yjs, PDF.js and SQLite remain the stack.
- Yjs updates still cross the renderer contract as number arrays. Moving to
  base64/bytes is the next large IPC win but requires a contract and recovery
  migration.
- Search is still a custom fuzzy scan. FTS5 or a token index is the next large
  search win at larger project sizes.
