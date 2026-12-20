import { spawn } from 'node:child_process';
import { promises as fs, constants } from 'node:fs';
import { delimiter, join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { toolNames, type BuildState } from '../../contracts/latex';

export type Tool = BuildState['tools'][number] & { executable: string | null };
/** Keep the beginning (first errors) and end (final status) of long tool output. */
export function boundedOutput(value: string, limit = 140000): string {
  if (value.length <= limit) return value;
  const marker = '\n… [output truncated] …\n';
  const head = Math.floor(limit * 0.3);
  return value.slice(0, head) + marker + value.slice(-(limit - head - marker.length));
}
// The small supervisor owns the entire native process group. A separate, always
// drained ownership pipe detects owner death even when tool stdin is backpressured.
const supervisor = `
const {spawn}=require('node:child_process');
const {Socket}=require('node:net');
const owner=new Socket({fd:3,readable:true,writable:false});
// For one-shot agents, wait for durable PID registration before running any CLI code.
if(process.env.LOOM_WAIT_FOR_OWNER==='1'){
  owner.once('data',start);
  owner.on('end',()=>owner.destroy());
  owner.on('error',()=>owner.destroy());
}else start();
function start(){
delete process.env.LOOM_WAIT_FOR_OWNER;
const child=spawn(process.argv[1],process.argv.slice(2),{stdio:['pipe','pipe','pipe'],detached:process.platform!=='win32',windowsHide:true});
let ending=false;
function kill(signal){try{if(process.platform==='win32')child.kill(signal);else process.kill(-child.pid,signal)}catch{}}
function stop(){if(ending)return;ending=true;if(process.platform==='win32'){try{spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'}).on('error',()=>{})}catch{}}kill('SIGTERM');setTimeout(()=>kill('SIGKILL'),500).unref()}
owner.on('end',stop);owner.on('error',stop);owner.resume();
child.stdin.on('error',stop);
process.stdout.on('error',stop);process.stderr.on('error',stop);
child.stdout.pipe(process.stdout);child.stderr.pipe(process.stderr);
process.stdin.pipe(child.stdin);if(process.env.LOOM_PIPE_INPUT!=='1')process.stdin.on('end',stop);process.on('SIGTERM',stop);process.on('SIGINT',stop);
child.on('error',e=>{process.stderr.write(e.message);process.exit(127)});
// Descendants can keep inherited output pipes open, preventing close.
child.once('exit',()=>kill('SIGKILL'));
child.on('close',code=>{process.exitCode=code===null?130:code;owner.destroy();process.stdin.destroy()});
}
`;
export function spawnOwnedTool(
  executable: string,
  args: string[],
  cwd?: string,
  env?: NodeJS.ProcessEnv,
) {
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    LOOM_PIPE_INPUT: undefined,
    LOOM_WAIT_FOR_OWNER: undefined,
    ...env,
    ELECTRON_RUN_AS_NODE: '1',
  };
  environment.PATH = (environment.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter);
  return spawn(process.execPath, ['-e', supervisor, executable, ...args], {
    cwd,
    env: environment,
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}
export function runTool(
  executable: string,
  args: string[],
  options: {
    cwd?: string;
    signal?: AbortSignal;
    input?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
    env?: NodeJS.ProcessEnv;
    registerSupervisor?: (pid: number) => void;
    onStdout?: (chunk: string) => void;
    onOutput?: (chunk: string) => void;
  } = {},
): Promise<{ code: number; output: string; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('Operation cancelled.'));
      return;
    }
    const child = spawnOwnedTool(executable, args, options.cwd, {
      ...options.env,
      LOOM_PIPE_INPUT: options.input === undefined ? undefined : '1',
      LOOM_WAIT_FOR_OWNER: options.registerSupervisor ? '1' : undefined,
    });
    if (options.registerSupervisor) {
      const owner = child.stdio[3];
      child.once('error', reject);
      owner?.on('error', () => {});
      try {
        if (!child.pid || !owner || !('write' in owner))
          throw new Error('Agent supervisor unavailable.');
        options.registerSupervisor(child.pid);
        owner.write('start');
      } catch (error) {
        owner?.destroy();
        child.stdin.destroy();
        reject(error);
        return;
      }
    }
    if (options.input !== undefined) {
      child.stdin.on('error', () => {});
      child.stdin.end(options.input);
    }
    let output = '',
      stdout = '',
      stderr = '',
      timedOut = false;
    const append = (stream: 'stdout' | 'stderr') => (bytes: Buffer) => {
      const text = bytes.toString('utf8');
      const limit = options.maxOutputBytes ?? 140000;
      output = boundedOutput(output + text, limit);
      if (stream === 'stdout') stdout = boundedOutput(stdout + text, limit);
      else stderr = boundedOutput(stderr + text, limit);
      options.onOutput?.(text);
    };
    child.stdout.setEncoding('utf8');
    if (options.onStdout) child.stdout.on('data', options.onStdout);
    child.stdout.on('data', append('stdout'));
    child.stderr.on('data', append('stderr'));
    const cancel = () =>
      options.input === undefined ? child.stdin.end() : child.stdio[3]?.destroy();
    // A zero or negative timeout means no wall-clock guard. Builds use this so
    // a long thesis is never killed by a Loom-imposed compile timer; the user
    // can still cancel, and the process supervisor owns the child process tree.
    const timer =
      options.timeoutMs === 0
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            cancel();
          }, options.timeoutMs ?? 120000);
    options.signal?.addEventListener('abort', cancel, { once: true });
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    };
    child.once('error', (e) => {
      cleanup();
      reject(e);
    });
    child.once('close', (code) => {
      cleanup();
      if (timedOut)
        reject(new Error('Tool timed out. Check the build log and local tool installation.'));
      else resolve({ code: code ?? 130, output, stdout, stderr });
    });
  });
}
async function executableIn(name: string, directories: string[]): Promise<string | null> {
  for (const directory of directories) {
    if (!isAbsolute(directory)) continue; // Never execute a project-local program via PATH=.
    const candidate = join(directory, process.platform === 'win32' ? name + '.exe' : name);
    try {
      await fs.access(candidate, constants.X_OK);
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch {
      /* Continue detection. */
    }
  }
  return null;
}
export async function findExecutable(
  name: string,
  searchPath = process.env.PATH ?? '',
): Promise<string | null> {
  return executableIn(name, searchPath.split(delimiter));
}
const executableNames: Partial<Record<(typeof toolNames)[number], string>> = {
  veraPDF: 'verapdf',
};
function executableName(name: (typeof toolNames)[number]): string {
  return executableNames[name] ?? name;
}
type LatexEnvironmentOptions = { home?: string; path?: string; override?: string };
function latexDirectories(options: LatexEnvironmentOptions = {}) {
  const home = options.home ?? homedir();
  const override = options.override ?? process.env.LOOM_TEX_PATH;
  const bundled = process.env.LOOM_BUNDLED_TOOLS;
  const packaged =
    bundled && isAbsolute(bundled)
      ? [
          join(
            bundled,
            'TinyTeX',
            'bin',
            process.platform === 'darwin'
              ? 'universal-darwin'
              : process.platform === 'win32'
                ? 'windows'
                : 'x86_64-linux',
          ),
          bundled,
        ]
      : [];
  const fallback =
    process.platform === 'darwin'
      ? [
          '/Library/TeX/texbin',
          join(home, 'Library/TinyTeX/bin/universal-darwin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
        ]
      : process.platform === 'linux' && process.arch === 'x64'
        ? [join(home, '.TinyTeX/bin/x86_64-linux'), join(home, '.local/share/loom/bin')]
        : [];
  return [
    ...new Set(
      (override !== undefined
        ? [...override.split(delimiter), ...packaged]
        : [...(options.path ?? process.env.PATH ?? '').split(delimiter), ...fallback, ...packaged]
      ).filter(isAbsolute),
    ),
  ];
}
/** Machine-owned tools only: project-relative PATH entries are never executable. */
export function findLatexExecutable(
  name: (typeof toolNames)[number],
  options?: LatexEnvironmentOptions,
) {
  return executableIn(executableName(name), latexDirectories(options));
}
export function latexEnvironment(options: LatexEnvironmentOptions = {}): NodeJS.ProcessEnv {
  const home = options.home ?? homedir();
  const systemDirectories =
    process.platform === 'win32'
      ? [process.env.SystemRoot ? join(process.env.SystemRoot, 'System32') : 'C:/Windows/System32']
      : ['/usr/bin', '/bin'];
  return {
    PATH: [...new Set([...latexDirectories(options), ...systemDirectories])].join(delimiter),
    ...(process.platform === 'linux'
      ? {
          LD_LIBRARY_PATH: [
            join(home, '.local/share/loom/lib'),
            ...(process.env.LD_LIBRARY_PATH ?? '').split(delimiter),
          ]
            .filter(isAbsolute)
            .join(delimiter),
          PERL5LIB: [
            join(home, '.local/share/loom/perl/lib/perl5'),
            join(home, '.local/share/loom/perl/lib/perl5/x86_64-linux-thread-multi'),
            ...(process.env.PERL5LIB ?? '').split(delimiter),
          ]
            .filter(isAbsolute)
            .join(delimiter),
        }
      : {}),
  };
}
export async function detectTools(): Promise<Tool[]> {
  return Promise.all(
    toolNames.map(async (name) => {
      const executable = await findLatexExecutable(name);
      if (!executable)
        return {
          name,
          available: false,
          version: 'Not found in configured tool directories',
          executable: null,
        };
      const versionArguments: Record<(typeof toolNames)[number], string[]> = {
        latexmk: ['-v'],
        synctex: ['help'],
        latexindent: ['-v'],
        chktex: ['--version'],
        lacheck: ['-v'],
        latexdiff: ['--version'],
        veraPDF: ['--version'],
        kpsewhich: ['--version'],
        pdflatex: ['--version'],
        xelatex: ['--version'],
        lualatex: ['--version'],
        bibtex: ['--version'],
        biber: ['--version'],
        texlab: ['--version'],
      };
      try {
        const result = await runTool(executable, versionArguments[name], {
          timeoutMs: 5000,
          env: latexEnvironment(),
        });
        return {
          name,
          available: result.code === 0,
          version: (result.output.trim() || 'Installed; version output was empty').slice(0, 500),
          executable,
        };
      } catch {
        return { name, available: false, version: 'Version check failed or timed out', executable };
      }
    }),
  );
}
