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
else if(process.argv.includes('--list-models')) console.log('provider model context max-out thinking images\\nlocal example-model 128K 32K yes no')
else {
 const prompt=require('fs').readFileSync(0,'utf8');
 if(prompt==='wait')setInterval(()=>{},1000);
 else if(prompt==='fail')process.exit(1);
 else console.log(JSON.stringify({type:'result',result:JSON.stringify([process.cwd(),prompt,process.argv.slice(2)])}));
}`,
        { mode: 0o755 },
      );
      const cli = await CliAdapter.connect(kind, root, bin);
      const id = await cli.create();
      const models = await cli.models();
      const model = kind === 'pi' ? models[1] : models[0];
      if (kind === 'pi') expect(model).toMatchObject({ providerId: 'local', id: 'example-model' });
      const prompt = 'Explain $x$\n"quoted"';
      await cli.submit(id, prompt, model, [], defaultAgentSettings());
      await expect.poll(() => cli.active(id)).toBe(false);
      const [cwd, input, args] = JSON.parse((await cli.messages(id))[1].text);
      if (kind === 'pi')
        expect(args.slice(-4)).toEqual(['--provider', 'local', '--model', 'example-model']);
      expect([cwd, input]).toEqual([root, prompt]);
      expect(args).toContain(
        kind === 'pi' ? '--tools' : kind === 'gemini' ? 'auto_edit' : 'acceptEdits',
      );
      if (kind === 'claude') {
        const path = join(root, 'diagram.png');
        await writeFile(path, 'fixture');
        await cli.submit(id, 'Inspect this figure', model, [path]);
        await expect.poll(() => cli.active(id)).toBe(false);
        const [, payload, flags] = JSON.parse((await cli.messages(id))[1].text);
        expect(flags).toContain('--input-format');
        expect(JSON.parse(payload).message.content).toEqual([
          { type: 'text', text: 'Inspect this figure' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: Buffer.from('fixture').toString('base64'),
            },
          },
        ]);
      }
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
