import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { CodexAdapter, codexTurnPolicy } from '../src/services/agents/codex';
import { AgentRequestError } from '../src/services/agents/request-error';
import { defaultAgentSettings } from '../src/contracts/agent';

type Internals = {
  sessions: Map<string, unknown>;
  earlyEvents: Map<string, unknown[]>;
  pendingRPC: Map<number, unknown>;
  child: EventEmitter & {
    stdin: { write: (s: string) => void; end: () => void };
    exitCode: number | null;
    signalCode: string | null;
  };
  receive: (value: unknown) => void;
  rpc: (method: string, params: unknown) => Promise<unknown>;
  ended: boolean;
};
function fixture() {
  const adapter = Object.create(CodexAdapter.prototype) as Pick<CodexAdapter, keyof CodexAdapter> &
    Internals;
  adapter.sessions = new Map();
  adapter.earlyEvents = new Map();
  adapter.pendingRPC = new Map();
  Object.assign(adapter, { nextId: 0 });
  adapter.ended = false;
  const child = new EventEmitter() as Internals['child'];
  child.stdin = { write: vi.fn(), end: vi.fn() };
  child.exitCode = null;
  child.signalCode = null;
  adapter.child = child;
  return { adapter, child };
}

describe('Codex adapter protocol boundaries', () => {
  it('distinguishes native sandbox startup failures without leaking raw errors', async () => {
    const { adapter } = fixture();
    const request = adapter.create('/paper');
    adapter.receive({
      id: 1,
      error: {
        code: -32603,
        message: 'fs sandbox helper failed: app-server socket directory /private/path',
      },
    });
    await expect(request).rejects.toThrow('local sandbox');
    await expect(request).rejects.not.toThrow('/private/path');
  });
  it('does not retry rejected requests to create a thread or use an unsupported model API', async () => {
    const { adapter, child } = fixture();
    const create = adapter.create('/paper');
    adapter.receive({ id: 1, error: { code: -32602, message: 'invalid params' } });
    await expect(create).rejects.toThrow('thread/start');
    const models = adapter.models('/paper');
    adapter.receive({ id: 2, error: { code: -32601, message: 'method not found' } });
    await expect(models).rejects.toThrow('Runtime binary');
    expect(child.stdin.write).toHaveBeenCalledTimes(2);
  });
  it('settles malformed app-server errors without exposing the payload', async () => {
    const { adapter } = fixture();
    const models = adapter.models('/paper');
    adapter.receive({ id: 1, error: 'sensitive payload' });
    await expect(models).rejects.toThrow('code unknown');
    await expect(models).rejects.not.toThrow('sensitive payload');
  });
  it('exposes the native command and actual completed output and exit status', async () => {
    const { adapter } = fixture();
    adapter.rpc = vi.fn(async () => ({ thread: { id: 'thread' } }));
    await adapter.create('/paper');
    adapter.receive({
      method: 'item/completed',
      params: {
        threadId: 'thread',
        item: {
          id: 'cmd',
          type: 'commandExecution',
          command: 'python -c "print(2)"',
          aggregatedOutput: '2\n',
          exitCode: 0,
          status: 'completed',
        },
      },
    });
    expect(await adapter.messages('thread')).toMatchObject([
      {
        role: 'tool',
        text: 'Command',
        state: 'completed',
        execution: {
          command: 'python -c "print(2)"',
          output: '2\n',
          exitCode: 0,
          truncated: false,
        },
      },
    ]);
  });
  it('sends images as native image inputs and text files as paths', async () => {
    const { adapter } = fixture();
    adapter.rpc = vi.fn(async (method) =>
      method === 'thread/start' ? { thread: { id: 'thread' } } : { turn: { id: 'turn' } },
    );
    await adapter.create('/paper');
    await adapter.submit(
      'thread',
      'Transcribe',
      { id: 'model', providerId: 'openai', name: 'Model', images: true, tools: true },
      ['/paper/main.tex', '/paper/board.png'],
    );
    expect(adapter.rpc).toHaveBeenCalledWith(
      'turn/start',
      expect.objectContaining({
        input: [
          { type: 'text', text: expect.stringContaining('/paper/main.tex'), text_elements: [] },
          { type: 'localImage', path: '/paper/board.png' },
        ],
      }),
    );
  });
  it('keeps the process open and accepts a retry after an explicit turn rejection', async () => {
    const { adapter, child } = fixture();
    adapter.rpc = vi.fn(async () => ({ thread: { id: 'thread' } }));
    await adapter.create('/paper');
    let rejectNextTurn = true;
    adapter.rpc = vi.fn(async (method) => {
      if (method === 'turn/start' && rejectNextTurn) {
        rejectNextTurn = false;
        throw new AgentRequestError('Codex rejected turn/start.', null, 'rejected');
      }
      return { turn: { id: 'turn-2' } };
    });

    await expect(
      adapter.submit(
        'thread',
        'Try the image again.',
        { id: 'model', providerId: 'openai', name: 'Model', images: true, tools: true },
        ['/paper/board.png'],
      ),
    ).rejects.toMatchObject({ disposition: 'rejected' });
    expect(await adapter.active('thread')).toBe(false);
    expect(child.stdin.end).not.toHaveBeenCalled();

    await adapter.submit(
      'thread',
      'Continue after the rejection.',
      { id: 'model', providerId: 'openai', name: 'Model', images: true, tools: true },
      [],
    );
    expect(await adapter.active('thread')).toBe(true);
    expect(child.stdin.end).not.toHaveBeenCalled();
  });
  it('replays early turn, stream and approval events and sends native decisions', async () => {
    const { adapter, child } = fixture();
    adapter.rpc = vi.fn(async () => ({ thread: { id: 'thread' } }));
    adapter.receive({
      method: 'turn/started',
      params: { threadId: 'thread', turn: { id: 'turn' } },
    });
    adapter.receive({
      method: 'item/agentMessage/delta',
      params: { threadId: 'thread', itemId: 'item', delta: 'Hello' },
    });
    adapter.receive({
      id: 99,
      method: 'item/commandExecution/requestApproval',
      params: { threadId: 'thread', command: 'inspect', availableDecisions: ['accept', 'decline'] },
    });
    expect(await adapter.create('/paper')).toBe('thread');
    expect(await adapter.active('thread')).toBe(true);
    expect(await adapter.messages('thread')).toMatchObject([{ text: 'Hello' }]);
    expect((await adapter.pending('thread')).permissions[0].id).toBe('99');
    await adapter.permission('thread', '99', 'reject');
    expect(child.stdin.write).toHaveBeenCalledWith(
      JSON.stringify({ id: 99, result: { decision: 'decline' } }) + '\n',
    );
    await adapter.interrupt('thread');
    expect(adapter.rpc).toHaveBeenCalledWith('turn/interrupt', {
      threadId: 'thread',
      turnId: 'turn',
    });
    expect(await adapter.active('thread')).toBe(true);
    adapter.receive({
      method: 'turn/completed',
      params: { threadId: 'thread', turn: { id: 'turn', status: 'interrupted' } },
    });
    expect(await adapter.active('thread')).toBe(false);
    expect((await adapter.session('thread')).outcome).toBe('interrupted');
  });
  it('retains an existing live session and restores active resumed turns and history', async () => {
    const { adapter } = fixture();
    adapter.rpc = vi.fn(async () => ({
      thread: {
        cwd: '/paper',
        status: { type: 'active' },
        turns: [
          {
            id: 'turn',
            status: 'inProgress',
            items: [{ id: 'old', type: 'agentMessage', text: 'Earlier' }],
          },
        ],
      },
    }));
    await adapter.resume('thread', '/paper');
    expect(await adapter.active('thread')).toBe(true);
    expect(await adapter.messages('thread')).toMatchObject([{ text: 'Earlier' }]);
    await adapter.resume('thread', '/paper');
    expect(adapter.rpc).toHaveBeenCalledTimes(1);
    await expect(adapter.resume('thread', '/other')).rejects.toThrow('another paper');
  });
  it('waits for the supervised child to exit before close resolves', async () => {
    const { adapter, child } = fixture();
    let settled = false;
    const closing = adapter.close().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(child.stdin.end).toHaveBeenCalled();
    child.emit('close');
    await closing;
    expect(settled).toBe(true);
  });
});

it('keeps normal Codex turns offline and reserves network access for full access', () => {
  expect(codexTurnPolicy(defaultAgentSettings())).toMatchObject({
    sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
  });
  for (const permissionMode of ['auto-accept-edits', 'auto'] as const)
    expect(codexTurnPolicy({ permissionMode, reasoning: '' })).toMatchObject({
      sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
    });
  expect(codexTurnPolicy({ permissionMode: 'supervised', reasoning: '' })).toMatchObject({
    sandboxPolicy: { type: 'readOnly' },
  });
  expect(codexTurnPolicy({ permissionMode: 'full-access', reasoning: '' })).toMatchObject({
    sandboxPolicy: { type: 'dangerFullAccess' },
  });
});

it('surfaces native MCP consent instead of rejecting paper tool calls', async () => {
  const { adapter, child } = fixture();
  adapter.rpc = vi.fn(async () => ({ thread: { id: 'thread' } }));
  await adapter.create('/paper');
  adapter.receive({
    id: 101,
    method: 'mcpServer/elicitation/request',
    params: {
      threadId: 'thread',
      serverName: 'loom',
      mode: 'form',
      message: 'Allow the paper structure tool?',
      requestedSchema: {
        type: 'object',
        properties: { allow: { type: 'boolean', title: 'Allow tool' } },
        required: ['allow'],
      },
    },
  });
  expect(child.stdin.write).not.toHaveBeenCalled();
  expect((await adapter.pending('thread')).questions).toMatchObject([
    { id: '101', title: 'Allow the paper structure tool?' },
  ]);
  await adapter.answer('thread', '101', { allow: true });
  expect(child.stdin.write).toHaveBeenCalledWith(
    JSON.stringify({ id: 101, result: { action: 'accept', content: { allow: true } } }) + '\n',
  );
});

it('handles native filesystem grants and MCP denial without inventing approval decisions', async () => {
  const { adapter, child } = fixture();
  adapter.rpc = vi.fn(async () => ({ thread: { id: 'thread' } }));
  await adapter.create('/paper');
  adapter.receive({
    id: 102,
    method: 'item/permissions/requestApproval',
    params: { threadId: 'thread', permissions: { fileSystem: { write: ['/paper'] } } },
  });
  expect((await adapter.pending('thread')).permissions).toMatchObject([
    { id: '102', action: 'Grant access for this agent request' },
  ]);
  await adapter.permission('thread', '102', 'once');
  expect(child.stdin.write).toHaveBeenLastCalledWith(
    JSON.stringify({
      id: 102,
      result: { permissions: { fileSystem: { write: ['/paper'] } }, scope: 'turn' },
    }) + '\n',
  );
  adapter.receive({
    id: 103,
    method: 'mcpServer/elicitation/request',
    params: {
      threadId: 'thread',
      serverName: 'loom',
      mode: 'form',
      message: 'Approve?',
      requestedSchema: { type: 'object', properties: {} },
    },
  });
  await adapter.answer('thread', '103', {}, true);
  expect(child.stdin.write).toHaveBeenLastCalledWith(
    JSON.stringify({ id: 103, result: { action: 'decline' } }) + '\n',
  );
});
