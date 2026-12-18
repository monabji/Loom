# Third-party notices

Loom is GPL-3.0-or-later. The dependencies below keep their own licenses. This
page highlights the packages added for the manuscript-studio features; the
generated [SBOM](SBOM.md) lists lockfile packages, including development dependencies.

| Package                      | Version                                   | License                                                             | Used for                                               |
| ---------------------------- | ----------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------ |
| `katex`                      | 0.19.1                                    | MIT                                                                 | Equation hover previews and math rendering             |
| `nspell`                     | 2.1.5                                     | MIT                                                                 | Offline Hunspell-compatible spell checking             |
| `dictionary-en`              | 4.0.0                                     | MIT AND BSD                                                         | Bundled English dictionary for `nspell`                |
| `pdf-lib`                    | 1.17.1                                    | MIT                                                                 | PDF annotations, review notes and page counts          |
| `fflate`                     | 0.8.3                                     | MIT                                                                 | Source, submission and portable ZIP archives           |
| `pdfjs-dist`                 | 6.5.438                                   | Apache-2.0                                                          | PDF preview and text layer                             |
| `yjs`                        | 13.6.33                                   | MIT                                                                 | Live document and recovery                             |
| `y-codemirror.next`          | 0.3.6                                     | MIT                                                                 | CodeMirror/Yjs binding                                 |
| TinyTeX-1 / TeX Live (basic) | v2026.12.04 (see bundle `SOURCES.txt`)    | TeX Live licenses shipped in bundle (`LICENSE.TL` / `LICENSE.CTAN`) | Bundled fallback toolchain in new packaged builds only |
| TexLab                       | 5.26.0                                    | GPL-3.0 (see `docs/notices/TexLab-LICENSE.txt`)                     | Bundled language server in new packaged builds only    |
| SyncTeX (CTAN tlnet)         | digest pinned in `scripts/bundle-tex.cjs` | As TinyTeX bundle                                                   | PDF jump-to-source helper                              |

The SBOM records license declarations only. The package copies common
license and notice filenames from installed npm packages to
`resources/notices/npm/`, preserving their paths, including
`dictionary-en/license` with its upstream Hunspell dictionary notices.
This collection can include development tools and can miss nonstandard
filenames or packages without a license file. The published `@opencode-ai/sdk` 1.19.6 tarball lacks a top-level license file.
The package includes a [local copy](notices/OpenCode-SDK-LICENSE.txt) of the
[upstream MIT notice](https://github.com/anomalyco/opencode/blob/v1.19.6/LICENSE).
Refresh that copy when updating the SDK and review the actual distributed files before release.

Bundled TinyTeX/TexLab/SyncTeX binaries are not npm packages and are not in the SPDX SBOM; their notices ship in `resources/toolchain` (`TexLab-LICENSE.txt`, `LICENSE.TL`, `LICENSE.CTAN`, `SOURCES.txt`).

The [lazy-val notice](notices/lazy-val.txt) records its manifest author and declared MIT terms. Version 1.0.5 includes no separate copyright file. The native Linux canvas binding shares its upstream repository and version with `@napi-rs/canvas`, whose license is included. Review native components and embedded assets separately from the npm inventory.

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
