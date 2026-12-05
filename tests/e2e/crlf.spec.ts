import { chromiumSandbox } from './helpers/sandbox';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

let app: ElectronApplication;
let page: Page;
let directory: string;
let root: string;

async function launch() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  app = await _electron.launch({
    args: [resolve('out/main/index.js'), `--user-data-dir=${join(directory, 'data')}`],
    env,
    chromiumSandbox,
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const result = await window.loom!.getStatus();
        return result.ok && result.value.state;
      }),
    )
    .toBe('ready');
}

test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'loom-crlf-e2e-'));
  root = join(directory, 'paper');
  await mkdir(root);
  await writeFile(join(root, 'main.tex'), 'alpha\r\nbravo\r\ncharlie\r\n');
  await launch();
});

test.afterEach(async () => {
  if (app) {
    await app
      .evaluate(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) win.destroy();
      })
      .catch(() => {});
    await app.close();
  }
  await rm(directory, { recursive: true, force: true });
});

test('keeps CRLF documents aligned and preserves CRLF on save', async () => {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, root);
  await page
    .getByRole('button', { name: /^(Open or create project|More options)$/, exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Open folder', exact: true })
    .click();

  const editor = page.locator('.cm-content');
  await expect(editor).toContainText('charlie');
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('MARKER');

  // The old bug inserted one character early per preceding CRLF, producing
  // "charliMARKERe". Canonical LF inside Yjs plus CRLF at serialization must
  // preserve both the offset and the file's original line endings.
  await expect
    .poll(() => readFile(join(root, 'main.tex'), 'utf8'))
    .toBe('alpha\r\nbravo\r\ncharlie\r\nMARKER');
});
