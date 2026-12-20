import { expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { AgentService } from '../src/services/agents/service';
import { BuildService } from '../src/services/latex/builds';
import { MetadataStore } from '../src/services/project/store';
import { ProjectService } from '../src/services/project/projects';

it.skipIf(process.env.LOOM_PI_LOCAL !== '1')(
  'installed Pi receives a snapshot image, inspects the paper and asks the author through Loom',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'loom-pi-local-'));
    const root = join(dir, 'paper');
    await mkdir(root);
    await writeFile(join(root, 'main.tex'), 'Example');
    await copyFile('tests/fixtures/whiteboard-equation.png', join(root, 'chart.png'));
    const store = new MetadataStore(join(dir, 'data')),
      projects = new ProjectService(store);
    await projects.open(root);
    const projectId = projects.snapshot().id;
    const builds = new BuildService(projects, join(dir, 'builds'));
    const agents = new AgentService(projects, builds, join(dir, 'data'));
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      requests.push(raw);
      const call = requests.length;
      const tool = ['paper_files', 'ask_author', 'paper_create_file'][call - 1];
      const delta = tool
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call_' + call,
                type: 'function',
                function: {
                  name: tool,
                  arguments: JSON.stringify(
                    call === 1
                      ? {}
                      : call === 2
                        ? { question: 'Which axis?' }
                        : { path: 'axis-label.md', text: 'Horizontal axis' },
                  ),
                },
              },
            ],
          }
        : { role: 'assistant', content: 'Selected the horizontal axis.' };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const [value, finish_reason] of [
        [delta, null],
        [{}, tool ? 'tool_calls' : 'stop'],
      ])
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'mock',
              object: 'chat.completion.chunk',
              created: 12345,
              model: 'fixture',
              choices: [{ index: 0, delta: value, finish_reason }],
            }) +
            '\n\n',
        );
      res.end('data: [DONE]\n\n');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw Error();
      const config = join(dir, 'config');
      await mkdir(config);
      vi.stubEnv('PI_CODING_AGENT_DIR', config);
      await writeFile(
        join(config, 'models.json'),
        JSON.stringify({
          providers: {
            localtest: {
              baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
              api: 'openai-completions',
              apiKey: 'fixture',
              models: [{ id: 'fixture', input: ['text', 'image'] }],
            },
          },
        }),
      );
      await agents.command({ type: 'connect', projectId, harness: 'pi' });
      let state = await agents.command({ type: 'session', projectId });
      const model = state.models.find((m) => m.providerId === 'localtest' && m.id === 'fixture')!;
      expect(model?.images).toBe(true);
      state = await agents.command({
        type: 'send',
        projectId,
        sessionId: state.sessionId!,
        model,
        revision: projects.snapshot().sourceRevision!,
        attachments: ['chart.png'],
        prompt: 'Inspect the chart and ask me which axis to label. Record my answer in a note.',
        selection: null,
      });
      await expect
        .poll(
          async () => {
            state = await agents.command({ type: 'status', projectId });
            if (state.saveRequest)
              await agents.command({
                type: 'save-result',
                projectId,
                requestId: state.saveRequest.id,
                saved: true,
                revision: projects.snapshot().sourceRevision!,
              });
            if (state.questions.length)
              await agents.command({
                type: 'answer',
                projectId,
                requestId: state.questions[0].id,
                answer: { reply: 'horizontal' },
              });
            return state.running;
          },
          { timeout: 20000 },
        )
        .toBe(false);
      expect(state.turns[0].status, state.messages.at(-1)?.text).toBe('succeeded');
      expect(requests[0].includes('image_url')).toBe(true);
      expect(requests[0].includes('ask_author')).toBe(true);
      expect(requests[1]?.includes('main.tex')).toBe(true);
      expect(requests[2]?.includes('horizontal')).toBe(true);
      expect(requests[3]?.includes('notes/axis-label.md')).toBe(true);
      expect(await readFile(join(root, 'notes/axis-label.md'), 'utf8')).toBe('Horizontal axis');
      expect(state.turns[0].changes).toContainEqual(
        expect.objectContaining({ path: 'notes/axis-label.md', kind: 'created' }),
      );
      expect(state.messages.at(-1)?.text).toBe('Selected the horizontal axis.');
    } finally {
      await agents.close();
      builds.dispose();
      store.close();
      server.closeAllConnections();
      server.close();
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  },
  30000,
);
