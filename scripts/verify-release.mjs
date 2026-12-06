#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const USAGE = `Verify a Loom AppImage with its SHA-256 file, an optional detached
Ed25519 signature, and report a nearby SBOM when one is present.

Usage:
  node scripts/verify-release.mjs <AppImage> [options]

Options:
  --sha256 <file>      SHA-256 file. Default: <AppImage>.sha256
  --signature <file>   Detached Ed25519 signature.
                       Default: <AppImage>.sig when that file exists
  --public-key <file>  PEM Ed25519 public key used to verify --signature
  --sbom <file>        SBOM file to report. Default: loom-sbom.spdx.json or
                       <AppImage without .AppImage>.spdx.json next to the AppImage
  -h, --help           Show this help

Exit codes:
  0  Every requested check passed. An automatically detected signature is
     skipped when no public key is given.
  1  Checksum mismatch or invalid signature.
  2  Usage error, missing file, unsupported key, or an openssl problem.

No network access is used. Signature verification requires OpenSSL 3 or newer.
`;

const VALUE_OPTIONS = new Map([
  ['--sha256', 'sha256'],
  ['--signature', 'signature'],
  ['--public-key', 'publicKey'],
  ['--sbom', 'sbom'],
]);

function usageError(message) {
  console.error(`verify-release: ${message}\n`);
  process.stderr.write(USAGE);
  process.exit(2);
}

function requireFile(filePath, label) {
  try {
    if (statSync(filePath).isFile()) {
      return;
    }
  } catch {
    usageError(`${label} not found: ${filePath}`);
  }
  usageError(`${label} is not a regular file: ${filePath}`);
}

function parseArgs(argv) {
  const options = {
    appImage: null,
    sha256: null,
    signature: null,
    publicKey: null,
    sbom: null,
  };
  const positionals = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--help' || argument === '-h') {
      process.stdout.write(USAGE);
      process.exit(0);
    }

    let optionName = argument;
    let value = null;
    const equalsIndex = argument.indexOf('=');
    if (argument.startsWith('--') && equalsIndex !== -1) {
      optionName = argument.slice(0, equalsIndex);
      value = argument.slice(equalsIndex + 1);
    }

    if (VALUE_OPTIONS.has(optionName)) {
      if (value === null) {
        value = argv[index + 1];
        if (!value || value.startsWith('-')) {
          usageError(`${optionName} requires a value`);
        }
        index += 1;
      }
      if (!value) {
        usageError(`${optionName} requires a value`);
      }
      options[VALUE_OPTIONS.get(optionName)] = value;
      continue;
    }

    if (argument.startsWith('-')) {
      usageError(`unknown option: ${argument}`);
    }
    positionals.push(argument);
  }

  if (positionals.length === 0) {
    usageError('an AppImage path is required');
  }
  if (positionals.length > 1) {
    usageError('only one AppImage path may be given');
  }

  options.appImage = path.resolve(positionals[0]);
  return options;
}

function parseChecksumFile(contents, targetName, checksumPath) {
  const candidates = [];

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const gnu = /^([0-9a-fA-F]{64})(?:[ \t]+\*?(.+))?$/.exec(line);
    if (gnu) {
      candidates.push({
        hash: gnu[1].toLowerCase(),
        file: gnu[2] ? gnu[2].trim() : null,
      });
      continue;
    }

    const bsd = /^SHA256\s*\((.+)\)\s*=\s*([0-9a-fA-F]{64})$/i.exec(line);
    if (bsd) {
      candidates.push({
        hash: bsd[2].toLowerCase(),
        file: bsd[1].trim(),
      });
    }
  }

  if (candidates.length === 0) {
    usageError(`no SHA-256 entry found in ${checksumPath}`);
  }

  const matching = candidates.filter((candidate) => {
    if (!candidate.file) {
      return true;
    }
    return path.basename(candidate.file.replaceAll('\\', '/')) === targetName;
  });

  if (matching.length === 1) {
    return matching[0].hash;
  }

  if (matching.length > 1) {
    const hashes = new Set(matching.map((candidate) => candidate.hash));
    if (hashes.size === 1) {
      return matching[0].hash;
    }
    usageError(`checksum file has conflicting entries for ${targetName}`);
  }

  // A one-line checksum file remains useful when a download was renamed.
  if (candidates.length === 1) {
    return candidates[0].hash;
  }

  usageError(`no SHA-256 entry for ${targetName} in ${checksumPath}`);
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function openssl(args, encoding = 'utf8') {
  const result = spawnSync('openssl', args, {
    encoding,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (result.error) {
    if (result.error.code === 'ENOENT') {
      usageError('openssl was not found in PATH');
    }
    usageError(`could not run openssl: ${result.error.message}`);
  }

  return result;
}

function opensslMessage(result) {
  const stderr = result.stderr.toString().trim();
  const stdout = result.stdout.toString().trim();
  return stderr || stdout || `openssl exited with status ${result.status}`;
}

function ed25519Fingerprint(publicKeyPath) {
  const text = openssl(['pkey', '-pubin', '-in', publicKeyPath, '-noout', '-text']);
  if (text.status !== 0) {
    usageError(`cannot read public key ${publicKeyPath}: ${opensslMessage(text)}`);
  }
  if (!/ED25519/i.test(text.stdout)) {
    usageError(`public key is not Ed25519: ${publicKeyPath}`);
  }

  const der = openssl(['pkey', '-pubin', '-in', publicKeyPath, '-outform', 'DER'], 'buffer');
  if (der.status !== 0) {
    usageError(`cannot export public key ${publicKeyPath}: ${opensslMessage(der)}`);
  }

  return createHash('sha256').update(der.stdout).digest('hex');
}

function verifySignature(appImage, signaturePath, publicKeyPath) {
  const fingerprint = ed25519Fingerprint(publicKeyPath);
  const result = openssl([
    'pkeyutl',
    '-verify',
    '-pubin',
    '-inkey',
    publicKeyPath,
    '-rawin',
    '-in',
    appImage,
    '-sigfile',
    signaturePath,
  ]);

  if (result.status !== 0) {
    console.error(`Signature: FAIL (sha256:${fingerprint})`);
    console.error(opensslMessage(result));
    console.error('Release verification failed.');
    process.exit(1);
  }

  console.log(`Signature: PASS Ed25519 (sha256:${fingerprint})`);
}

function findSbom(appImage, explicitPath) {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    requireFile(resolved, 'SBOM');
    return resolved;
  }

  const directory = path.dirname(appImage);
  const baseName = path.basename(appImage);
  const candidates = [
    path.join(directory, 'loom-sbom.spdx.json'),
    path.join(directory, `${baseName}.spdx.json`),
    path.join(directory, `${baseName.replace(/\.AppImage$/i, '')}.spdx.json`),
  ];

  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Optional artifact: keep looking.
    }
  }

  return null;
}

const options = parseArgs(process.argv.slice(2));
const appImage = options.appImage;
requireFile(appImage, 'AppImage');

const checksumPath = path.resolve(options.sha256 ?? `${appImage}.sha256`);
requireFile(checksumPath, 'checksum file');

console.log(`AppImage: ${appImage}`);
console.log(`Checksum file: ${checksumPath}`);

let expectedChecksum;
try {
  expectedChecksum = parseChecksumFile(
    readFileSync(checksumPath, 'utf8'),
    path.basename(appImage),
    checksumPath,
  );
} catch (error) {
  usageError(`could not read ${checksumPath}: ${error.message}`);
}

let actualChecksum;
try {
  actualChecksum = await sha256File(appImage);
} catch (error) {
  usageError(`could not read ${appImage}: ${error.message}`);
}
if (actualChecksum !== expectedChecksum) {
  console.error(`Checksum: FAIL expected ${expectedChecksum}, got ${actualChecksum}`);
  console.error('Release verification failed.');
  process.exit(1);
}
console.log(`Checksum: PASS sha256:${actualChecksum}`);

let signaturePath = options.signature ? path.resolve(options.signature) : null;
if (signaturePath) {
  requireFile(signaturePath, 'signature');
} else {
  const defaultSignature = `${appImage}.sig`;
  if (existsSync(defaultSignature)) {
    signaturePath = defaultSignature;
  }
}

if (options.signature || options.publicKey) {
  if (!signaturePath) {
    usageError('signature verification requested but no signature file was found');
  }
  if (!options.publicKey) {
    usageError('--signature requires --public-key');
  }
}

if (signaturePath && options.publicKey) {
  const publicKeyPath = path.resolve(options.publicKey);
  requireFile(publicKeyPath, 'public key');
  console.log(`Signature file: ${signaturePath}`);
  console.log(`Public key: ${publicKeyPath}`);
  verifySignature(appImage, signaturePath, publicKeyPath);
} else if (signaturePath) {
  console.log(`Signature: SKIP (found ${signaturePath}; pass --public-key to verify)`);
} else {
  console.log('Signature: SKIP (no detached signature file)');
}

const sbomPath = findSbom(appImage, options.sbom);
if (sbomPath) {
  console.log(`SBOM: ${sbomPath}`);
} else {
  console.log('SBOM: not present (optional)');
}

console.log('\nRelease verification passed.');
