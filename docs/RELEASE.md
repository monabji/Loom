# Release checklist

This page separates checks the repository can run from checks that need release credentials or clean hardware. The release workflow is the source of truth for published assets.

## Before a release

- [ ] `npm run check` passes locally.
- [ ] `npx playwright test tests/e2e/desktop.spec.ts tests/e2e/project-manager.spec.ts` passes in a graphical Linux session.
- [ ] `npm audit --omit=dev --audit-level=high` is clean.
- [ ] The README and CHANGELOG describe the release.
- [ ] `package.json` has the intended version.
- [ ] `docs/RELEASE.md` still matches the workflow.

## Release steps

1. Merge the release pull request from `staging` into `main`. Wait for CI on `main` to pass.
2. Check out `main` and confirm the version in `package.json`, for example `1.0.0`.
3. Create an annotated tag that matches the version, then push it.

   ```sh
   git tag -a v1.0.0 -m "Loom 1.0.0"
   git push origin v1.0.0
   ```

4. The [Release workflow](../.github/workflows/release.yml) verifies that the tag matches `package.json`, runs `npm run check`, builds a sample PDF with the AppImage, Debian package and both Mac packages, writes SHA-256 files and publishes the GitHub release with:
   - `Loom-<version>.AppImage`
   - `Loom-<version>.AppImage.sha256`
   - `Loom-<version>-amd64.deb` and its `.sha256`
   - `Loom-<version>-macOS-universal-tex.zip` and `.pkg`, each with its own `.sha256`
   - `latest-linux.yml`
   - `loom-sbom.spdx.json` and `loom-sbom.spdx.json.sha256`
   - `Loom-<version>.AppImage.sig` and `loom-release-public.pem` when `RELEASE_SIGNING_KEY` is configured

   AppImages built from this source tree bundle a basic TeX toolchain via
   `scripts/bundle-tex.cjs` (`afterPack`); the published 0.3.0 AppImage does not. After the Linux
   release is created, the workflow's Windows job uploads `Loom-Setup-<version>-x64.exe` and its
   `.sha256` to the same release. It does not publish `latest.yml`, because Windows in-app
   installation is not enabled.

5. Check the assets and release notes. The workflow verifies checksums and any signature before
   upload. It refuses to overwrite an existing release. For a correction, publish a new version.
6. Follow the installation check below on a clean Linux x86_64 machine.

## Verify and install

Download the AppImage, its checksum, the SBOM and its checksum from the same release into an empty directory. Keep the original filenames. Set the version to match the download.

```sh
version=1.0.0
sha256sum -c "Loom-$version.AppImage.sha256" &&
  sha256sum -c loom-sbom.spdx.json.sha256
```

Stop if either check fails. Checksums alone cannot authenticate the publisher. For a signed release, also download the signature and public key. Compare the following fingerprint with a value obtained independently before trusting the key.

```sh
openssl pkey -pubin -in loom-release-public.pem -outform DER | openssl dgst -sha256
```

Verify the signature with OpenSSL 3 or newer. Stop if verification fails.

```sh
openssl pkeyutl -verify -pubin -inkey loom-release-public.pem -rawin \
  -in "Loom-$version.AppImage" -sigfile "Loom-$version.AppImage.sig"
```

Once the checks pass, launch Loom.

```sh
chmod +x "Loom-$version.AppImage" && "./Loom-$version.AppImage"
```

For the packaging check, extract the verified executable and inspect the repository settings.

```sh
"./Loom-$version.AppImage" --appimage-extract &&
  cat squashfs-root/resources/app-update.yml
```

The installed AppImage checks the latest release once per day. It downloads only after the user chooses Download, verifies the SHA-512 value from the update metadata and installs only after confirmation and a clean save. Installation replaces the existing AppImage. Keep a separate verified copy for rollback.

Do not publish a release asset by hand without `latest-linux.yml`. Without it, the update center can see the release but cannot verify or install it.

## Mac packaging

On macOS, run `npm ci` and `npm run package:mac -- -c.mac.identity=-` for the ad hoc signed preview.
Run `bash scripts/verify-mac.sh <zip>` to test the archive. On a disposable GitHub-hosted Mac,
the workflow also installs the PKG in the runner’s Applications folder. Each check verifies the
app signature and both architectures, then builds a PDF with only bundled TeX tools.
The release workflow runs this on macOS. Ad hoc signing does not provide Apple notarization.

Before deploying the website, update the download links and the pinned hashes in `site/install.sh`
from the published assets. Verify each link and run the script in a clean user account.

## Packaging checks

- [ ] The AppImage and `release/linux-unpacked/loom` both launch without `--no-sandbox`.
- [ ] `resources/toolchain` contains TinyTeX (`latexmk`, `pdflatex`, `xelatex`, `lualatex`, `bibtex`, `kpsewhich`, `synctex`) and `texlab`, and the sample builds with TeX removed from `PATH`.
- [ ] `resources/notices/` contains the Loom GPL license (`Loom-LICENSE.txt`), the trademark policy (`Loom-Trademark.txt`), the Manrope OFL notice and the provider mark notice. Check that `npm/dictionary-en/license` and `npm/pdf-lib/LICENSE.md` are present beneath it.
- [ ] The published release corresponds to the tagged GPL-3.0-or-later source in this repository, so the source for the distributed build is available as the GPL requires.
- [ ] The build is an official release build and may therefore use the Loom product name and branding under [TRADEMARK.md](../TRADEMARK.md).
- [ ] The desktop entry runs `AppRun %U`.
- [ ] `resources/app-update.yml` contains the correct owner, repository and provider.
- [ ] A project can be created, edited, built, exported and reopened after a restart.
- [ ] Version history can create a checkpoint, show a diff and restore it.
- [ ] The update center reports the current version and handles a missing network without blocking the app.
- [ ] The Manuscript Studio opens; Overview and Quality run without a network.
- [ ] A venue template creates a project and a portable archive exports.
- [ ] The build manifest is present after a successful build.
- [ ] A review comment round-trips to an annotated PDF.

Linux AppImage updates use the SHA-512 value from `latest-linux.yml`; they are not signed by a platform certificate. An optional Ed25519 detached signature is produced when `RELEASE_SIGNING_KEY` is configured. Windows and macOS packages would need their own signing and update channels before release. The workflow builds the Windows installer unsigned unless the `CSC_LINK`/`CSC_KEY_PASSWORD` secrets are configured (see `package:windows:signed`); Windows builds currently update manually, and the installer remains a preview until it is validated on clean hardware. Loom has not been externally audited; see [SECURITY-AUDIT.md](SECURITY-AUDIT.md).

## Release validation checklist

- [ ] Remove or label the pilot limits on file count, index size and retained agent turns.
- [ ] Document SQLite backup and repair for an unreadable history or metadata database.
- [ ] Verify TeX setup on a machine with no LaTeX installed.
- [ ] Verify OpenCode 1.x and current 2.x reconnect paths, including future major releases.
- [ ] Verify Codex protocol negotiation with current and future app-server releases.
- [ ] Verify Codex approval paths are shown before accepting file changes.
- [ ] Complete a screen-reader pass with Orca on Linux.
- [ ] Complete a 200% zoom pass at 1280 by 800 and 720 by 540.
- [ ] Validate upgrades and clean installs on Linux x86_64. Other platforms need a separate support decision.
- [ ] Validate the Windows x64 installer on clean hardware (unsigned SmartScreen flow, sample build on bundled TeX, manual update, uninstall) before calling it supported.

## Known limitations

- Linux x86_64 is the exercised platform.
- Self-update needs a packaged AppImage and matching GitHub release metadata. Detached signing is optional.
- Loom has no cloud account, telemetry or crash upload.
- A checkpoint captures files known to the project at that moment. Files created later remain after a restore.
