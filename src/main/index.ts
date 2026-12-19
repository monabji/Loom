import loomIcon from '../../design/brand/loom-app-icon.png?asset';
import { researchCommandSchema } from '../contracts/research';
import { agentCommandSchema } from '../contracts/agent';
import { latexCommandSchema, exportPdfSchema } from '../contracts/latex';
import { writePdfExport } from './pdf-export';
import {
  chooseFileRequestSchema,
  projectCommandSchema,
  projectChoiceSchema,
} from '../contracts/project';
import {
  app,
  shell,
  dialog,
  BrowserWindow,
  ipcMain,
  session,
  utilityProcess,
  type IpcMainInvokeEvent,
} from 'electron';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { rendererEntry, rendererRecovery } from './renderer-policy';
import {
  channels,
  emptyRequestSchema,
  failure,
  attachmentChoiceSchema,
  type Result,
  type ServiceStatus,
} from '../contracts/desktop';
import { ServiceController } from './service-controller';
import { historyCommandSchema } from '../contracts/history';
import {
  manuscriptCommandSchema,
  manuscriptExportRequestSchema,
  type ManuscriptExportRequest,
} from '../contracts/manuscript';
import { updateCommandSchema } from '../contracts/update';
import { UpdateController, type ReleaseCheck, type UpdatePreferences } from './update-controller';
import { autoUpdater } from 'electron-updater';
import { imageMime } from '../domain/images';
import {
  CODE_REFERENCE_EXTENSIONS,
  DATA_REFERENCE_EXTENSIONS,
  DOCUMENT_REFERENCE_EXTENSIONS,
  externalReferenceExtension,
  pdfMime,
} from '../domain/attachments';
import {
  gitCloneRequestSchema,
  gitCommandSchema,
  sourceExportRequestSchema,
} from '../contracts/git';
import { writeSourceExport, writeProjectExport } from './source-export';
import {
  appendFileSync,
  promises as fs,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';

let window: BrowserWindow | undefined;
let closeAllowed = false;
const canRecoverRenderer = rendererRecovery();
const service = new ServiceController(() => {
  const child = utilityProcess.fork(join(__dirname, 'service.cjs'), [app.getPath('userData')], {
    serviceName: 'Loom local services',
    env: {
      ...process.env,
      LOOM_BUNDLED_TOOLS: app.isPackaged ? join(process.resourcesPath, 'toolchain') : '',
    },
  });
  return {
    postMessage: (message) => child.postMessage(message),
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      child.once('exit', listener);
    },
    onError: (listener) => {
      child.once('error', listener);
    },
    kill: () => {
      child.kill();
    },
  };
});

const rendererFile = join(__dirname, '../renderer/index.html');
const rendererUrl = rendererEntry(rendererFile, app.isPackaged, process.env.ELECTRON_RENDERER_URL);

let updates: UpdateController | undefined;

function updatePreferencesPath(): string {
  return join(app.getPath('userData'), 'update-preferences.json');
}

function readUpdatePreferences(): UpdatePreferences {
  try {
    const value = JSON.parse(
      readFileSync(updatePreferencesPath(), 'utf8'),
    ) as Partial<UpdatePreferences>;
    return {
      autoCheck: typeof value.autoCheck === 'boolean' ? value.autoCheck : true,
      skippedVersion: typeof value.skippedVersion === 'string' ? value.skippedVersion : null,
      lastCheckedAt:
        typeof value.lastCheckedAt === 'number' && Number.isFinite(value.lastCheckedAt)
          ? value.lastCheckedAt
          : 0,
    };
  } catch {
    return { autoCheck: true, skippedVersion: null, lastCheckedAt: 0 };
  }
}

function writeUpdatePreferences(value: UpdatePreferences): void {
  try {
    writeFileSync(updatePreferencesPath(), JSON.stringify(value), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    /* Update preferences are non-critical. */
  }
}

/**
 * Read the stable release directly from GitHub when electron-updater cannot install
 * on this build. This keeps the update button truthful and useful for unpacked,
 * development, Windows and macOS builds while installation remains AppImage-only.
 */
const checkLatestRelease: ReleaseCheck = async () => {
  let response: Response;
  try {
    response = await fetch('https://api.github.com/repos/monabji/loom/releases/latest', {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Loom-Update-Checker',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new Error('Could not reach GitHub Releases. Check your connection and try again.');
  }
  if (!response.ok) {
    if (response.status === 403 || response.status === 429)
      throw new Error('GitHub is limiting update checks. Wait a few minutes and try again.');
    throw new Error(`GitHub Releases returned HTTP ${response.status}. Try again later.`);
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new Error('GitHub Releases returned an unreadable response. Try again.');
  }
  const release = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
  const version = tag.replace(/^v/, '').trim();
  if (!/^\d+\.\d+\.\d+(?:$|[-+])/.test(version))
    throw new Error('The latest GitHub release does not have a valid version.');
  return {
    version,
    notes: typeof release.body === 'string' ? release.body : undefined,
    releaseDate: typeof release.published_at === 'string' ? release.published_at : undefined,
    releaseUrl: typeof release.html_url === 'string' ? release.html_url : undefined,
  };
};

/** Persist a bounded local crash record so failures are diagnosable without telemetry. */
function recordFailure(kind: string, value: unknown): void {
  try {
    const file = join(app.getPath('userData'), 'loom-crash.log');
    try {
      if (statSync(file).size > 2 * 1024 * 1024) renameSync(file, `${file}.1`);
    } catch {
      /* First entry or rotation unavailable. */
    }
    const detail =
      value instanceof Error ? value.stack || `${value.name}: ${value.message}` : String(value);
    appendFileSync(file, `[${new Date().toISOString()}] ${kind}\n${detail.slice(0, 20000)}\n\n`, {
      mode: 0o600,
    });
  } catch {
    /* Crash reporting must never mask the original failure. */
  }
}
process.on('uncaughtException', (error) => {
  recordFailure('uncaughtException', error);
  app.exit(1);
});
process.on('unhandledRejection', (reason) => {
  recordFailure('unhandledRejection', reason);
});

function trustedSender(event: IpcMainInvokeEvent): boolean {
  if (
    !window ||
    window.isDestroyed() ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  )
    return false;
  try {
    const sender = new URL(event.senderFrame.url);
    const expected = new URL(rendererUrl);
    return (
      sender.protocol === expected.protocol &&
      sender.host === expected.host &&
      sender.pathname === expected.pathname
    );
  } catch {
    return false;
  }
}

function handle(channel: string, action: () => Promise<Result<ServiceStatus>>): void {
  ipcMain.handle(channel, (event, payload: unknown) => {
    if (!trustedSender(event))
      return failure('FORBIDDEN', 'This window cannot access desktop services.', false);
    if (!emptyRequestSchema.safeParse(payload).success)
      return failure('INVALID_REQUEST', 'The desktop request is invalid.', false);
    return action();
  });
}

function createWindow(bounds?: { width: number; height: number }): void {
  window = new BrowserWindow({
    title: 'Loom',
    icon: loomIcon,
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 960,
    minWidth: 720,
    minHeight: 540,
    backgroundColor: '#171717',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  const current = window;
  closeAllowed = false;
  current.on('close', (event) => {
    if (!closeAllowed && !current.webContents.isCrashed()) {
      event.preventDefault();
      current.webContents.send(channels.closeRequest, {});
    }
  });
  current.webContents.on('render-process-gone', (_event, details) => {
    if (current.isDestroyed() || closeAllowed || window !== current) return;
    recordFailure('renderer-gone', details.reason);
    if (!canRecoverRenderer(performance.now())) {
      dialog.showErrorBox(
        'Loom stopped responding',
        'The editor crashed repeatedly. Restart Loom to retry.',
      );
      current.destroy();
      return;
    }
    const bounds = current.getBounds();
    createWindow(bounds);
    current.destroy();
  });
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  current.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  current.once('ready-to-show', () => {
    current.show();
  });
  current.once('closed', () => {
    if (window === current) window = undefined;
  });
  void current.loadURL(rendererUrl).catch((error) => {
    if (current.isDestroyed()) return;
    recordFailure('renderer-load', error);
    dialog.showErrorBox('Loom could not open', 'The editor failed to load. Restart Loom to retry.');
    current.destroy();
  });
}

const locked = app.requestSingleInstanceLock();
if (!locked) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  void app.whenReady().then(() => {
    let choosing = false;
    app.setName('Loom');
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);
    const updateSupported =
      app.isPackaged && process.platform === 'linux' && !!process.env.APPIMAGE;
    const updateReason = !app.isPackaged
      ? 'Development builds check GitHub Releases, but install a production build to receive updates.'
      : process.platform !== 'linux'
        ? 'This build checks GitHub Releases, but in-app installation is not enabled on this platform yet.'
        : 'This build checks GitHub Releases, but in-app installation requires the AppImage.';
    updates = new UpdateController({
      updater: updateSupported ? autoUpdater : undefined,
      releaseCheck: updateSupported ? undefined : checkLatestRelease,
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      supported: updateSupported,
      reason: updateSupported ? undefined : updateReason,
      releaseUrl: 'https://github.com/monabji/loom/releases',
      preferences: readUpdatePreferences(),
      persist: writeUpdatePreferences,
      onEvent: (state) => {
        if (window && !window.isDestroyed()) window.webContents.send(channels.updateEvent, state);
      },
    });
    setTimeout(() => updates?.automaticCheck(), 10_000).unref?.();
    ipcMain.handle(channels.update, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot check for updates.', false);
      const command = updateCommandSchema.safeParse(payload);
      if (!command.success || !updates)
        return failure('INVALID_REQUEST', 'Invalid update request.', false);
      if (command.data.type === 'status') return updates.status();
      if (command.data.type === 'check') return updates.check();
      if (command.data.type === 'download') return updates.download();
      if (command.data.type === 'install') return updates.install();
      if (command.data.type === 'skip') return updates.skip();
      if (command.data.type === 'set-auto-check') return updates.setAutoCheck(command.data.enabled);
      const state = updates.state();
      try {
        const url = new URL(state.releaseUrl);
        if (url.protocol === 'https:') await shell.openExternal(url.href);
        return { ok: true, value: state };
      } catch {
        return failure('INVALID_REQUEST', 'The release page is unavailable.', false);
      }
    });
    ipcMain.handle(channels.openDiagnostics, async (event, payload: unknown) => {
      if (!trustedSender(event) || !emptyRequestSchema.safeParse(payload).success) return;
      await shell.openPath(app.getPath('userData'));
    });
    ipcMain.handle(channels.closeReady, (event, payload: unknown) => {
      if (!trustedSender(event) || !emptyRequestSchema.safeParse(payload).success) return;
      closeAllowed = true;
      window?.close();
    });
    handle(channels.status, () => service.getStatus());
    handle(channels.restart, () => service.restart());
    service.subscribe((event) => {
      if (window && !window.isDestroyed()) window.webContents.send(channels.event, event);
    });
    service.subscribeProjectChanges((projectId) => {
      if (window && !window.isDestroyed())
        window.webContents.send(channels.projectChanged, { projectId });
    });
    service.subscribeAgentInterruptions((projectId) => {
      if (window && !window.isDestroyed())
        window.webContents.send(channels.agentInterrupted, { projectId });
    });
    ipcMain.handle(channels.project, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot access projects.', false);
      const command = projectCommandSchema.safeParse(payload);
      if (!command.success) return failure('INVALID_REQUEST', 'Invalid project command.', false);
      if (command.data.type === 'delete-project') {
        const { expectedPath } = command.data;
        return service.project(command.data, async (path) => {
          if (path !== expectedPath || (await fs.realpath(path)) !== path)
            throw new Error('Project folder changed.');
          await shell.trashItem(path);
        });
      }
      return service.project(command.data);
    });
    ipcMain.handle(channels.history, (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot access version history.', false);
      const command = historyCommandSchema.safeParse(payload);
      if (!command.success)
        return failure('INVALID_REQUEST', 'Invalid version history request.', false);
      return service.history(command.data);
    });
    ipcMain.handle(channels.manuscript, (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot use manuscript tools.', false);
      const command = manuscriptCommandSchema.safeParse(payload);
      if (!command.success) return failure('INVALID_REQUEST', 'Invalid manuscript request.', false);
      if (command.data.type === 'create-template')
        return failure(
          'FORBIDDEN',
          'Template destinations are chosen only through the native dialog.',
          false,
        );
      return service.manuscript(command.data);
    });
    ipcMain.handle(channels.manuscriptTemplate, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot create projects.', false);
      if (typeof payload !== 'string' || !/^[a-z0-9-]{1,80}$/.test(payload))
        return failure('INVALID_REQUEST', 'Invalid template.', false);
      if (choosing) return failure('BUSY', 'A native dialog is already open.');
      choosing = true;
      try {
        const selected = await dialog.showSaveDialog(window!, {
          title: 'Create a project from a template',
          buttonLabel: 'Create project',
          defaultPath: 'my-paper',
        });
        if (selected.canceled || !selected.filePath) return { ok: true, value: null };
        const result = await service.manuscript({
          type: 'create-template',
          templateId: payload,
          destination: selected.filePath,
        });
        if (!result.ok) return result;
        if (result.value.kind !== 'created')
          return failure('INVALID_RESPONSE', 'The template did not create a project.', false);
        return { ok: true, value: result.value.project };
      } catch (error) {
        return failure(
          'INVALID_REQUEST',
          error instanceof Error ? error.message : 'The template project could not be created.',
          true,
        );
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.manuscriptExport, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot export manuscript files.', false);
      const input = manuscriptExportRequestSchema.safeParse(payload);
      if (!input.success) return failure('INVALID_REQUEST', 'Invalid manuscript export.', false);
      const location = service.projectLocation;
      if (!location || location.projectId !== input.data.projectId)
        return failure('INVALID_REQUEST', 'Open this paper before exporting.', false);
      if (choosing) return failure('BUSY', 'A native dialog is already open.');
      choosing = true;
      try {
        const request: ManuscriptExportRequest = input.data;
        const suggested =
          request.kind === 'submission'
            ? 'arxiv-submission.zip'
            : request.kind === 'review'
              ? 'review-comments.pdf'
              : request.kind === 'manifest'
                ? 'loom-build-manifest.json'
                : request.kind === 'portable'
                  ? 'loom-portable.zip'
                  : 'revision.diff';
        const filters =
          request.kind === 'submission' || request.kind === 'portable'
            ? [{ name: 'ZIP archive', extensions: ['zip'] }]
            : request.kind === 'review'
              ? [{ name: 'PDF', extensions: ['pdf'] }]
              : request.kind === 'manifest'
                ? [{ name: 'JSON', extensions: ['json'] }]
                : [{ name: 'Diff', extensions: ['diff', 'txt'] }];
        const selected = await dialog.showSaveDialog(window!, {
          title:
            request.kind === 'submission'
              ? 'Export arXiv submission bundle'
              : request.kind === 'review'
                ? 'Export annotated review PDF'
                : request.kind === 'manifest'
                  ? 'Export reproducible build manifest'
                  : request.kind === 'portable'
                    ? 'Export portable Loom archive'
                    : 'Export revision diff',
          defaultPath: suggested,
          filters,
        });
        if (selected.canceled || !selected.filePath)
          return { ok: true, value: { cancelled: true } };
        let bytes: Uint8Array;
        if (request.kind === 'submission') {
          const result = await service.manuscript({
            type: 'submission-export',
            projectId: request.projectId,
            ...(request.buildId ? { buildId: request.buildId } : {}),
          });
          if (!result.ok) return result;
          if (result.value.kind !== 'submission-archive')
            return failure('INVALID_RESPONSE', 'The submission bundle was not produced.', false);
          bytes = result.value.bytes;
        } else if (request.kind === 'review') {
          if (!request.buildId)
            return failure('INVALID_REQUEST', 'Compile the PDF before exporting comments.', false);
          const result = await service.manuscript({
            type: 'review-export',
            projectId: request.projectId,
            buildId: request.buildId,
          });
          if (!result.ok) return result;
          if (result.value.kind !== 'review-export')
            return failure('INVALID_RESPONSE', 'The review PDF was not produced.', false);
          bytes = result.value.bytes;
        } else if (request.kind === 'manifest') {
          const result = await service.manuscript({
            type: 'manifest',
            projectId: request.projectId,
            ...(request.buildId ? { buildId: request.buildId } : {}),
          });
          if (!result.ok) return result;
          if (result.value.kind !== 'manifest')
            return failure('INVALID_RESPONSE', 'The build manifest was not produced.', false);
          bytes = Buffer.from(JSON.stringify(result.value.manifest, null, 2) + '\n', 'utf8');
        } else if (request.kind === 'portable') {
          const result = await service.manuscript({
            type: 'portable',
            projectId: request.projectId,
          });
          if (!result.ok) return result;
          if (result.value.kind !== 'portable-archive')
            return failure('INVALID_RESPONSE', 'The portable archive was not produced.', false);
          bytes = result.value.bytes;
        } else {
          if (!request.checkpointId)
            return failure('INVALID_REQUEST', 'Choose a checkpoint first.', false);
          const result = await service.manuscript({
            type: 'revision',
            projectId: request.projectId,
            checkpointId: request.checkpointId,
          });
          if (!result.ok) return result;
          if (result.value.kind !== 'revision')
            return failure('INVALID_RESPONSE', 'The revision was not produced.', false);
          const text = [
            `# Revision since ${result.value.label}`,
            `# ${result.value.createdAt}`,
            '',
            ...result.value.files.flatMap((file) => [
              `## ${file.status}: ${file.path} (+${file.additions} −${file.deletions})`,
              file.patch,
              '',
            ]),
          ].join('\n');
          bytes = Buffer.from(text, 'utf8');
        }
        if (service.projectLocation?.projectId !== request.projectId)
          return failure('INVALID_REQUEST', 'The open paper changed. Retry the export.', true);
        await writeProjectExport(selected.filePath, bytes, location.path, filters[0].extensions);
        return { ok: true, value: { cancelled: false } };
      } catch (error) {
        return failure(
          'SERVICE_UNAVAILABLE',
          error instanceof Error ? error.message : 'The export could not be written.',
          true,
        );
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.agent, (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot access agents.', false);
      const input = agentCommandSchema.safeParse(payload);
      return input.success
        ? service.agent(input.data)
        : failure('INVALID_REQUEST', 'Invalid agent command.', false);
    });
    ipcMain.handle(channels.setup, async (event, guide: unknown) => {
      if (!trustedSender(event)) return;
      if (guide === 'opencode') await shell.openExternal('https://opencode.ai/docs/');
      else if (guide === 'codex')
        await shell.openExternal('https://developers.openai.com/codex/cli/');
      else if (guide === 'claude')
        await shell.openExternal('https://code.claude.com/docs/en/setup');
      else if (guide === 'grok') await shell.openExternal('https://grok.com/build');
      else if (guide === 'gemini') await shell.openExternal('https://geminicli.com/docs/');
      else if (guide === 'pi') await shell.openExternal('https://pi.dev/');
      else if (guide === 'tex') await shell.openExternal('https://www.latex-project.org/get/');
      else if (guide === 'texlab')
        await shell.openExternal('https://github.com/latex-lsp/texlab#installation');
    });
    ipcMain.handle(channels.latex, (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot use LaTeX services.', false);
      const command = latexCommandSchema.safeParse(payload);
      if (!command.success) return failure('INVALID_REQUEST', 'Invalid LaTeX command.', false);
      return service.latex(command.data);
    });
    ipcMain.handle(channels.git, (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot access Git.', false);
      const command = gitCommandSchema.safeParse(payload);
      return command.success
        ? service.git(command.data)
        : failure('INVALID_REQUEST', 'Invalid Git request.', false);
    });
    ipcMain.handle(channels.cloneGit, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return {
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'This window cannot clone repositories.',
            retryable: false,
          },
        };
      const input = gitCloneRequestSchema.safeParse(payload);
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
      if (choosing)
        return {
          ok: false,
          error: { code: 'BUSY', message: 'A native dialog is already open.', retryable: true },
        };
      choosing = true;
      try {
        const selected = await dialog.showOpenDialog(window!, {
          title: 'Choose where to clone the repository',
          buttonLabel: 'Choose parent folder',
          defaultPath: service.projectLocation?.path,
          properties: ['openDirectory', 'createDirectory'],
        });
        if (selected.canceled || !selected.filePaths[0]) return { ok: true, value: null };
        let repositoryName = '';
        try {
          const url = new URL(input.data.url);
          repositoryName = basename(url.pathname.replace(/\/$/, '')).replace(/\.git$/i, '');
        } catch {
          repositoryName = basename(input.data.url.slice(input.data.url.indexOf(':') + 1)).replace(
            /\.git$/i,
            '',
          );
        }
        if (
          !/^[\p{L}\p{N}._-]{1,100}$/u.test(repositoryName) ||
          repositoryName === '.' ||
          repositoryName === '..'
        )
          return {
            ok: false,
            error: {
              code: 'INVALID_REQUEST',
              message: 'The remote does not have a safe repository folder name.',
              retryable: false,
            },
          };
        const parent = await fs.realpath(selected.filePaths[0]);
        const destination = join(parent, repositoryName);
        try {
          await fs.lstat(destination);
          return {
            ok: false,
            error: {
              code: 'INVALID_REQUEST',
              message: `The destination ${repositoryName} already exists. Choose another parent folder.`,
              retryable: false,
            },
          };
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        return await service.project({
          type: 'native-git-clone',
          url: input.data.url,
          destination,
        });
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'GIT_ERROR',
            message:
              error instanceof Error
                ? error.message.slice(0, 500)
                : 'Git clone failed. Check the destination and retry.',
            retryable: true,
          },
        };
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.exportSource, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return {
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'This window cannot export project sources.',
            retryable: false,
          },
        };
      const input = sourceExportRequestSchema.safeParse(payload);
      if (!input.success)
        return {
          ok: false,
          error: {
            code: 'INVALID_REQUEST',
            message: 'Refresh publication preflight before exporting.',
            retryable: false,
          },
        };
      if (choosing)
        return {
          ok: false,
          error: { code: 'BUSY', message: 'A native dialog is already open.', retryable: true },
        };
      choosing = true;
      try {
        const current = await service.project({ type: 'refresh' });
        const location = service.projectLocation;
        if (
          !current.ok ||
          !current.value ||
          current.value.id !== input.data.projectId ||
          location?.projectId !== input.data.projectId
        )
          return {
            ok: false,
            error: {
              code: 'INVALID_REQUEST',
              message: 'The project changed. Refresh preflight before exporting.',
              retryable: true,
            },
          };
        if (current.value.sourceRevision !== input.data.revision)
          return {
            ok: false,
            error: {
              code: 'INVALID_REQUEST',
              message:
                'Project files changed after preflight. Refresh the review before exporting.',
              retryable: true,
            },
          };
        const archive = await service.git({
          type: 'archive',
          projectId: input.data.projectId,
          expectedRevision: input.data.revision,
        });
        if (!archive.ok) return archive;
        if (archive.value.kind !== 'archive')
          return {
            ok: false,
            error: {
              code: 'INVALID_RESPONSE',
              message: 'The source archive service returned an invalid result.',
              retryable: true,
            },
          };
        const selected = await dialog.showSaveDialog(window!, {
          title: 'Export portable LaTeX source',
          buttonLabel: 'Export source ZIP',
          defaultPath: 'paper-source.zip',
          filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
        });
        if (selected.canceled || !selected.filePath)
          return {
            ok: true,
            value: {
              cancelled: true,
              included: archive.value.included.length,
              excluded: archive.value.excluded.length,
            },
          };
        const latest = await service.project({ type: 'refresh' });
        if (
          !latest.ok ||
          latest.value?.id !== input.data.projectId ||
          latest.value.sourceRevision !== input.data.revision
        )
          return {
            ok: false,
            error: {
              code: 'INVALID_REQUEST',
              message:
                'Project files changed while the save dialog was open. Refresh preflight and try again.',
              retryable: true,
            },
          };
        await writeSourceExport(selected.filePath, archive.value.bytes, {
          root: location.path,
          paths: latest.value.files.map((file) => file.path),
        });
        return {
          ok: true,
          value: {
            cancelled: false,
            included: archive.value.included.length,
            excluded: archive.value.excluded.length,
          },
        };
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'EXPORT_ERROR',
            message:
              error instanceof Error
                ? error.message.slice(0, 500)
                : 'Source export failed. Check the destination and retry.',
            retryable: true,
          },
        };
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.research, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot access references.', false);
      const command = researchCommandSchema.safeParse(payload);
      if (!command.success) return failure('INVALID_REQUEST', 'Invalid reference request.', false);
      return service.research(command.data);
    });
    ipcMain.handle(channels.openSource, async (event, payload: unknown) => {
      if (!trustedSender(event) || typeof payload !== 'string' || payload.length > 2000) return;
      try {
        const url = new URL(payload);
        if (url.protocol === 'https:' && !url.username && !url.password)
          await shell.openExternal(url.href);
      } catch {
        /* Untrusted record URL. */
      }
    });
    ipcMain.handle(channels.exportPdf, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot export PDFs.', false);
      const input = exportPdfSchema.safeParse(payload);
      if (!input.success) return failure('INVALID_REQUEST', 'Invalid PDF export.', false);
      if (choosing) return failure('BUSY', 'A native dialog is already open.');
      choosing = true;
      try {
        const pdf = await service.latex({
          type: 'pdf',
          projectId: input.data.projectId,
          buildId: input.data.buildId,
        });
        if (!pdf.ok || pdf.value.kind !== 'pdf') return pdf;
        const current = await service.project({ type: 'refresh' });
        const location = service.projectLocation;
        if (!current.ok) return current;
        if (
          !current.value ||
          current.value.id !== input.data.projectId ||
          location?.projectId !== input.data.projectId
        )
          return failure('INVALID_REQUEST', 'The project changed. Retry PDF export.', false);
        const older = input.data.stale || pdf.value.revision !== current.value.sourceRevision;
        const selected = await dialog.showSaveDialog(window!, {
          title: older ? 'Export older PDF — source has changed' : 'Export compiled PDF',
          defaultPath: older ? 'paper-older-build.pdf' : 'paper.pdf',
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (selected.canceled || !selected.filePath)
          return { ok: true, value: { kind: 'export', cancelled: true } };
        const latest = await service.project({ type: 'refresh' });
        if (!latest.ok) return latest;
        if (
          latest.value?.id !== current.value.id ||
          latest.value.sourceRevision !== current.value.sourceRevision
        )
          return failure(
            'INVALID_REQUEST',
            'Source changed while choosing the destination. Retry export to identify the older PDF.',
            true,
          );
        await writePdfExport(selected.filePath, Buffer.from(pdf.value.data, 'base64'), {
          root: location.path,
          paths: latest.value.files.filter((f) => !f.deleted).map((f) => f.path),
        });
        return { ok: true, value: { kind: 'export', cancelled: false } };
      } catch (error) {
        return failure(
          'INVALID_REQUEST',
          error instanceof Error
            ? error.message
            : 'PDF could not be exported. Check the destination and retry.',
        );
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.chooseAttachments, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot select attachments.', false);
      const input = attachmentChoiceSchema.safeParse(payload);
      if (!input.success) return failure('INVALID_REQUEST', 'Invalid attachment choice.', false);
      if (choosing) return failure('BUSY', 'A file selector is already open.');
      choosing = true;
      try {
        const current = await service.project({ type: 'current' });
        const location = service.projectLocation;
        if (
          !current.ok ||
          !current.value ||
          !location ||
          current.value.id !== input.data.projectId ||
          location.projectId !== input.data.projectId
        )
          return failure('INVALID_REQUEST', 'Open a paper before attaching files.', false);
        const directory = input.data.directory;
        if (directory && (!input.data.addSources || !current.value.folders?.includes(directory)))
          return failure('INVALID_REQUEST', 'Refresh the project and choose an existing folder.');
        const prefix = directory ? directory + '/' : '';
        const selected = await dialog.showOpenDialog(window!, {
          title: input.data.addSources
            ? directory
              ? 'Add sources to ' + directory
              : 'Add sources to project'
            : 'Attach paper files, references or import images',
          buttonLabel: input.data.addSources ? 'Add sources' : 'Attach',
          defaultPath: location.path,
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: 'All supported files',
              extensions: [
                ...DOCUMENT_REFERENCE_EXTENSIONS,
                ...DATA_REFERENCE_EXTENSIONS,
                ...CODE_REFERENCE_EXTENSIONS,
                'png',
                'jpg',
                'jpeg',
                'webp',
                'gif',
                ...(input.data.addSources ? [] : ['tex', 'sty', 'cls']),
              ],
            },
            {
              name: 'Documents & references',
              extensions: [...DOCUMENT_REFERENCE_EXTENSIONS],
            },
            {
              name: 'Data, code & notebooks',
              extensions: [...DATA_REFERENCE_EXTENSIONS, ...CODE_REFERENCE_EXTENSIONS],
            },
            {
              name: 'Paper files & images',
              extensions: ['tex', 'sty', 'cls', 'png', 'jpg', 'jpeg', 'webp', 'gif'],
            },
          ],
        });
        if (selected.canceled) return { ok: true, value: { cancelled: true, paths: [] } };
        const selectedPaths = [...new Set(selected.filePaths)];
        if (selectedPaths.length > (input.data.limit ?? 20))
          return failure(
            'INVALID_REQUEST',
            input.data.addSources
              ? 'Choose up to 20 sources at a time.'
              : 'The selection exceeds the remaining attachment limit.',
            false,
          );
        const choices = selectedPaths.map((source) => {
          const rel = relative(location.path, source);
          const outside = !rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel);
          return { source, outside, path: rel.split(sep).join('/') };
        });
        if (
          choices.some((choice) => {
            if (!isAbsolute(choice.source)) return true;
            if (choice.outside)
              return !imageMime(choice.source) && !externalReferenceExtension(choice.source);
            return !current.value!.files.some(
              (file) =>
                file.path === choice.path &&
                !file.deleted &&
                (file.diskKind === 'text' ||
                  (file.diskKind === 'binary' &&
                    (imageMime(choice.path) ||
                      pdfMime(choice.path) ||
                      externalReferenceExtension(choice.path)))),
            );
          })
        )
          return failure(
            'INVALID_REQUEST',
            'Choose a paper file, reference document, data file or supported image inside this paper folder, or a document, data file or image outside it to copy in.',
            false,
          );
        const paths: string[] = [],
          imported: string[] = [];
        const occupiedPaths = new Set(
          [...current.value.files.map((file) => file.path), ...(current.value.folders ?? [])].map(
            (path) => path.toLowerCase(),
          ),
        );
        for (const choice of choices) {
          if (!choice.outside) {
            paths.push(choice.path);
            continue;
          }
          const name = basename(choice.source);
          const extension = extname(name);
          const stem = name.slice(0, name.length - extension.length);
          let path = prefix + name;
          for (let suffix = 2; occupiedPaths.has(path.toLowerCase()); suffix++)
            path = prefix + `${stem} (${suffix})${extension}`;
          occupiedPaths.add(path.toLowerCase());
          const result = await service.project({
            type: imageMime(choice.source) ? 'native-import-image' : 'native-import-file',
            projectId: input.data.projectId,
            source: choice.source,
            path,
          });
          if (!result.ok) {
            const saved = imported.length
              ? ` Already copied: ${imported.slice(0, 3).join(', ')}${imported.length > 3 ? ` and ${imported.length - 3} more` : ''}.`
              : '';
            return failure(
              'INVALID_REQUEST',
              `Could not finish copying a file into this paper. Check its format, size and the open paper; check whether ${path} was copied.${saved}`,
              false,
            );
          }
          paths.push(path);
          imported.push(path);
        }
        return { ok: true, value: { cancelled: false, paths, imported: imported.length } };
      } catch {
        return failure(
          'INVALID_REQUEST',
          'The file selector could not open. Try attaching files again.',
        );
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.chooseFile, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot create project files.', false);
      const input = chooseFileRequestSchema.safeParse(payload);
      if (!input.success) return failure('INVALID_REQUEST', 'Invalid file choice.', false);
      if (choosing) return failure('BUSY', 'A file dialog is already open.');
      choosing = true;
      try {
        const current = await service.project({ type: 'current' });
        if (!current.ok) return current;
        const location = service.projectLocation;
        if (
          !location ||
          current.value?.id !== input.data.projectId ||
          location.projectId !== input.data.projectId
        )
          return failure('INVALID_REQUEST', 'Open the project before creating a file.', false);
        const selected = await dialog.showSaveDialog(window!, {
          title: 'Create new file',
          buttonLabel: 'Create file',
          defaultPath: join(location.path, input.data.directory ?? '', 'untitled.tex'),
        });
        if (selected.canceled || !selected.filePath) return { ok: true, value: null };
        return service.project({
          type: 'native-create-file',
          path: selected.filePath,
          projectId: input.data.projectId,
        });
      } catch {
        return failure('SERVICE_UNAVAILABLE', 'The file dialog could not open. Try again.');
      } finally {
        choosing = false;
      }
    });
    ipcMain.handle(channels.chooseProject, async (event, payload: unknown) => {
      if (!trustedSender(event))
        return failure('FORBIDDEN', 'This window cannot choose projects.', false);
      const choice = projectChoiceSchema.safeParse(payload);
      if (!choice.success) return failure('INVALID_REQUEST', 'Invalid project choice.', false);
      if (choosing) return failure('BUSY', 'A project dialog is already open.');
      choosing = true;
      try {
        if (choice.data === 'main-folder') {
          const location = service.projectLocation;
          if (!location) return failure('INVALID_REQUEST', 'Open a paper first.', false);
          return service.project({ type: 'native-main-folder', projectId: location.projectId });
        }
        const samples: Record<string, [string, string]> = {
          sample: ['multi-file', 'Sample paper'],
          'sample-biber': ['biber', 'References with Biber'],
          'sample-bibtex': ['bibtex', 'References with BibTeX'],
          'sample-ambiguous': ['ambiguous', 'Choose a paper'],
          'sample-broken': ['broken', 'Practice fixing an error'],
          'sample-missing-package': ['missing-package', 'Missing package example'],
        };
        const sample = samples[choice.data];
        if (sample)
          return service.project({
            type: 'native-sample',
            path: join(
              app.isPackaged ? process.resourcesPath : join(__dirname, '../..'),
              'examples/phase-3',
              sample[0],
            ),
            destination: join(app.getPath('userData'), 'sample-papers', sample[1]),
          });
        if (choice.data === 'create') {
          const selected = await dialog.showSaveDialog(window!, {
            title: 'Create project folder',
            buttonLabel: 'Create project',
          });
          if (selected.canceled || !selected.filePath) return { ok: true, value: null };
          return service.project({ type: 'native-create', path: selected.filePath });
        }
        const selected = await dialog.showOpenDialog(window!, {
          title: choice.data === 'import-zip' ? 'Import project ZIP' : 'Choose project folder',
          properties: choice.data === 'import-zip' ? ['openFile'] : ['openDirectory'],
          ...(choice.data === 'import-zip'
            ? { filters: [{ name: 'ZIP archive', extensions: ['zip'] }] }
            : {}),
        });
        if (selected.canceled) return { ok: true, value: null };
        if (choice.data === 'open')
          return service.project({ type: 'native-open', path: selected.filePaths[0] });
        const target = await dialog.showSaveDialog(window!, {
          title: 'New imported project folder',
          buttonLabel: 'Import project',
        });
        if (target.canceled || !target.filePath) return { ok: true, value: null };
        return service.project({
          type: `native-${choice.data}`,
          path: selected.filePaths[0],
          destination: target.filePath,
        });
      } finally {
        choosing = false;
      }
    });
    void service.start();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('will-quit', () => {
  service.stop();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
