import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'loom-release-'));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const image = 'Loom-1.0.0.AppImage';
const sbom = 'loom-sbom.spdx.json';
function write(name: string, contents: string | Buffer) {
  writeFileSync(join(cwd, name), contents);
}
function artifact(name: string, contents: string) {
  write(name, contents);
  write(name + '.sha256', createHash('sha256').update(contents).digest('hex') + '  ' + name + '\n');
}
function run(script: string, ...args: string[]) {
  return spawnSync(process.execPath, [resolve('scripts', script + '.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SOURCE_DATE_EPOCH: '1' },
  });
}
const verify = (...args: string[]) => run('verify-release', image, ...args);

test('a checksum naming a different download cannot verify this image', () => {
  artifact('other', 'bytes');
  write(image, 'bytes');
  expect(verify('--sha256', 'other.sha256').status).toBe(2);
  artifact(image, 'bytes');
  expect(verify().status).toBe(0);
  write(image, 'changed');
  expect(verify().status).toBe(1);
});

test('detects SBOM corruption and requires a checksum for an explicit SBOM', () => {
  artifact(image, 'bytes');
  write(sbom, '{}');
  expect(verify('--sbom', sbom).status).toBe(2);
  artifact(sbom, '{}');
  expect(verify('--sbom', sbom).stdout).toContain('SBOM checksum: PASS');
  write(sbom, 'changed');
  expect(verify().status).toBe(1);
});

test('verifies the detached Ed25519 signature independently of the checksum', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  write('key.pem', publicKey.export({ format: 'pem', type: 'spki' }));
  artifact(image, 'bytes');
  const check = () => verify('--public-key', 'key.pem');
  expect(check().status).toBe(2);
  write(image + '.sig', sign(null, Buffer.from('bytes'), privateKey));
  expect(check().status).toBe(0);
  artifact(image, 'different bytes');
  expect(check().status).toBe(1);
});

test('requires a v3 lockfile with a root and produces a stable inventory', () => {
  const packages = {
    '': { name: 'loom', version: '1.0.0' },
    'node_modules/@scope/example': { version: '2.0.0' },
  };
  const generate = () => run('sbom', '--output', sbom);
  for (const lock of [
    { lockfileVersion: 2, packages },
    { lockfileVersion: 3, packages: [] },
    { lockfileVersion: 3, packages: {} },
  ]) {
    write('package-lock.json', JSON.stringify(lock));
    expect(generate().status).toBe(1);
  }
  write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages }));
  expect(generate().status).toBe(0);
  const contents = () => readFileSync(join(cwd, sbom), 'utf8');
  const first = contents();
  expect(JSON.parse(first).packages).toHaveLength(2);
  expect(first).toContain('pkg:npm/%40scope/example@2.0.0');
  expect(generate().status).toBe(0);
  expect(contents()).toBe(first);
});

test('checks the version, file and digest in both Linux update metadata formats', () => {
  artifact(image, 'bytes');
  const sha512 = createHash('sha512').update('bytes').digest('base64');
  const file = { url: image, size: 5, sha512 };
  const metadata = { version: '1.0.0', path: image, sha512, files: [file] };
  const check = (patch: object) => {
    write('latest-linux.yml', JSON.stringify({ ...metadata, ...patch }));
    return verify('--metadata', 'latest-linux.yml').status;
  };
  expect(check({})).toBe(0);
  for (const patch of [
    { version: '1.0.1' },
    { path: 'other' },
    { sha512: 'bad' },
    { files: [{ ...file, size: 6 }] },
    { files: [{ ...file, sha512: 'bad' }] },
    { files: [file, file] },
  ])
    expect(check(patch)).toBe(1);
});
