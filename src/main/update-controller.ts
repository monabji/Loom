import type { UpdatePhase, UpdateResult, UpdateState } from '../contracts/update';

type UpdateInfoLike = {
  version: string;
  releaseName?: string | null;
  releaseNotes?: string | Array<{ version: string; note: string | null }> | null;
  releaseDate?: string;
};
type ProgressLike = { percent: number; transferred: number; total: number };
export type ReleaseInfo = {
  version: string;
  notes?: string | null;
  releaseDate?: string;
  releaseUrl?: string;
};
export type ReleaseCheck = () => Promise<ReleaseInfo>;

export interface UpdateAdapter {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  on(event: string, listener: (...args: any[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(silent?: boolean, forceRunAfter?: boolean): void;
}

export type UpdatePreferences = {
  autoCheck: boolean;
  skippedVersion: string | null;
  lastCheckedAt: number;
};

type Options = {
  updater: UpdateAdapter | undefined;
  releaseCheck?: ReleaseCheck;
  currentVersion: string;
  platform: string;
  arch: string;
  electron: string;
  supported: boolean;
  reason?: string;
  releaseUrl: string;
  preferences: UpdatePreferences;
  persist: (preferences: UpdatePreferences) => void;
  onEvent?: (state: UpdateState) => void;
  now?: () => number;
};

const CHECK_INTERVAL = 24 * 60 * 60 * 1000;
const clamp = (value: number) => Math.max(0, Math.min(100, value));

function versionParts(value: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Compare stable release versions without treating a newer tag as a downgrade. */
export function compareVersions(left: string, right: string): number {
  const a = versionParts(left),
    b = versionParts(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

function safeReleaseUrl(value: string | undefined, fallback: string, version: string): string {
  const tag = fallback + '/tag/';
  return value === tag + 'v' + version || value === tag + version ? value : fallback;
}

function notes(value: UpdateInfoLike['releaseNotes']): string | undefined {
  if (!value) return undefined;
  const text = Array.isArray(value)
    ? value.map((entry) => `${entry.version}\n${entry.note ?? ''}`).join('\n\n')
    : String(value);
  const cleaned = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned ? cleaned.slice(0, 20000) : undefined;
}

export class UpdateController {
  private current: UpdateState;
  private readonly now: () => number;

  constructor(private readonly options: Options) {
    this.now = options.now ?? Date.now;
    const canCheck = (options.supported && !!options.updater) || !!options.releaseCheck;
    this.current = {
      phase: canCheck ? 'idle' : 'unsupported',
      currentVersion: options.currentVersion,
      autoCheck: options.preferences.autoCheck,
      skipped: false,
      supported: options.supported,
      canCheck,
      canDownload: false,
      canInstall: false,
      reason: options.reason,
      releaseUrl: options.releaseUrl,
      platform: options.platform,
      arch: options.arch,
      electron: options.electron,
      checkedAt: options.preferences.lastCheckedAt || undefined,
    };
    if (!options.updater || !options.supported) return;
    const updater = options.updater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.on('checking-for-update', () =>
      this.set({ phase: 'checking', error: undefined, canCheck: false, canDownload: false }),
    );
    updater.on('update-available', (info: UpdateInfoLike) => {
      const skipped = this.options.preferences.skippedVersion === info.version;
      this.set({
        phase: 'available',
        latestVersion: info.version,
        releaseNotes: notes(info.releaseNotes),
        releaseDate: info.releaseDate,
        skipped,
        canCheck: true,
        canDownload: true,
        canInstall: false,
        checkedAt: this.now(),
      });
    });
    updater.on('update-not-available', (info: UpdateInfoLike) =>
      this.set({
        phase: 'up-to-date',
        latestVersion: info.version,
        canCheck: true,
        canDownload: false,
        canInstall: false,
        checkedAt: this.now(),
      }),
    );
    updater.on('download-progress', (progress: ProgressLike) =>
      this.set({
        phase: 'downloading',
        progress: clamp(progress.percent),
        transferred: Math.max(0, progress.transferred),
        total: Math.max(0, progress.total),
        canCheck: false,
        canDownload: false,
      }),
    );
    updater.on('update-downloaded', (info: UpdateInfoLike) =>
      this.set({
        phase: 'ready',
        latestVersion: info.version,
        progress: 100,
        canCheck: false,
        canDownload: false,
        canInstall: true,
      }),
    );
    updater.on('error', (error: Error) =>
      this.set({
        phase: 'error',
        error: (error?.message ?? 'Update check failed.').slice(0, 2000),
        canCheck: true,
        canDownload: this.current.phase === 'downloading' || this.current.canDownload,
        canInstall: false,
      }),
    );
  }

  state(): UpdateState {
    return { ...this.current };
  }

  status(): UpdateResult {
    return { ok: true, value: this.state() };
  }

  check(): UpdateResult {
    if (!this.current.canCheck) return { ok: true, value: this.state() };
    if (this.current.phase === 'checking' || this.current.phase === 'downloading')
      return { ok: true, value: this.state() };
    this.options.preferences.lastCheckedAt = this.now();
    this.persist();
    this.set({
      phase: 'checking',
      latestVersion: undefined,
      releaseNotes: undefined,
      releaseDate: undefined,
      releaseUrl: this.options.releaseUrl,
      skipped: false,
      error: undefined,
      checkedAt: this.options.preferences.lastCheckedAt,
      canCheck: false,
      canDownload: false,
      canInstall: false,
    });
    if (this.options.supported && this.options.updater) {
      void this.options.updater.checkForUpdates().catch((error: unknown) =>
        this.set({
          phase: 'error',
          error: error instanceof Error ? error.message.slice(0, 2000) : 'Update check failed.',
          canCheck: true,
          canDownload: this.current.phase === 'downloading' || this.current.canDownload,
        }),
      );
    } else {
      void this.checkRelease();
    }
    return { ok: true, value: this.state() };
  }

  /** Check-only builds (an unpacked package or a platform without self-update). */
  private async checkRelease(): Promise<void> {
    const check = this.options.releaseCheck;
    if (!check) return;
    try {
      const release = await check();
      const latest = release.version.trim().replace(/^v/, '');
      if (latest.length > 80 || !/^\d+\.\d+\.\d+$/.test(latest))
        throw new Error('The latest release has an invalid version.');
      const available = compareVersions(latest, this.options.currentVersion) > 0;
      this.set({
        phase: available ? 'available' : 'up-to-date',
        latestVersion: latest,
        releaseNotes: notes(release.notes),
        releaseDate: release.releaseDate?.slice(0, 80),
        releaseUrl: safeReleaseUrl(release.releaseUrl, this.options.releaseUrl, latest),
        skipped: available && this.options.preferences.skippedVersion === latest,
        checkedAt: this.now(),
        error: undefined,
        canCheck: true,
        canDownload: false,
        canInstall: false,
      });
    } catch (error) {
      this.set({
        phase: 'error',
        error:
          error instanceof Error
            ? error.message.slice(0, 2000)
            : 'The latest release could not be checked.',
        canCheck: true,
        canDownload: false,
        canInstall: false,
      });
    }
  }

  download(): UpdateResult {
    if (!this.options.supported || !this.options.updater)
      return {
        ok: false,
        error: {
          code: 'UNSUPPORTED',
          message: 'Self-update is unavailable in this build.',
          retryable: false,
        },
      };
    if (!this.current.latestVersion || !this.current.canDownload)
      return {
        ok: false,
        error: {
          code: 'NOT_AVAILABLE',
          message: 'Check for updates before downloading.',
          retryable: true,
        },
      };
    if (this.current.phase !== 'available' && this.current.phase !== 'error')
      return {
        ok: false,
        error: {
          code: 'NOT_READY',
          message: 'There is no downloaded update available.',
          retryable: true,
        },
      };
    this.set({ phase: 'downloading', progress: 0, canDownload: false, canCheck: false });
    void this.options.updater.downloadUpdate().catch((error: unknown) =>
      this.set({
        phase: 'error',
        error: error instanceof Error ? error.message.slice(0, 2000) : 'Update download failed.',
        canCheck: true,
        canDownload: true,
      }),
    );
    return { ok: true, value: this.state() };
  }

  install(): UpdateResult {
    if (!this.options.supported || !this.options.updater)
      return {
        ok: false,
        error: {
          code: 'UNSUPPORTED',
          message: 'Self-update is unavailable in this build.',
          retryable: false,
        },
      };
    if (this.current.phase !== 'ready')
      return {
        ok: false,
        error: {
          code: 'NOT_READY',
          message: 'The update has not finished downloading.',
          retryable: true,
        },
      };
    try {
      this.options.updater.quitAndInstall(false, true);
      return { ok: true, value: this.state() };
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'INSTALL_FAILED',
          message:
            error instanceof Error
              ? error.message.slice(0, 2000)
              : 'The update could not be installed.',
          retryable: true,
        },
      };
    }
  }

  skip(): UpdateResult {
    if (this.current.latestVersion)
      this.options.preferences.skippedVersion = this.current.latestVersion;
    this.persist();
    this.set({ skipped: true });
    return { ok: true, value: this.state() };
  }

  setAutoCheck(enabled: boolean): UpdateResult {
    this.options.preferences.autoCheck = enabled;
    this.persist();
    this.set({ autoCheck: enabled });
    return { ok: true, value: this.state() };
  }

  automaticCheck(): void {
    if (
      !this.current.canCheck ||
      !this.options.preferences.autoCheck ||
      this.now() - this.options.preferences.lastCheckedAt < CHECK_INTERVAL
    )
      return;
    this.check();
  }

  private set(patch: Partial<UpdateState>): void {
    this.current = { ...this.current, ...patch };
    this.options.onEvent?.(this.state());
  }

  private persist(): void {
    try {
      this.options.persist({ ...this.options.preferences });
    } catch {
      /* A failed preference write must not break the updater. */
    }
  }
}
