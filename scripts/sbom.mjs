#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const USAGE = `Generate an SPDX 2.3 JSON SBOM from package-lock.json.

Usage:
  node scripts/sbom.mjs [--output <path>]

Options:
  --output <path>  Write the SBOM to <path>.
                   Default: release/loom-sbom.spdx.json when release/ exists,
                   otherwise loom-sbom.spdx.json in the current directory.
  -h, --help       Show this help.

The generator reads package-lock.json only. It does not use the network and
does not install anything.
`;

const CHECKSUM_ALGORITHMS = new Map([
  ['sha512', 'SHA512'],
  ['sha384', 'SHA384'],
  ['sha256', 'SHA256'],
  ['sha1', 'SHA1'],
]);

const CHECKSUM_ORDER = new Map([
  ['SHA512', 0],
  ['SHA384', 1],
  ['SHA256', 2],
  ['SHA1', 3],
]);

const CHECKSUM_BYTES = new Map([
  ['SHA512', 64],
  ['SHA384', 48],
  ['SHA256', 32],
  ['SHA1', 20],
]);

function usageError(message) {
  console.error(`sbom: ${message}\n`);
  process.stderr.write(USAGE);
  process.exit(1);
}

function parseArgs(argv) {
  let output = null;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--help' || argument === '-h') {
      process.stdout.write(USAGE);
      process.exit(0);
    }

    if (argument === '--output' || argument === '-o') {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) {
        usageError(`${argument} requires a path`);
      }
      output = value;
      index += 1;
      continue;
    }

    if (argument.startsWith('--output=')) {
      const value = argument.slice('--output='.length);
      if (!value) {
        usageError('--output requires a path');
      }
      output = value;
      continue;
    }

    usageError(`unknown argument: ${argument}`);
  }

  return { output };
}

function defaultOutputPath() {
  const releaseDirectory = path.resolve('release');
  try {
    if (existsSync(releaseDirectory) && statSync(releaseDirectory).isDirectory()) {
      return path.join(releaseDirectory, 'loom-sbom.spdx.json');
    }
  } catch {
    // Fall through to the working directory.
  }
  return path.resolve('loom-sbom.spdx.json');
}

function packageNameFromPath(packagePath) {
  const normalized = packagePath.replaceAll('\\', '/');
  const marker = 'node_modules/';
  const index = normalized.lastIndexOf(marker);
  if (index === -1) {
    return normalized || null;
  }
  return normalized.slice(index + marker.length);
}

function encodePurlSegment(value) {
  return encodeURIComponent(value);
}

function npmPackageUrl(name, version) {
  const segments = name.split('/').map((segment, index) => {
    if (index === 0 && segment.startsWith('@')) {
      return `%40${encodePurlSegment(segment.slice(1))}`;
    }
    return encodePurlSegment(segment);
  });
  const encodedName = segments.join('/');
  return version
    ? `pkg:npm/${encodedName}@${encodePurlSegment(version)}`
    : `pkg:npm/${encodedName}`;
}

function sanitizeSpdxId(value) {
  const sanitized = value
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
  return sanitized.slice(0, 72) || 'package';
}

function declaredLicense(entry) {
  const value = entry.license;
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  if (Array.isArray(value)) {
    const licenses = value.filter((item) => typeof item === 'string' && item.trim());
    if (licenses.length > 0) {
      return licenses.join(' OR ');
    }
  }
  if (value && typeof value === 'object' && typeof value.type === 'string' && value.type.trim()) {
    return value.type.trim();
  }
  return 'NOASSERTION';
}

function checksumsFromIntegrity(integrity) {
  if (typeof integrity !== 'string') {
    return [];
  }

  const byAlgorithm = new Map();
  for (const token of integrity.trim().split(/\s+/)) {
    const match = /^(sha\d+)-([A-Za-z0-9+/=]+)$/.exec(token);
    if (!match) {
      continue;
    }
    const algorithm = CHECKSUM_ALGORITHMS.get(match[1]);
    if (!algorithm || byAlgorithm.has(algorithm)) {
      continue;
    }
    const digest = Buffer.from(match[2], 'base64');
    if (digest.length !== CHECKSUM_BYTES.get(algorithm)) {
      continue;
    }
    byAlgorithm.set(algorithm, {
      algorithm,
      checksumValue: digest.toString('hex'),
    });
  }

  return [...byAlgorithm.values()].sort(
    (left, right) => CHECKSUM_ORDER.get(left.algorithm) - CHECKSUM_ORDER.get(right.algorithm),
  );
}

function creationTimestamp() {
  const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;
  if (sourceDateEpoch !== undefined) {
    if (!/^\d+$/.test(sourceDateEpoch)) {
      usageError('SOURCE_DATE_EPOCH must be an integer number of seconds');
    }
    const date = new Date(Number(sourceDateEpoch) * 1000);
    if (Number.isNaN(date.getTime())) {
      usageError('SOURCE_DATE_EPOCH is outside the supported date range');
    }
    return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const { output } = parseArgs(process.argv.slice(2));
const lockPath = path.resolve('package-lock.json');

if (!existsSync(lockPath)) {
  usageError(`package-lock.json not found at ${lockPath}`);
}

let lock;
try {
  lock = JSON.parse(readFileSync(lockPath, 'utf8'));
} catch (error) {
  usageError(`could not parse ${lockPath}: ${error.message}`);
}

if (
  lock?.lockfileVersion !== 3 ||
  !lock.packages ||
  typeof lock.packages !== 'object' ||
  Array.isArray(lock.packages) ||
  !Object.hasOwn(lock.packages, '') ||
  Object.values(lock.packages).some(
    (entry) => !entry || typeof entry !== 'object' || Array.isArray(entry),
  )
) {
  usageError('package-lock.json must contain a lockfileVersion 3 "packages" map');
}

const rootEntry = lock.packages[''];
const rootName = rootEntry.name || lock.name || path.basename(process.cwd());
const rootVersion = rootEntry.version || lock.version || null;
const outputPath = path.resolve(output ?? defaultOutputPath());

const entries = Object.entries(lock.packages);
entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

const packages = entries.map(([packagePath, entry], index) => {
  const fallbackName = packageNameFromPath(packagePath);
  const name = entry.name || fallbackName || rootName;
  const version = entry.version || null;
  const checksum = checksumsFromIntegrity(entry.integrity);
  const spdxId = `SPDXRef-Package-${String(index + 1).padStart(4, '0')}-${sanitizeSpdxId(name)}`;

  const spdxPackage = {
    name,
    SPDXID: spdxId,
    downloadLocation:
      typeof entry.resolved === 'string' && entry.resolved.trim()
        ? entry.resolved.trim()
        : 'NOASSERTION',
    filesAnalyzed: false,
    licenseConcluded: 'NOASSERTION',
    licenseDeclared: declaredLicense(entry),
    copyrightText: 'NOASSERTION',
    externalRefs: [
      {
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: npmPackageUrl(name, version),
      },
    ],
  };

  if (version) {
    spdxPackage.versionInfo = version;
  }
  if (checksum.length > 0) {
    spdxPackage.checksums = checksum;
  }

  return spdxPackage;
});

const lockfileHash = createHash('sha256').update(readFileSync(lockPath)).digest('hex');
const documentNamespace = `https://spdx.org/spdxdocs/${encodePurlSegment(rootName)}${
  rootVersion ? `-${encodePurlSegment(rootVersion)}` : ''
}-${lockfileHash}`;

const document = {
  SPDXID: 'SPDXRef-DOCUMENT',
  spdxVersion: 'SPDX-2.3',
  creationInfo: {
    created: creationTimestamp(),
    creators: ['Tool: loom-sbom.mjs', 'Organization: Loom contributors'],
  },
  name: rootVersion ? `${rootName}-${rootVersion}` : rootName,
  dataLicense: 'CC0-1.0',
  documentNamespace,
  packages,
  relationships: packages.map((spdxPackage) => ({
    spdxElementId: 'SPDXRef-DOCUMENT',
    relationshipType: 'DESCRIBES',
    relatedSpdxElement: spdxPackage.SPDXID,
  })),
};

try {
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`);
} catch (error) {
  usageError(`could not write ${outputPath}: ${error.message}`);
}

console.log(
  `Wrote ${packages.length} packages (including root ${rootName}${
    rootVersion ? `@${rootVersion}` : ''
  }) to ${outputPath}`,
);
