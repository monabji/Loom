import { expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OpenCodeClassicAdapter } from '../src/services/agents/opencode-classic';
import { openCodeServerEndpoint } from '../src/services/agents/startup';
import { harnessEnvironment, harnessExecutable } from '../src/services/agents/runtime';
import { agentStateSchema, defaultAgentSettings } from '../src/contracts/agent';
import { OpenCodeAdapter } from '../src/services/agents/opencode';
import { CodexAdapter } from '../src/services/agents/codex';
import { codexTurnPolicy } from '../src/services/agents/codex';

it('waits for a complete native announcement when a port is split across stdout chunks', () => {
  expect(openCodeServerEndpoint('Tool connecting http://127.0.0.1:1234\n')).toBeUndefined();
  expect(openCodeServerEndpoint('opencode server listening on http://127.0.0.1:4')).toBeUndefined();
  expect(openCodeServerEndpoint('opencode server listening on http://127.0.0.1:4096\n')).toBe(
    'http://127.0.0.1:4096',
  );
});
it('validates explicit executable paths and maps permission choices to native Codex policies', async () => {
  await expect(harnessExecutable('codex', './codex')).rejects.toThrow('absolute path');
  expect(codexTurnPolicy({ permissionMode: 'supervised', reasoning: '' })).toMatchObject({
    approvalPolicy: 'untrusted',
    sandboxPolicy: { type: 'readOnly' },
  });
  expect(codexTurnPolicy({ permissionMode: 'auto-accept-edits', reasoning: '' })).toMatchObject({
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'workspaceWrite' },
  });
  expect(codexTurnPolicy({ permissionMode: 'auto', reasoning: '' }).approvalsReviewer).toBe(
    'auto_review',
  );
  expect(codexTurnPolicy({ permissionMode: 'full-access', reasoning: '' })).toMatchObject({
    approvalPolicy: 'never',
    sandboxPolicy: { type: 'dangerFullAccess' },
  });
});

it('transports per-chat settings across the strict public session contract', () => {
  const session = {
    id: 'native-chat',
    harness: 'codex',
    title: 'Paper discussion',
    settings: defaultAgentSettings(),
  };
  expect(agentStateSchema.shape.sessions.parse([session])).toEqual([session]);
  expect(
    agentStateSchema.shape.sessions.safeParse([
      { ...session, settings: { permissionMode: 'unknown', reasoning: '' } },
    ]).success,
  ).toBe(false);
});
it('reports missing custom binaries without breaking discovery of other providers', async () => {
  for (const adapter of [CodexAdapter, OpenCodeAdapter])
    expect(await adapter.detect('/not-a-real-loom-executable')).toMatchObject({
      installed: false,
      version: 'Binary path unavailable',
    });
});

it.skipIf(process.platform === 'win32')(
  'finds both desktop installs and starts their node wrappers without shell initialization',
  async () => {
    const home = await mkdtemp(join(tmpdir(), 'loom-agent-home-'));
    const local = join(home, '.local/bin');
    const open = join(home, '.opencode/bin');
    const paper = join(home, 'paper');
    let codex: CodexAdapter | undefined;
    let opencode: Awaited<ReturnType<typeof OpenCodeAdapter.owned>> | undefined;
    try {
      for (const dir of [local, open, paper]) await mkdir(dir, { recursive: true });
      await symlink(process.execPath, join(local, 'node'));
      await writeFile(
        join(local, 'codex'),
        `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('codex nightly'); process.exit(0); }
require('node:readline').createInterface({input: process.stdin}).on('line', line => {
  const {id,method} = JSON.parse(line);
  if (id) console.log(JSON.stringify({id,result:method === 'account/read' ? {account:null,requiresOpenaiAuth:true} : {}}));
});
`,
        { mode: 0o755 },
      );
      // A wrapper reports 2.x, while its running server answers only the classic API.
      await writeFile(
        join(open, 'opencode'),
        `#!/usr/bin/env node
if (process.argv.includes('--version')) { console.log('opencode 2.5.1'); process.exit(0); }
const auth = 'Basic ' + Buffer.from('opencode:' + process.env.OPENCODE_SERVER_PASSWORD).toString('base64');
const server = require('node:http').createServer((req,res) => {
  if (req.headers.authorization !== auth) return res.writeHead(401).end();
  if (req.url !== '/global/health') return res.writeHead(404).end();
  res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({healthy:true,version:'1.19.6'}));
});
server.listen(0, '127.0.0.1', () => console.log('opencode server listening on http://127.0.0.1:' + server.address().port));
`,
        { mode: 0o755 },
      );
      vi.stubEnv('HOME', home);
      vi.stubEnv('PATH', '.::relative');
      expect(harnessEnvironment('codex').PATH.split(':')).not.toContain('relative');
      expect(await harnessExecutable('codex')).toBe(join(local, 'codex'));
      expect(await harnessExecutable('opencode')).toBe(join(open, 'opencode'));
      codex = await CodexAdapter.owned(paper);
      expect(codex.version).toBe('Unknown');
      expect(codex.auth).toBe('required');
      opencode = await OpenCodeAdapter.owned(paper);
      expect(opencode).toBeInstanceOf(OpenCodeClassicAdapter);
      expect(opencode.version).toBe('1.19.6');
      expect(opencode.ownership).toBe('loom');
      expect(process.env.PATH).toBe('.::relative');
      // A broken --version subcommand is not a missing installation.
      const wrapper = join(local, 'no-version');
      await writeFile(wrapper, '#!/usr/bin/env node\nprocess.exit(2);\n', { mode: 0o755 });
      for (const adapter of [CodexAdapter, OpenCodeAdapter])
        expect(await adapter.detect(wrapper)).toEqual({
          installed: true,
          version: 'Unknown',
          executable: wrapper,
        });
      // Explicitly configured runtimes win; a stale override must not switch accounts.
      vi.stubEnv('PATH', open);
      await symlink(process.execPath, join(open, 'codex'));
      expect(await harnessExecutable('codex')).toBe(join(open, 'codex'));
      expect(await harnessExecutable('codex', join(local, 'codex'))).toBe(join(local, 'codex'));
      await expect(harnessExecutable('codex', join(home, 'missing'))).rejects.toThrow(
        'not accessible',
      );
    } finally {
      vi.unstubAllEnvs();
      await opencode?.close();
      await codex?.close();
      await rm(home, { recursive: true, force: true });
    }
  },
  20000,
);

it.skipIf(process.platform === 'win32')(
  'negotiates Codex stdio capabilities without trusting the version or retrying rejected credentials',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'loom-codex-api-'));
    const executable = join(dir, 'codex');
    let adapter: CodexAdapter | undefined;
    try {
      await writeFile(
        executable,
        `#!/usr/bin/env node
if (process.argv.includes('--version')) {console.log('codex 99.9.9');process.exit(0);}
if (process.argv[2] !== 'app-server' || process.argv.includes('--listen')) process.exit(2);
let init = 0, models = 0, reads = 0;
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params} = JSON.parse(line);
  if (!id) return;
  const fail = code=>console.log(JSON.stringify({id,error:{code,message:'private details'}}));
  if (method === 'initialize' && (++init === 1 || params.capabilities)) return fail(-32602);
  if (method === 'account/read') {
    if (process.env.LOOM_TEST_AUTH_FAILURE && ++reads === 1) return fail(401);
    return fail(-32601);
  }
  if (method === 'model/list' && (++models === 1 || params.limit)) return fail(-32602);
  const result = method === 'model/list' ? {data:[{model:'legacy'}]} : {};
  console.log(JSON.stringify({id,result}));
});
`,
        { mode: 0o755 },
      );
      adapter = await CodexAdapter.owned(dir, undefined, executable);
      expect(adapter.version).toBe('99.9.9');
      expect(adapter.auth).toBe('unknown');
      expect(await adapter.models(dir)).toMatchObject([{ id: 'legacy' }]);
      await adapter.close();
      adapter = undefined;
      vi.stubEnv('LOOM_TEST_AUTH_FAILURE', '1');
      await expect(CodexAdapter.owned(dir, undefined, executable)).rejects.toThrow(
        'codex login status',
      );
    } finally {
      vi.unstubAllEnvs();
      await adapter?.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
  20000,
);
