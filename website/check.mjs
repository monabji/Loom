import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const evidence = fileURLToPath(new URL('../artifacts/launch-review/', import.meta.url));
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  // Serve the built assets entirely from disk through Playwright interception.
  // A same-origin page lets axe read the stylesheet without file URL restrictions.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://localhost' || !/^\/(assets\/)?[\w.-]+$/.test(url.pathname))
      return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL('dist' + url.pathname, import.meta.url)) });
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (req) => {
    if (!req.url().includes('.webm')) errors.push([req.resourceType(), req.url(), req.failure()]);
  });
  const audit = async () => {
    if (!process.env.AXE_PATH) return;
    const problems = await page.evaluate(async () =>
      (await window.axe.run()).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    );
    assert.deepEqual(problems, []);
  };
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('https://localhost/index.html');
    await page.evaluate(() => document.fonts.ready);
    if (process.env.AXE_PATH) await page.addScriptTag({ path: process.env.AXE_PATH });
    await page.locator('.demo img').scrollIntoViewIfNeeded();
    await page.locator('.demo img').evaluate((el) => el.decode());
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: evidence + 'website-' + width + '.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await audit();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
    await page.keyboard.press('Tab');
    assert.match(await page.evaluate(() => document.activeElement.textContent), /View downloads/);
    assert.match(
      await page.locator('.platform').innerText(),
      /Published 1\.0\.0: Linux x64.*Windows x64 installer/,
    );
    assert.match(await page.locator('#install').innerText(), /needs a separate TeX installation/);
    assert.equal(
      await page.locator('#install a[href*="docs/INSTALL.md"]').getAttribute('href'),
      'https://github.com/monabji/Loom/blob/main/docs/INSTALL.md',
    );
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    await audit();
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.querySelector('video').paused && document.activeElement.className === 'watch',
    );
    for (const name of ['Earth', 'Jupiter', 'Moon']) {
      await page.getByRole('button', { name: 'Next film still' }).press('Enter');
      await page.locator('.plate img').evaluate((el) => el.decode());
      assert.match(await page.locator('.plate img').getAttribute('alt'), new RegExp(name));
    }
    for (const name of ['Cite', 'Review', 'Write']) {
      const button = page.getByRole('button', { name, exact: true });
      await button.press('Space');
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      await page.locator('.demo img').evaluate((el) => el.decode());
      assert.equal(
        await page.evaluate(() => document.querySelector('.demo a').href),
        await page.evaluate(() => document.querySelector('.demo img').src),
      );
    }
    console.log(width, 'passed');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
