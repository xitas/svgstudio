'use strict';

// Accessibility: axe on every screen, panel, dialog, menu and bar in both themes,
// a walk with only the keyboard, the focus after dialogs, and 200% zoom.
const fs = require('node:fs');
const { test, expect, parts, pick, CONTROL } = require('./parts.js');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 860 };
const SKIPPING = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><script>x</script><rect width="50" height="40" fill="teal"/></svg>';

// Reports the serious and critical problems on the page as it is now.
async function audit(page, where, problems) {
  await page.waitForFunction(() => document.getAnimations().every(({ playState }) => playState !== 'running'));
  // Not as a script of the page, whose policy would rightly refuse it.
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(AXE);
  const found = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { resultTypes: ['violations'] });
    return violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target }) => target.join(' ')) }));
  });
  for (const { id, impact, nodes } of found) {
    if (impact === 'serious' || impact === 'critical') problems.push(`${where}: ${id} (${impact}) ${nodes.slice(0, 3).join(', ')}`);
  }
}

const importSvg = (page, text = SKIPPING) => page.locator('#import-file').setInputFiles({ name: 'teal.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(text) });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });

async function menu(page, id) {
  await parts(page).button('More actions').click();
  await page.locator(id).click();
}

// Shows what depends on the browser, another tab or a new version.
const showBars = (page, isShown) =>
  page.evaluate((show) => {
    for (const id of ['install-offer', 'menu-install', 'update-bar', 'conflict']) document.getElementById(id).hidden = !show;
  }, isShown);

// The dialogs, each as `check` should see it.
async function eachDialog(page, check, { openDrawings }) {
  const { button } = parts(page);
  await button('Export').click();
  await pick(page.getByRole('radio', { name: 'Custom' }));
  await page.getByLabel('Width in pixels').fill('0');
  await check('Export');
  await page.getByLabel('Width in pixels').fill('300');
  await page.keyboard.press('Escape');

  await openDrawings();
  await check('Drawings, none');
  await button('Save as…').click();
  await check('Drawings, a name');
  await page.locator('#library-confirm').click();
  await button('Duplicate “Badge”').click();
  await button('Duplicate “Badge (2)”').click();
  await expect(page.locator('.library-row')).toHaveCount(3);
  await button('Delete “Badge (3)”').click();
  await button('Rename “Badge (2)”').click();
  await check('Drawings');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog(page, 'Drawings')).toBeHidden();

  await menu(page, '#menu-share');
  await check('Copy share link');
  await page.keyboard.press('Escape');
  await menu(page, '#menu-shortcuts');
  await check('Keyboard shortcuts');
  await page.keyboard.press('Escape');
}

for (const theme of ['dark', 'light']) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('svgstudio.theme', JSON.stringify(choice)), theme);
      await page.setViewportSize(DESKTOP);
      await page.goto('');
      await parts(page).ready();
    });

    test(`axe: the panels for every shape, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, where, problems);
      const { button, chip, chips, choose, field, example } = parts(page);
      await check('empty page');
      for (const kind of ['Rectangle', 'Circle', 'Ellipse', 'Line', 'Polygon', 'Star', 'Text', 'Path']) {
        await choose(null, kind);
        await check(`add ${kind}`);
      }
      await choose(null, 'Rectangle');
      await example();
      for (const [i, name] of ['Badge', 'Star', 'Ribbon', 'Title'].entries()) {
        await chip(name).click();
        for (const more of ['More', 'Arrange']) {
          const summary = page.locator('#shape-panel summary', { hasText: more }).first();
          if (!i && (await summary.isVisible())) await summary.click();
        }
        await check(`${name} selected`);
      }
      await field('Fill').fill('oops');
      await check('a wrong value');
      await chip('Badge').click();
      await choose('Fill', 'Gradient');
      await choose('Stroke', 'Gradient');
      await check('gradients');
      await choose('Fill', 'Radial');
      await check('radial gradient');
      await page.locator('#stage').focus();
      await page.keyboard.press(`${CONTROL}+a`);
      await check('several shapes');
      await page.keyboard.press(`${CONTROL}+g`);
      await button('Shapes of Group').click();
      await check('a group');
      await chip('Star').click();
      await check('inside a group');
      await button('Actions for Star').click();
      await page.getByRole('menuitem', { name: 'Lock' }).click();
      await button('Actions for Ring').click();
      await page.getByRole('menuitem', { name: /^Hide/ }).click();
      await chip('Star (locked)').click();
      await check('locked and hidden');
      await expect(chips).toHaveCount(6);
      expect(problems).toEqual([]);
    });

    test(`axe: the bars, menus and the code, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, where, problems);
      const { button, chip, example } = parts(page);
      await importSvg(page);
      await expect(page.locator('#notice')).toBeVisible();
      await check('import notice');
      await importSvg(page);
      await expect(page.locator('#replace-confirm')).toBeVisible();
      await check('question before replacing');
      await button('Keep').click();
      await showBars(page, true);
      await check('install, update and conflict');
      await button('More actions').click();
      await button('New drawing').click();
      await check('menu with its question');
      await button('Start new').click();
      await showBars(page, false);
      await example();
      await button('Grid').click();
      await page.getByRole('button', { name: /^Canvas 480/ }).click();
      await check('canvas and grid');
      await chip('Star').click();
      await button('Actions for Star').click();
      await check('menu of a shape');
      await page.getByRole('menuitem', { name: 'Rename' }).click();
      await check('renaming a shape');
      await page.keyboard.press('Escape');
      await button('Hide the code').click();
      await check('code hidden');
      await button('Show the code').click();
      await button('Edit').click();
      await check('code editor');
      await page.locator('#code-text').fill('<svg');
      await button('Apply').click();
      await expect(page.locator('#code-status')).toHaveClass('is-wrong');
      await check('mistake in the code');
      await button('Discard').click();
      await button('Edit').click();
      await page.locator('.shape-types').getByText('Path').or(button('Done')).first().click();
      expect(problems).toEqual([]);
    });

    test(`axe: the dialogs, ${theme}`, async ({ page }) => {
      const problems = [];
      await parts(page).example();
      await eachDialog(page, (where) => audit(page, where, problems), { openDrawings: () => page.locator('#drawings').click() });
      expect(problems).toEqual([]);
    });

    test(`axe: the phone layout, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, `phone, ${where}`, problems);
      const { button, chip, example } = parts(page);
      await page.setViewportSize(PHONE);
      await check('empty page');
      await example();
      const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true }).click();
      await tab('Shapes');
      await chip('Star').click();
      await check('Shapes');
      await button('Actions for Star').click();
      await check('menu of a shape');
      await page.keyboard.press('Escape');
      await tab('Code');
      await check('Code');
      await tab('Shape');
      await check('Shape');
      await showBars(page, true);
      await button('More actions').click();
      await check('menu and bars');
      await page.keyboard.press('Escape');
      await showBars(page, false);
      await eachDialog(page, check, { openDrawings: () => menu(page, '#menu-drawings') });
      expect(problems).toEqual([]);
    });
  });
}

test('works with only the keyboard: add, change, move, color, reorder, export and save', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('');
  const { stage, drawing, chips, chip, field, button, ready } = parts(page);
  await ready();
  // Presses Tab until something has the focus.
  const tabTo = async (target, key = 'Tab') => {
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press(key);
      if (await target.evaluateAll((nodes) => nodes.includes(document.activeElement))) return;
    }
    throw new Error(`Tab does not reach ${target}`);
  };

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the content' })).toBeFocused();
  await page.keyboard.press('Enter');
  // Two shapes.
  await tabTo(button('Add rectangle'));
  await page.keyboard.press('Enter');
  await expect(chips).toHaveText(['Rectangle']);
  await tabTo(button('Done'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await tabTo(page.locator('.shape-types input'), 'Shift+Tab');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Circle' })).toBeChecked();
  await tabTo(button('Add circle'));
  await page.keyboard.press('Enter');
  await expect(chips).toHaveText(['Rectangle', 'Circle']);

  await tabTo(field('Radius'));
  await page.keyboard.press(`${CONTROL}+a`);
  await page.keyboard.type('70');
  await expect(drawing('circle')).toHaveAttribute('r', '70');
  await tabTo(field('Fill'));
  await page.keyboard.press(`${CONTROL}+a`);
  await page.keyboard.type('#ff8800');
  await expect(drawing('circle')).toHaveAttribute('fill', '#f80');

  await tabTo(stage);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(drawing('circle')).toHaveAttribute('cx', '241');
  await expect(drawing('circle')).toHaveAttribute('cy', '190');
  // Escape deselects, and then Tab goes on instead of to the next shape.
  await page.keyboard.press('Escape');
  await tabTo(page.locator('.chip-main'));
  while (!(await chip('Circle').evaluate((node) => node === document.activeElement))) await page.keyboard.press('ArrowRight');
  await page.keyboard.press(`${CONTROL}+[`);
  await expect(chips).toHaveText(['Circle', 'Rectangle']);
  await expect(chip('Circle')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button('Actions for Circle')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Remove from selection' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /^Bring forward/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(chips).toHaveText(['Rectangle', 'Circle']);

  await tabTo(button('Export'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(dialog(page, 'Export')).toBeVisible();
  await tabTo(page.locator('#export-svg'));
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  expect(String(fs.readFileSync(await file.path()))).toContain('<circle cx="241" cy="190" r="70" fill="#f80"/>');
  await page.keyboard.press('Escape');
  await expect(button('Export')).toBeFocused();

  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press(`${CONTROL}+a`);
  await page.keyboard.type('By keyboard');
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toContainText('Saved');
  await expect(page.locator('.library-name')).toHaveText(['By keyboard']);
  await page.keyboard.press('Escape');
  await expect(button('Export')).toBeFocused();
});

test('gives the focus back after every dialog, menu and message', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('');
  const { stage, button, chip, example } = parts(page);
  await example();
  const more = button('More actions');
  for (const [open, name, back] of [
    [() => button('Export').click(), 'Export', button('Export')],
    [() => page.locator('#drawings').click(), 'Drawings', page.locator('#drawings')],
    [() => menu(page, '#menu-share'), 'Copy share link', more],
    [() => menu(page, '#menu-shortcuts'), 'Keyboard shortcuts', more],
    // By a key, back to where that was.
    [async () => (await chip('Star').focus(), await page.keyboard.press('?')), 'Keyboard shortcuts', chip('Star')],
    [async () => (await chip('Star').focus(), await page.keyboard.press('Alt+KeyL')), 'Copy share link', chip('Star')],
  ]) {
    await open();
    await expect(dialog(page, name)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(back).toBeFocused();
    await open();
    await dialog(page, name).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(back).toBeFocused();
  }

  await more.click();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.click();
  await button('New drawing').click();
  await expect(button('Start new')).toBeFocused();
  await button('Keep').click();
  await expect(page.locator('#new-drawing')).toBeFocused();
  await page.keyboard.press('Escape');
  await button('Actions for Star').click();
  await page.keyboard.press('Escape');
  await expect(button('Actions for Star')).toBeFocused();

  await importSvg(page);
  await expect(button('Replace')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage).toBeFocused();
  await importSvg(page, '<svg');
  await button('Close the message').click();
  await expect(stage).toBeFocused();
  await button('Hide the code').click();
  await expect(button('Show the code')).toBeFocused();
  await button('Show the code').click();
  await expect(button('Hide the code')).toBeFocused();
});

test('at 200% zoom nothing is cut off', async ({ page }) => {
  // What a window of 1280 by 800 has left at that zoom.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto('');
  const { button, chip, example, choose } = parts(page);
  const cutOff = () =>
    page.evaluate(() => {
      const names = [];
      if (document.documentElement.scrollWidth > window.innerWidth) names.push(`page, ${document.documentElement.scrollWidth} wide`);
      const pages = document.scrollingElement.scrollHeight > window.innerHeight;
      for (const node of document.querySelectorAll('button, a, label, input, select, textarea, summary, h1, h2, h3')) {
        if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || node.closest('.sr-only, .skip-link')) continue;
        const { left, right, bottom, width } = node.getBoundingClientRect();
        const name = node.id || node.getAttribute('aria-label') || node.textContent.trim().slice(0, 30);
        if (width > 1 && (left < -1 || right > window.innerWidth + 1)) names.push(`${name}, beside the page`);
        // Below the window it has to be possible to scroll there.
        let box = node.parentElement;
        while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
        if (bottom > window.innerHeight + 1 && !box && !pages) names.push(`${name}, below the page`);
        if (node.matches('button') && !node.matches('.library-pick, .chip-main') && node.scrollWidth > node.clientWidth + 1) names.push(`${name}, text cut off`);
      }
      return names;
    });
  const check = (where) => expect.poll(cutOff, where).toEqual([]);
  // This wide, the page has the phone layout.
  const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true }).click();
  await check('empty page');
  await example();
  await tab('Shapes');
  await chip('Star').click();
  await check('Shapes');
  await button('Actions for Star').click();
  await check('menu of a shape');
  await page.keyboard.press('Escape');
  await tab('Code');
  await check('Code');
  await button('Edit').click();
  await check('code editor');
  await button('Edit').click();
  await tab('Shape');
  await choose('Fill', 'Gradient');
  await check('Shape');
  await button('More actions').click();
  await check('menu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Canvas 480/ }).click();
  await check('canvas');
  await page.getByRole('button', { name: /^Canvas 480/ }).click();
  await importSvg(page);
  await check('question');
  await button('Keep').click();
  await eachDialog(page, check, { openDrawings: () => menu(page, '#menu-drawings') });
});
