import { afterEach, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { createAgentWorkspace } from '../src/renderer/agent/workspace';
import type { ProjectWorkspace } from '../src/renderer/editor/documents';
import type { AgentCommand, AgentResult } from '../src/contracts/agent';
import type { ProjectSnapshot } from '../src/contracts/project';
vi.mock('solid-js', () => vi.importActual<typeof import('solid-js')>('solid-js/dist/solid.js'));
let dispose: () => void;
afterEach(() => {
  dispose?.();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('starts restoration for the next paper even while the previous status request is pending', async () => {
  const pending: Array<{ command: AgentCommand; resolve: (value: AgentResult) => void }> = [];
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: () => {} },
    loom: {
      onServiceEvent: () => () => {},
      agent: (command: AgentCommand) =>
        new Promise<AgentResult>((resolve) => pending.push({ command, resolve })),
    },
  });
  const { agent, setProject } = createRoot((cleanup) => {
    dispose = cleanup;
    const [project, setProject] = createSignal({ id: 'first-paper' } as ProjectSnapshot);
    const agent = createAgentWorkspace({ project } as ProjectWorkspace, () => {});
    return { agent, setProject };
  });
  expect(pending.map(({ command }) => command.projectId)).toEqual(['first-paper']);
  expect(agent.initializing()).toBe(true);
  setProject({ id: 'second-paper' } as ProjectSnapshot);
  expect(pending.map(({ command }) => command.projectId)).toEqual(['first-paper', 'second-paper']);
  pending[0].resolve({
    ok: false,
    error: { code: 'synthetic', message: 'Old status', retryable: true },
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(agent.initializing()).toBe(true);
  await agent.refresh();
  expect(pending).toHaveLength(2);
  pending[1].resolve({
    ok: false,
    error: { code: 'synthetic', message: 'New status', retryable: true },
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(agent.initializing()).toBe(false);
});

it('acknowledges a requested project save only after live editor writes finish', async () => {
  let finishSave!: (saved: boolean) => void;
  const commands: AgentCommand[] = [];
  const state = {
    projectId: 'paper',
    harness: 'opencode',
    models: [],
    providers: [],
    sessions: [],
    messages: [],
    permissions: [],
    questions: [],
    turns: [],
    error: '',
    saveRequest: { id: 'save' },
  } as unknown as import('../src/contracts/agent').AgentState;
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: () => {} },
    loom: {
      onServiceEvent: () => () => {},
      agent: async (command: AgentCommand) => {
        commands.push(command);
        return {
          ok: true,
          value: command.type === 'save-result' ? { ...state, saveRequest: undefined } : state,
        };
      },
    },
  });
  createRoot((cleanup) => {
    dispose = cleanup;
    createAgentWorkspace(
      {
        project: () => ({ id: 'paper', sourceRevision: 'saved-revision' }),
        flushPending: () => new Promise<boolean>((resolve) => (finishSave = resolve)),
      } as unknown as ProjectWorkspace,
      () => {},
    );
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(commands.map((c) => c.type)).toEqual(['status']);
  finishSave(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(commands[1]).toEqual({
    type: 'save-result',
    projectId: 'paper',
    requestId: 'save',
    saved: true,
    revision: 'saved-revision',
  });
});

function draftWindow(stored: Map<string, string>) {
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (storageKey: string) => stored.get(storageKey) ?? null,
      setItem: (storageKey: string, value: string) => {
        stored.set(storageKey, value);
      },
    },
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener);
    },
    loom: {
      onServiceEvent: () => () => {},
      agent: async (): Promise<AgentResult> => ({
        ok: false,
        error: { code: 'synthetic', message: 'Not connected', retryable: true },
      }),
    },
  });
  return {
    dispatch(type: string) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
  };
}

it('flushes a typed draft on pagehide before the debounce elapses', () => {
  vi.useFakeTimers();
  const stored = new Map<string, string>();
  const events = draftWindow(stored);
  const agent = createRoot((cleanup) => {
    dispose = cleanup;
    const [project] = createSignal({ id: 'paper' } as ProjectSnapshot);
    return createAgentWorkspace({ project } as ProjectWorkspace, () => {});
  });
  agent.setDraft('unsent draft');
  expect(agent.draft()).toBe('unsent draft');
  expect(stored.has('loom:agent-draft:paper')).toBe(false);
  events.dispatch('pagehide');
  expect(stored.get('loom:agent-draft:paper')).toBe('unsent draft');
  expect(agent.draft()).toBe('unsent draft');
});

it('persists an empty draft immediately when the composer is cleared', () => {
  vi.useFakeTimers();
  const stored = new Map<string, string>();
  draftWindow(stored);
  const agent = createRoot((cleanup) => {
    dispose = cleanup;
    const [project] = createSignal({ id: 'paper' } as ProjectSnapshot);
    return createAgentWorkspace({ project } as ProjectWorkspace, () => {});
  });
  agent.setDraft('typed request');
  expect(stored.has('loom:agent-draft:paper')).toBe(false);
  agent.setDraft('');
  expect(stored.get('loom:agent-draft:paper')).toBe('');
  vi.advanceTimersByTime(500);
  expect(stored.get('loom:agent-draft:paper')).toBe('');
});

it('flushes the pending draft under the old key before switching papers', () => {
  vi.useFakeTimers();
  const stored = new Map<string, string>();
  draftWindow(stored);
  const { agent, setProject } = createRoot((cleanup) => {
    dispose = cleanup;
    const [project, setProject] = createSignal({ id: 'first-paper' } as ProjectSnapshot);
    const agent = createAgentWorkspace({ project } as ProjectWorkspace, () => {});
    return { agent, setProject };
  });
  agent.setDraft('first draft');
  setProject({ id: 'second-paper' } as ProjectSnapshot);
  expect(stored.get('loom:agent-draft:first-paper')).toBe('first draft');
  expect(agent.draft()).toBe('');
});
