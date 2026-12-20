# Install Loom

Loom runs locally. There is no Loom account, and installing Loom does not upload your paper
anywhere. This page covers Linux, Windows and macOS.

## Mac and Linux

The installers below include TinyTeX, SyncTeX and TexLab. Open **Try a sample paper**
to build a PDF immediately. No separate MacTeX installation is required. Loom also
recognizes a full TeX installation on your system. Papers that need extra packages
or tools such as Biber may still need a larger TeX distribution.

- **Mac (macOS 13+, Apple silicon or Intel)** — Open the [universal installer](https://github.com/monabji/Loom/releases/download/v1.1.1/Loom-1.1.1-macOS-universal-tex.pkg),
  follow the prompts, then launch Loom from the Applications folder in your home directory (`~/Applications`). Older Mac downloads
  without `-tex` in the filename require a separate TeX installation. This preview has no
  Developer ID signature or Apple notarization. If macOS blocks the installer or app, verify
  the download against the published checksum and follow [Apple’s Open Anyway instructions](https://support.apple.com/en-us/102445).
- **Ubuntu and Debian (x86-64)** — Open the [.deb package](https://github.com/monabji/Loom/releases/download/v1.1.1/Loom-1.1.1-amd64.deb)
  with your software installer, choose Install, then open Loom from your applications menu.
  On minimal systems, run the following in your download folder. On Debian 12 and Ubuntu 22.04,
  use `libasound2` and `libcups2` in the command.

  ```sh
  sudo apt install ./Loom-1.1.1-amd64.deb libgbm1 libasound2t64 libcups2t64
  ```

- **Other x86-64 Linux systems** — Use the terminal installer or the standalone AppImage below.

### Install and launch from a terminal

The [installer script](https://loom-latex.pages.dev/install.sh) checks the SHA-256 digest,
installs Loom for your account and opens it. It uses `~/Applications/Loom.app` on Mac and
`~/.local/bin/loom` on Linux. It leaves unrelated files and existing Mac installations in place.

```sh
curl -fsSL https://loom-latex.pages.dev/install.sh | bash
```

### Linux AppImage

The latest published AppImage is 1.1.1. Download `Loom-<version>.AppImage` and its matching `Loom-<version>.AppImage.sha256` from the
same release into one folder, then verify and run:

```sh
version=1.1.1
sha256sum -c "Loom-$version.AppImage.sha256" &&
  chmod +x "Loom-$version.AppImage" &&
  "./Loom-$version.AppImage"
```

Stop if the checksum check fails, and re-download. If FUSE is unavailable, run the verified file with
`"./Loom-$version.AppImage" --appimage-extract-and-run`. Keep a verified copy of the previous
AppImage if you want to roll back, because in-app updates replace the file you launched.

## Windows x64 installer

Download `Loom-Setup-<version>-x64.exe` and its matching
`Loom-Setup-<version>-x64.exe.sha256` from the same release. The 1.0.0 installer is per-user: it
does not ask for administrator rights and does not change system TeX. Native Windows validation
of this build is still pending; treat it as a preview and keep a backup of your papers.

First verify the download in PowerShell. This prints the SHA-256 of the installer you actually
have; it must match the value in the `.sha256` file from the same release:

```powershell
Get-FileHash .\Loom-Setup-<version>-x64.exe -Algorithm SHA256
$expected = ((Get-Content .\Loom-Setup-<version>-x64.exe.sha256) -split '\s+')[0]
$expected -eq (Get-FileHash .\Loom-Setup-<version>-x64.exe -Algorithm SHA256).Hash
```

The last line must print `True`. A matching checksum proves the download arrived intact; it
cannot prove who published it.

### Windows reputation and antivirus warnings

The 1.0.0 installer is **not code-signed**, because Loom does not yet have a Windows signing
certificate. SmartScreen may show an unknown-publisher warning. That is different from Microsoft
Defender or another antivirus reporting malware. A checksum only detects a changed or incomplete
download; a checksum downloaded from the same release page does not prove who published the file.

If Defender or another antivirus identifies the installer as malware, **do not run it or restore
it from quarantine**. Keep the file and detection name, then submit the exact installer to the
vendor for analysis. Microsoft accepts suspected false positives through its
[Security Intelligence file submission portal](https://www.microsoft.com/en-us/wdsi/filesubmission).
Wait for the vendor's result or a signed replacement before installing. Do not disable Defender,
SmartScreen, or other protection to use Loom.

For a SmartScreen unknown-publisher prompt, prefer a signed build with a verified Loom publisher.
The current unsigned installer has no publisher identity to verify, and this guide does not
recommend bypassing that warning. If you are testing the preview, do so only in a disposable
Windows environment after the project has provided an independently authenticated release
signature or other trusted verification path; the published `.sha256` file alone is not that path.

### The proper fix: signed installers

The appropriate remedy for an unknown-publisher warning is a code-signed installer. Signed builds are produced with
`npm run package:windows:signed`, which requires a signing certificate provided through
electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD` environment variables (the release workflow passes the `CSC_LINK` and
`CSC_KEY_PASSWORD` secrets through when they are configured, and uploads an unsigned installer
otherwise), and fails rather than producing an unsigned installer. A signed installer
identifies the publisher, but SmartScreen reputation can take time to establish and a signature
does not guarantee that every antivirus will classify a file as safe. If a signed build is still
detected, submit that exact signed file to the vendor for review. Until a certificate is configured,
Until a certificate is configured, Windows builds remain unsigned.

Windows builds do not install updates in-app yet: download the newer installer and run it over
the old one, with the same checksum and SmartScreen steps. Keep the previous installer if you
want to roll back; replacing it does not delete your papers.

## After installing

Choose **Try a sample paper** to test your setup, or **Open folder** to work on your own paper.
PDF previews update automatically when you pause typing; press `Ctrl+Shift+B` to build manually.

On Mac, move Loom to the Trash. On Debian or Ubuntu, remove the package using the software
installer. For a standalone AppImage, delete the file. The Linux terminal installer also adds
`org.loom.workspace.desktop` under `~/.local/share/applications` and an icon under
`~/.local/share/icons` by default. On Windows, use Settings → Apps. Your papers stay in your own
folders. See [export and recovery](EXIT-PATH.md) before deleting Loom's application data.
