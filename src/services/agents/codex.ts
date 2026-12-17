import { spawnOwnedTool } from '../latex/tools';
import { APP_VERSION } from '../../version';
import { object, list, string, type HarnessAdapter } from './opencode';
import {
  defaultAgentSettings,
  type AgentSettings,
  type AgentMessage,
  type AgentModel,
} from '../../contracts/agent';
import { detectHarness, harnessEnvironment } from './runtime';
import { StringDecoder } from 'node:string_decoder';
import { imageMime } from '../../domain/images';
import { executionEvidence } from './evidence';
import { AgentRequestError } from './request-error';

// Only a structured protocol rejection can trigger a compatibility fallback.
// Transport errors, sign-in failures and mutating requests are never retried.
class CodexRpcError extends AgentRequestError {
  constructor(
    readonly code: number | 'unknown',
    method: string,
    advice: string,
  ) {
    super('Codex rejected ' + method + ' (code ' + code + '). ' + advice, null, 'rejected');
  }
}

type Session = {
  directory: string;
  messages: AgentMessage[];
  turnId: string;
  running: boolean;
  outcome: string;
  permissions: Map<
    string,
    { nativeId: string | number; method: string; params: Record<string, unknown> }
  >;
  questions: Map<
    string,
    { nativeId: string | number; params: Record<string, unknown>; method?: string }
  >;
};
/** Native file-change approvals name the affected paths when the harness provides them. */
function approvalPaths(params: Record<string, unknown>): string[] {
  const raw = params.changes ?? params.paths ?? params.files ?? params.fileChanges;
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((entry) => {
      if (typeof entry === 'string') return [entry];
      if (entry && typeof entry === 'object') {
        const value = entry as Record<string, unknown>;
        const path = value.path ?? value.file ?? value.filename;
        return typeof path === 'string' ? [path] : [];
      }
      return [];
    })
    .slice(0, 20)
    .map((path) => path.slice(0, 300));
}

export class CodexAdapter implements HarnessAdapter {
  get supervisorPid() {
    return this.child.pid;
  }
  readonly capabilities = {
    streaming: true,
    permissions: true,
    questions: true,
    nativeWrites: true,
    images: true,
  };
  version = '';
  ownership = 'loom' as const;
  onEvent?: (event: Record<string, unknown>) => void;
  onLost?: () => void;
  auth: 'available' | 'required' | 'unknown' = 'unknown';
  private child: ReturnType<typeof spawnOwnedTool>;
  private pendingRPC = new Map<
    number,
    {
      resolve: (v: unknown) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      method: string;
    }
  >();
  private sessions = new Map<string, Session>();
  private earlyEvents = new Map<string, Record<string, unknown>[]>();
  private nextId = 0;
  private ended = false;
  private constructor(
    executable: string,
    directory: string,
    version: string,
    tool?: { url: string; token: string },
  ) {
    this.version = version;
    // Stdio is the native default, including releases without the --listen flag.
    const args = ['app-server'];
    if (tool)
      args.push(
        '-c',
        `mcp_servers.loom.url=${JSON.stringify(tool.url)}`,
        '-c',
        'mcp_servers.loom.bearer_token_env_var="LOOM_AGENT_TOOL_TOKEN"',
      );
    this.child = spawnOwnedTool(executable, args, directory, {
      ...harnessEnvironment('codex'),
      ...(tool ? { LOOM_AGENT_TOOL_TOKEN: tool.token } : {}),
    });
    this.child.stderr.resume();
    this.child.stdin.on('error', () => this.fail());
    let buffer = '';
    const decoder = new StringDecoder('utf8');
    this.child.stdout.on('data', (bytes: Buffer) => {
      buffer += decoder.write(bytes);
      if (buffer.length > 16 * 1024 * 1024) {
        this.fail();
        return;
      }
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          this.receive(object(JSON.parse(line)));
        } catch {
          this.fail();
          return;
        }
      }
    });
    this.child.on('error', () => this.fail());
    this.child.on('exit', () => this.fail());
  }
  static detect(override?: string) {
    return detectHarness('codex', override);
  }
  static async owned(
    directory: string,
    tool?: { url: string; token: string },
    executable?: string,
  ) {
    const found = await this.detect(executable);
    if (!found.executable && executable)
      throw new Error(
        'Check the binary path in Agent connections → Runtime, or clear it for automatic detection.',
      );
    if (!found.executable)
      throw new Error('Install Codex and sign in with “codex login”, then connect again.');
    const adapter = new CodexAdapter(found.executable, directory, found.version, tool);
    try {
      const clientInfo = { name: 'loom', title: 'Loom', version: APP_VERSION };
      try {
        object(
          await adapter.rpc('initialize', { clientInfo, capabilities: { experimentalApi: true } }),
        );
      } catch (error) {
        if (!(error instanceof CodexRpcError && error.code === -32602)) throw error;
        // Older app-servers can reject the optional capabilities object.
        object(await adapter.rpc('initialize', { clientInfo }));
      }
      adapter.write({ method: 'initialized' });
      try {
        const account = object(await adapter.rpc('account/read', {}));
        adapter.auth =
          account.account || account.requiresOpenaiAuth === false ? 'available' : 'required';
      } catch (error) {
        // A missing optional account API leaves access unknown, never authorized.
        // The service still requires a successful model/list before connecting.
        if (!(error instanceof CodexRpcError && error.code === -32601)) throw error;
      }
      return adapter;
    } catch (error) {
      await adapter.close();
      if (error instanceof AgentRequestError) throw error;
      throw new Error(
        'Codex did not complete the app-server handshake. Check the Runtime binary with “codex app-server --help”, then reconnect.',
      );
    }
  }
  private write(value: unknown) {
    if (this.ended) throw new Error('Codex connection is closed.');
    this.child.stdin.write(JSON.stringify(value) + '\n');
  }
  private fail() {
    if (this.ended) return;
    this.ended = true;
    for (const p of this.pendingRPC.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Codex connection interrupted. Reconnect to continue.'));
    }
    this.pendingRPC.clear();
    for (const s of this.sessions.values()) {
      s.running = false;
      s.outcome = 'interrupted';
      s.permissions.clear();
      s.questions.clear();
    }
    this.child.stdin.end();
    this.onLost?.();
  }
  private rpc(method: string, params: unknown): Promise<unknown> {
    if (this.pendingRPC.size >= 32) return Promise.reject(new Error('Too many Codex requests.'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRPC.delete(id);
        reject(new Error('Codex request timed out. Reconnect before retrying.'));
      }, 12000);
      this.pendingRPC.set(id, { resolve, reject, timer, method });
      try {
        this.write({ id, method, params });
      } catch {
        clearTimeout(timer);
        this.pendingRPC.delete(id);
        reject(new Error('Codex connection closed.'));
      }
    });
  }
  private receive(message: Record<string, unknown>) {
    if (typeof message.id === 'number' && !message.method) {
      const p = this.pendingRPC.get(message.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pendingRPC.delete(message.id);
      if (message.error) {
        // Native errors can contain private paths and provider credentials. Only
        // translate recognized startup failures, never forward the raw message.
        // A malformed error must still settle the promise after its timer is cleared.
        const error =
          typeof message.error === 'object' && !Array.isArray(message.error)
            ? object(message.error)
            : {};
        const code = typeof error.code === 'number' ? error.code : 'unknown';
        let advice = 'Check sign-in, model access, or request details, then retry.';
        if (code === -32601 || (code === -32602 && p.method === 'initialize'))
          advice = 'Check the Runtime binary. Use a Codex app-server with support for this method.';
        else if (code === 401 || code === 403)
          advice = 'Check “codex login status” and account access, then reconnect.';
        else if (
          (p.method === 'thread/start' || p.method === 'thread/resume') &&
          /app-server socket directory|fs sandbox helper failed/i.test(string(error.message))
        )
          advice =
            'Codex could not initialize its local sandbox. Check that Codex can open this folder in a terminal, then reconnect.';
        p.reject(new CodexRpcError(code, p.method, advice));
      } else p.resolve(message.result);
      return;
    }
    const method = string(message.method),
      p = message.params ? object(message.params) : {};
    const threadId = string(p.threadId);
    const session = this.sessions.get(threadId);
    if (message.id !== undefined) {
      const nativeId = typeof message.id === 'number' ? message.id : string(message.id);
      const key = String(nativeId);
      if (!session) {
        if (threadId && this.earlyEvents.size < 32) {
          const events = this.earlyEvents.get(threadId) ?? [];
          if (events.length < 200) {
            events.push(message);
            this.earlyEvents.set(threadId, events);
            return;
          }
        }
        this.write({ id: nativeId, error: { code: -32601, message: 'No matching Loom session.' } });
        return;
      }
      if (method === 'item/tool/requestUserInput' || method === 'mcpServer/elicitation/request')
        session.questions.set(key, { nativeId, params: p, method });
      else if (
        method === 'item/commandExecution/requestApproval' ||
        method === 'item/fileChange/requestApproval' ||
        method === 'item/permissions/requestApproval'
      )
        session.permissions.set(key, { nativeId, method, params: p });
      else {
        this.write({
          id: nativeId,
          error: {
            code: -32601,
            message:
              'This request is not supported in Loom. Use the harness directly for this capability.',
          },
        });
      }
      this.onEvent?.({ type: 'pending', sessionId: threadId });
      return;
    }
    if (!session) {
      if (threadId && this.earlyEvents.size < 32) {
        const events = this.earlyEvents.get(threadId) ?? [];
        if (events.length < 200) {
          events.push(message);
          this.earlyEvents.set(threadId, events);
        }
      }
      return;
    }
    if (method === 'serverRequest/resolved') {
      const key = String(p.requestId);
      session.permissions.delete(key);
      session.questions.delete(key);
    }
    if (method === 'turn/started') {
      session.turnId = string(object(p.turn).id);
      session.running = true;
    }
    if (method === 'item/agentMessage/delta') {
      const id = string(p.itemId);
      let m = session.messages.find((m) => m.id === id);
      if (!m) {
        m = { id, role: 'assistant', text: '', state: '' };
        session.messages.push(m);
      }
      m.text = (m.text + string(p.delta)).slice(0, 100000);
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = object(p.item),
        type = string(item.type),
        id = string(item.id);
      if (type === 'agentMessage' && method === 'item/completed') {
        const old = session.messages.find((m) => m.id === id);
        if (old) old.text = string(item.text).slice(0, 100000);
        else
          session.messages.push({
            id,
            role: 'assistant',
            text: string(item.text).slice(0, 100000),
            state: '',
          });
      }
      if (
        ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch', 'dynamicToolCall'].includes(
          type,
        )
      ) {
        const m = {
          id,
          role: 'tool' as const,
          text:
            type === 'commandExecution'
              ? 'Command'
              : type === 'mcpToolCall'
                ? string(item.tool)
                : type,
          state: method === 'item/started' ? 'running' : string(item.status, 'completed'),
          ...(type === 'commandExecution'
            ? { execution: executionEvidence(item.command, item.aggregatedOutput, item.exitCode) }
            : {}),
        };
        const old = session.messages.findIndex((v) => v.id === id);
        if (old >= 0) session.messages[old] = m;
        else session.messages.push(m);
      }
    }
    if (method === 'turn/completed') {
      const turn = object(p.turn);
      session.running = false;
      session.turnId = '';
      session.outcome =
        turn.status === 'completed'
          ? 'succeeded'
          : turn.status === 'interrupted'
            ? 'interrupted'
            : 'failed';
      session.permissions.clear();
      session.questions.clear();
      session.messages.push({
        id: string(turn.id) + ':status',
        role: 'status',
        text:
          session.outcome === 'succeeded'
            ? 'Request complete'
            : session.outcome === 'interrupted'
              ? 'Request stopped · partial work is retained'
              : 'Request failed · partial work is retained',
        state: session.outcome,
      });
    }
    session.messages = session.messages.slice(-200);
    this.onEvent?.({ type: method, sessionId: threadId });
  }
  async models(_directory: string): Promise<AgentModel[]> {
    const out: AgentModel[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      let response: Record<string, unknown>;
      try {
        response = object(
          await this.rpc('model/list', { limit: 100, ...(cursor ? { cursor } : {}) }),
        );
      } catch (error) {
        if (page !== 0 || !(error instanceof CodexRpcError && error.code === -32602)) throw error;
        response = object(await this.rpc('model/list', {}));
      }
      for (const raw of list(response.data)) {
        const m = object(raw);
        if (m.hidden === true) continue;
        out.push({
          id: string(m.model, string(m.id)),
          providerId: 'codex',
          name: string(m.displayName),
          images: Array.isArray(m.inputModalities) && m.inputModalities.includes('image'),
          tools: true,
          reasoningEfforts: Array.isArray(m.supportedReasoningEfforts)
            ? m.supportedReasoningEfforts
                .map((raw) => string(object(raw).reasoningEffort))
                .filter(Boolean)
            : [],
          defaultReasoning: string(m.defaultReasoningEffort),
        });
      }
      cursor = typeof response.nextCursor === 'string' ? response.nextCursor : undefined;
      if (!cursor) break;
    }
    return out.slice(0, 3000);
  }
  private options(directory: string) {
    return {
      cwd: directory,
      sandbox: 'workspace-write',
      approvalPolicy: 'on-request',
      developerInstructions:
        'You are the native agent for Loom, a scientific writing workspace. The current working directory is the author’s paper. Work only inside the paper folder unless the user explicitly approves otherwise. Never read or write credentials, .env files, keys, tokens, or secret stores. Do not use the network unless the user explicitly asks. Use native filesystem, file editing and shell tools to read, create and revise manuscript files. Use Loom MCP tools for paper structure and PDF status/builds. Browser/editor UI automation is not needed for local paper files. Answer discussion questions without editing unless asked to make changes. Preserve unrelated writing and never commit or push without an explicit author request.',
      approvalsReviewer: 'user',
    };
  }
  private replay(sessionId: string) {
    const events = this.earlyEvents.get(sessionId) ?? [];
    this.earlyEvents.delete(sessionId);
    for (const event of events) this.receive(event);
  }
  async create(directory: string) {
    const response = object(await this.rpc('thread/start', this.options(directory)));
    const id = string(object(response.thread).id);
    this.sessions.set(id, {
      directory,
      messages: [],
      turnId: '',
      running: false,
      outcome: '',
      permissions: new Map(),
      questions: new Map(),
    });
    this.replay(id);
    return id;
  }
  async resume(sessionId: string, directory: string) {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      if (existing.directory !== directory)
        throw new Error('This Codex conversation belongs to another paper folder.');
      return;
    }
    const response = object(
      await this.rpc('thread/resume', {
        threadId: sessionId,
        ...this.options(directory),
        excludeTurns: false,
      }),
    );
    const thread = object(response.thread);
    if (string(thread.cwd) !== directory)
      throw new Error('This Codex conversation belongs to another paper folder.');
    const s: Session = {
      directory,
      messages: [],
      turnId: '',
      running: string(object(thread.status).type) === 'active',
      outcome: '',
      permissions: new Map(),
      questions: new Map(),
    };
    this.sessions.set(sessionId, s);
    for (const raw of Array.isArray(thread.turns) ? thread.turns : []) {
      const turn = object(raw);
      if (turn.status === 'inProgress') s.turnId = string(turn.id);
      for (const value of Array.isArray(turn.items) ? turn.items : []) {
        const item = object(value);
        if (item.type === 'commandExecution')
          s.messages.push({
            id: string(item.id),
            role: 'tool',
            text: 'Command',
            state: string(item.status),
            execution: executionEvidence(item.command, item.aggregatedOutput, item.exitCode),
          });
        if (item.type === 'agentMessage')
          s.messages.push({
            id: string(item.id),
            role: 'assistant',
            text: string(item.text).slice(0, 100000),
            state: '',
          });
        if (item.type === 'userMessage') {
          const content = Array.isArray(item.content) ? item.content : [];
          s.messages.push({
            id: string(item.id),
            role: 'user',
            text: content
              .map((v) => string(object(v).text))
              .join('\n')
              .slice(0, 100000),
            state: '',
          });
        }
      }
    }
    s.messages = s.messages.slice(-200);
    this.replay(sessionId);
  }
  async session(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error('Reconnect this Codex conversation.');
    return { location: { directory: s.directory }, outcome: s.outcome };
  }
  async submit(
    sessionId: string,
    prompt: string,
    model: AgentModel,
    files: string[],
    settings: AgentSettings = defaultAgentSettings(),
  ) {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error('Reconnect this conversation.');
    const imageFiles = files.filter((path) => imageMime(path));
    const textFiles = files.filter((path) => !imageMime(path));
    const text =
      prompt +
      (textFiles.length
        ? '\n\nExplicitly attached project files (inspect these paths):\n' + textFiles.join('\n')
        : '');
    s.running = true;
    s.outcome = '';
    try {
      const response = object(
        await this.rpc('turn/start', {
          threadId: sessionId,
          input: [
            { type: 'text', text, text_elements: [] },
            ...imageFiles.map((path) => ({ type: 'localImage', path })),
          ],
          model: model.id,
          cwd: s.directory,
          ...codexTurnPolicy(settings),
          ...(settings.reasoning ? { effort: settings.reasoning } : {}),
        }),
      );
      const turnId = string(object(response.turn).id);
      if (s.running) s.turnId = turnId;
      s.messages.push({ id: turnId + ':user', role: 'user', text: prompt, state: '' });
    } catch (error) {
      // Admission can time out after Codex accepted a turn. Stop the owned process
      // before the caller takes its final filesystem checkpoint.
      if (error instanceof AgentRequestError && error.disposition === 'rejected') {
        s.running = false;
        s.outcome = 'failed';
      } else {
        await this.close();
      }
      throw error;
    }
  }
  async steer(sessionId: string, text: string) {
    const session = this.sessions.get(sessionId);
    if (!session?.running || !session.turnId)
      throw new Error('The request has ended. Send your draft as a new message.');
    const expectedTurnId = session.turnId;
    await this.rpc('turn/steer', {
      threadId: sessionId,
      expectedTurnId,
      input: [{ type: 'text', text, text_elements: [] }],
    });
    session.messages.push({
      id: expectedTurnId + ':steer:' + crypto.randomUUID(),
      role: 'user',
      text,
      state: '',
    });
  }
  async interrupt(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (s?.turnId) await this.rpc('turn/interrupt', { threadId: sessionId, turnId: s.turnId });
  }
  async active(sessionId: string) {
    return this.sessions.get(sessionId)?.running ?? false;
  }
  async messages(sessionId: string) {
    return this.sessions.get(sessionId)?.messages ?? [];
  }
  async pending(sessionId: string) {
    const s = this.sessions.get(sessionId);
    return {
      permissions: [...(s?.permissions ?? [])].map(([id, r]) => {
        const paths = r.method.includes('fileChange') ? approvalPaths(r.params) : [];
        const action = r.method.includes('fileChange')
          ? paths.length
            ? `Change ${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}`
            : 'Change project files'
          : r.method.includes('permissions')
            ? 'Grant access for this agent request'
            : 'Run a command';
        return {
          id,
          action: action.slice(0, 300),
          resources: [
            ...(r.method.includes('permissions')
              ? [
                  string(r.params.reason, 'Requested native access'),
                  JSON.stringify(r.params.permissions).slice(0, 3000),
                ]
              : paths.length
                ? paths
                : [
                    string(r.params.command, string(r.params.reason, 'Requested native operation')),
                  ]),
          ],
        };
      }),
      questions: [...(s?.questions ?? [])].map(([id, r]) => ({
        id,
        title:
          r.method === 'mcpServer/elicitation/request'
            ? string(r.params.message).slice(0, 1000)
            : 'A question about your paper',
        rejectable: r.method === 'mcpServer/elicitation/request',
        fields:
          r.method === 'mcpServer/elicitation/request'
            ? this.elicitationFields(r.params)
            : list(r.params.questions).map((value) => {
                const q = object(value);
                return {
                  key: string(q.id),
                  type: 'string',
                  title: string(q.question),
                  description: string(q.header),
                  required: true,
                  options: Array.isArray(q.options)
                    ? q.options.map((v) => {
                        const o = object(v);
                        return { value: string(o.label), label: string(o.label) };
                      })
                    : [],
                };
              }),
      })),
    };
  }
  private elicitationFields(params: Record<string, unknown>) {
    if (params.mode === 'url')
      return [
        {
          key: 'external',
          title: 'Complete the requested action in your browser, then continue here.',
          description: string(params.url),
          type: 'external',
          required: false,
          options: [],
        },
      ];
    const schema = object(params.requestedSchema),
      properties = object(schema.properties ?? {});
    return Object.entries(properties)
      .slice(0, 100)
      .map(([key, raw]) => {
        const field = object(raw);
        const enums = Array.isArray(field.enum) ? field.enum : [];
        const items = field.items && typeof field.items === 'object' ? object(field.items) : {};
        const itemEnums = Array.isArray(items.enum) ? items.enum : [];
        return {
          key,
          title: string(field.title, key).slice(0, 1000),
          description: string(field.description).slice(0, 3000),
          type:
            field.type === 'array'
              ? 'multiselect'
              : ['boolean', 'number', 'integer'].includes(string(field.type))
                ? string(field.type)
                : 'string',
          required: Array.isArray(schema.required) && schema.required.includes(key),
          options: (field.type === 'array' ? itemEnums : enums)
            .slice(0, 100)
            .map((v) => ({ value: String(v), label: String(v) })),
        };
      });
  }
  async permission(sessionId: string, id: string, reply: 'once' | 'reject') {
    const s = this.sessions.get(sessionId),
      r = s?.permissions.get(id);
    if (!r) throw new Error('This approval request is no longer pending.');
    if (r.method === 'item/permissions/requestApproval') {
      this.write({
        id: r.nativeId,
        result: { permissions: reply === 'reject' ? {} : r.params.permissions, scope: 'turn' },
      });
      s!.permissions.delete(id);
      return;
    }
    const decision = reply === 'reject' ? 'decline' : 'accept';
    const options = r.params.availableDecisions;
    if (Array.isArray(options) && !options.includes(decision))
      throw new Error(
        'This native approval needs options not supported in Loom. Deny it or use Codex directly.',
      );
    this.write({ id: r.nativeId, result: { decision } });
    s!.permissions.delete(id);
  }
  async answer(sessionId: string, id: string, answer: unknown, reject = false) {
    const s = this.sessions.get(sessionId),
      r = s?.questions.get(id);
    if (!r) throw new Error('This question is no longer pending.');
    const values = object(answer);
    if (r.method === 'mcpServer/elicitation/request') {
      this.write({
        id: r.nativeId,
        result: reject ? { action: 'decline' } : { action: 'accept', content: values },
      });
      s!.questions.delete(id);
      return;
    }
    this.write({
      id: r.nativeId,
      result: {
        answers: Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            { answers: Array.isArray(value) ? value : [String(value)] },
          ]),
        ),
      },
    });
    s!.questions.delete(id);
  }
  async close() {
    this.onLost = undefined;
    const child = this.child;
    const exited = child.exitCode !== null || child.signalCode !== null;
    const stopped = exited
      ? Promise.resolve()
      : new Promise<void>((resolve) => child.once('close', () => resolve()));
    this.fail();
    await stopped;
  }
}

/** Translate explicit chat choices into Codex's own runtime policy. */
export function codexTurnPolicy(settings: AgentSettings) {
  if (settings.permissionMode === 'full-access')
    return {
      approvalPolicy: 'never',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'dangerFullAccess' },
    };
  if (settings.permissionMode === 'supervised')
    return {
      approvalPolicy: 'untrusted',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'readOnly' },
    };
  return {
    approvalPolicy: 'on-request',
    approvalsReviewer: settings.permissionMode === 'auto' ? 'auto_review' : 'user',
    sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
  };
}
