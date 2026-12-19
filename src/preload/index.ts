import { researchCommandSchema, researchResultSchema } from '../contracts/research';
import { agentCommandSchema, agentResultSchema } from '../contracts/agent';
import { latexCommandSchema, latexResultSchema, exportPdfSchema } from '../contracts/latex';
import {
  projectCommandSchema,
  chooseFileRequestSchema,
  projectResultSchema,
  type ProjectChoice,
  type ProjectCommand,
} from '../contracts/project';
import { contextBridge, ipcRenderer } from 'electron';
import {
  gitCloneRequestSchema,
  gitCommandSchema,
  gitResultSchema,
  sourceExportRequestSchema,
  sourceExportResultSchema,
} from '../contracts/git';
import {
  historyCommandSchema,
  historyResultSchema,
  type HistoryCommand,
  type HistoryResult,
} from '../contracts/history';
import {
  manuscriptCommandSchema,
  manuscriptExportRequestSchema,
  manuscriptExportResultSchema,
  manuscriptResultSchema,
  type ManuscriptCommand,
  type ManuscriptExportRequest,
  type ManuscriptExportResult,
  type ManuscriptResult,
} from '../contracts/manuscript';
import {
  updateCommandSchema,
  updateResultSchema,
  type UpdateCommand,
  type UpdateResult,
  type UpdateState,
  updateStateSchema,
} from '../contracts/update';
import {
  channels,
  attachmentChoiceSchema,
  attachmentResultSchema,
  agentInterruptedSchema,
  failure,
  projectChangedSchema,
  serviceEventSchema,
  statusResultSchema,
  type LoomDesktop,
  type Result,
  type ServiceStatus,
} from '../contracts/desktop';

async function invoke(
  channel: typeof channels.status | typeof channels.restart,
): Promise<Result<ServiceStatus>> {
  try {
    const result = statusResultSchema.safeParse(await ipcRenderer.invoke(channel, {}));
    return result.success
      ? result.data
      : failure('INVALID_RESPONSE', 'The desktop service returned an invalid response.');
  } catch {
    return failure(
      'SERVICE_UNAVAILABLE',
      'The desktop connection is unavailable. Reopen Loom to reconnect.',
    );
  }
}

const desktop: LoomDesktop = {
  research: async (command) => {
    const input = researchCommandSchema.safeParse(command);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid reference request.', false);
    try {
      return researchResultSchema.parse(await ipcRenderer.invoke(channels.research, input.data));
    } catch {
      return failure(
        'SERVICE_UNAVAILABLE',
        'Reference connection interrupted. Inspect citation recovery before retrying.',
      );
    }
  },
  openSource: async (url) => {
    await ipcRenderer.invoke(channels.openSource, url);
  },
  agent: async (command) => {
    const input = agentCommandSchema.safeParse(command);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid agent command.', false);
    try {
      return agentResultSchema.parse(await ipcRenderer.invoke(channels.agent, input.data));
    } catch {
      return failure(
        'SERVICE_UNAVAILABLE',
        'Agent connection interrupted. Reconnect before continuing.',
      );
    }
  },
  openSetup: async (guide) => {
    if (
      guide === 'tex' ||
      guide === 'texlab' ||
      guide === 'opencode' ||
      guide === 'codex' ||
      guide === 'claude' ||
      guide === 'grok' ||
      guide === 'pi' ||
      guide === 'gemini'
    )
      await ipcRenderer.invoke(channels.setup, guide);
  },
  latex: async (command) => {
    const input = latexCommandSchema.safeParse(command);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid LaTeX command.', false);
    try {
      return latexResultSchema.parse(await ipcRenderer.invoke(channels.latex, input.data));
    } catch {
      return failure(
        'SERVICE_UNAVAILABLE',
        'LaTeX connection interrupted. Reconnect and compile again.',
      );
    }
  },
  git: async (command) => {
    const input = gitCommandSchema.safeParse(command);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid Git request.', false);
    try {
      return gitResultSchema.parse(await ipcRenderer.invoke(channels.git, input.data));
    } catch {
      return failure(
        'SERVICE_UNAVAILABLE',
        'Git connection interrupted. Refresh repository status before retrying.',
      );
    }
  },
  cloneGit: async (request) => {
    const input = gitCloneRequestSchema.safeParse(request);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message:
            'Use an HTTPS or SSH Git remote without embedded credentials, or a local file URL.',
          retryable: false,
        },
      };
    try {
      return projectResultSchema.parse(await ipcRenderer.invoke(channels.cloneGit, input.data));
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Git clone was interrupted. Check the chosen destination before retrying.',
          retryable: true,
        },
      };
    }
  },
  exportSource: async (request) => {
    const input = sourceExportRequestSchema.safeParse(request);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Refresh publication preflight before exporting.',
          retryable: false,
        },
      };
    try {
      return sourceExportResultSchema.parse(
        await ipcRenderer.invoke(channels.exportSource, input.data),
      );
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Source export was interrupted. Check the destination before retrying.',
          retryable: true,
        },
      };
    }
  },
  exportPdf: async (request) => {
    const input = exportPdfSchema.safeParse(request);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid PDF export.', false);
    try {
      return latexResultSchema.parse(await ipcRenderer.invoke(channels.exportPdf, input.data));
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'PDF export failed. Retry.');
    }
  },
  chooseAttachments: async (request) => {
    const input = attachmentChoiceSchema.safeParse(request);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid attachment choice.', false);
    try {
      return attachmentResultSchema.parse(
        await ipcRenderer.invoke(channels.chooseAttachments, input.data),
      );
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'The file selector is unavailable. Try again.');
    }
  },
  chooseFile: async (request) => {
    const input = chooseFileRequestSchema.safeParse(request);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid file choice.', false);
    try {
      return projectResultSchema.parse(await ipcRenderer.invoke(channels.chooseFile, input.data));
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'The file dialog is unavailable. Try again.');
    }
  },
  history: async (command: HistoryCommand): Promise<HistoryResult> => {
    const input = historyCommandSchema.safeParse(command);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Invalid version history request.',
          retryable: false,
        },
      };
    try {
      return historyResultSchema.parse(await ipcRenderer.invoke(channels.history, input.data));
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Version history is unavailable. Reopen the project and retry.',
          retryable: true,
        },
      };
    }
  },
  manuscript: async (command: ManuscriptCommand): Promise<ManuscriptResult> => {
    const input = manuscriptCommandSchema.safeParse(command);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Invalid manuscript request.',
          retryable: false,
        },
      };
    try {
      return manuscriptResultSchema.parse(
        await ipcRenderer.invoke(channels.manuscript, input.data),
      );
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Manuscript tools are unavailable. Reopen the project and retry.',
          retryable: true,
        },
      };
    }
  },
  exportManuscript: async (request: ManuscriptExportRequest): Promise<ManuscriptExportResult> => {
    const input = manuscriptExportRequestSchema.safeParse(request);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Invalid manuscript export.',
          retryable: false,
        },
      };
    try {
      return manuscriptExportResultSchema.parse(
        await ipcRenderer.invoke(channels.manuscriptExport, input.data),
      );
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The manuscript export was interrupted. Choose a destination and retry.',
          retryable: true,
        },
      };
    }
  },
  chooseTemplate: async (templateId: string) => {
    if (typeof templateId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(templateId))
      return failure('INVALID_REQUEST', 'Invalid template.', false);
    try {
      return projectResultSchema.parse(
        await ipcRenderer.invoke(channels.manuscriptTemplate, templateId),
      );
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'Template creation was interrupted. Retry.', true);
    }
  },
  update: async (command: UpdateCommand): Promise<UpdateResult> => {
    const input = updateCommandSchema.safeParse(command);
    if (!input.success)
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Invalid update request.',
          retryable: false,
        },
      };
    try {
      return updateResultSchema.parse(await ipcRenderer.invoke(channels.update, input.data));
    } catch {
      return {
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The update service is unavailable. Retry.',
          retryable: true,
        },
      };
    }
  },
  onUpdateEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      const state = updateStateSchema.safeParse(payload);
      if (state.success) listener(state.data as UpdateState);
    };
    ipcRenderer.on(channels.updateEvent, handler);
    return () => ipcRenderer.removeListener(channels.updateEvent, handler);
  },
  project: async (command: ProjectCommand) => {
    const input = projectCommandSchema.safeParse(command);
    if (!input.success) return failure('INVALID_REQUEST', 'Invalid project command.', false);
    try {
      return projectResultSchema.parse(await ipcRenderer.invoke(channels.project, input.data));
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'Project connection failed. Restart to recover.');
    }
  },
  chooseProject: async (choice: ProjectChoice) => {
    try {
      return projectResultSchema.parse(await ipcRenderer.invoke(channels.chooseProject, choice));
    } catch {
      return failure('SERVICE_UNAVAILABLE', 'Project dialog failed. Retry.');
    }
  },
  onCloseRequest: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(channels.closeRequest, handler);
    return () => ipcRenderer.removeListener(channels.closeRequest, handler);
  },
  completeClose: async () => {
    await ipcRenderer.invoke(channels.closeReady, {});
  },
  getStatus: () => invoke(channels.status),
  restartService: () => invoke(channels.restart),
  onServiceEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      const event = serviceEventSchema.safeParse(payload);
      if (event.success) listener(event.data);
    };
    ipcRenderer.on(channels.event, handler);
    return () => ipcRenderer.removeListener(channels.event, handler);
  },
  openDiagnostics: async () => {
    await ipcRenderer.invoke(channels.openDiagnostics, {});
  },
  onProjectChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      const event = projectChangedSchema.safeParse(payload);
      if (event.success) listener(event.data);
    };
    ipcRenderer.on(channels.projectChanged, handler);
    return () => ipcRenderer.removeListener(channels.projectChanged, handler);
  },
  onAgentInterrupted: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      const event = agentInterruptedSchema.safeParse(payload);
      if (event.success) listener(event.data);
    };
    ipcRenderer.on(channels.agentInterrupted, handler);
    return () => ipcRenderer.removeListener(channels.agentInterrupted, handler);
  },
};
contextBridge.exposeInMainWorld('loom', desktop);
