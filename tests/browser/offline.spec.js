'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test: served, expect, parts, CONTROL } = require('./parts.js');
const { test } = require('@playwright/test');
const { createServer, listen } = require('../../tools/serve.js');
const { compute, write } = require('../../tools/sw-version.js');
const { loadEditor } = require('../unit/helpers.js');

const { Example, SvgWrite } = loadEditor();
const ROOT = path.join(__dirname, '..', '..');
const PRIVACY = 'Your drawings stay on this device.';
const DATE = '2026-01-02T03:04:05.678Z';
const BADGE = SvgWrite.projectOf(Example.create());

const pill = (page) => page.locator('#privacy-pill');
const nameOf = (page) => page.getByRole('textbox', { name: 'Name of the drawing' });
const openDrawings = (page) => page.locator('#drawings').click();
const names = (page) => page.locator('.library-name');

function watch(page) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  return problems;
}

async function openSaved(page, url) {
  await page.goto(url);
  await expect(pill(page)).toHaveAttribute('title', `${PRIVACY} Works offline.`);
}

async function saveNew(page) {
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toContainText('Saved');
  await page.keyboard.press('Escape');
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return fs.readFileSync(await file.path());
}

// A browser offers to install only when a person can answer.
const offerInstall = (page) =>
  page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = () => (window.prompted = (window.prompted ?? 0) + 1);
    window.dispatchEvent(event);
  });

test('works offline and updates only when asked', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright can control service workers only in Chromium');
  // A copy of the app, to publish a new version of.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'svgstudio-site-'));
  for (const name of ['index.html', 'manifest.webmanifest', 'sw.js', 'assets']) fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  const server = createServer(root);
  const url = await listen(server);
  const problems = watch(page);
  const { chips, chip, button, example } = parts(page);
  const updateBar = page.locator('#update-bar');
  const cacheNames = () => page.evaluate(() => caches.keys());
  const cacheName = `svgstudio-shell-${compute().version}`;
  const connected = async (online) => {
    await context.setOffline(!online);
    // The setting does not reach every request of a service worker.
    if (online) await new Promise((resolve) => server.listen(new URL(url).port, '127.0.0.1', resolve));
    else {
      server.close();
      server.closeAllConnections();
    }
  };

  try {
    await openSaved(page, url);
    await expect.poll(cacheNames).toEqual([cacheName]);

    await test.step('offline, everything still works', async () => {
      await example();
      await saveNew(page);
      await connected(false);
      await page.reload();
      await expect(chips).toHaveCount(5);
      await chip('Star').press('Delete');
      await page.keyboard.press(`${CONTROL}+s`);
      await expect(page.locator('#unsaved')).toBeHidden();
      await button('More actions').click();
      await button('New drawing').click();
      await button('Start new').click();
      await expect(chips).toHaveCount(0);
      await openDrawings(page);
      await names(page).click();
      await expect(chips).toHaveText(['Badge', 'Ring', 'Ribbon', 'Title']);
      await button('Export').click();
      const box = page.getByRole('dialog', { name: 'Export' });
      expect(String(await download(page, box.getByRole('button', { name: 'Download .svg' })))).toMatch(/^<svg [^]*SVG STUDIO/);
      const png = await download(page, box.getByRole('button', { name: 'Download .png' }));
      expect([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(['PNG', 480, 360]);
      await page.keyboard.press('Escape');
      const link = await page.evaluate((address) => Share.create(address, { name: 'Shared', doc: Example.create() }), url);
      await page.goto('about:blank');
      await page.goto(link);
      await expect(nameOf(page)).toHaveValue('Shared');
      await expect(chips).toHaveCount(5);
      await connected(true);
    });

    await test.step('saves only its own files', async () => {
      const saved = await page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((request) => request.url), cacheName);
      expect(saved.sort()).toEqual(compute().shell.map((name) => url + name).sort());
    });

    await test.step('a new version waits', async () => {
      await page.evaluate(async () => {
        await (await caches.open('other-app-v1')).put('/other-app/data', new Response('keep'));
        await caches.open('svgstudio-shell-old');
      });
      for (const [name, before, after] of [
        ['index.html', '<h1 class="site-title">SVGStudio', '<h1 class="site-title">SVGStudio 2'],
        ['assets/js/app.js', "'use strict';", "'use strict';\nwindow.newVersion = true;"],
      ]) {
        const file = path.join(root, name);
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(before, after));
      }
      write(root);
      // Held back while the code is being edited.
      await button('Edit').click();
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
      await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
      await expect(updateBar).toBeHidden();
      await button('Edit').click();
      await expect(updateBar).toHaveText(/A new version is ready\s*·\s*Reload/);
      // And while a name is being typed.
      await openDrawings(page);
      await button('Save as…').click();
      await expect(updateBar).toBeHidden();
      await button('Cancel').click();
      await page.keyboard.press('Escape');
      await expect(updateBar).toBeVisible();
      // A new page never runs with old scripts.
      await page.reload();
      await expect(page.locator('.site-title')).toHaveText('SVGStudio');
      await expect(updateBar).toBeVisible();
      expect(await page.evaluate(() => window.newVersion)).toBeUndefined();
    });

    await test.step('Reload brings it and keeps the work', async () => {
      await chip('Ring').press('Delete');
      await button('Reload').click();
      await expect(page.locator('.site-title')).toHaveText('SVGStudio 2');
      await expect.poll(() => page.evaluate(() => window.newVersion)).toBe(true);
      await expect(updateBar).toBeHidden();
      await expect(chips).toHaveCount(4);
      await expect.poll(async () => (await cacheNames()).sort()).toEqual(['other-app-v1', `svgstudio-shell-${compute(root).version}`].sort());
      expect(await page.evaluate(async () => (await (await caches.open('other-app-v1')).match('/other-app/data')).text())).toBe('keep');
    });
    // Loading while offline is not an error of the page.
    expect(problems.filter((problem) => !problem.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
  } finally {
    server.close();
    server.closeAllConnections();
    fs.rmSync(root, { recursive: true });
  }
});

test('goes on working once a service worker controls it', async ({ page, baseURL }) => {
  const problems = watch(page);
  await page.goto(baseURL);
  test.skip(!(await page.evaluate(() => 'serviceWorker' in navigator)), 'This browser has no service workers here');
  await openSaved(page, baseURL);
  await page.reload();
  await parts(page).example();
  await expect(parts(page).chips).toHaveCount(5);
  expect(problems).toEqual([]);
});

served('offers to install, and opens files as an app', async ({ page }) => {
  // Stands in for the installed app, which a test can't start.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', { value: { setConsumer: (consumer) => (window.launch = consumer) } });
  });
  await page.goto('');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
  const [header, inMenu] = [page.locator('#install-header'), page.locator('#menu-install')];
  const { button, chips, example } = parts(page);
  const openMenu = () => button('More actions').click();

  await expect(header).toBeHidden();
  await offerInstall(page);
  await header.click();
  expect(await page.evaluate(() => window.prompted)).toBe(1);
  await expect(header).toBeHidden();
  await offerInstall(page);
  await button('Don’t offer to install again').click();
  await expect(header).toBeHidden();
  await page.reload();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await offerInstall(page);
  await expect(header).toBeHidden();
  await openMenu();
  await inMenu.click();
  expect(await page.evaluate(() => window.prompted)).toBe(1);
  await openMenu();
  await expect(inMenu).toBeHidden();
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.removeItem('svgstudio.installDismissed'));
  await offerInstall(page);
  await expect(header).toBeHidden();
  await openMenu();
  await expect(inMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 720 });

  const launch = (name, text) => page.evaluate(([file, content]) => window.launch({ files: [{ getFile: async () => new File([content], file) }] }), [name, text]);
  const notice = page.locator('#notice-text');
  await example();
  await launch('circle.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>window.ran = 1</script><circle r="4"/></svg>');
  await expect(notice).toHaveText(/^“circle” opened\. Skipped: 1 script/);
  await expect(chips).toHaveCount(1);
  expect(await page.evaluate(() => window.ran)).toBeUndefined();
  await page.locator('#notice-restore').click();
  await expect(chips).toHaveCount(5);
  await launch('broken.svg', '<svg');
  await expect(notice).toContainText('“broken.svg” wasn’t imported.');
  await expect(chips).toHaveCount(5);
  await launch('project.svgstudio', JSON.stringify({ type: 'project', ...BADGE }));
  await expect(notice).toHaveText('“project” opened.');
  await launch('all.svgstudio', JSON.stringify({ type: 'library', app: 'SVGStudio', version: 2, drawings: [{ name: 'One', project: BADGE, created: DATE, updated: DATE }] }));
  await expect(page.locator('#library-status')).toHaveText('Imported 1 drawing.');
  await expect(names(page)).toHaveText(['One']);
  await expect(page.locator('#library-space')).toHaveText(/^2\.\d KB used, [\d.]+ MB free$/);
  await page.keyboard.press('Escape');
  await launch('other.svgstudio', '{}');
  await expect(page.locator('#library-status')).toHaveText('This is not a file with exported drawings.');
});

served('moves what was saved in localStorage to the database', async ({ page }) => {
  // Another file of the site, where the app doesn't run.
  await page.goto('assets/icons/favicon.svg');
  await page.evaluate(
    ([project, date]) => {
      const drawings = ['One', 'Two'].map((name) => ({ id: name, rev: 3, name, project, created: date, updated: date }));
      localStorage.setItem('svgstudio.drawings', JSON.stringify({ version: 1, drawings }));
      localStorage.setItem('svgstudio.drawing', JSON.stringify({ name: 'One', project, origin: { id: 'One', rev: 3, name: 'One' } }));
      localStorage.setItem('svgstudio.theme', '"light"');
    },
    [BADGE, DATE],
  );
  await page.goto('');
  const { chips, chip } = parts(page);
  await expect(chips).toHaveCount(5);
  await expect(nameOf(page)).toHaveValue('One');
  await expect(page.locator('#unsaved')).toBeHidden();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('svgstudio.drawing')))).toEqual([]);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await chip('Star').press('Delete');
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.locator('#unsaved')).toBeHidden();
  await page.reload();
  await openDrawings(page);
  await expect(names(page)).toHaveText(['One', 'Two']);
  await names(page).nth(1).click();
  await expect(chips).toHaveCount(5);
});

test('from disk there is no service worker and no manifest, and drawings are saved', async ({ page }) => {
  const problems = watch(page);
  await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  const { chips, chip, example } = parts(page);
  await example();
  await saveNew(page);
  await chip('Star').press('Delete');
  await expect(chips).toHaveCount(4);
  await page.reload();
  await expect(chips).toHaveCount(4);
  await openDrawings(page);
  await names(page).click();
  await expect(chips).toHaveCount(5);
  await expect(pill(page)).toHaveAttribute('title', PRIVACY);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});
