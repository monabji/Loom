import { it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CliAdapter } from '../src/services/agents/cli';
import { defaultAgentSettings } from '../src/contracts/agent';

it.skipIf(process.platform === 'win32').each(['claude', 'grok', 'gemini', 'pi'] as const)(
  'runs and stops %s in the paper directory',
  async (kind) => {
    const root = await mkdtemp(join(tmpdir(), 'loom cli '));
    const bin = join(root, kind);
    try {
      await writeFile(
        bin,
        `#!/usr/bin/env node
if(process.argv.includes('--version')) console.log('1.2.3')
else {
 const prompt=require('fs').readFileSync(0,'utf8');
 if(prompt==='wait')setInterval(()=>{},1000);
 else if(prompt==='fail')process.exit(1);
 else console.log(JSON.stringify([process.cwd(),prompt,process.argv.slice(2)]));
}`,
        { mode: 0o755 },
      );
      const cli = await CliAdapter.connect(kind, root, bin);
      const id = await cli.create();
      const [model] = await cli.models();
      const prompt = 'Explain $x$\n"quoted"';
      await cli.submit(id, prompt, model, [], defaultAgentSettings());
      await expect.poll(() => cli.active(id)).toBe(false);
      const [cwd, input, args] = JSON.parse((await cli.messages(id))[1].text);
      expect([cwd, input]).toEqual([root, prompt]);
      expect(args).toContain(
        kind === 'pi' ? '--tools' : kind === 'gemini' ? 'auto_edit' : 'acceptEdits',
      );
      await cli.submit(id, 'fail', model, []);
      await expect.poll(() => cli.active(id)).toBe(false);
      expect((await cli.session(id)).outcome).toBe('failed');
      await cli.submit(id, 'wait', model, []);
      await cli.interrupt(id);
      expect((await cli.session(id)).outcome).toBe('interrupted');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
