# Multi-file paper with references tutorial

This synthetic sample combines two Loom workflows in one editable paper:

- `main.tex` is the root document and includes section files with `\input`.
- `sections/introduction.tex` and `sections/methods.tex` are ordinary editable
  source files.
- `references.bib` stores the bibliography records, and `main.tex` prints the
  collected references with `\printbibliography`.
- `loom.build.json` keeps the portable Biber build settings with the sample.

All names and citations are fictional.

## Try the tutorial

1. Open the sample from Loom's built-in sample catalog, or choose **Open folder**
   and select this directory.
2. Edit a sentence in `sections/introduction.tex`. Wait for the PDF to rebuild,
   or use **Update PDF**, and confirm the changed sentence appears in the paper.
   Use **Show in PDF** or double-click PDF text to move between source and PDF.
3. Change `\autocite{loom2026}` in the introduction to
   `\autocite{workflow2026}`, or add a new entry to `references.bib` and cite it
   from a section. Rebuild and check the bibliography at the end of the PDF.
4. Undo the edits or make a deliberate change and save it. This sample is your
   own editable copy, so reopening it keeps your changes.
5. Create a new section file under `sections/`, include it from `main.tex`, and
   rebuild to practice extending a multi-file manuscript.

The opening paragraph in `sections/introduction.tex` explains how the included
files and the shared bibliography fit together.
