import { createCliTools } from './cliTools';
import type { AgentTools } from './tools';
import { CliStream } from './cliStream';
import { imageMime } from '../../domain/images';
import { readFile } from 'node:fs/promises';
import { AgentRequestError } from './request-error';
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
      return [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--permission-mode',
        edit ? 'acceptEdits' : 'plan',
      ];
    case 'gemini':
      return ['--output-format', 'stream-json', '--approval-mode', edit ? 'auto_edit' : 'plan'];
    case 'pi':
      return [
        '-p',
        '--mode',
        'json',
        '--no-session',
        '--no-extensions',
        '--no-mcp',
        '--tools',
        edit ? 'read,grep,find,ls,edit,write' : 'read,grep,find,ls',
      ];
    case 'grok':
      return [
        '-p',
        '--output-format',
        'stream-json',
        '--permission-mode',
        edit ? 'acceptEdits' : 'plan',
      ];
  }
}
export class CliAdapter implements HarnessAdapter {
  readonly ownership = 'loom';
  readonly capabilities = {
    streaming: true,
    permissions: false,
    questions: false,
    nativeWrites: true,
    images: false,
  };
  private bridge?: Awaited<ReturnType<typeof createCliTools>>;
  private question?: { id: string; title: string; resolve: (s: string) => void };
  get toolsAvailable() {
    return !!this.bridge;
  }
  paperTools(settings?: AgentSettings) {
    if (!this.bridge) return [];
    const allowed = [
      'paper_structure',
      'paper_files',
      'paper_diagnostics',
      'pdf_status',
      'ask_author',
    ];
    if (settings?.permissionMode === 'auto-accept-edits')
      allowed.push('paper_save', 'paper_create_file', 'paper_move_file', 'build_pdf');
    return allowed;
  }
  async configureTools(tools: AgentTools) {
    if (this.kind !== 'pi' && this.kind !== 'claude') return;
    this.bridge = await createCliTools(this.kind, tools);
    this.capabilities.questions = true;
    this.capabilities.images = true;
    tools.askAuthor = async (title) => {
      if (!this.current || this.question)
        throw new Error('No active request or another question is pending.');
      return new Promise<string>((resolve) => {
        this.question = { id: randomUUID(), title, resolve };
      });
    };
  }
  private finishQuestion(answer: string) {
    this.question?.resolve(answer);
    this.question = undefined;
  }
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
    const models: AgentModel[] = [
      {
        providerId: this.kind,
        id: 'default',
        name: harnessNames[this.kind] + ' · CLI default',
        images: this.kind === 'claude',
        tools: true,
      },
    ];
    if (this.kind === 'pi') {
      const list = await runTool(
        this.executable,
        ['--list-models', '--no-extensions', '--no-mcp'],
        {
          cwd: this.root,
          env: harnessEnvironment(this.kind),
          timeoutMs: 5000,
        },
      ).catch(() => null);
      if (list?.code === 0) {
        for (const line of list.stdout.split('\n')) {
          const match =
            /^([\w.-]{1,160})\s+([\w./:-]{1,160})\s+\S+\s+\S+\s+(?:yes|no)\s+(yes|no)\s*$/i.exec(
              line,
            );
          if (match)
            models.push({
              providerId: match[1],
              id: match[2],
              name: match[2],
              images: match[3].toLowerCase() === 'yes',
              tools: true,
            });
          if (models.length === 3000) break;
        }
      }
    }
    return models;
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
  async pending(sessionId: string) {
    const q = this.current?.id === sessionId && this.question;
    return {
      permissions: [],
      questions: q
        ? [
            {
              id: q.id,
              title: q.title,
              rejectable: true,
              fields: [{ key: 'reply', title: 'Your answer', type: 'string', required: true }],
            },
          ]
        : [],
    };
  }
  async permission() {
    throw new Error('No interactive CLI permissions.');
  }
  async answer(session: string, id: string, answer: unknown, reject?: boolean) {
    if (this.current?.id !== session || this.question?.id !== id)
      throw new Error('This question is no longer active.');
    const reply = (answer as { reply?: unknown })?.reply;
    if (!reject && (typeof reply !== 'string' || !reply.trim()))
      throw new Error('Enter an answer.');
    this.finishQuestion(
      reject ? 'The author declined to answer. Do not assume an answer.' : String(reply),
    );
  }
  async steer() {
    throw new Error('Stop this CLI request before sending another.');
  }
  async submit(
    id: string,
    prompt: string,
    model: AgentModel,
    files: string[],
    settings?: AgentSettings,
    registerSupervisor?: (pid: number) => void,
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
    const args = argumentsFor(this.kind, settings?.permissionMode === 'auto-accept-edits');
    if (this.kind === 'pi' && model.id !== 'default')
      args.push('--provider', model.providerId, '--model', model.id);
    const allowed = this.paperTools(settings);
    if (this.bridge && this.kind === 'pi') {
      args[args.indexOf('--tools') + 1] += ',' + allowed.join(',');
      args.push('--extension', this.bridge.path);
    }
    if (this.bridge && this.kind === 'claude') {
      args.push(
        '--strict-mcp-config',
        '--mcp-config',
        this.bridge.path,
        '--allowedTools',
        ...allowed.map((name) => 'mcp__loom__' + name),
      );
    }
    const images = files.filter(imageMime);
    if (this.kind === 'pi') args.push(...images.map((path) => '@' + path));
    let input = prompt;
    if (this.kind === 'claude' && images.length) {
      args.push('--input-format', 'stream-json');
      // The service passes immutable checkpoint paths, never live project paths.
      const content: unknown[] = [{ type: 'text', text: prompt }];
      let bytes = 0;
      for (const path of images) {
        const data = await readFile(path).catch(() => null);
        if (!data)
          throw new AgentRequestError(
            'The saved image is unavailable. Reattach it and retry.',
            null,
            'rejected',
          );
        bytes += data.length;
        if (bytes > 20 * 1024 * 1024)
          throw new AgentRequestError(
            'Attach at most 20 MiB of images per Claude request.',
            413,
            'rejected',
          );
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: imageMime(path), data: data.toString('base64') },
        });
      }
      input = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
    }
    const message: AgentMessage = {
      id: randomUUID(),
      role: 'assistant',
      text: '',
      state: 'streaming',
    };
    const stream = new CliStream((text) => {
      if (!message.text) turn.messages.push(message);
      message.text = text;
    });
    const done = runTool(this.executable, args, {
      cwd: this.root,
      env: { ...harnessEnvironment(this.kind), ...this.bridge?.env },
      input,
      onStdout: (chunk) => stream.push(chunk),
      registerSupervisor,
      signal: abort.signal,
      timeoutMs: 0,
      maxOutputBytes: 100000,
    })
      .catch(() => null)
      .then((result) => {
        const reply = stream.finish();
        turn.outcome = abort.signal.aborted
          ? 'interrupted'
          : result?.code === 0 && !stream.failed && reply
            ? 'succeeded'
            : 'failed';
        if (message.text) message.state = turn.outcome;
        if (turn.outcome === 'failed') {
          const diagnostic = result?.output ?? '';
          const text =
            this.kind === 'pi' &&
            /model is not supported|model not found|unknown model/i.test(diagnostic)
              ? 'Pi’s provider rejected this model. Choose another model in the chat model menu or check your Pi account access.'
              : /rate.limit|quota|429/i.test(diagnostic)
                ? harnessNames[this.kind] +
                  ' reached a provider usage limit. Retry later or select a different model.'
                : harnessNames[this.kind] +
                  ' failed. Check CLI sign-in and model access in a terminal.';
          turn.messages.push({ id: randomUUID(), role: 'status', text, state: 'failed' });
        } else if (turn.outcome === 'succeeded' && !message.text)
          turn.messages.push({ ...message, text: reply, state: 'succeeded' });
        turn.idle = Date.now();
        this.finishQuestion('Request ended.');
        this.current = undefined;
      });
    this.current = { id, abort, done };
  }
  async interrupt(id: string) {
    if (this.current?.id === id) {
      this.current.abort.abort();
      this.finishQuestion('Request cancelled.');
      await this.current.done;
    }
  }
  async close() {
    if (this.current) await this.interrupt(this.current.id);
    await this.bridge?.close();
  }
}
