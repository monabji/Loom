# Manuscript Studio: practical guide

The Manuscript Studio is Loom's local pre-submission workspace. It measures the paper, checks prose and LaTeX, creates venue projects, prepares an arXiv bundle, manages review comments and compares saved versions. It works on the project folder you already have; it does not create a second copy of the manuscript or require an account.

Open it with **Ctrl/Cmd+Shift+M**, the **Manuscript studio** toolbar button, or the command palette (**Ctrl/Cmd+K**, then “Manuscript studio”). The tabs are Overview, Quality, Templates, Submission, Review, References and Privacy. Use Left/Right or Home/End while the tab row has focus.

## Keyboard shortcuts

| Shortcut                          | Action                                         |
| --------------------------------- | ---------------------------------------------- |
| `Ctrl/Cmd+Shift+M`                | Open the Manuscript Studio                     |
| `Ctrl/Cmd+Shift+F`                | Format the current file and open its preview   |
| `Ctrl/Cmd+K`                      | Command palette, including manuscript commands |
| `Left` / `Right` / `Home` / `End` | Move between studio tabs                       |
| `Esc`                             | Close the studio or a dialog                   |

Open dialogs handle their own keys. The Studio shortcut is inactive in text fields outside the source editor. The format shortcut is bound in the source editor. If focus is elsewhere, run **Format current file** from the command palette.

## Overview

The Overview tab is the paper's dashboard. It loads when the tab opens and reports words, reading time (225 words per minute), section count, citations, bibliography entries and structural findings. Section balance lists each section with its word count; select one to close the studio and jump to that line.

The submission pulse repeats the important facts: whether a successful PDF matches the current source, whether any references are marked retracted, whether required bibliography fields are missing, and that the analysis ran locally. “No findings” here means the built-in structural lint found nothing; it is not a full proofread.

Word and section counts exclude math and citation keys. They are approximate, especially for custom macros, and the section list is capped at 2,000 entries.

## Quality

### Check spelling, grammar and LaTeX

Open the file you want to inspect, then choose **Quality → Check this file** (or **Check** in the studio header). The check combines three layers:

- **Offline spelling** with `nspell` and `dictionary-en`. Acronyms, author and venue names learned from your `.bib` files, and a built-in technical vocabulary are skipped.
- **High-precision grammar and style** rules such as repeated words, `comprised of`, `in order to`, missing sentence spaces, double punctuation and a/an mistakes.
- **LaTeX lint**: duplicate labels, undefined `\ref`s, missing citation keys, unbalanced braces and environments, unclosed math, missing figures and `\input` files, missing `.bib` files, duplicate BibTeX keys, missing required fields, invalid DOIs, retracted entries, deprecated font switches, Unicode that pdfLaTeX may reject, and missing alt text.

If `chktex` or `lacheck` is installed, Loom also runs it on the open file and merges duplicate findings. Tool failures never hide the built-in results. The check reports findings for the open file, while using project files to resolve labels, citations, figures and bibliography keys. The Overview tab counts structural findings across the project. The editor also underlines the open file after a short pause and previews math, references and citations on hover.

Filter by error, warning or info. **Show** jumps to the source location. **Apply** replaces the marked span when a suggestion exists; undo remains available. The list shows the first 300 findings. Re-run the check after bulk edits so line positions stay accurate.

### Preview and apply formatting

Choose **Format** (or `Ctrl/Cmd+Shift+F`) to format the open file. Loom uses `latexindent` when it is installed and otherwise falls back to the built-in formatter. You always get a preview first:

- **Changes** shows a line diff.
- **Result** shows the formatted text.
- **Apply formatting** writes it.
- **Use built-in formatter** bypasses `latexindent`.

The built-in formatter only normalizes indentation, trailing whitespace and blank lines; it does not reflow prose and preserves verbatim-like environments. `latexindent` can be more opinionated, so read the diff. It needs its Perl modules (`YAML::Tiny`, `File::HomeDir`, `Unicode::GCString`); if they are missing, Loom falls back to the built-in formatter instead of failing. Formatting is one file at a time, has an 8 MiB text limit, and `latexindent` times out after 30 seconds. Applying is refused if the file changed after the preview.

## Templates

The gallery has nine starting points: Clean article, IEEE conference, ACM SIGCONF, Elsevier preprint, Springer Nature, Nature-style, Thesis (report), Thesis (memoir) and Accessible article (PDF/UA-2). Each card shows the engine, bibliography tool, file count, class and a venue compliance checklist.

Publisher classes are **not bundled**. When you create a project, Loom asks `kpsewhich` whether the required class is installed and warns if it is missing. Install missing classes from CTAN or the publisher's template pack. The accessible preset also warns when TeX Live is older than 2025.

### Create a new project

1. Open **Templates** and choose **Create project** on a card.
2. Pick a new destination path in the native save dialog.
3. Loom writes the template files, opens the project, makes `main.tex` the root and configures the matching engine and bibliography tool.

The destination must not exist. If creation fails, Loom removes the partial folder. Auto-build is enabled except for the accessible preset, which you should compile manually after adding figures and alt text.

### Switch an existing paper to another venue

1. Open your paper, then **Templates → Switch this paper**.
2. Loom proposes a change to one main source file (normally `main.tex`): it replaces the `\documentclass` line, adds missing template packages before `\begin{document}`, and inserts a commented venue checklist.
3. Review the diff and notes, then **Apply venue switch** or **Cancel**.

The body is preserved. Author blocks, abstracts, keywords, declarations and bibliography style are **not** migrated, and existing section files are not replaced. Treat the switch as a starting point, then compile and fix the front matter. **Check compliance** tests the current main file for the document class, IEEE/ACM abstract and keywords, bibliography declaration, accessible metadata and title/author; it is a quick structural check, not a full venue audit, and page limits are not enforced.

If the main file has no `\documentclass` or no `\begin{document}`, Loom stops before editing and lists the missing pieces. Choose **Complete with assistant** to hand the assistant a prepared brief with the target class, packages, engine and venue checklist; it adds the missing structure, applies the switch and compiles. After a normal preview, **Apply and finish with assistant** applies the reviewed diff and asks the assistant to complete the venue front matter. After **Check compliance**, **Fix missing requirements with assistant** turns failed or warning checks into a repair brief. The assistant uses only data already in the manuscript, marks genuine gaps with `% TODO:` comments, and never sends a request automatically — review the draft before sending.

## Submission

Open **Submission** after a successful compile. The preflight checks the main document, archive layout, figures, `\input` files, declared `.bib` files, citation keys, retraction flags, required reference fields, shell escapes, private files and archive size. It prefers the last successful build snapshot, so the bundle matches the PDF and contains the generated `.bbl`.

If the source changed after that build, Loom warns and still uses the older snapshot; compile again before exporting. With no successful build, the current files are archived and a `.bbl` will usually be missing.

### arXiv ZIP

Save Studio exports outside the project folder and keep the suggested file extension. If a selected build snapshot is unavailable, compile again before exporting.

Choose **Export arXiv ZIP**. The native dialog suggests `arxiv-submission.zip`. The archive contains the root source, included files, figures and the `.bbl` beside the main document. It excludes generated files (`.aux`, `.log`, `.out`, `.toc`, `.fls`, `.fdb_latexmk`, `.synctex.gz`, `.blg`, `.bcf`, `.run.xml` and similar) and private paths (`.git`, `.loom`, `node_modules`, `.ssh`, credentials, secrets, `metadata.sqlite`).

Expand **Included files** and **Excluded files** to audit the result. Keep the main file at the archive root: arXiv usually expects that, and a subfolder produces a warning. Nothing is uploaded; Loom only writes the ZIP where you choose.

The checks follow literal `\input`, `\include`, `\includegraphics` and bibliography paths. Paths built by macros, generated dependencies and publisher-side requirements can be missed. A clean preflight is not publisher acceptance. Size limits are 128 MiB expanded and 64 MiB compressed.

### Accessible PDF

**Accessibility check** inspects the source and last build for LuaLaTeX, TeX Live 2025 or newer, `\DocumentMetadata`, `pdfstandard=ua-2`, `tagging=on`, a document language, alt text on every `\includegraphics`, title metadata and, when installed, `veraPDF` conformance.

It does not edit your source or invent alt text. The accessible template sets up `\DocumentMetadata`, fontspec and an alt-text example. Without `veraPDF`, the structural checks still run but formal PDF/UA-2 conformance is unverified; with it, the result is reported in the panel. Tagging quality still depends on your TeX distribution, packages and how figures, tables and math are written.

### Build manifest

**Export build manifest** writes `loom-build-manifest.json`. It records the Loom version, timestamp, OS and architecture, engine, bibliography tool, root file, source revision, detected tool versions, TeX distribution and project files (up to 2,000) with sizes and SHA-256 hashes. The package list is parsed from the build output and can be partial or empty.

The manifest documents an environment; it is not a bit-for-bit reproducibility guarantee. Fonts, timestamps and external assets can still differ.

### Portable archive

**Export everything** (also in Privacy) writes one ZIP containing `paper/` with the project files, `.loom/manifest.json`, `.loom/review.json`, `.loom/build-settings.json`, `.loom/checkpoints.json`, checkpoint blobs under `history/blobs/`, and `EXIT.md`.

Any LaTeX editor can open `paper/`. The archive includes up to 50 checkpoints and stops adding older ones at the 128 MiB limit; if the current project alone exceeds that limit, export fails. There is no in-app importer yet: unzip it, open `paper/`, and use `.loom/checkpoints.json` and the SHA-256 blobs if you need to reconstruct older versions.

## Review

### PDF comments

In the PDF viewer, choose **Comment**, click a point on the page or use **Add at page center** from the keyboard, write the note, choose Note, Suggestion or Issue, and **Save comment**. Markers appear at the page coordinates. Resolve, reopen or delete them from the viewer or the Review tab. Comments live in Loom's local `metadata.sqlite` under `review:<projectId>`; they never enter the project folder.

**Export annotated PDF** requires a successful build. It writes standard PDF text annotations at the saved points and appends review-notes pages listing every comment. The PDF must be 48 MiB or smaller, and a project can hold 2,000 comments. There are no threaded replies or body edits after saving; resolve or delete and add a new note instead. PDF comments are page-anchored, not line-anchored to source.

### Source notes

The Review tab's **Add a review note** form attaches a comment to the open file and the current cursor line. It records the author name, timestamp and any current selection as a quote (up to 500 characters). Use **Show** in the comment list to jump back to that file and line.

### Track changes from a checkpoint

1. Under **Track changes**, choose a checkpoint and press **Compare**.
2. Loom lists changed files with added/deleted line counts and a unified patch for each text file.
3. Use **Open** to jump to a file, or **Export diff** to save a `revision.diff` report.

Comparisons cover `.tex`, `.bib`, `.cls`, `.sty`, `.md` and `.txt` files, up to 200 files and 100,000 characters of patch per file. Binary files are skipped. Removed files appear in the report but cannot be restored hunk-by-hunk because there is no current text to patch.

Checkpoints are recorded at project open, autosave, build and agent-turn boundaries, and when you run **Create version checkpoint** from the command palette. Create one deliberately before a large review operation.

### Restore selected hunks

Choose a changed file, tick the hunks you want to roll back, and press **Restore selected hunks**. Ticked hunks return to the checkpoint text; unticked hunks keep the current text. Loom applies from the bottom up and refuses to write if the file no longer matches the preview, so refresh after outside edits.

A hunk restore is a targeted file edit, not a full checkpoint restore. Loom writes a “Before review apply” checkpoint before the write, so the previous text remains recoverable. `latexdiff` is detected and reported, but this build exports a text diff rather than a compiled marked-up revision PDF.

## References

### Reference lint

The References tab audits the project's `.bib` files: entries, entries with DOIs, entries missing or carrying an invalid DOI, duplicate keys or DOIs, missing required fields and retracted markers. Quality's LaTeX lint adds orphan citations and unused entries. The table shows the first 300 records with badges for missing fields and retractions.

“Missing DOI” is informational; not every venue requires one. Required fields depend on entry type (`article`, `book`, `inproceedings`, thesis, report and so on).

### DOI and metadata lookup

Choose **Crossref**, **OpenAlex**, **DOI (Crossref)** or **Better BibTeX (local Zotero)**, enter a DOI or title, and press **Look up**. The result names the destination (`api.crossref.org` or `api.openalex.org`) and returns up to eight records with a BibTeX block you can copy. Only the query is sent; project files and prose are never uploaded. Lookups time out after 20 seconds and depend on network access and service rate limits.

Metadata can be incomplete or wrong. Check authors, venue, year and DOI against the paper before citing. The studio does not insert BibTeX into your `.bib` automatically; copy it and paste it into the project bibliography.

### Retraction checks

The LaTeX lint flags a `.bib` entry when it has `retracted = {true}` (or `retraction`, `is-retracted`, `retract`) or “retracted”/“retraction” in `note` or `comment`. The reference summary and preflight count recognized retraction fields and `note` markers. Crossref results use `is-retracted-by` and update-to retraction records; OpenAlex uses `is_retracted`. Retraction findings appear as lint errors, and entries counted by the preflight fail it.

These are metadata and local-field checks, not a live scan of every entry against a retraction registry. A clean panel does not prove that every cited work is valid; verify important references against the publisher or Retraction Watch.

### Better BibTeX and Zotero

When the audit has loaded, **Copy CSL-JSON for Better BibTeX** copies the loaded records as CSL-JSON for import or sync into Zotero/Better BibTeX. The mapping includes id, type, title, literal author names, year and DOI only; journal, volume, pages and other fields are omitted, so verify the imported records.

The **Better BibTeX (local Zotero)** provider uses Better BibTeX's JSON-RPC endpoint at `127.0.0.1:23119`, so citation keys and metadata come from your local library. The separate **Reference search** dialog reads your local Zotero library through `localhost:23119`. In Zotero, enable **Settings → Advanced → Allow other applications on this computer to communicate with Zotero**. Better BibTeX users get the stored citation keys and BibTeX. Loom never edits the Zotero library. Keep the project `.bib` in sync by exporting or copying entries into it.

## Privacy

Loom has no analytics, crash upload, account, ad SDK or compile quota. The Privacy tab is the data-flow statement:

- **Stays local:** project files, checkpoints, review comments, build logs, tool versions, crash log, recovery journal and search index.
- **Leaves only when you ask:** GitHub Releases for an update check, arXiv for a search, Crossref/OpenAlex for a metadata lookup, your agent provider for prompts and selected files under that provider's settings, and Zotero/Better BibTeX on loopback for local library search.
- **Portable exit:** the portable archive contains the paper, settings, comments, manifest and checkpoints in ordinary files.

The studio's checks and exports never upload the manuscript. Review comments live outside the project folder, so back up `metadata.sqlite` separately if you need them outside a portable archive.

## Limitations

- Studio analysis is on demand, not continuous. Prose checks cover one file at a time; project-wide structural lint is fast but syntactic.
- Spell check is English-only with no personal dictionary, and the grammar rules are deliberately conservative. They miss context-dependent errors and can flag technical terms.
- `chktex`, `lacheck`, `latexindent`, `veraPDF` and `latexdiff` are optional. Results and messages vary by installed version; absent tools degrade gracefully.
- Template creation needs an empty destination. Publisher classes are not bundled, and the venue switch only edits `main.tex`; front matter, bibliography style and page limits need manual work.
- arXiv preflight checks literal paths only. Macros, generated files, font dependencies and publisher rules can still break a submission. Compile before exporting, and treat a pass as advice, not acceptance.
- Accessibility checks are structural. Without `veraPDF`, PDF/UA-2 conformance is unconfirmed, and no tool can write meaningful alt text for you.
- PDF comments are page-anchored and source notes follow the cursor line; neither re-anchors itself when the text moves, and there are no replies. Annotated PDF export needs a build and appends notes pages.
- Checkpoint comparison ignores binaries and caps files and patch size. Hunk restore is not equivalent to restoring a whole checkpoint, and no marked-up `latexdiff` PDF is produced.
- Retraction detection relies on `.bib` fields and lookup metadata, not a complete live registry check.
