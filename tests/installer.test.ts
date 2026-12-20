import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

describe.skipIf(process.platform === 'win32')('terminal installer', () => {
  let home: string;
  const payload = '#!/bin/bash\nexit 0\n';
  const digest = createHash('sha256').update(payload).digest('hex');
  const script = readFileSync('site/install.sh', 'utf8').replace(
    /hash=[0-9a-f]{64}/g,
    'hash=' + digest,
  );
  const run = (data = payload, display = false) =>
    spawnSync('bash', [], {
      input: script,
      env: {
        HOME: home,
        PATH: home + ':' + process.env.PATH,
        DATA: data,
        ...(display ? { DISPLAY: ':99' } : {}),
      },
      encoding: 'utf8',
    });
  const command = (name: string, body: string) =>
    writeFileSync(join(home, name), '#!/bin/bash\n' + body + '\n', { mode: 0o755 });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'loom-installer-'));
    command('curl', 'printf "%s" "$DATA" > "${!#}"');
    command('uname', 'if [ "$1" = -s ]; then echo Linux; else echo x86_64; fi');
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  test('Linux rejects incomplete downloads and preserves an unrelated executable', () => {
    const path = join(home, '.local/bin/loom');
    expect(run('short').status).not.toBe(0);
    expect(existsSync(path)).toBe(false);
    expect(run().status).toBe(0);
    expect(statSync(path).mode & 0o111).toBeTruthy();
    const entry = join(home, '.local/share/applications/org.loom.workspace.desktop');
    expect(readFileSync(entry, 'utf8')).toContain(`Exec="${path}"`);
    expect(run().status).toBe(0);
    writeFileSync(path, 'another tool');
    expect(run().status).not.toBe(0);
    expect(readFileSync(path, 'utf8')).toBe('another tool');
  });

  test('Linux reports when the installed app exits during startup', () => {
    const result = run(payload, true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('it could not start');
  });

  test.each(['arm64', 'x86_64'])('Mac %s checks the ZIP and app before installation', (arch) => {
    command('uname', `if [ "$1" = -s ]; then echo Darwin; else echo ${arch}; fi`);
    command(
      'ditto',
      'mkdir -p Loom.app/Contents/MacOS && touch Loom.app/Contents/MacOS/Loom && chmod +x Loom.app/Contents/MacOS/Loom',
    );
    command('codesign', 'exit 1');
    command('open', 'echo "$1" > "$HOME/opened"');
    const path = join(home, 'Applications/Loom.app');
    expect(run().status).not.toBe(0);
    expect(existsSync(path)).toBe(false);
    command('codesign', 'exit 0');
    expect(run('short').status).not.toBe(0);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(join(home, 'opened'))).toBe(false);
    expect(run().status).toBe(0);
    expect(readFileSync(join(home, 'opened'), 'utf8').trim()).toBe(path);
    expect(existsSync(join(path, 'Contents/MacOS/Loom'))).toBe(true);
    expect(run().status).not.toBe(0);
    expect(existsSync(join(path, 'Loom.app'))).toBe(false);
  });
});
