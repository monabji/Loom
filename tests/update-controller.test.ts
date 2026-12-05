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
  expect(controller.check().ok).toBe(true);
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
});
