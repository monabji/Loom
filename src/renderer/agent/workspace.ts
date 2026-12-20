import { createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from 'solid-js';
import {
  defaultAgentSettings,
  isCli,
  type AgentSettings,
  type AgentWorkspaceContext,
  type AgentCommand,
  type AgentModel,
  type AgentState,
  type HarnessKind,
} from '../../contracts/agent';
import type { ProjectWorkspace } from '../editor/documents';
import { imageMime } from '../../domain/images';
async function createImageThumbnail(mime: string, data: string) {
  const source = new Image();
  source.src = `data:${mime};base64,${data}`;
  await source.decode();
  const scale = Math.min(1, 260 / source.naturalWidth, 180 / source.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.82);
}
export function createAgentWorkspace(
  projects: ProjectWorkspace,
  report: (text: string) => void,
  workspaceContext: () => AgentWorkspaceContext = () => ({}),
) {
  const [state, setState] = createSignal<AgentState | null>(null),
    [error, setError] = createSignal(''),
    [busy, setBusy] = createSignal(false),
    [initializing, setInitializing] = createSignal(false),
    [fixDraft, setFixDraft] = createSignal(false),
    [draft, setDraftValue] = createSignal(''),
    [modelKey, setModelKeyValue] = createSignal(''),
    [open, setExpanded] = createSignal(false),
    [hidden, setHidden] = createSignal(false),
    [attachments, setAttachments] = createSignal<string[]>([]),
    [imagePreview, setImagePreview] = createSignal<{
      path: string;
      url: string;
      submitted: boolean;
    } | null>(null),
    [selection, setSelection] = createSignal<{ path: string; text: string } | null>(null),
    [submitting, setSubmitting] = createSignal(false);
  function setOpen(value: boolean) {
    if (value) setHidden(false);
    setExpanded(value);
  }
  let generation = 0,
    disposed = false,
    polling = false,
    sequence = 0,
    accepted = 0,
    cancelAfterSend = false,
    imageSequence = 0,
    draftTimer: ReturnType<typeof setTimeout> | undefined,
    pendingDraft: { key: string; text: string } | null = null,
    uncertainAdmissionError = '';
  const imageThumbnailCache = new Map<string, string | null>(),
    imageThumbnailRequests = new Map<string, Promise<string | null>>();
  const [runtimePaths, setRuntimePaths] = createSignal<Record<string, string>>({});
  function runtimePath(kind: HarnessKind) {
    const draft = runtimePaths()[kind];
    if (draft !== undefined) return draft;
    try {
      return window.localStorage.getItem('loom:agent-runtime:v1:' + kind) ?? '';
    } catch {
      return '';
    }
  }
  function setRuntimePath(kind: HarnessKind, value: string) {
    setRuntimePaths((old) => ({ ...old, [kind]: value }));
    try {
      window.localStorage.setItem('loom:agent-runtime:v1:' + kind, value);
    } catch {
      /* The path remains usable for this window. */
    }
  }
  const settings = () => state()?.settings ?? defaultAgentSettings();
  async function setSettings(value: AgentSettings) {
    const projectId = projects.project()?.id;
    if (projectId) return !!(await act({ type: 'settings', projectId, settings: value }));
    return false;
  }
  const key = () => `loom:agent-draft:${projects.project()?.id ?? 'none'}`;
  function persistDraft(storageKey: string, text: string) {
    try {
      window.localStorage.setItem(storageKey, text);
    } catch {
      setError(
        'The request draft could not be stored locally. Keep this window open until you send or copy it.',
      );
    }
  }
  function flushDraft() {
    clearTimeout(draftTimer);
    draftTimer = undefined;
    const pending = pendingDraft;
    pendingDraft = null;
    if (pending) persistDraft(pending.key, pending.text);
  }
  function setDraft(text: string) {
    if (!text.trim()) setFixDraft(false);
    setDraftValue(text);
    clearTimeout(draftTimer);
    draftTimer = undefined;
    if (!text) {
      flushDraft();
      persistDraft(key(), text);
      return;
    }
    // localStorage is synchronous and disk-backed. Debounce it off the
    // composer's per-keystroke path; the in-memory draft is always current.
    const storageKey = key();
    pendingDraft = { key: storageKey, text };
    draftTimer = setTimeout(() => {
      draftTimer = undefined;
      const pending = pendingDraft;
      pendingDraft = null;
      if (pending) persistDraft(pending.key, pending.text);
    }, 400);
  }
  async function setModelKey(value: string) {
    setModelKeyValue(value);
    const chosen = state()?.models.find((m) => `${m.providerId}:${m.id}` === value);
    const clearReasoning =
      settings().reasoning && !(chosen?.reasoningEfforts ?? []).includes(settings().reasoning);
    try {
      window.localStorage.setItem(
        `loom:agent-model:${projects.project()?.id}:${state()?.harness}`,
        value,
      );
    } catch {
      /* Selection still works for this session. */
    }
    if (clearReasoning) await setSettings({ ...settings(), reasoning: '' });
  }
  const harnessIdentity = createMemo(() =>
    state()?.connection === 'connected' ? `${state()?.projectId}:${state()?.harness}` : '',
  );
  createEffect(() => {
    const identity = harnessIdentity();
    if (identity) {
      try {
        setModelKeyValue(window.localStorage.getItem('loom:agent-model:' + identity) ?? '');
      } catch {
        setModelKeyValue('');
      }
    }
  });
  const model = createMemo(
    () =>
      state()?.models.find((m) => `${m.providerId}:${m.id}` === modelKey()) ?? state()?.models[0],
  );
  async function request(command: AgentCommand, quiet = false) {
    if (!window.loom) {
      if (!quiet) setError('Agent connections require the Loom desktop application.');
      return;
    }
    const current = generation,
      requestId = ++sequence;
    const result = await window.loom.agent(command);
    if (disposed || current !== generation || projects.project()?.id !== command.projectId) return;
    if (!result.ok) {
      if (!quiet) {
        if (command.type === 'send' && /HTTP 5\d\d/.test(result.error.message))
          uncertainAdmissionError = result.error.message;
        setError(result.error.message);
      }
      return;
    }
    if (requestId >= accepted) {
      accepted = requestId;
      setState((previous) => {
        const value = result.value;
        if (!previous) return value;
        const stable = <T extends { id: string }>(old: T[], next: T[]) => {
          const byId = new Map(old.map((item) => [item.id, item]));
          return next.map((item) => {
            const existing = byId.get(item.id);
            return existing && JSON.stringify(existing) === JSON.stringify(item) ? existing : item;
          });
        };
        return {
          ...value,
          models: stable(previous.models, value.models),
          providers: stable(previous.providers, value.providers),
          sessions: stable(previous.sessions, value.sessions),
          messages: stable(previous.messages, value.messages),
          permissions: stable(previous.permissions, value.permissions),
          questions: stable(previous.questions, value.questions),
          turns: stable(previous.turns, value.turns),
        };
      });
    }
    if (!quiet) setError('');
    else if (
      uncertainAdmissionError &&
      command.type === 'status' &&
      !result.value.error.startsWith('Request status uncertain: ')
    ) {
      if (error() === uncertainAdmissionError) setError('');
      uncertainAdmissionError = '';
    }
    return result.value;
  }
  async function refresh(detect = false) {
    const projectId = projects.project()?.id;
    if (!projectId || polling || busy()) return;
    const current = generation;
    polling = true;
    if (!state()) setInitializing(true);
    try {
      await request({ type: 'status', projectId, detect }, !detect);
    } finally {
      if (current === generation) {
        polling = false;
        setInitializing(false);
      }
    }
  }
  const identity = createMemo(() => projects.project()?.id);
  createEffect(() => {
    const id = identity();
    untrack(() => {
      ++generation;
      polling = false;
      setInitializing(false);
      accepted = ++sequence;
      setState(null);
      setError('');
      setAttachments([]);
      setImagePreview(null);
      imageThumbnailCache.clear();
      imageThumbnailRequests.clear();
      ++imageSequence;
      setSelection(null);
      setFixDraft(false);
      setOpen(false);
      setBusy(false);
      setSubmitting(false);
      setModelKey('');
      if (pendingDraft && pendingDraft.key !== key()) flushDraft();
      try {
        setDraftValue((window.localStorage.getItem(key()) ?? '').slice(0, 50000));
      } catch {
        setDraftValue('');
      }
      if (id) void refresh();
    });
  });
  const saveIdentity = createMemo(() => state()?.saveRequest?.id);
  createEffect(() => {
    const requestId = saveIdentity();
    const projectId = untrack(() => state()?.projectId);
    if (!requestId || !projectId) return;
    untrack(() => {
      void (async () => {
        let saved = false;
        try {
          saved = !!(await projects.flushPending());
        } catch {
          /* Send a failed acknowledgment; preserve recovery. */
        }
        if (projects.project()?.id !== projectId || state()?.saveRequest?.id !== requestId) return;
        await request({
          type: 'save-result',
          projectId,
          requestId,
          saved,
          revision: projects.project()?.sourceRevision,
        });
      })();
    });
  });
  async function act(command: AgentCommand) {
    if (busy()) return;
    const current = generation;
    setBusy(true);
    try {
      return await request(command);
    } finally {
      if (current === generation) setBusy(false);
    }
  }
  async function connect(
    harness: HarnessKind,
    endpoint?: string,
    username?: string,
    password?: string,
    executable?: string,
  ) {
    const projectId = projects.project()?.id;
    if (!projectId) {
      setError('Open a paper folder before connecting an agent.');
      return false;
    }
    return !!(await act({
      type: 'connect',
      projectId,
      harness,
      endpoint,
      username,
      password,
      executable: executable ?? runtimePath(harness),
    }));
  }
  async function newChat() {
    const projectId = projects.project()?.id;
    if (!projectId) return false;
    const result = await act({ type: 'session', projectId });
    if (result) {
      setOpen(true);
      closeImage();
    }
    return !!result;
  }
  async function selectChat(sessionId: string) {
    const projectId = projects.project()?.id;
    if (!projectId) return;
    const ref = state()?.sessions.find((s) => s.id === sessionId);
    if (ref && (ref.harness !== state()?.harness || state()?.connection !== 'connected')) {
      if (!(await connect(ref.harness))) return false;
    }
    const result = await act({ type: 'session', projectId, sessionId });
    if (result) {
      setOpen(true);
      closeImage();
      return true;
    }
    return false;
  }
  async function send() {
    if (state()?.running && isCli(state()!.harness)) {
      report('Wait for this CLI request to finish or stop it. Your next message is saved.');
      return;
    }
    if (state()?.running) return sendFollowUp();
    const projectId = projects.project()?.id,
      prompt = draft().trim(),
      chosen = model();
    if (
      !projectId ||
      !prompt ||
      !chosen ||
      busy() ||
      state()?.running ||
      state()?.sessionUnavailable
    )
      return;
    if (attachments().some((path) => imageMime(path)) && !chosen.images) {
      return;
    }
    // Capture visible errors before saving/refreshing can clear their notices.
    const observedContext = workspaceContext();
    const agentError = error() || state()?.error;
    if (agentError)
      observedContext.errors = [
        ...(observedContext.errors ?? []),
        { source: 'agent' as const, message: agentError.slice(0, 2000) },
      ].slice(0, 8);
    const current = generation;
    setBusy(true);
    setSubmitting(true);
    cancelAfterSend = false;
    setOpen(true);
    try {
      if (!(await projects.flushPending())) {
        setError('Save your paper before sending. Your request is kept here.');
        return;
      }
      await projects.command({ type: 'refresh' });
      if (current !== generation || projects.project()?.id !== projectId) return;
      if (
        projects
          .project()
          ?.files.some((f) => !f.deleted && (f.conflict || projects.live(f.id)?.dirty))
      ) {
        setError(
          'Your writing changed while preparing the request. Finish the current edit or review the conflict, then send again.',
        );
        return;
      }
      let sessionId = state()?.sessionId;
      if (!sessionId) {
        const created = await request({ type: 'session', projectId });
        sessionId = created?.sessionId;
      }
      if (!sessionId || cancelAfterSend) return;
      const sent = await request({
        type: 'send',
        projectId,
        sessionId,
        prompt,
        model: chosen,
        attachments: attachments(),
        selection: selection(),
        revision: projects.project()!.sourceRevision!,
        workspaceContext: observedContext,
      });
      if (sent) {
        if (draft().trim() === prompt) setDraft('');
        setAttachments([]);
        setSelection(null);
      }
      if (cancelAfterSend && sent) await request({ type: 'cancel', projectId });
    } finally {
      if (current === generation) {
        setBusy(false);
        setSubmitting(false);
        void refresh();
      }
    }
  }
  async function sendFollowUp() {
    const current = state(),
      prompt = draft().trim();
    const turn = current?.turns.find((t) => t.status === 'running');
    if (!current?.running || !current.sessionId || !turn || busy() || !prompt) return;
    if (attachments().length || selection()) {
      setError(
        'Send text only while the agent works. You can attach files or selections afterward.',
      );
      return;
    }
    const sent = await act({
      type: 'steer',
      projectId: current.projectId,
      sessionId: current.sessionId,
      turnId: turn.id,
      prompt,
    });
    if (sent && draft().trim() === prompt) setDraft('');
  }
  async function cancel() {
    if (submitting()) {
      cancelAfterSend = true;
      report('Stopping the request as soon as the agent accepts it.');
      return;
    }
    const projectId = projects.project()?.id;
    if (projectId) await act({ type: 'cancel', projectId });
  }
  async function attachFiles(): Promise<boolean> {
    const projectId = projects.project()?.id;
    if (!projectId || !window.loom || busy()) return false;
    const limit = 20 - attachments().length;
    if (!limit) {
      setError('Attach up to 20 files per request.');
      return false;
    }
    const current = generation;
    setBusy(true);
    try {
      const result = await window.loom.chooseAttachments({ projectId, limit });
      if (current !== generation || projects.project()?.id !== projectId) return false;
      if (!result.ok) {
        setError(result.error.message);
        return false;
      }
      if (result.value.cancelled) return false;
      if (result.value.imported) await projects.command({ type: 'refresh' });
      if (current !== generation || projects.project()?.id !== projectId) return false;
      const paths = [...new Set([...attachments(), ...result.value.paths])];
      if (paths.length > 20) {
        setError('Attach up to 20 files per request.');
        return false;
      }
      setAttachments(paths);
      setError('');
      if (result.value.imported)
        report(
          `${result.value.imported} file${result.value.imported === 1 ? '' : 's'} copied into this paper.`,
        );
      return paths.length > 0;
    } finally {
      if (current === generation) setBusy(false);
    }
  }
  async function showImage(path: string) {
    const projectId = projects.project()?.id;
    const current = generation;
    const requestId = ++imageSequence;
    if (!projectId || !window.loom) return;
    const result = await window.loom.project({ type: 'preview-image', projectId, path });
    if (
      current !== generation ||
      requestId !== imageSequence ||
      projects.project()?.id !== projectId
    )
      return;
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    const preview = result.value?.imagePreview;
    if (preview) {
      setImagePreview({
        path: preview.path,
        url: `data:${preview.mime};base64,${preview.data}`,
        submitted: false,
      });
      setError('');
    }
  }
  async function showSubmittedImage(turnId: string, path: string) {
    const projectId = projects.project()?.id,
      sessionId = state()?.sessionId,
      current = generation,
      requestId = ++imageSequence;
    if (!projectId || !sessionId || !window.loom) return;
    const result = await window.loom.agent({
      type: 'preview-submitted-image',
      projectId,
      turnId,
      path,
    });
    if (
      current !== generation ||
      requestId !== imageSequence ||
      projects.project()?.id !== projectId ||
      state()?.sessionId !== sessionId
    )
      return;
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    const preview = result.value.imagePreview;
    if (preview) {
      setImagePreview({
        path: preview.path,
        url: `data:${preview.mime};base64,${preview.data}`,
        submitted: true,
      });
      setError('');
    }
  }
  async function projectImageThumbnail(path: string) {
    const projectId = projects.project()?.id,
      current = generation;
    if (!projectId || !window.loom) return null;
    try {
      const result = await window.loom.project({ type: 'preview-image', projectId, path });
      if (!result.ok || current !== generation || projects.project()?.id !== projectId) return null;
      const preview = result.value?.imagePreview;
      if (!preview) return null;
      const thumbnail = await createImageThumbnail(preview.mime, preview.data);
      return current === generation && projects.project()?.id === projectId ? thumbnail : null;
    } catch {
      return null;
    }
  }
  async function submittedImageThumbnail(turnId: string, path: string) {
    const projectId = projects.project()?.id,
      sessionId = state()?.sessionId,
      loom = window.loom;
    if (!projectId || !sessionId || !loom) return null;
    const key = `${projectId}:${sessionId}:${turnId}:${path}`;
    if (imageThumbnailCache.has(key)) return imageThumbnailCache.get(key)!;
    const pending = imageThumbnailRequests.get(key);
    if (pending) return pending;
    const current = generation;
    const request = (async () => {
      try {
        const result = await loom.agent({
          type: 'preview-submitted-image',
          projectId,
          turnId,
          path,
        });
        if (
          !result.ok ||
          current !== generation ||
          projects.project()?.id !== projectId ||
          state()?.sessionId !== sessionId
        )
          return null;
        const preview = result.value.imagePreview;
        if (!preview) return null;
        const thumbnail = await createImageThumbnail(preview.mime, preview.data);
        if (current !== generation || state()?.sessionId !== sessionId) return null;
        imageThumbnailCache.set(key, thumbnail);
        return thumbnail;
      } catch {
        imageThumbnailCache.set(key, null);
        return null;
      } finally {
        imageThumbnailRequests.delete(key);
      }
    })();
    imageThumbnailRequests.set(key, request);
    return request;
  }
  function closeImage() {
    ++imageSequence;
    setImagePreview(null);
  }
  async function pasteImage(file: File) {
    const projectId = projects.project()?.id;
    if (!projectId || busy() || state()?.running) {
      setError(
        !projectId
          ? 'Open a paper before pasting an image.'
          : 'Wait for the current operation to finish before pasting an image.',
      );
      return;
    }
    const current = generation;
    if (attachments().length >= 20) {
      setError('Attach up to 20 files per request.');
      return;
    }
    const extension = (
      {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/gif': 'gif',
        'image/webp': 'webp',
      } as Record<string, string>
    )[file.type];
    if (!extension || file.size > 10 * 1024 * 1024) {
      setError('Paste a PNG, JPEG, GIF or WebP image of at most 10 MiB.');
      return;
    }
    setBusy(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the pasted image.'));
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result.split(',')[1] ?? '')
            : reject(new Error('Could not read the pasted image.'));
        reader.readAsDataURL(file);
      });
      if (current !== generation || projects.project()?.id !== projectId) return;
      const path = `loom-paste-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}.${extension}`;
      const result = await projects.command({ type: 'import-image', projectId, path, data });
      if (current !== generation || projects.project()?.id !== projectId) return;
      if (result?.ok) {
        if (attachments().length >= 20) {
          setError(`Image saved as ${path}, but the attachment limit was reached.`);
          return;
        }
        setAttachments((old) => [...old, path]);
        setError('');
        report(`Pasted image saved as ${path}`);
      } else if (result && !result.ok)
        setError(`${result.error.message} Check whether ${path} was saved before retrying.`);
    } catch (error) {
      if (current === generation)
        setError(error instanceof Error ? error.message : 'Could not paste the image.');
    } finally {
      if (current === generation) setBusy(false);
    }
  }
  function attachSelection() {
    const file = projects.file(),
      caret = file ? projects.caret(file.id) : undefined;
    const text = file ? projects.live(file.id)?.doc.getText('source').toString() : undefined;
    if (!file || !caret || text === undefined || caret.anchor === caret.head) {
      setError('Select a passage in the source editor, then choose Attach selected text.');
      return false;
    }
    const value = text.slice(
      Math.min(caret.anchor, caret.head),
      Math.max(caret.anchor, caret.head),
    );
    if (value.length > 50000) {
      setError('Select a shorter passage (up to 50,000 characters).');
      return false;
    }
    setSelection({ path: file.path, text: value });
    setError('');
    return true;
  }
  async function review(turnId: string, path: string, action: 'keep' | 'revert') {
    const projectId = projects.project()?.id;
    if (!projectId || busy()) return;
    setBusy(true);
    try {
      if (!(await projects.flushPending())) return;
      await projects.command({ type: 'refresh' });
      if (projects.project()?.id !== projectId) return;
      const result = await request({
        type: 'review',
        projectId,
        turnId,
        path,
        action,
        revision: projects.project()!.sourceRevision!,
      });
      if (result) {
        await projects.command({ type: 'refresh' });
        report(
          action === 'keep'
            ? 'Change kept.'
            : 'Change reverted; compatible newer writing is retained.',
        );
        return true;
      }
      return false;
    } finally {
      setBusy(false);
    }
  }
  onMount(() => {
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      // Run status needs a fast loop. An idle connected session only needs a
      // slow liveness check; actions already return a fresh snapshot.
      if (state()?.running) void refresh();
      else if (state()?.connection === 'connected' && ticks % 14 === 0) void refresh();
    }, 750);
    const flushOnPageHide = () => flushDraft();
    const flushWhenHidden = () => {
      if (window.document?.visibilityState === 'hidden') flushDraft();
    };
    window.addEventListener?.('pagehide', flushOnPageHide);
    window.addEventListener?.('beforeunload', flushOnPageHide);
    window.document?.addEventListener('visibilitychange', flushWhenHidden);
    const unsub = window.loom?.onServiceEvent((event) => {
      if (event.status.state === 'ready') void refresh();
      else if (event.status.state === 'unavailable') {
        ++generation;
        accepted = ++sequence;
        polling = false;
        setInitializing(false);
        setBusy(false);
        setSubmitting(false);
        setState((previous) =>
          previous
            ? { ...previous, connection: 'interrupted', permissions: [], questions: [] }
            : null,
        );
        if (state()?.sessionId || state()?.running)
          setError(
            'The local service was interrupted. Reconnect the agent to recover this conversation and its changes.',
          );
      }
    });
    const unsubInterrupted = window.loom?.onAgentInterrupted?.((event) => {
      const projectId = projects.project()?.id;
      if (!projectId || event.projectId !== projectId) return;
      const message =
        'Agent connection interrupted. Reconnect to recover the conversation and review partial changes.';
      setError(message);
      // Bypass refresh()'s busy gate: connection loss can arrive while connect()
      // still holds busy, and the sequence guard ignores its late response.
      void request({ type: 'status', projectId }, true)
        .then((next) => {
          // A delayed loss event after a successful reconnect must not leave a
          // stale interruption banner over a connected session.
          if (next?.connection === 'connected' && error() === message) setError('');
        })
        .catch(() => {});
    });
    onCleanup(() => {
      clearInterval(timer);
      unsub?.();
      unsubInterrupted?.();
      window.removeEventListener?.('pagehide', flushOnPageHide);
      window.removeEventListener?.('beforeunload', flushOnPageHide);
      window.document?.removeEventListener('visibilitychange', flushWhenHidden);
    });
  });
  onCleanup(() => {
    flushDraft();
    disposed = true;
    ++generation;
  });
  return {
    state,
    settings,
    setSettings,
    runtimePath,
    setRuntimePath,
    error,
    setError,
    busy,
    initializing,
    draft,
    fixDraft,
    setFixDraft,
    setDraft,
    model,
    modelKey,
    setModelKey,
    open,
    setOpen,
    hidden,
    setHidden,
    attachments,
    imagePreview,
    closeImage,
    showSubmittedImage,
    submittedImageThumbnail,
    projectImageThumbnail,
    showImage,
    pasteImage,
    setAttachments,
    selection,
    setSelection,
    submitting,
    request,
    refresh,
    connect,
    newChat,
    selectChat,
    send,
    cancel,
    attachSelection,
    attachFiles,
    review,
    act,
    projects,
  };
}
export type AgentWorkspace = ReturnType<typeof createAgentWorkspace>;
export const modelIdentity = (model: AgentModel) => `${model.providerId}:${model.id}`;
