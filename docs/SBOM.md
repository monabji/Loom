# SBOM

Loom can generate a Software Bill of Materials in SPDX 2.3 JSON from
`package-lock.json`. The SBOM lists the npm dependency graph, versions, declared
licenses, package URLs and registry checksums where the lockfile has them. It
is generated locally and never uses the network.

The generator is [scripts/sbom.mjs](../scripts/sbom.mjs). It reads the lockfile
only; it does not inspect `node_modules`, run npm, or contact a registry.

## Generate

From the repository root:

```sh
node scripts/sbom.mjs
```

With no `--output`, the file is written to `release/loom-sbom.spdx.json` when a
`release/` directory exists, otherwise to `loom-sbom.spdx.json` in the current
directory. For a release, use a versioned name:

```sh
VERSION="$(node -p "require('./package.json').version")"
node scripts/sbom.mjs --output "release/Loom-${VERSION}.spdx.json"
```

The command prints the package count, including the root package:

```text
Wrote 469 packages (including root loom@0.2.1) to /path/to/release/Loom-0.2.1.spdx.json
```

Set `SOURCE_DATE_EPOCH` to make the timestamp reproducible. With the same
lockfile and timestamp, repeated runs are byte-identical: packages are sorted
by their lockfile path, relationships follow that order, and the document
namespace is derived from the SHA-256 of `package-lock.json`.

```sh
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" \
  node scripts/sbom.mjs --output "release/Loom-${VERSION}.spdx.json"
```

The generator requires lockfile version 3 with a `packages` map. It exits
non-zero with a clear message for a missing or unparsable lockfile, a lockfile
without `packages`, an invalid `SOURCE_DATE_EPOCH`, or a write failure.

## Inspect

Use `jq` or Node. The SBOM is ordinary JSON; no network or special tool is
needed.

```sh
SBOM="release/Loom-0.2.1.spdx.json"

jq '.spdxVersion, .name, (.packages | length)' "$SBOM"
jq -r '.packages[] | [.name, (.versionInfo // ""), .licenseDeclared] | @tsv' "$SBOM" | head
jq -r '.packages[] | select(.name == "electron" or .name == "loom")' "$SBOM"
jq -r '.packages[].externalRefs[]?.referenceLocator' "$SBOM" | head
```

Check the root package and a known dependency:

```sh
jq '.packages[] | select(.name == "loom")' "$SBOM"
jq '.packages[] | select(.name == "zod")' "$SBOM"
```

A package entry has this shape:

```json
{
  "name": "zod",
  "SPDXID": "SPDXRef-Package-0469-zod",
  "downloadLocation": "https://registry.npmjs.org/zod/-/zod-4.6.7.tgz",
  "filesAnalyzed": false,
  "licenseConcluded": "NOASSERTION",
  "licenseDeclared": "MIT",
  "copyrightText": "NOASSERTION",
  "externalRefs": [
    {
      "referenceCategory": "PACKAGE-MANAGER",
      "referenceType": "purl",
      "referenceLocator": "pkg:npm/zod@4.6.7"
    }
  ],
  "versionInfo": "4.6.7",
  "checksums": [{ "algorithm": "SHA512", "checksumValue": "<lowercase hex>" }]
}
```

The exact SPDX ID suffix depends on the sorted position in the lockfile. Do not
hard-code IDs in other tooling; select packages by `name` and `versionInfo`.

No SPDX validator is bundled because the generator must work offline with only
Node. If a validator such as `pyspdxtools` is already installed, run it as an
extra check; absence of a validator is not a reason to skip inspection.

## Attach to a release

Use the versioned asset name `Loom-<version>.spdx.json` and publish a checksum
next to it:

```sh
(cd release && sha256sum "Loom-${VERSION}.spdx.json" > "Loom-${VERSION}.spdx.json.sha256")
```

Add both files to the GitHub release, list them in the release notes, and
record the SBOM hash in `Loom-<version>.build-manifest.json`. The full asset
list and ordering are in [RELEASE-INTEGRITY.md](RELEASE-INTEGRITY.md).
`scripts/verify-release.mjs` reports `Loom-<version>.spdx.json` when it sits
next to the AppImage.

The SBOM is currently a separate release asset. It is not embedded in the
AppImage, and it does not replace the GPL-3.0-or-later source obligation or the
third-party notices bundled in the application. The automated release workflow
generates and attaches the SBOM and its SHA-256 file; the optional Ed25519
signature is added when a release signing key is configured.

## SPDX mapping

| Lockfile field           | SPDX field          | Notes                                                                                   |
| ------------------------ | ------------------- | --------------------------------------------------------------------------------------- |
| `packages` key           | package `name`      | Root `""` becomes the `loom` package; nested paths become the package name              |
| `version`                | `versionInfo`       | Omitted when the lockfile has no version                                                |
| `license`                | `licenseDeclared`   | Copied as-is; `NOASSERTION` when missing                                                |
| `integrity`              | `checksums`         | SRI base64 decoded and written as lowercase hex; `SHA512`, `SHA384`, `SHA256` or `SHA1` |
| `resolved`               | `downloadLocation`  | `NOASSERTION` when absent                                                               |
| package path and version | `externalRefs` purl | `pkg:npm/<name>@<version>`, scoped names use `%40scope/name`                            |
| root entry               | root package        | Always included, even if the `packages` map lacks the `""` key                          |
| every package            | `relationships`     | `SPDXRef-DOCUMENT DESCRIBES <package>`                                                  |

The document uses `SPDX-2.3`, `CC0-1.0` as its data license, and
`filesAnalyzed: false` for every package. `licenseConcluded` and
`copyrightText` are `NOASSERTION` because the generator does not read license
files, source headers or copyright notices.

## Caveats for npm licenses

Treat `licenseDeclared` as best-effort metadata, not a legal conclusion or a
validated SPDX expression.

- npm's `license` field is free-form. It can contain non-SPDX identifiers
  (`BSD`), legacy forms (`(MIT AND BSD)`) or valid expressions with unusual
  spacing. The generator copies the string verbatim so downstream users can see
  what npm recorded; it does not silently rewrite licenses.
- Some packages omit `license` entirely. Those entries use `NOASSERTION`. An
  absent license is not the same as a permissive license.
- Dual licensing is not resolved. A value such as `MIT OR Apache-2.0` means the
  consumer may choose; the SBOM does not decide which option applies to Loom.
- The SBOM does not include license texts, notice files, copyright statements
  or per-file license headers. Use the packaged `resources/notices/` files and
  the upstream package sources for compliance review.
- Registry checksums are hashes of the published npm tarball from the
  lockfile's `integrity` value, not hashes of the files installed on disk. Git,
  file and workspace dependencies may have no checksum.
- The lockfile includes development, optional and platform-specific packages
  that are not necessarily present in the shipped AppImage. The SBOM is a
  dependency inventory, not a file-level manifest of the built application.
- The Electron runtime and other binaries bundled by electron-builder are not
  fully represented beyond their npm package entries. Native binaries and the
  application's own source files are outside this package-level SBOM.
- Package names are derived from `node_modules` paths (or an explicit `name`
  when present). Aliased installs can make the path name differ from the
  upstream package name; the current tree has no such aliases.

These limits are why an external audit must review the SBOM against the actual
distribution rather than accepting the file's presence as proof of license
compliance.
