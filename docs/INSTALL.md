# Install Loom

Loom runs locally. There is no Loom account, and installing Loom does not upload your paper
anywhere. This page covers the two desktop installs: the **Linux AppImage** and the
**Windows installer**.

Builds differ, so check the assets of the release you download. The published **0.3.0** release
is a Linux x86_64 AppImage only and needs a separate TeX installation for PDF previews; no
published release includes a Windows installer yet. Builds from this source tree include a basic
TeX toolchain (TinyTeX: `latexmk`, pdfLaTeX, XeLaTeX, LuaLaTeX, BibTeX, `kpsewhich` and
SyncTeX — the packager fails the build if any of them is missing — plus the TexLab language
server) in the AppImage and in a locally built Windows installer, so an ordinary paper can build
without installing TeX Live first. If a full TeX installation (TeX Live or MiKTeX) is already on
your `PATH`, Loom uses that first; the bundled toolchain is the fallback. The bundle has BibTeX
but not `biber`, and it is a basic set: a paper needing other packages or tools still needs a
full TeX installation — check the build log.

## Linux x86_64 (AppImage)

Download `Loom-<version>.AppImage` and its matching `Loom-<version>.AppImage.sha256` from the
same release into one folder, then verify and run:

```sh
version=0.3.0
sha256sum -c "Loom-$version.AppImage.sha256" &&
  chmod +x "Loom-$version.AppImage" &&
  "./Loom-$version.AppImage"
```

Stop if the checksum check fails, and re-download. Keep a verified copy of the previous
AppImage if you want to roll back, because in-app updates replace the file you launched.

## Windows x64 (installer preview)

Download `Loom-Setup-<version>-x64.exe` and its matching
`Loom-Setup-<version>-x64.exe.sha256` from a release that publishes it. No published release includes a Windows installer yet — 0.3.0
is Linux-only — so until a release lists one, build it locally with
`npm run package:windows`. The installer is per-user: it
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

Preview installers are **not code-signed**, because Loom does not yet have a Windows signing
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
The current unsigned preview has no publisher identity to verify, and this guide does not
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
Windows builds remain unsigned previews.

Windows builds do not install updates in-app yet: download the newer installer and run it over
the old one, with the same checksum and SmartScreen steps. Keep the previous installer if you
want to roll back; replacing it does not delete your papers.

## After installing

Choose **Try a sample paper** to test your setup, or **Open folder** to work on your own paper.
PDF previews update automatically when you pause typing; press `Ctrl+Shift+B` to build manually.

To remove Loom on Windows, use the entry in Settings → Apps (the installer registers an
uninstaller). On Linux, delete the AppImage. Neither removes your papers, which stay in your
own folders. See [export and recovery](EXIT-PATH.md) before deleting Loom's application data.
