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

1. Review and merge the release changes into `main`. Wait for CI on `main` to pass for the exact commit you plan to tag. Download its `loom-linux-appimage-candidate` artifact and complete the pre-tag smoke test below.
2. Check out `main` and confirm the version in `package.json`, for example `0.3.0`.
3. Create an annotated tag that matches the version, then push it.

   ```sh
   git tag -a v0.3.0 -m "Loom 0.3.0"
   git push origin v0.3.0
   ```

4. The [Release workflow](../.github/workflows/release.yml) verifies that the tagged commit is on `main` and the tag matches `package.json`, runs `npm run check`, builds the AppImage, writes a SHA-256 file and publishes the GitHub release with:
   - `Loom-<version>.AppImage`
   - `Loom-<version>.AppImage.sha256`
   - `latest-linux.yml`
   - `loom-sbom.spdx.json` and `loom-sbom.spdx.json.sha256`
   - `Loom-<version>.AppImage.sig` and `loom-release-public.pem` when `RELEASE_SIGNING_KEY` is configured
5. Open the release and check that every asset exists and the release notes are readable. Verify the SBOM and signature with [RELEASE-INTEGRITY.md](RELEASE-INTEGRITY.md).
6. Download the AppImage and checksum, then verify them on a clean machine.

   ```sh
   sha256sum -c Loom-<version>.AppImage.sha256
   ```

7. Extract the AppImage and confirm the bundled update metadata points at the intended repository.

   ```sh
   ./Loom-<version>.AppImage --appimage-extract
   cat squashfs-root/resources/app-update.yml
   ```

After the public download and checksum are verified, update the Loom site’s download and release-notes links to point to the new release. Do not change those links before the assets are live.

The installed AppImage checks the latest release once per day. It downloads only after the user chooses Download, verifies the SHA-512 value from the update metadata and installs only after confirmation and a clean save. `electron-updater` keeps the previous AppImage for rollback.

Do not publish a release asset by hand without `latest-linux.yml`. Without it, the update center can see the release but cannot verify or install it.

## Packaging checks

- [ ] The AppImage and `release/linux-unpacked/loom` both launch without `--no-sandbox`.
- [ ] `resources/notices/` contains the Loom GPL license (`Loom-LICENSE.txt`), the trademark policy (`Loom-Trademark.txt`), the Manrope OFL notice and the provider mark notice.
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

Linux AppImage updates use the SHA-512 value from `latest-linux.yml`; they are not signed by a platform certificate. The release workflow can produce an optional Ed25519 detached signature when a dedicated `RELEASE_SIGNING_KEY` is configured. Never upload the offline signing key to CI. Windows and macOS packages would need their own signing and update channels before release. Loom has not been externally audited; see [SECURITY-AUDIT.md](SECURITY-AUDIT.md).

## Before tagging a Linux release

Use the unsigned AppImage from the candidate CI artifact. It is not a public release. Extract the artifact ZIP, verify the AppImage checksum and make the AppImage executable before running it. Check it on clean Linux x86_64 with the normal sandbox, under both Wayland and X11:

- [ ] Open Loom from the file manager. Test its first-run TeX check before installing LaTeX, then follow setup and compile a sample paper.
- [ ] Switch a sample manuscript’s venue, check its title and selected root, export an arXiv ZIP with a bibliography and reopen the project after restarting Loom.
- [ ] Create and restore a checkpoint. Export a large review diff and check that it contains the final change.
- [ ] Reconnect signed-in OpenCode and Codex and complete one turn with each. Confirm that Codex displays the approval prompt before applying changes.
- [ ] Check the main editing, preview and export controls with Orca and at 200% zoom.
- [ ] Record the exact candidate commit, Linux distribution, display sessions and provider versions tested before creating a release tag.

Windows and macOS need their own clean-install, accessibility and signing checks before Loom lists them as supported.

## Known limitations

- Linux x86_64 is the exercised platform.
- Automatic updates and code signing require credentials that are not stored in this repository.
- Loom has no cloud account, telemetry or crash upload.
- A checkpoint captures files known to the project at that moment. Files created later remain after a restore.
