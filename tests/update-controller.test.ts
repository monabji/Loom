import { expect, it, vi } from 'vitest';
import {
  UpdateController,
  type UpdateAdapter,
  type UpdatePreferences,
} from '../src/main/update-controller';

class FakeUpdater implements UpdateAdapter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  private listeners = new Map<string, Array<(...args: any[]) => void>>();
  checkForUpdates = vi.fn(async () => {
    this.emit('update-available', {
      version: '0.2.0',
      releaseName: 'Loom 0.2.0',
      releaseNotes: '<p>Faster checkpoints.</p>',
      releaseDate: '2026-12-05T00:00:00.000Z',
    });
    return null;
  });
  downloadUpdate = vi.fn(async () => {
    this.emit('download-progress', { percent: 42.5, transferred: 42, total: 100 });
    this.emit('update-downloaded', { version: '0.2.0' });
    return [];
  });
  quitAndInstall = vi.fn();
  on(event: string, listener: (...args: any[]) => void): void {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
  }
  emit(event: string, ...args: any[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
}

function setup(overrides: Partial<ConstructorParameters<typeof UpdateController>[0]> = {}) {
  const updater = new FakeUpdater();
  const preferences: UpdatePreferences = {
    autoCheck: true,
    skippedVersion: null,
    lastCheckedAt: 0,
  };
  const events: string[] = [];
  const persist = vi.fn();
  const controller = new UpdateController({
    updater,
    currentVersion: '0.1.0',
    platform: 'linux',
    arch: 'x64',
    electron: '45.0.0',
    supported: true,
    releaseUrl: 'https://github.com/monabji/loom/releases',
    preferences,
    persist,
    onEvent: (state) => events.push(state.phase),
    now: () => 1_000,
    ...overrides,
  });
  return { controller, updater, preferences, persist, events };
}

it('moves from check to available, downloading and ready with sanitized notes', async () => {
  const { controller, updater, persist, events } = setup();
  expect(controller.check().ok).toBe(true);
  expect(updater.autoDownload).toBe(false);
  expect(updater.autoInstallOnAppQuit).toBe(false);
  expect(updater.allowPrerelease).toBe(false);
  expect(persist).toHaveBeenCalled();
  await vi.waitFor(() => expect(controller.state().phase).toBe('available'));
  expect(controller.state().latestVersion).toBe('0.2.0');
  expect(controller.state().releaseNotes).toBe('Faster checkpoints.');
  expect(controller.state().canDownload).toBe(true);
  expect(controller.download().ok).toBe(true);
  await vi.waitFor(() => expect(controller.state().phase).toBe('ready'));
  expect(controller.state().progress).toBe(100);
  expect(controller.state().canInstall).toBe(true);
  expect(controller.install().ok).toBe(true);
  expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
  expect(events).toEqual(expect.arrayContaining(['checking', 'available', 'downloading', 'ready']));
});

it('keeps skip and automatic-check preferences', async () => {
  const { controller, preferences, persist } = setup();
  controller.check();
  await vi.waitFor(() => expect(controller.state().phase).toBe('available'));
  controller.skip();
  expect(preferences.skippedVersion).toBe('0.2.0');
  expect(controller.state().skipped).toBe(true);
  expect(controller.setAutoCheck(false).ok).toBe(true);
  expect(preferences.autoCheck).toBe(false);
  expect(persist).toHaveBeenCalled();
});

it('reports unsupported builds without touching the updater', () => {
  const updater = new FakeUpdater();
  const controller = new UpdateController({
    updater,
    currentVersion: '0.1.0',
    platform: 'linux',
    arch: 'x64',
    electron: '45.0.0',
    supported: false,
    reason: 'Run the packaged AppImage.',
    releaseUrl: 'https://github.com/monabji/loom/releases',
    preferences: { autoCheck: true, skippedVersion: null, lastCheckedAt: 0 },
    persist: () => {},
  });
  expect(controller.state()).toMatchObject({
    phase: 'unsupported',
    supported: false,
    canCheck: false,
    reason: 'Run the packaged AppImage.',
  });
  controller.check();
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
});

it('checks the latest GitHub release on a build that cannot self-update', async () => {
  const controller = new UpdateController({
    updater: undefined,
    releaseCheck: async () => ({
      version: '0.1.0',
      notes: '<p>Latest stable release.</p>',
      releaseUrl: 'https://github.com/monabji/loom/releases/tag/v0.1.0',
    }),
    currentVersion: '0.1.0',
    platform: 'linux',
    arch: 'x64',
    electron: '45.0.0',
    supported: false,
    reason: 'Install the AppImage to enable in-app updates.',
    releaseUrl: 'https://github.com/monabji/loom/releases',
    preferences: { autoCheck: true, skippedVersion: null, lastCheckedAt: 0 },
    persist: () => {},
    now: () => 2_000,
  });
  expect(controller.state()).toMatchObject({ phase: 'idle', canCheck: true });
  controller.check();
  expect(controller.state().phase).toBe('checking');
  await vi.waitFor(() => expect(controller.state().phase).toBe('up-to-date'));
  expect(controller.state()).toMatchObject({
    latestVersion: '0.1.0',
    releaseNotes: 'Latest stable release.',
    canDownload: false,
    canInstall: false,
    checkedAt: 2_000,
  });
});

it('offers a newer release as an external download when self-update is unavailable', async () => {
  const controller = new UpdateController({
    updater: undefined,
    releaseCheck: async () => ({ version: 'v0.2.2' }),
    currentVersion: '0.2.1',
    platform: 'linux',
    arch: 'x64',
    electron: '45.0.0',
    supported: false,
    releaseUrl: 'https://github.com/monabji/loom/releases',
    preferences: { autoCheck: true, skippedVersion: null, lastCheckedAt: 0 },
    persist: () => {},
  });
  controller.check();
  await vi.waitFor(() => expect(controller.state().phase).toBe('available'));
  expect(controller.state()).toMatchObject({
    latestVersion: '0.2.2',
    canDownload: false,
    canInstall: false,
  });
  expect(controller.download()).toMatchObject({ ok: false });
});

it('compares release versions without treating equal versions as updates', async () => {
  const { compareVersions } = await import('../src/main/update-controller');
  expect(compareVersions('0.2.1', '0.2.1')).toBe(0);
  expect(compareVersions('v0.2.2', '0.2.1')).toBe(1);
  expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
  expect(compareVersions('invalid', '0.2.1')).toBe(0);
});

it('does not offer a stale download after a failed recheck', async () => {
  const { controller, updater } = setup();
  controller.check();
  expect(controller.state().canDownload).toBe(true);
  updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
  controller.check();
  await vi.waitFor(() => expect(controller.state().phase).toBe('error'));
  expect(controller.state().canDownload).toBe(false);
  expect(controller.download().ok).toBe(false);
  expect(updater.downloadUpdate).not.toHaveBeenCalled();
});

it('limits external release links to the configured repository and matching tag', async () => {
  const { controller } = setup({
    supported: false,
    releaseCheck: async () => ({
      version: '0.2.0',
      releaseUrl: 'https://github.com/other/repo/releases/tag/v0.2.0',
    }),
  });
  controller.check();
  await vi.waitFor(() => expect(controller.state().phase).toBe('available'));
  expect(controller.state().releaseUrl).toBe('https://github.com/monabji/loom/releases');
});

it.each(['1.0.0-rc.1', '1.0.0junk'])(
  'rejects non-stable check-only release %s',
  async (version) => {
    const { controller } = setup({ supported: false, releaseCheck: async () => ({ version }) });
    controller.check();
    await vi.waitFor(() => expect(controller.state().phase).toBe('error'));
    expect(controller.state().canDownload).toBe(false);
  },
);
