import { _electron, expect, test } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromiumSandbox } from './helpers/sandbox';

test('installed Loom builds a sample PDF with bundled TeX', async () => {
  const executablePath = process.env.LOOM_E2E_EXECUTABLE;
  test.skip(!executablePath, 'Run with a packaged executable.');
  const profile = await mkdtemp(join(tmpdir(), 'loom-install-'));
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
    // Exclude system and user TeX installations, including those on hosted runners.
    env.LOOM_TEX_PATH = '';
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_RENDERER_URL;
    const desktop = await _electron.launch({
      executablePath,
      env,
      args: [`--user-data-dir=${profile}`],
      chromiumSandbox,
    });
    try {
      expect(await desktop.evaluate(({ app }) => app.isPackaged)).toBe(true);
      const page = await desktop.firstWindow();
      await expect(page.getByRole('main', { name: 'Your projects' })).toHaveAttribute(
        'aria-busy',
        'false',
      );
      await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Try a sample paper', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'LaTeX source editor' })).toBeVisible();
      const preview = page.getByRole('button', { name: 'Show PDF preview', exact: true });
      if (await preview.isVisible()) await preview.click();
      await expect(page.locator('.build-status')).toHaveText('PDF ready', { timeout: 30000 });
      await expect(page.locator('.textLayer span').first()).toBeAttached();
    } finally {
      await desktop.evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) window.destroy();
      });
      await desktop.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
