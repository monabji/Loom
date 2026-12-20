<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/brand/loom-logo-white.svg">
    <img src="design/brand/loom-logo-black.svg" alt="Loom" width="260">
  </picture>
</p>

Loom is a desktop editor for writing LaTeX papers. Edit your text on the left and see the PDF on the right. Your paper stays in a folder on your computer. You can open the same files in another editor at any time.

**[Download Loom for Linux](https://github.com/monabji/Loom/releases/latest)** · [What’s new](CHANGELOG.md) · [Get help](SUPPORT.md)

![Loom showing a LaTeX paper beside its PDF preview](docs/assets/workspace.png)

## Try Loom

The source version is 1.2.0. Download links list the latest published installers on the [release page](https://github.com/monabji/Loom/releases/latest). The 1.2.0 Linux packages and macOS universal installers include a basic TeX toolchain. See [installation and Windows signing](docs/INSTALL.md).

For the older published AppImage or a development build, install LaTeX on your computer. You’ll need `latexmk` and a compiler such as `pdflatex`. Both are available in TeX Live. You don’t need a Loom account or an AI assistant.

1. Save the `.AppImage` file and its matching `.sha256` file from the [latest release](https://github.com/monabji/Loom/releases/latest) in the same folder.
2. Open a terminal in that folder. These commands check the download and start Loom. Set `version` to match the file you downloaded.

   ```sh
   version=1.2.0
   sha256sum -c "Loom-$version.AppImage.sha256" &&
     chmod +x "Loom-$version.AppImage" &&
     "./Loom-$version.AppImage"
   ```

3. Choose **Try a sample paper** and edit a sentence. The PDF updates when you pause typing. To work on your own paper, choose **Open folder**.

Open the folder for one paper. Loom scans up to 2,000 files and 32 MiB of indexed content. Editable text files are limited to 8 MiB each. Back up edited samples before removing Loom's application data. See [export and recovery](docs/EXIT-PATH.md).

## Work on a paper

- **Check the PDF.** Press `Ctrl+Shift+B` to build manually. If prompted, choose the main document. Double-click a spot in the PDF to jump to its source when SyncTeX is available.

- **Cite a source.** Search arXiv or your bibliography and insert a citation without leaving the editor.
- **Check your draft.** Press `Ctrl+Shift+M` to open [Manuscript Studio](docs/MANUSCRIPT-STUDIO.md). Check spelling offline, find missing references and see word counts by section.
- **Review changes.** Comment on the PDF and compare saved versions. If you use Git, you can review and commit changes in Loom.
- **Prepare a submission.** Build the PDF after your last edit. In Manuscript Studio, choose **Submission** then **Export arXiv ZIP**. Loom saves the ZIP on your computer. It doesn’t submit your paper.

**Optional AI help:** Install and sign in to OpenCode, Codex, Claude Code, Grok Build, Gemini CLI, or Pi separately. The latter four run one request at a time with recent chat context and streamed output. They do not offer interactive command approvals. Claude Code and Pi also support Loom paper tools, author questions and image inputs. For Pi, select an image-capable model from the chat model menu. A listed model may still require account access. An assistant can read and edit files under its own permissions. Your requests may send parts of your paper to its provider. [See what leaves your computer](docs/DATA-FLOW.md).

## Build from source

For a development build, use Git with Node.js 24 and npm 11 or newer.

```sh
git clone https://github.com/monabji/Loom.git
cd Loom
npm ci
npm run dev
```

To contribute, clone your fork instead and create a branch from `staging`. Run `npm run check` before opening a pull request against `staging`. The [contributing guide](CONTRIBUTING.md) covers other supported Node.js versions, optional LaTeX setup and desktop tests.

[Roadmap](ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Report a security issue privately](SECURITY.md)

## License

Copyright © 2026 Loom contributors. The source code is licensed under the [GNU GPL v3.0 or later](LICENSE). The Loom name and logo follow a separate [trademark policy](TRADEMARK.md). See [third-party notices](docs/THIRD-PARTY.md) for other licenses.
