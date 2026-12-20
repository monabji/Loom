import { expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentService } from '../src/services/agents/service';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';
import { BuildService } from '../src/services/latex/builds';

for (const harness of ['pi', 'claude', 'gemini', 'grok'] as const) {
  const live = process.env.LOOM_CLI_LIVE?.split(',').includes(harness);
  it.skipIf(process.platform === 'win32')(
    `${live ? 'installed' : 'fixture'} ${harness} edits a paper through the service and supports undo`,
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'loom-cli-')),
        root = join(dir, 'paper');
      await mkdir(root);
      const file = join(root, 'notes.md');
      await writeFile(file, 'The sample size was twenty.\n');
      const executable = join(dir, harness);
      if (!live)
        await writeFile(
          executable,
          `#!/usr/bin/env node
if(process.argv.includes('--version'))console.log('1.0.0');
else {
 const fs=require('node:fs');
 const prompt=fs.readFileSync(0,'utf8');
 if(!prompt.includes('Replace twenty')||!process.argv.some(arg=>['acceptEdits','auto_edit'].includes(arg)||arg.startsWith('read,grep,find,ls,edit,write')))process.exit(1);
 fs.writeFileSync('notes.md','The sample size was 20.\\n');
 console.log(JSON.stringify({type:'result',result:'Updated notes.md'}));
}`,
          { mode: 0o755 },
        );
      const store = new MetadataStore(join(dir, 'data')),
        projects = new ProjectService(store);
      await projects.open(root);
      const agents = new AgentService(
        projects,
        new BuildService(projects, join(dir, 'builds')),
        join(dir, 'data'),
      );
      const projectId = projects.snapshot().id;
      try {
        await agents.command({
          type: 'connect',
          projectId,
          harness,
          ...(live ? {} : { executable }),
        });
        let state = await agents.command({ type: 'session', projectId });
        state = await agents.command({
          type: 'send',
          projectId,
          sessionId: state.sessionId!,
          model:
            live && process.env.LOOM_CLI_MODEL
              ? state.models.find((m) => m.id === process.env.LOOM_CLI_MODEL)!
              : state.models[0],
          revision: projects.snapshot().sourceRevision!,
          attachments: ['notes.md'],
          selection: null,
          prompt:
            'Replace twenty with 20 in notes.md. Edit only this file, preserve the newline. No build or shell commands. Reply briefly.',
        });
        const record = JSON.parse(store.get('agent-turns:' + projectId)!);
        expect(record.turns[0].supervisorPid).toBeGreaterThan(1);
        expect(record.turns[0].supervisorPid).not.toBe(process.pid);
        await expect
          .poll(
            async () => {
              state = await agents.command({ type: 'status', projectId });
              return state.running;
            },
            { timeout: live ? 85000 : 5000 },
          )
          .toBe(false);
        expect(state.turns[0].status, state.messages.at(-1)?.text).toBe('succeeded');
        expect(await readFile(file, 'utf8')).toBe('The sample size was 20.\n');
        expect(state.turns[0].changes[0].review).toBe('auto-kept');
        await projects.run(() => projects.refresh());
        await agents.command({
          type: 'review',
          projectId,
          turnId: state.turns[0].id,
          path: 'notes.md',
          action: 'revert',
          revision: projects.snapshot().sourceRevision!,
        });
        expect(await readFile(file, 'utf8')).toBe('The sample size was twenty.\n');
      } finally {
        await agents.close();
        store.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
    95000,
  );
}
