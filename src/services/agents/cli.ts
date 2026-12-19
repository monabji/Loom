import { randomUUID } from 'node:crypto';
import {
  harnessNames,
  type HarnessKind,
  type AgentMessage,
  type AgentSettings,
  type AgentModel,
} from '../../contracts/agent';
import { runTool } from '../latex/tools';
import { detectHarness, harnessEnvironment } from './runtime';
import type { HarnessAdapter } from './opencode';
type Kind = Exclude<HarnessKind, 'codex' | 'opencode'>;
function argumentsFor(kind: Kind, edit: boolean) {
  switch (kind) {
    case 'claude':
      return ['-p', '--output-format', 'text', '--permission-mode', edit ? 'acceptEdits' : 'plan'];
    case 'gemini':
      return ['--approval-mode', edit ? 'auto_edit' : 'plan'];
    case 'pi':
      return [
        '-p',
        '--no-session',
        '--no-extensions',
        '--no-mcp',
        '--tools',
        edit ? 'read,grep,find,ls,edit,write' : 'read,grep,find,ls',
      ];
    case 'grok':
      return ['-p', '--permission-mode', edit ? 'acceptEdits' : 'plan'];
  }
}
export class CliAdapter implements HarnessAdapter {
  readonly ownership = 'loom';
  readonly capabilities = {
    streaming: false,
    permissions: false,
    questions: false,
    nativeWrites: true,
    images: false,
  };
  private current?: { id: string; abort: AbortController; done: Promise<void> };
  private last = { id: '', idle: 0, outcome: '', messages: [] as AgentMessage[] };
  private constructor(
    private kind: Kind,
    private root: string,
    private executable: string,
    readonly version: string,
  ) {}
  static async connect(kind: Kind, root: string, override?: string) {
    const { executable, version } = await detectHarness(kind, override);
    if (!executable)
      throw new Error(harnessNames[kind] + ' executable unavailable. Check Runtime settings.');
    return new CliAdapter(kind, root, executable, version);
  }
  async models() {
    return [
      {
        providerId: this.kind,
        id: 'default',
        name: harnessNames[this.kind] + ' · CLI default',
        images: false,
        tools: true,
      },
    ];
  }
  async create() {
    return randomUUID();
  }
  async session(id: string) {
    return {
      location: { directory: this.root },
      time: { idle: this.last.id === id ? this.last.idle : 0 },
      outcome: this.last.outcome,
    };
  }
  async active(id: string) {
    return this.current?.id === id;
  }
  async messages(id: string) {
    return this.last.id === id ? [...this.last.messages] : [];
  }
  async pending() {
    return { permissions: [], questions: [] };
  }
  async permission() {
    throw new Error('No interactive CLI permissions.');
  }
  async answer() {
    throw new Error('No interactive CLI questions.');
  }
  async steer() {
    throw new Error('Stop this CLI request before sending another.');
  }
  async submit(
    id: string,
    prompt: string,
    _model: AgentModel,
    _files: string[],
    settings?: AgentSettings,
  ) {
    if (this.current) throw new Error('CLI already running.');
    const abort = new AbortController();
    const turn = (this.last = {
      id,
      idle: 0,
      outcome: '',
      messages: [
        { id: randomUUID(), role: 'user', text: prompt, state: 'completed' },
      ] as AgentMessage[],
    });
    const done = runTool(
      this.executable,
      argumentsFor(this.kind, settings?.permissionMode === 'auto-accept-edits'),
      {
        cwd: this.root,
        env: harnessEnvironment(this.kind),
        input: prompt,
        signal: abort.signal,
        timeoutMs: 0,
        maxOutputBytes: 100000,
      },
    )
      .catch(() => null)
      .then((result) => {
        const reply = result?.stdout.trim();
        turn.outcome = abort.signal.aborted
          ? 'interrupted'
          : result?.code === 0 && reply
            ? 'succeeded'
            : 'failed';
        if (!abort.signal.aborted)
          turn.messages.push({
            id: randomUUID(),
            role: turn.outcome === 'failed' ? 'status' : 'assistant',
            text:
              turn.outcome === 'failed'
                ? harnessNames[this.kind] +
                  ' failed. Check CLI sign-in and model access in a terminal.'
                : reply!,
            state: turn.outcome,
          });
        turn.idle = Date.now();
        this.current = undefined;
      });
    this.current = { id, abort, done };
  }
  async interrupt(id: string) {
    if (this.current?.id === id) {
      this.current.abort.abort();
      await this.current.done;
    }
  }
  async close() {
    if (this.current) await this.interrupt(this.current.id);
  }
}
