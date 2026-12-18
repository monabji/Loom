import { researchCommandSchema, researchResultSchema } from '../contracts/research';
import { ResearchService } from './research/service';
import { ManuscriptService } from './manuscript/service';
import { manuscriptCommandSchema, manuscriptResultSchema } from '../contracts/manuscript';
import { agentCommandSchema, agentResultSchema } from '../contracts/agent';
import { AgentService } from './agents/service';
import { latexCommandSchema, latexResultSchema, type LatexValue } from '../contracts/latex';
import { BuildService } from './latex/builds';
import { TexlabClient, projectStructure } from './latex/language';
import { join } from 'node:path';
import { appendFileSync } from 'node:fs';
import { serviceRequestSchema } from '../contracts/desktop';
import { projectCommandSchema } from '../contracts/project';
import { ProjectService } from './project/projects';
import { MetadataStore } from './project/store';
import { HistoryStore } from './project/history';
import { historyCommandSchema, historyResultSchema } from '../contracts/history';
import { gitCommandSchema, gitResultSchema } from '../contracts/git';
import { cloneRepository, GitService } from './git/service';
import { sourceArchive, sourcePreflight } from './git/export';
import { z } from 'zod';
import { APP_VERSION } from '../version';
const port = process.parentPort;
if (!port) throw new Error('The Loom service requires a parent port.');
function recordServiceFailure(kind: string, value: unknown): void {
  try {
    const detail =
      value instanceof Error ? value.stack || `${value.name}: ${value.message}` : String(value);
    appendFileSync(
      join(process.argv[2], 'loom-crash.log'),
      `[${new Date().toISOString()}] service ${kind}\n${detail.slice(0, 20000)}\n\n`,
      { mode: 0o600 },
    );
  } catch {
    /* The service failure must remain the primary error. */
  }
}
process.on('uncaughtException', (error) => {
  recordServiceFailure('uncaughtException', error);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  recordServiceFailure('unhandledRejection', reason);
});
let historyStore: HistoryStore | undefined;
try {
  historyStore = new HistoryStore(join(process.argv[2], 'history'));
} catch (error) {
  recordServiceFailure('history-init', error);
}
const projects = new ProjectService(new MetadataStore(process.argv[2]), historyStore);
process.on('exit', () => {
  try {
    historyStore?.close();
  } catch {
    /* Already closed. */
  }
});
projects.onProjectChanged = () => {
  const location = projects.nativeLocation();
  if (location) port.postMessage({ type: 'project-changed', projectId: location.projectId });
};
const builds = new BuildService(projects, join(process.argv[2], 'builds'));
const agents = new AgentService(projects, builds, process.argv[2]);
agents.onInterrupted = (projectId) => {
  port.postMessage({ type: 'agent-interrupted', projectId });
};
const research = new ResearchService(projects, () => agents.active());
const manuscript = new ManuscriptService(projects, builds, projects.store);
// Restore unresolved activity before a native project switch can escape its guard.
const agentReady = agents.initialize().then(
  () => null,
  () =>
    'Agent recovery could not be initialized. Keep your application data and reopen with a compatible Loom version before changing papers or files.',
);
const agentRequest = z
  .object({ type: z.literal('agent'), id: z.string(), command: agentCommandSchema })
  .strict();
const historyRequest = z
  .object({ type: z.literal('history'), id: z.string(), command: historyCommandSchema })
  .strict();
const language = new TexlabClient();
const latexRequest = z
  .object({ type: z.literal('latex'), id: z.string(), command: latexCommandSchema })
  .strict();
const manuscriptRequest = z
  .object({ type: z.literal('manuscript'), id: z.string(), command: manuscriptCommandSchema })
  .strict();
const gitRequest = z
  .object({ type: z.literal('git'), id: z.string(), command: gitCommandSchema })
  .strict();
let languageQueue: Promise<unknown> = Promise.resolve();
let languageQueued = 0;
let gitMutating = false;
let agentAdmitting = false;
let gitMutationBarrier: Promise<void> = Promise.resolve();
let releaseGitMutation: (() => void) | undefined;

const native = z.union([
  z
    .object({
      type: z.literal('native-git-clone'),
      url: z.string().min(1).max(2000),
      destination: z.string().min(1).max(4096),
    })
    .strict(),
  z.object({ type: z.literal('native-main-folder'), projectId: z.string().min(1) }).strict(),
  z
    .object({
      type: z.literal('native-import-image'),
      projectId: z.string().min(1),
      source: z.string().min(1).max(4096),
      path: z.string().min(1).max(1024),
    })
    .strict(),
  z
    .object({
      type: z.literal('native-import-file'),
      projectId: z.string().min(1),
      source: z.string().min(1).max(4096),
      path: z.string().min(1).max(1024),
    })
    .strict(),
  z
    .object({
      type: z.literal('native-create-file'),
      path: z.string().min(1),
      projectId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      type: z.enum([
        'native-open',
        'native-create',
        'native-import-folder',
        'native-import-zip',
        'native-sample',
      ]),
      path: z.string().min(1),
      destination: z.string().optional(),
    })
    .strict(),
]);
const request = z
  .object({ type: z.literal('project'), id: z.string(), command: z.unknown() })
  .strict();
// The project queue stays locked until Electron confirms the move to Trash.
let pendingTrash: { id: string; finish: (ok: boolean) => void } | undefined;
function moveToTrash(id: string, path: string) {
  return new Promise<void>((resolve, reject) => {
    pendingTrash = {
      id,
      finish: (ok) =>
        ok
          ? resolve()
          : reject(
              new Error(
                'Could not move the folder to system Trash. Check folder permissions and try again.',
              ),
            ),
    };
    port.postMessage({ type: 'trash-project', id, path });
  });
}
port.on('message', (event: { data: unknown }) => {
  if (pendingTrash) {
    const reply = z
      .object({ type: z.literal('trash-result'), id: z.literal(pendingTrash.id), ok: z.boolean() })
      .safeParse(event.data);
    if (reply.success) {
      pendingTrash.finish(reply.data.ok);
      pendingTrash = undefined;
      return;
    }
  }
  const ping = serviceRequestSchema.safeParse(event.data);
  if (ping.success) {
    port.postMessage({ type: 'pong', id: ping.data.id, pid: process.pid, version: APP_VERSION });
    return;
  }
  const researchRequest = z
    .object({ type: z.literal('research'), id: z.string(), command: researchCommandSchema })
    .strict()
    .safeParse(event.data);
  if (researchRequest.success) {
    const { id, command } = researchRequest.data;
    void agentReady
      .then((error) => {
        if (error && command.type !== 'search' && command.type !== 'cancel') throw new Error(error);
        return research.command(command);
      })
      .then((value) =>
        port.postMessage({
          type: 'research-result',
          id,
          result: researchResultSchema.parse({ ok: true, value }),
        }),
      )
      .catch((error) =>
        port.postMessage({
          type: 'research-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'RESEARCH_ERROR',
              message: error instanceof Error ? error.message : 'Reference operation failed.',
              retryable: true,
            },
          },
        }),
      );
    return;
  }
  const manuscriptMessage = manuscriptRequest.safeParse(event.data);
  if (manuscriptMessage.success) {
    const { id, command } = manuscriptMessage.data;
    const writing =
      command.type === 'create-template' ||
      command.type === 'apply-review' ||
      command.type === 'review-save' ||
      command.type === 'review-delete';
    void (writing ? agentReady : Promise.resolve(null))
      .then((recoveryError) => {
        if (writing && recoveryError) throw new Error(recoveryError);
        if (writing && (gitMutating || agentAdmitting || agents.active()))
          throw new Error('Stop the active agent or Git operation before changing this paper.');
        return manuscript.command(command);
      })
      .then((value) => {
        if (command.type === 'create-template') {
          const location = projects.nativeLocation();
          if (location) port.postMessage({ type: 'project-context', ...location });
        }
        port.postMessage({
          type: 'manuscript-result',
          id,
          result: manuscriptResultSchema.parse({ ok: true, value }),
        });
      })
      .catch((error) =>
        port.postMessage({
          type: 'manuscript-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'MANUSCRIPT_ERROR',
              message:
                error instanceof Error
                  ? error.message.slice(0, 2000)
                  : 'Manuscript operation failed.',
              retryable: true,
            },
          },
        }),
      );
    return;
  }
  const agent = agentRequest.safeParse(event.data);
  if (agent.success) {
    // Hold a synchronous admission lease for the whole send/review operation.
    // changes.begin can spend seconds checkpointing before state.running is set.
    const mutating = agent.data.command.type === 'send' || agent.data.command.type === 'review';
    if (mutating) agentAdmitting = true;
    void agentReady
      .then((recoveryError) => {
        if (gitMutating)
          throw new Error(
            'A Git operation is changing project files. Retry the agent request after it finishes.',
          );
        if (recoveryError) throw new Error(recoveryError);
        return agents.command(agent.data.command);
      })
      .then((value) =>
        port.postMessage({
          type: 'agent-result',
          id: agent.data.id,
          result: agentResultSchema.parse({ ok: true, value }),
        }),
      )
      .catch((error) =>
        port.postMessage({
          type: 'agent-result',
          id: agent.data.id,
          result: {
            ok: false,
            error: {
              code: 'AGENT_ERROR',
              message: error instanceof Error ? error.message : 'Agent operation failed.',
              retryable: true,
            },
          },
        }),
      )
      .finally(() => {
        if (mutating) agentAdmitting = false;
      });
    return;
  }
  const historyMessage = historyRequest.safeParse(event.data);
  if (historyMessage.success) {
    const { id, command } = historyMessage.data;
    void projects
      .run(async () => {
        if (command.type === 'list')
          return { kind: 'list' as const, checkpoints: projects.historyList(command.projectId) };
        if (command.type === 'create') {
          // A manual checkpoint must describe the disk now, not a stale watcher
          // observation. This is especially important for externally edited
          // binaries, which have no editor buffer to flush.
          await projects.refresh();
          return {
            kind: 'created' as const,
            checkpoint: await projects.checkpointHistory(
              'manual',
              command.label?.trim() || 'Manual checkpoint',
              true,
            ),
          };
        }
        if (command.type === 'files') {
          const checkpoint = projects.historyCheckpoint(command.projectId, command.checkpointId);
          return {
            kind: 'files' as const,
            checkpoint,
            files: projects.historyFiles(command.projectId, command.checkpointId),
          };
        }
        if (command.type === 'diff')
          return {
            kind: 'diff' as const,
            diff: await projects.historyDiff(command.projectId, command.checkpointId, command.path),
          };
        if (agents.active() || gitMutating)
          throw new Error('Stop the active agent or Git operation before restoring a checkpoint.');
        await projects.restoreCheckpoint(command.projectId, command.checkpointId);
        return {
          kind: 'restored' as const,
          projectId: command.projectId,
          checkpointId: command.checkpointId,
        };
      })
      .then((value) =>
        port.postMessage({
          type: 'history-result',
          id,
          result: historyResultSchema.parse({ ok: true, value }),
        }),
      )
      .catch((error) =>
        port.postMessage({
          type: 'history-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'HISTORY_ERROR',
              message:
                error instanceof Error ? error.message.slice(0, 2000) : 'Version history failed.',
              retryable: true,
            },
          },
        }),
      );
    return;
  }
  const latex = latexRequest.safeParse(event.data);
  if (latex.success) {
    const { id, command } = latex.data;
    const execute = async () => {
      try {
        // Language requests need document text; status/build/cancel do not.
        const context =
          command.type === 'language' || command.type === 'structure' || command.type === 'recipe'
            ? await projects.run(async () => {
                await projects.current();
                return projects.buildContext(command.projectId);
              })
            : await projects.run(async () => {
                await projects.current();
                projects.assertProject(command.projectId);
                return null;
              });
        let value: LatexValue;
        if (command.type === 'status')
          value = { kind: 'state', state: await builds.status(command.projectId, command.detect) };
        else if (command.type === 'settings')
          value = {
            kind: 'state',
            state: await builds.settings(command.projectId, command.settings),
          };
        else if (command.type === 'build')
          value = { kind: 'state', state: builds.request(command.projectId, command.clean) };
        else if (command.type === 'cancel')
          value = { kind: 'state', state: builds.cancel(command.projectId) };
        else if (command.type === 'pdf')
          value = await builds.pdf(command.projectId, command.buildId);
        else if (command.type === 'forward' || command.type === 'reverse')
          value = await builds.mapping(command);
        else if (command.type === 'language') value = await language.execute(context!, command);
        else if (command.type === 'recipe')
          value = { kind: 'recipe', recipe: builds.recipe(command.projectId) };
        else value = { kind: 'structure', items: projectStructure(context!) };
        port.postMessage({
          type: 'latex-result',
          id,
          result: latexResultSchema.parse({ ok: true, value }),
        });
      } catch (error) {
        port.postMessage({
          type: 'latex-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'LATEX_ERROR',
              message: error instanceof Error ? error.message : 'LaTeX operation failed.',
              retryable: true,
            },
          },
        });
      }
    };
    if (command.type === 'language') {
      if (languageQueued >= 8) {
        port.postMessage({
          type: 'latex-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'BUSY',
              message: 'Language analysis is behind. Continue writing and it will catch up.',
              retryable: true,
            },
          },
        });
        return;
      }
      languageQueued++;
      languageQueue = languageQueue.then(execute, execute).finally(() => {
        languageQueued--;
      });
    } else void execute();
    return;
  }
  const gitMessage = gitRequest.safeParse(event.data);
  if (gitMessage.success) {
    const { id, command } = gitMessage.data;
    const fileMutation =
      command.type === 'stage' ||
      command.type === 'unstage' ||
      command.type === 'commit' ||
      command.type === 'pull' ||
      command.type === 'branch' ||
      command.type === 'resolve';
    if (fileMutation && (gitMutating || agents.active() || agentAdmitting)) {
      port.postMessage({
        type: 'git-result',
        id,
        result: {
          ok: false,
          error: {
            code: 'BUSY',
            message: gitMutating
              ? 'Another Git file operation is still running.'
              : 'Stop the active agent request before changing project files with Git.',
            retryable: true,
          },
        },
      });
      return;
    }
    if (fileMutation) {
      gitMutating = true;
      gitMutationBarrier = new Promise((resolve) => {
        releaseGitMutation = resolve;
      });
    }
    void (async () => {
      try {
        if (fileMutation) {
          const recoveryError = await agentReady;
          if (recoveryError) throw new Error(recoveryError);
          if (agents.active())
            throw new Error(
              'Stop the active agent request before changing the Git index or working tree.',
            );
        }
        if (command.type === 'preflight' || command.type === 'archive') {
          const captured = await projects.run(async () => {
            await projects.refresh();
            const before = projects.buildContext(command.projectId);
            // Include sensitive paths as empty markers so preflight can report
            // them as excluded without reading or exporting their contents.
            const files = await projects.agentFiles(command.projectId, true);
            await projects.refresh();
            const after = projects.buildContext(command.projectId);
            if (before.snapshot.sourceRevision !== after.snapshot.sourceRevision)
              throw new Error(
                'Project files changed while preparing the export. Refresh the preflight and retry.',
              );
            return { files, revision: after.snapshot.sourceRevision ?? '' };
          });
          if (command.type === 'archive' && command.expectedRevision !== captured.revision)
            throw new Error(
              'Project files changed after preflight. Refresh the review before exporting.',
            );
          const value =
            command.type === 'preflight'
              ? sourcePreflight(captured.files, captured.revision)
              : sourceArchive(captured.files, captured.revision);
          port.postMessage({
            type: 'git-result',
            id,
            result: gitResultSchema.parse({ ok: true, value }),
          });
          return;
        }
        const context = await projects.run(async () => {
          await projects.current();
          const current = projects.buildContext(command.projectId);
          return {
            root: current.root,
            projectId: command.projectId,
            paths: current.files.map((file) => file.path),
          };
        });
        const executor = new GitService(() => context);
        let value = await executor.command(command);
        if (fileMutation) {
          const commitNotice = value.kind === 'status' ? value.commitNotice : null;
          const refreshed = await projects.run(async () => {
            await projects.refresh();
            const current = projects.buildContext(command.projectId);
            return {
              root: current.root,
              projectId: command.projectId,
              paths: current.files.map((file) => file.path),
            };
          });
          value = await new GitService(() => refreshed).command({
            type: 'status',
            projectId: command.projectId,
          });
          if (value.kind === 'status') value.commitNotice = commitNotice;
        }
        port.postMessage({
          type: 'git-result',
          id,
          result: (() => {
            const parsed = gitResultSchema.safeParse({ ok: true, value });
            if (parsed.success) return parsed.data;
            const sample =
              value.kind === 'status'
                ? value.files.slice(0, 5).map((file) => ({
                    path: file.path,
                    index: JSON.stringify(file.index),
                    worktree: JSON.stringify(file.worktree),
                  }))
                : { kind: value.kind };
            throw new Error(
              `Git returned a response outside its contract (${JSON.stringify(sample)}).`,
            );
          })(),
        });
      } catch (error) {
        if (fileMutation) {
          try {
            await projects.run(async () => {
              await projects.refresh();
            });
          } catch {
            /* Keep Git's worktree conflict and report both recovery paths through the next refresh. */
          }
        }
        port.postMessage({
          type: 'git-result',
          id,
          result: {
            ok: false,
            error: {
              code: 'GIT_ERROR',
              message:
                error instanceof Error ? error.message.slice(0, 500) : 'Git operation failed.',
              retryable: true,
            },
          },
        });
      } finally {
        if (fileMutation) {
          gitMutating = false;
          releaseGitMutation?.();
          releaseGitMutation = undefined;
        }
      }
    })().catch((error) => {
      port.postMessage({
        type: 'git-result',
        id,
        result: {
          ok: false,
          error: {
            code: 'GIT_ERROR',
            message: error instanceof Error ? error.message.slice(0, 500) : 'Git operation failed.',
            retryable: true,
          },
        },
      });
    });
    return;
  }
  const parsed = request.safeParse(event.data);
  if (!parsed.success) return;
  if ((parsed.data.command as { type?: unknown } | null)?.type === 'library') {
    // The library is independent of the open paper. Answer it before agent
    // recovery or a full scan of the last project, so first paint is instant.
    void (async () => {
      try {
        projectCommandSchema.parse(parsed.data.command);
        port.postMessage({
          type: 'project-result',
          id: parsed.data.id,
          result: { ok: true, value: null, library: await projects.library() },
        });
      } catch (error) {
        port.postMessage({
          type: 'project-result',
          id: parsed.data.id,
          result: {
            ok: false,
            error: {
              code: 'PROJECT_ERROR',
              message:
                error instanceof Error ? error.message.slice(0, 500) : 'Project library failed.',
              retryable: true,
            },
          },
        });
      }
    })();
    return;
  }
  const clone = native.safeParse(parsed.data.command);
  if (clone.success && clone.data.type === 'native-git-clone') {
    const cloneRequest = clone.data;
    if (gitMutating || agents.active()) {
      port.postMessage({
        type: 'project-result',
        id: parsed.data.id,
        result: {
          ok: false,
          error: {
            code: 'BUSY',
            message: 'Finish the active agent or Git operation before opening the cloned project.',
            retryable: true,
          },
        },
      });
      return;
    }
    gitMutating = true;
    gitMutationBarrier = new Promise((resolve) => {
      releaseGitMutation = resolve;
    });
    void (async () => {
      try {
        const recoveryError = await agentReady;
        if (recoveryError) throw new Error(recoveryError);
        if (agents.active())
          throw new Error('Finish the active agent request before opening the cloned project.');
        await cloneRepository(cloneRequest.url, cloneRequest.destination);
        const value = await projects.run(() => projects.open(cloneRequest.destination));
        const location = projects.nativeLocation();
        if (location) port.postMessage({ type: 'project-context', ...location });
        port.postMessage({
          type: 'project-result',
          id: parsed.data.id,
          result: { ok: true, value },
        });
      } catch (error) {
        port.postMessage({
          type: 'project-result',
          id: parsed.data.id,
          result: {
            ok: false,
            error: {
              code: 'GIT_CLONE_FAILED',
              message:
                error instanceof Error
                  ? error.message.slice(0, 500)
                  : 'Git clone failed. Inspect any partial destination before retrying.',
              retryable: true,
            },
          },
        });
      } finally {
        gitMutating = false;
        releaseGitMutation?.();
        releaseGitMutation = undefined;
      }
    })();
    return;
  }
  void gitMutationBarrier
    .then(() => agentReady)
    .then((recoveryError) =>
      projects.run(async () => {
        try {
          const rawCommand = event.data as { command?: { type?: string } };
          if (
            recoveryError &&
            ![
              'current',
              'library',
              'load',
              'refresh',
              'search',
              'sync',
              'preferences',
              'preview-image',
            ].includes(rawCommand.command?.type ?? '')
          )
            throw new Error(recoveryError);
          if (
            (agents.active() || agentAdmitting) &&
            [
              'native-open',
              'reopen',
              'native-create',
              'native-import-folder',
              'native-import-zip',
              'native-sample',
              'native-main-folder',
              'import-image',
              'native-import-image',
              'native-import-file',
              'create-folder',
              'rename-project',
              'delete-project',
              'rename',
              'delete',
              'restore',
            ].includes(rawCommand.command?.type ?? '')
          )
            throw new Error(
              'Stop the current agent request before changing papers or moving files.',
            );
          const previousProject = projects.nativeLocation()?.projectId;
          const n = native.safeParse(parsed.data.command);
          let value;
          if (n.success) {
            const c = n.data;
            if (c.type === 'native-create-file')
              value = await projects.createFile(c.path!, c.projectId);
            else if (c.type === 'native-git-clone')
              throw new Error('Clone requests must use the native Git flow.');
            else if (c.type === 'native-import-image')
              value = await projects.importExternalImage(c.projectId, c.source, c.path);
            else if (c.type === 'native-import-file')
              value = await projects.importExternalFile(c.projectId, c.source, c.path);
            else if (c.type === 'native-main-folder')
              value = await projects.openMainFolder(c.projectId);
            else if (c.type === 'native-sample')
              value = await projects.openSample(c.path, c.destination!);
            else if (c.type === 'native-open') value = await projects.open(c.path);
            else if (c.type === 'native-create') value = await projects.create(c.path);
            else if (c.type === 'native-import-folder')
              value = await projects.importFolder(c.path, c.destination!);
            else value = await projects.importZip(c.path, c.destination!);
          } else {
            const command = projectCommandSchema.parse(parsed.data.command);
            value =
              command.type === 'delete-project'
                ? await projects.deleteProject(command.projectId, command.expectedPath, (path) =>
                    moveToTrash(parsed.data.id, path),
                  )
                : await projects.command(command);
          }
          const location = projects.nativeLocation();
          if (
            previousProject !== location?.projectId ||
            rawCommand.command?.type === 'rename-project'
          )
            language.dispose();
          if (location) port.postMessage({ type: 'project-context', ...location });
          else port.postMessage({ type: 'project-context-cleared' });
          port.postMessage({
            type: 'project-result',
            id: parsed.data.id,
            result: { ok: true, value },
          });
        } catch (error) {
          port.postMessage({
            type: 'project-result',
            id: parsed.data.id,
            result: {
              ok: false,
              error: {
                code: 'PROJECT_ERROR',
                message: error instanceof Error ? error.message : 'Project operation failed.',
                retryable: true,
              },
            },
          });
        }
      }),
    );
});
port.postMessage({ type: 'ready', pid: process.pid, version: APP_VERSION });
