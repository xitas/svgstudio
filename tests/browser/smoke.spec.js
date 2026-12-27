'use strict';

// The main paths once, for WebKit, Safari's engine. Chromium and Firefox run the
// full suite instead.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { devices, test: plain } = require('@playwright/test');
const { test, expect, parts, pick, watch, CONTROL } = require('./parts.js');

const ROOT = path.join(__dirname, '..', '..');
const ILLUSTRATOR = path.join(ROOT, 'tests', 'fixtures', 'illustrator-classes.svg');

const nameOf = (page) => page.getByRole('textbox', { name: 'Name of the drawing' });

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()) };
}

test('adds shapes and changes them live', async ({ page }) => {
  await page.goto('');
  const { chips, drawing, field, button, code, choose } = parts(page);
  await button('Add rectangle').click();
  await field('Width').fill('200');
  await expect(drawing('rect')).toHaveAttribute('width', '200');
  await expect(code).toContainText('width="200"');
  await button('Done').click();
  await choose(null, 'Text');
  await button('Add text').click();
  await field('Text').fill('é 😀 <b>');
  await expect(drawing('text')).toHaveText('é 😀 <b>');
  await button('Undo').click();
  await expect(drawing('text')).toHaveText('Hello');
  await expect(chips).toHaveText(['Rectangle', 'Text']);
  await page.keyboard.press(`${CONTROL}+Shift+z`);
  await chips.last().click();
  await expect(field('Text')).toHaveValue('é 😀 <b>');

  // The ⋯ menu closes with Escape, though Safari gives a clicked button no focus.
  await button('More actions').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#more-menu')).toBeHidden();
});

test('moves, resizes and turns with the handles', async ({ page }) => {
  await page.goto('');
  const { drawing, button, field, at, handle, drag } = parts(page);
  await button('Add rectangle').click(); // 160 by 100 around 240, 180.
  const rect = drawing('rect');
  await drag(await at(240, 180), await at(270, 200), 'Control');
  await expect(rect).toHaveAttribute('x', '190');
  await drag(await handle('e'), await at(390, 200), 'Control');
  await expect(rect).toHaveAttribute('width', '200');
  const [x, y] = await handle('rotate');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 5, { steps: 3 });
  await page.keyboard.down('Shift');
  await expect(page.locator('.drag-label')).toHaveText(/^(30|45|60)°$/);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(field('Rotation °')).toHaveValue(/^(30|45|60)$/);
});

test('draws a path and changes its points', async ({ page }) => {
  await page.goto('');
  const { drawing, chips, at, drag, choose } = parts(page);
  const click = async (x, y) => page.mouse.click(...(await at(x, y)));
  const path = drawing('path');
  await choose(null, 'Path');
  await click(100, 100);
  await drag(await at(200, 100), await at(240, 100));
  await click(200, 200);
  await click(100, 100);
  await expect(chips).toHaveText(['Path']);
  await expect(path).toHaveAttribute('d', 'M100 100 C100 100 160 100 200 100 C240 100 200 200 200 200 Z');
  await page.mouse.dblclick(...(await at(150, 150)));
  await expect(page.getByRole('button', { name: 'Edit points' })).toHaveAttribute('aria-pressed', 'true');
  await drag(await at(100, 100), await at(80, 120));
  await expect(path).toHaveAttribute('d', /^M80 120 /);
});

test('fills with gradients', async ({ page }) => {
  await page.goto('');
  const { drawing, button, field, code, choose, handle, drag, at } = parts(page);
  await button('Add rectangle').click();
  await choose('Fill', 'Gradient');
  await expect(drawing('rect')).toHaveAttribute('fill', 'url(#g1)');
  await field('Angle °').fill('90');
  await drag(await handle('end'), await at(320, 230));
  await expect(field('Angle °')).toHaveValue('63.435');
  await choose('Fill', 'Radial');
  await field('Radius %').fill('80');
  await expect(drawing('radialGradient')).toHaveAttribute('r', '0.8');
  await expect(code).toContainText('<radialGradient');
});

test('shows the code and takes changes to it', async ({ page }) => {
  await page.goto('');
  const { drawing, chips, button, code, example } = parts(page);
  await example();
  await page.locator('.code-line', { hasText: '<rect' }).click();
  await expect(page.locator('.code-selected')).toContainText('<rect');
  await button('Edit').click();
  const text = page.locator('#code-text');
  const original = await text.inputValue();
  await text.fill(original.replace('width="340"', 'width="300"'));
  await expect(drawing('rect')).toHaveAttribute('width', '300');
  await text.fill(original.replace('<rect', '<rect <'));
  await button('Apply').click();
  await expect(page.locator('#code-status')).toHaveClass('is-wrong');
  await expect(drawing('rect')).toHaveAttribute('width', '300');
  await button('Discard').click();
  await button('Edit').click();
  await expect(code).toContainText('width="300"');
  await expect(chips).toHaveCount(5);
});

test('exports SVG and PNG files', async ({ page }) => {
  await page.goto('');
  const { button, example } = parts(page);
  await example();
  await button('Export').click();
  const box = page.getByRole('dialog', { name: 'Export' });
  const svg = await download(page, box.getByRole('button', { name: 'Download .svg' }));
  expect(svg.name).toBe('Badge.svg');
  expect(String(svg.bytes)).toMatch(/^<svg [^]*SVG STUDIO/);
  await pick(box.getByRole('radio', { name: '2×' }));
  const { name, bytes } = await download(page, box.getByRole('button', { name: 'Download .png' }));
  expect(name).toBe('Badge.png');
  expect([bytes.toString('latin1', 1, 4), bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual(['PNG', 960, 720]);
  // It is really drawn: the middle of the ribbon has its color.
  const pixel = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/png' }));
    const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d');
    canvas.drawImage(bitmap, 0, 0);
    return [...canvas.getImageData(170, 476, 1, 1).data];
  }, [...bytes]);
  expect(pixel[3]).toBe(255);
});

test('keeps drawings, also after a reload', async ({ page }) => {
  await page.goto('');
  const { chips, chip, example } = parts(page);
  await example();
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toContainText('Saved');
  await expect.poll(() => page.locator('.library-picture').evaluate((image) => image.naturalWidth)).toBeGreaterThan(50);
  await page.keyboard.press('Escape');
  await chip('Star').press('Delete');
  await expect(chips).toHaveCount(4);
  await page.reload();
  await expect(chips).toHaveCount(4);
  await expect(page.locator('#unsaved')).toBeVisible();
  await page.locator('#drawings').click();
  await page.locator('.library-pick').click();
  await expect(chips).toHaveCount(5);
});

test('a share link opens the same drawing in another browser', async ({ page, browser, baseURL, problems }) => {
  await page.goto('');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => void (window.copied = text) } }));
  await parts(page).example();
  await parts(page).button('More actions').click();
  await page.locator('#menu-share').click();
  await page.getByRole('button', { name: 'Copy link' }).click();
  const copied = () => page.evaluate(() => window.copied);
  await expect.poll(copied).toContain(`${baseURL}#s1=`);
  const context = await browser.newContext();
  watch(context, baseURL, problems);
  const other = await context.newPage();
  await other.goto(await copied());
  await expect(other.locator('#notice-text')).toHaveText('“Badge” was opened from a shared link.');
  await expect(parts(other).chips).toHaveText(['Badge', 'Ring', 'Star', 'Ribbon', 'Title']);
  await context.close();
});

test('imports a file from Illustrator', async ({ page }) => {
  await page.goto('');
  const { ready, drawing, chips } = parts(page);
  await ready();
  await page.locator('#import-file').setInputFiles(ILLUSTRATOR);
  await expect(nameOf(page)).toHaveValue('illustrator-classes');
  await expect(chips).not.toHaveCount(0);
  // Its colors come from a style sheet.
  await expect.poll(() => drawing('[fill^="#"]').count()).toBeGreaterThan(0);
  await expect(drawing(':is(style, script, [class])')).toHaveCount(0);
});

// The screen, touch and user agent; the project already picks the browser.
const { defaultBrowserType: _, ...iphone } = devices['iPhone 13'];

test.describe('on an iPhone', () => {
  test.use(iphone);

  test('has the phone layout', async ({ page }) => {
    await page.goto('');
    const { chips, outline, field, at, code } = parts(page);
    const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name }).tap();
    await page.getByRole('button', { name: 'Try an example' }).tap();
    await page.touchscreen.tap(...(await at(240, 140)));
    await expect(outline).toHaveCount(9);
    await expect(field('Points')).toBeInViewport();
    await tab('Shapes');
    await expect(chips).toHaveCount(5);
    await expect(field('Points')).toBeHidden();
    await tab('Code');
    await expect(code).toContainText('<polygon');
    await page.getByRole('button', { name: 'More actions' }).tap();
    await page.locator('#menu-drawings').tap();
    await expect(page.getByRole('dialog', { name: 'Drawings' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  });
});

plain('works opened from disk', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  const { chips, example, button } = parts(page);
  await example();
  await button('Export').click();
  const { bytes } = await download(page, page.getByRole('dialog', { name: 'Export' }).getByRole('button', { name: 'Download .png' }));
  expect(bytes.toString('latin1', 1, 4)).toBe('PNG');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(chips).toHaveCount(5);
  expect(problems).toEqual([]);
});
