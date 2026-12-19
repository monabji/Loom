import { constants, promises as fs } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { findExecutable, runTool } from '../latex/tools';

// AppImages launched by the desktop do not inherit interactive shell initialization.
// Keep PATH precedence and share the same search path with e.g. #!/usr/bin/env node
// wrappers. Never source shell files, scan the paper folder or change process.env.
export function harnessEnvironment(name: import('../../contracts/agent').HarnessKind) {
  const home = homedir();
  const directories = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  if (process.platform !== 'win32' && isAbsolute(home) && !home.includes(delimiter)) {
    if (name === 'opencode') directories.push(join(home, '.opencode/bin'));
    directories.push(
      join(home, '.local/bin'),
      join(home, '.npm-global/bin'),
      join(home, '.bun/bin'),
      join(home, '.volta/bin'),
      '/usr/local/bin',
    );
    if (process.platform === 'darwin') directories.push('/opt/homebrew/bin');
  }
  return { PATH: [...new Set(directories)].join(delimiter) };
}

export async function harnessExecutable(
  name: import('../../contracts/agent').HarnessKind,
  override?: string,
): Promise<string | null> {
  if (!override) return findExecutable(name, harnessEnvironment(name).PATH);
  if (!isAbsolute(override))
    throw new Error(
      'Use the full absolute path to the agent executable, or leave it empty for automatic detection.',
    );
  try {
    await fs.access(override, constants.X_OK);
    if ((await fs.stat(override)).isFile()) return override;
  } catch {
    /* Report one actionable error without exposing native command output. */
  }
  throw new Error(
    'The agent executable is not accessible. Check the binary path in Runtime settings.',
  );
}

// Version banners are for display only. A working wrapper can reject --version,
// print a nightly label, or report a different version than its running server.
export function displayVersion(value: unknown) {
  return typeof value === 'string'
    ? (value.match(/\d+\.\d+\.\d+(?:[-+][\w.-]+)?/)?.[0].slice(0, 100) ?? 'Unknown')
    : 'Unknown';
}

export async function detectHarness(
  name: import('../../contracts/agent').HarnessKind,
  override?: string,
) {
  let executable: string | null;
  try {
    executable = await harnessExecutable(name, override);
  } catch {
    return { installed: false, version: 'Binary path unavailable', executable: null };
  }
  if (!executable) return { installed: false, version: 'Not installed', executable: null };
  const result = await runTool(executable, ['--version'], {
    timeoutMs: 5000,
    maxOutputBytes: 4096,
    env: harnessEnvironment(name),
  }).catch(() => null);
  return {
    installed: true,
    version: displayVersion(result?.code === 0 ? result.output : null),
    executable,
  };
}
