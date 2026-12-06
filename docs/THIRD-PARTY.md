# Third-party notices

Loom is GPL-3.0-or-later. The dependencies below keep their own licenses. This
page highlights the packages added for the manuscript-studio features; the
generated [SBOM](SBOM.md) is the authoritative dependency list for a release.

| Package             | Version | License     | Used for                                      |
| ------------------- | ------- | ----------- | --------------------------------------------- |
| `katex`             | 0.19.1  | MIT         | Equation hover previews and math rendering    |
| `nspell`            | 2.1.5   | MIT         | Offline Hunspell-compatible spell checking    |
| `dictionary-en`     | 4.0.0   | MIT AND BSD | Bundled English dictionary for `nspell`       |
| `pdf-lib`           | 1.17.1  | MIT         | PDF annotations, review notes and page counts |
| `fflate`            | 0.8.3   | MIT         | Source, submission and portable ZIP archives  |
| `pdfjs-dist`        | 6.5.438 | Apache-2.0  | PDF preview and text layer                    |
| `yjs`               | 13.6.33 | MIT         | Live document and recovery                    |
| `y-codemirror.next` | 0.3.6   | MIT         | CodeMirror/Yjs binding                        |

The full license texts are in each package under `node_modules/<package>` and in
the release SBOM. `dictionary-en` is derived from the Hunspell English
dictionary; its affix and dictionary files retain their upstream notices.

## Fonts and marks

- Manrope is distributed under the SIL Open Font License; see
  [design/brand/fonts/OFL.txt](../design/brand/fonts/OFL.txt).
- Provider marks are used only to identify a user-configured program; see
  [src/renderer/ui/provider-assets/README.md](../src/renderer/ui/provider-assets/README.md).
- The Loom name and logo are governed by [TRADEMARK.md](../TRADEMARK.md).

## Adding a dependency

Prefer a package with a compatible license, no telemetry and a small transitive
tree. Update this page, regenerate `package-lock.json`, and attach the new SBOM
to the release. A dependency that phones home or needs a remote service must be
optional and disclosed in [DATA-FLOW.md](DATA-FLOW.md).
