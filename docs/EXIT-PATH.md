# Exit path: export, restore and remove Loom

Loom's exit story is deliberately boring: the paper is already a folder, and the portable archive
adds review comments, checkpoints, build settings and a reproducibility manifest. You do not need
Loom, an account or a database to keep writing.

The archive format is versioned; future versions may add files, but `paper/` is intended to
remain an ordinary LaTeX project.

## Export a portable archive

1. Open the paper.
2. Choose **Manuscript studio → Privacy → Export portable archive**. The same button is under
   **Manuscript studio → Submission**. The command palette also has **Export portable archive**.
3. Choose a destination outside the project folder.
4. Loom writes `<paper-name>-loom-portable-<YYYY-MM-DD>.zip`.

A main document and build settings must exist, because the archive includes the build manifest.
If Loom reports that no manifest can be recorded, choose the root `.tex` file and save build
settings first.

For a source-only copy without history or comments, use **Git review → Export source ZIP**. That
archive excludes `.git`, `.loom`, generated compiler output and sensitive paths, and has a 2,000
file / 128 MiB expanded / 64 MiB compressed limit.

## What the portable archive contains

```text
paper/                         complete LaTeX project: .tex, .bib, figures, classes, assets
.loom/manifest.json            Loom version, OS, engine, tools, source revision, file SHA-256s
.loom/review.json              review comments
.loom/build-settings.json      build settings, when configured
.loom/checkpoints.json         metadata for up to 50 exported checkpoints
                               per-file path, SHA-256, size; checkpoint digest
history/blobs/<sha256>         exact bytes for every exported blob
EXIT.md                        short human-readable export note
```

`paper/` is the manuscript. Everything else is optional metadata. The archive excludes root
`.git/` and `.loom/`, nested `.git/` directories, and sensitive paths such as `.env`, keys, `.ssh`,
`.opencode` and `.codex`; those bytes are not copied. Generated compiler output that happens to
live in the project is not specially cleaned.

The expanded archive is capped at 128 MiB. Loom adds the newest checkpoints first and stops adding
history when the cap is reached; the current paper files are added before history. If the paper
alone exceeds the cap, use the source ZIP or copy the folder.

Loom does not import the checkpoint metadata automatically. The general **Import ZIP** action can
open `paper/` as a project, but it does not restore `.loom/checkpoints.json` history. Restore
manually with the blob procedure below or copy the archive back into a folder.

## Restore a checkpoint in Loom

Loom's own checkpoints live in application data, not in the project folder.

1. Open the project.
2. Open **Version history** from the command palette or the sidebar history control.
3. Select a checkpoint, review the changed files and diff, then choose **Confirm restore**.
4. Loom writes a pre-restore checkpoint first, verifies every blob by SHA-256, and aborts if a
   target file changes during the restore.

Files created after the checkpoint stay in the project. The restore is reversible through the
pre-restore checkpoint until retention removes it.

## Restore by SHA-256 blob path

This is the manual path when you have only the portable ZIP, or when Loom's application data is
gone. Each entry in `.loom/checkpoints.json` names a `path` and a `hash`. The file's bytes are at
`history/blobs/<hash>`.

Start from the archive's `paper/` copy so files that predate the checkpoint are present, then
overlay the checkpoint's files:

```sh
mkdir -p restored
cp -a paper/. restored/
python3 - "$PWD" "<checkpoint-id>" <<'PY'
import hashlib, json, shutil, sys
from pathlib import Path

archive, checkpoint_id = Path(sys.argv[1]), sys.argv[2]
data = json.loads((archive / ".loom/checkpoints.json").read_text())
checkpoint = next(c for c in data["checkpoints"] if c["id"] == checkpoint_id)
dest = (archive / "restored").resolve()
for item in checkpoint["files"]:
    blob = archive / "history" / "blobs" / item["hash"]
    raw = blob.read_bytes()
    if hashlib.sha256(raw).hexdigest() != item["hash"]:
        raise SystemExit(f"hash mismatch: {blob}")
    target = (dest / item["path"]).resolve()
    if dest not in target.parents and target != dest:
        raise SystemExit(f"unsafe path: {item['path']}")
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(blob, target)
print(f"restored {len(checkpoint['files'])} files from {checkpoint_id}")
PY
```

`checkpoints.json` lists the checkpoint `digest` for identification; the per-file `hash` is the
blob name. If you only want to inspect one file, copy that one blob to a temporary name; do not
overwrite the paper until you have compared it. The overlay keeps files created after the
checkpoint; copy only the checkpoint's files into an empty directory for an exact state.

The script is a starting point, not a Loom-supported importer. It does not restore deleted files
that were absent from the checkpoint, and it does not recreate `.git` history.

## Open the paper in any LaTeX editor

`paper/` is the project. Open that folder in TeXstudio, VS Code with LaTeX Workshop, Texmaker,
Texifier, VimTeX or any other editor, select the main `.tex` file and build.

```sh
cd paper
latexmk -pdf main.tex          # pdfLaTeX
latexmk -lualatex main.tex     # LuaLaTeX, required for tagged PDF/UA-2
```

Use the engine recorded in `.loom/manifest.json` or `.loom/build-settings.json` if the paper uses
XeLaTeX, LuaLaTeX, Biber or special options. `loom.build.json`, if present in `paper/`, is a plain
JSON build configuration; other editors can ignore it. The `.loom/` metadata folder can be kept
for provenance or deleted without touching the manuscript.

No Loom-specific project format, database or service is required to compile.

## Back up or recover Loom’s local data

1. Back up the paper folder separately. Loom can open that folder even if its local database is lost.
2. In **About → Open diagnostics folder**, locate the application-data folder. Quit Loom completely before copying or restoring it.
3. Copy the whole application-data folder to a private backup. Keep the SQLite files, any sidecar files and `history/blobs/` together. Do not mix pieces from different snapshots.
4. If Loom reports unreadable metadata or checkpoints, save a copy of the affected folder first. Restore a known-good copy of the entire application-data folder with Loom closed. Without a working backup, keep the damaged folder for recovery and reopen a copy of the paper in a fresh Loom profile. The paper can be recovered separately even when comments or checkpoint history cannot.

## Remove Loom completely

1. Export a portable archive or copy the project folder.
2. Quit Loom and confirm no process remains.
3. Delete the AppImage.
4. Delete the application-data directory. Open **About → Open diagnostics folder** to see the
   exact path. On Linux it is normally `$XDG_CONFIG_HOME/loom`, usually `~/.config/loom`.
5. Delete the updater cache if it exists: `~/.cache/loom-updater`, or the directory named
   `loom-updater` under your cache directory.
6. Remove any desktop entry or icon you added through an AppImage integration tool.
7. If you connected OpenCode or Codex, remove their credentials separately if you no longer want
   them. Loom does not own or store those credentials.

The application-data directory contains `metadata.sqlite`, `history/`, `agent-recovery/`,
IndexedDB, the crash log, update preferences and `.updaterId`. Deleting it removes Loom's recovery
history and conversations. It does not delete project folders.

`loom.build.json` inside a project is a normal project file. Keep it if another editor or a
co-author can use the settings; delete it if you want a clean LaTeX-only tree. Do not delete the
paper folder itself.

## Verify removal

```sh
pgrep -af 'Loom|loom'                 # should print nothing
test ! -e ~/.config/loom && echo 'application data removed'
find ~/.cache -maxdepth 2 -iname '*loom*' 2>/dev/null
```

Inspect any `find` results before deleting them; a source checkout or an unrelated project may
also contain “loom” in its name.

## Related documents

- [ARCHITECTURE.md](ARCHITECTURE.md): storage layout and process model.
- [TRUST.md](TRUST.md): what is stored, encrypted and sent.
- [DATA-FLOW.md](DATA-FLOW.md): network destinations and disable steps.
- [RELEASE.md](RELEASE.md): release assets and checksums.
