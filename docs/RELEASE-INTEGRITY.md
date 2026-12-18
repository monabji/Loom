# Release integrity

> **Status: not externally audited.** No Loom release has been independently
> audited. This page describes the process and the evidence an audit must
> produce; it is not an audit report. Do not describe a build as "audited",
> "reproducible" or "independently verified" unless that evidence exists for
> the exact version, tag and commit being discussed.

Published Loom releases ship a Linux AppImage. Local builds can also produce a Windows installer; the release workflow uploads one after publishing, but no release has published one yet. The controls below make it possible to check what
was built, what it contains, that it arrived intact and who signed it. They do
not replace an independent audit. The automated release workflow generates the
AppImage, its SHA-256 file, `latest-linux.yml` and the SPDX SBOM. A detached
Ed25519 signature and public key are generated when the optional
`RELEASE_SIGNING_KEY` secret is configured. The workflow exposes that secret to the signing step on
the build runner. Only trusted tags and build inputs should have access to it.
The workflow does not publish a release build manifest. Loom's in-app document
build manifest describes a different operation.

Before upload, the workflow checks packaged notices and verifies the AppImage, update metadata, SBOM and checksums. The verifier's SHA-256 mode accepts any release artifact, including a Windows `.exe`; `--metadata` checks the Linux AppImage and `latest-linux.yml`. The Windows workflow calls the same script in checksum-only mode. For example, after `npm ci`:

```sh
npm run verify:release -- release/Loom-1.0.0.AppImage \
  --metadata release/latest-linux.yml --sbom release/loom-sbom.spdx.json
node scripts/verify-release.mjs release/Loom-Setup-1.0.0-x64.exe
```

Matching files alone cannot establish authenticity. Windows code signing uses Authenticode and is
separate from the optional Linux Ed25519 signature.

For the automated release and installation steps, see [RELEASE.md](RELEASE.md).
The rest of this guide describes a **manual offline signing and audit procedure**.
It requires a separate offline key and additional assets. Coordinate with the
tag workflow before using this procedure so only one process publishes a version.

## What each control proves

| Control           | Mechanism                                                                          | What it establishes                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Build manifest    | JSON record of source, tools and artifact hashes                                   | The claimed inputs and outputs for one build                                                              |
| SBOM              | SPDX 2.3 JSON from `package-lock.json`                                             | The npm dependency inventory and declared licenses                                                        |
| SHA-256           | `Loom-<version>.AppImage.sha256`                                                   | The download matches the published checksum                                                               |
| Ed25519 signature | Optional CI signing on the Linux release runner; separate manual offline procedure | The AppImage was signed by the holder of the private key; CI signing does not provide offline key custody |
| GitHub release    | Published asset set with release notes                                             | The distribution channel for the checked files                                                            |
| External audit    | Independent review and report                                                      | Someone other than the maintainers checked the claims                                                     |

A checksum alone does not prove who published a file: anyone who can replace
the AppImage can replace its checksum. The signature is what binds the artifact
to a key. The audit is what tests the process rather than trusting it.

## Prerequisites

- A clean Linux x86_64 checkout of the release tag.
- Node 26.7.0 and npm 11.19.0 (the versions used by the release workflow), or
  the versions recorded in the build manifest.
- OpenSSL 3 or newer for Ed25519 signing and verification.
- `sha256sum` from GNU coreutils.
- Git and, for publishing, the GitHub CLI.
- An offline signing host for the private key. The key must never be on a
  networked build runner.

## Release checklist

Run these steps in order from the repository root unless a step says otherwise.

- [ ] Check out the release tag on a clean tree; confirm it matches
      `package.json`.
- [ ] Build the AppImage with a fixed `SOURCE_DATE_EPOCH`.
- [ ] Generate the SPDX 2.3 SBOM from the tagged lockfile.
- [ ] Write SHA-256 files for the AppImage and the SBOM.
- [ ] Sign the AppImage with the offline Ed25519 key; publish only the public
      key and signature.
- [ ] Write the build manifest and its SHA-256 file.
- [ ] Verify the release locally with `scripts/verify-release.mjs`.
- [ ] Upload every asset to the GitHub release and publish the release notes.
- [ ] Download the assets on a second machine and verify them independently.
- [ ] Record whether an external audit covers this version. If not, say so.

## 1. Clean build

```sh
git clone https://github.com/monabji/Loom.git
cd Loom
VERSION=0.3.0 # Replace with the intended release version
git checkout "v$VERSION"
test -z "$(git status --porcelain)"
test "$VERSION" = "$(node -p "require('./package.json').version")"
npm ci
```

Export the commit time as `SOURCE_DATE_EPOCH` so tools that support
reproducible timestamps use a stable value. Remove previous output first so
stale files cannot be mistaken for this build.

```sh
export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)"
rm -rf release out
npm run package:appimage
```

The expected artifact is `release/Loom-${VERSION}.AppImage`. Record the build
environment (OS image when available, kernel, platform) and toolchain versions
in the build manifest. Rebuilds must use the same tagged source, lockfile,
Node/npm versions and `SOURCE_DATE_EPOCH`. Packing now downloads pinned TinyTeX, TexLab and SyncTeX archives (`scripts/bundle-tex.cjs`) and verifies their SHA-256 digests before extraction; the SyncTeX pin comes from CTAN's moving `tlnet` mirror and must be bumped when its digest changes.

This manifest makes reproducibility testable; it does not prove bit-for-bit
reproducibility. Electron and electron-builder can embed timestamps,
compression choices or machine-specific data. A second builder must reproduce
the artifacts and explain every difference before anyone may claim
reproducibility.

## 2. SBOM

Generate the SBOM from the same checkout and lockfile:

```sh
node scripts/sbom.mjs --output "release/loom-sbom.spdx.json"
```

The command prints the package count, including the root `loom` package.
Requirements, field mappings and npm license caveats are in
[SBOM.md](SBOM.md). The SBOM must be generated from the tagged
`package-lock.json`, not from a later working tree.

## 3. Checksums

Run from the release directory so the checksum lines contain bare filenames and
verify correctly after download.

```sh
cd release
sha256sum "Loom-${VERSION}.AppImage" > "Loom-${VERSION}.AppImage.sha256"
sha256sum "loom-sbom.spdx.json" > "loom-sbom.spdx.json.sha256"
cd ..
```

Do not edit a checksum file by hand. Regenerate it if an artifact changes.

## 4. Ed25519 signing

### Key generation

Generate the key once, on an offline host, with a restrictive umask:

```sh
umask 077
openssl genpkey -algorithm ED25519 -out loom-release-private.pem
openssl pkey -in loom-release-private.pem -pubout -out loom-release-public.pem
openssl pkey -pubin -in loom-release-public.pem -outform DER | openssl dgst -sha256
```

The last command prints the public-key fingerprint. Record it exactly as
`sha256:<hex>` and publish it with every release. Copy only the public key into
the release directory as `loom-release-public.pem`:

```sh
cp loom-release-public.pem release/loom-release-public.pem
```

The private key stays offline. Never commit it, upload it, paste it into an
issue or chat, put it in a CI secret, or leave it in a shell history or build
log. Keep the file mode at `0600`, keep the offline host and its backups
encrypted, and keep at least two backup copies in separate physical locations.
A hardware token is preferable to a file when the signing workflow supports one.

The first published fingerprint is trust-on-first-use: a new user has no prior
channel to compare it against. Publish fingerprints in release notes and in the
project security documentation, and compare them out of band when possible.

### Signing and verifying the AppImage

Copy the AppImage to the offline host, sign it there, and copy only the
signature back:

```sh
openssl pkeyutl -sign -inkey loom-release-private.pem -rawin \
  -in "Loom-${VERSION}.AppImage" \
  -out "Loom-${VERSION}.AppImage.sig"
```

The release directory should then contain the AppImage, `.sha256`, `.sig` and
public key. Verify locally before publishing:

```sh
openssl pkeyutl -verify -pubin -inkey release/loom-release-public.pem -rawin \
  -in "release/Loom-${VERSION}.AppImage" \
  -sigfile "release/Loom-${VERSION}.AppImage.sig"
```

OpenSSL prints `Signature Verified Successfully` and exits 0 on success. The
signature covers the whole AppImage. It does not cover the checksum file or the
SBOM: the manifest records their hashes, but the manifest itself is only
protected by its own checksum file and the release channel until an external
audit checks the set.

### Rotation

- Generate the replacement key offline and publish its public key and
  fingerprint in a signed release note before the first release that uses it.
- Prefer a one-release overlap: publish the outgoing and incoming public keys
  and, when practical, both detached signatures (for example `.sig` for the
  outgoing key and `.sig.next` for the incoming key), so verifiers can confirm
  the transition with either key.
- Keep old public keys available for historical releases. Never delete the key
  needed to verify a release that is still downloadable.
- Update the fingerprint in release notes and security documentation. State the
  effective version and date.
- If a private key is lost or suspected compromised, publish an advisory, stop
  signing with it, rebuild and re-release with the new key, and mark signatures
  made by the old key as invalid after the compromise date. Do not reuse a
  revoked key.

The optional CI signing step does not meet this offline custody requirement.
Record CI signing as an exception in any assessment against this checklist.

## 5. Build manifest

Generate the manifest only after the AppImage, SBOM, checksums, signature and
public key exist. It records the source commit, toolchain, lockfile hash and
hashes for every published asset except the manifest itself.

```sh
node --input-type=module <<'EOF'
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { release as osRelease } from 'node:os';

if (!process.env.SOURCE_DATE_EPOCH) {
  throw new Error('SOURCE_DATE_EPOCH must be set');
}

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const packageVersion = (name) =>
  JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
const releaseFile = (name) => {
  const file = `release/${name}`;
  return { name, bytes: statSync(file).size, sha256: sha256(file) };
};

const publicKeyName = 'loom-release-public.pem';
const publicKeyDer = execFileSync('openssl', [
  'pkey',
  '-pubin',
  '-in',
  `release/${publicKeyName}`,
  '-outform',
  'DER',
]);
const artifacts = [
  `Loom-${version}.AppImage`,
  `Loom-${version}.AppImage.sha256`,
  `Loom-${version}.AppImage.sig`,
  `loom-sbom.spdx.json`,
  `loom-sbom.spdx.json.sha256`,
  publicKeyName,
  'latest-linux.yml',
].map(releaseFile);

const manifest = {
  schemaVersion: 1,
  product: 'Loom',
  version,
  source: {
    repository: 'https://github.com/monabji/Loom',
    commit: git('rev-parse', 'HEAD'),
    tag: git('describe', '--tags', '--exact-match'),
    dirty: git('status', '--porcelain').length > 0,
  },
  build: {
    command: 'npm run package:appimage',
    node: process.version,
    npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
    electron: packageVersion('electron'),
    electronBuilder: packageVersion('electron-builder'),
    platform: `${process.platform}-${process.arch}`,
    kernel: osRelease(),
    image: process.env.ImageOS ?? null,
    sourceDateEpoch: Number(process.env.SOURCE_DATE_EPOCH),
    builtAt: new Date().toISOString(),
  },
  lockfile: {
    lockfileVersion: JSON.parse(readFileSync('package-lock.json', 'utf8')).lockfileVersion,
    sha256: sha256('package-lock.json'),
  },
  signing: {
    algorithm: 'Ed25519',
    publicKey: publicKeyName,
    fingerprint: `sha256:${createHash('sha256').update(publicKeyDer).digest('hex')}`,
  },
  artifacts,
};

writeFileSync(
  `release/Loom-${version}.build-manifest.json`,
  `${JSON.stringify(manifest, null, 2)}\n`,
);
EOF
(cd release && sha256sum "Loom-${VERSION}.build-manifest.json" > \
  "Loom-${VERSION}.build-manifest.json.sha256")
```

`git describe --tags --exact-match` intentionally fails when the build is not
from a tag. Do not work around it for a release. The manifest does not include
its own hash; the separate `.sha256` file covers it, and the release notes
should record that hash.

## 6. Verify before publishing

`scripts/verify-release.mjs` checks the SHA-256 file, optionally verifies the
detached Ed25519 signature with `openssl pkeyutl`, and checks the SBOM against its
SHA-256 file when both are next to the AppImage. Passing `--sbom` requires the checksum. It never uses the network.

```sh
node scripts/verify-release.mjs "release/Loom-${VERSION}.AppImage" \
  --signature "release/Loom-${VERSION}.AppImage.sig" \
  --public-key release/loom-release-public.pem \
  --sbom "release/loom-sbom.spdx.json"
```

A successful run ends with `Release verification passed.` and exits 0. A
checksum mismatch or bad signature exits 1. A usage error, missing file or
OpenSSL/key problem exits 2. Fix the cause; do not bypass the check.

## 7. GitHub release assets

Create a draft release, upload every asset, inspect the list and sizes, then
publish once. Do not replace assets after the release is public. If an artifact
is wrong, publish a new version and keep the old assets for verification.

| Asset                                       | Purpose                                    |
| ------------------------------------------- | ------------------------------------------ |
| `Loom-<version>.AppImage`                   | The application binary                     |
| `Loom-<version>.AppImage.sha256`            | SHA-256 for the AppImage                   |
| `Loom-<version>.AppImage.sig`               | Detached Ed25519 signature                 |
| `loom-release-public.pem`                   | Public key, non-secret                     |
| `loom-sbom.spdx.json`                       | SPDX 2.3 SBOM                              |
| `loom-sbom.spdx.json.sha256`                | SHA-256 for the SBOM                       |
| `Loom-<version>.build-manifest.json`        | Source, toolchain and artifact hashes      |
| `Loom-<version>.build-manifest.json.sha256` | SHA-256 for the manifest                   |
| `latest-linux.yml`                          | Update metadata used by `electron-updater` |

Windows `Loom-Setup-<version>-x64.exe` and its `.sha256` are uploaded by the workflow's `windows` job after the Linux publish step; `latest.yml` is not published, because Windows builds do not install updates in-app yet.

The GitHub-generated source archives are not substitutes for the tagged source
in this repository, and the SBOM is not a substitute for the GPL source
obligation. Keep the source for the distributed build available under
GPL-3.0-or-later.

Release notes must include:

- the version, tag and commit;
- the public-key fingerprint (`sha256:<hex>`);
- the names and SHA-256 values of the AppImage, SBOM and manifest;
- a link to this document and the independent verification commands;
- the audit status. If no external audit covers this release, say so plainly.

`latest-linux.yml` is required for the update center. Confirm it names the
intended version and that its SHA-512 value matches the published AppImage
before publishing. `electron-updater` verifies that SHA-512 value; it does not
verify the Ed25519 signature.

## 8. Independent verification

Use a second machine and download the published assets:

```sh
mkdir loom-verify && cd loom-verify
VERSION=0.3.0 # Replace with the manual release under review
gh release download "v$VERSION" --repo monabji/Loom
sha256sum -c Loom-${VERSION}.AppImage.sha256
sha256sum -c loom-sbom.spdx.json.sha256
sha256sum -c Loom-${VERSION}.build-manifest.json.sha256
```

Check the public-key fingerprint against the value in the release notes:

```sh
openssl pkey -pubin -in loom-release-public.pem -outform DER | openssl dgst -sha256
```

Verify the signature directly:

```sh
openssl pkeyutl -verify -pubin -inkey loom-release-public.pem -rawin \
  -in Loom-${VERSION}.AppImage \
  -sigfile Loom-${VERSION}.AppImage.sig
```

Then run the repository script from the matching tag:

```sh
git clone https://github.com/monabji/Loom.git
cd Loom
git checkout "v$VERSION"
node scripts/verify-release.mjs ../Loom-${VERSION}.AppImage \
  --sha256 ../Loom-${VERSION}.AppImage.sha256 \
  --signature ../Loom-${VERSION}.AppImage.sig \
  --public-key ../loom-release-public.pem \
  --sbom ../loom-sbom.spdx.json
cd ..
```

Inspect the SBOM and manifest rather than trusting their presence:

```sh
node -e "const s=require('./loom-sbom.spdx.json'); console.log(s.spdxVersion, s.packages.length)"
node -e "const m=require('./Loom-${VERSION}.build-manifest.json'); for (const a of m.artifacts) console.log(a.sha256, a.name)"
```

Compare the manifest commit and tag with the release, and compare every artifact
hash with the files actually downloaded. The checksum files prove
transport integrity; the signature proves the AppImage came from the key; the
manifest and SBOM describe the build. All three are needed for a meaningful
check.

## What an external audit must sign off

An external audit must produce a dated report that names the audited version,
tag, commit and artifact hashes and states its scope and exclusions. At minimum
it must independently confirm:

- **Source correspondence.** The tagged source in the repository matches
  `package.json`, the lockfile and the commit recorded in the build manifest.
- **Build inputs and reproducibility.** The documented build command and
  toolchain produce the audited artifact, or every byte difference is explained
  and accepted. The auditor must not accept a manifest as proof without
  rebuilding or inspecting the build environment.
- **Manifest accuracy.** Every published asset other than the manifest itself
  is listed with the correct size and SHA-256, the manifest's own hash matches
  its `.sha256` file, and no artifact was added or replaced after the manifest
  was generated.
- **SBOM accuracy.** The SBOM matches the tagged lockfile, package count,
  versions, package URLs and hashes; the auditor has reviewed the npm license
  caveats and the SBOM's scope limits.
- **Checksums and signature.** The checksums match the published files, the
  Ed25519 signature verifies against the published fingerprint, and the
  fingerprint was obtained through a channel independent of the release page.
- **Key custody and rotation.** The private key was generated, stored, used and
  backed up offline; no key material is in the repository, CI logs, release
  assets or build environment; the rotation policy is workable.
- **Distribution and updates.** GitHub release assets are the audited files,
  `latest-linux.yml` points to the audited version and hash, and the update path
  does not silently weaken these checks.
- **Licensing and source availability.** The distributed binary corresponds to
  GPL-3.0-or-later source that is available as the license requires, and
  third-party notices are present.
- **Exceptions.** Any failed or untested item is listed as an exception rather
  than omitted.

Until such a report exists for a specific release, that release is **not
externally audited**. The scripts and documents here are intended to make an
audit possible; they are not a substitute for one.
