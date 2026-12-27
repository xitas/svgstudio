'use strict';

// Records every request of a session that uses everything, with content that
// tries to load something from elsewhere.
const fs = require('node:fs');
// Not the one of parts.js, which switches the service worker off.
const { test, expect } = require('@playwright/test');
const { parts, pick, CONTROL } = require('./parts.js');

const OUTSIDE = 'https://outside.example';
const HOSTILE = `<?xml version="1.0"?><?xml-stylesheet href="${OUTSIDE}/a.css"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "${OUTSIDE}/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" onload="fetch('${OUTSIDE}/onload')">
  <style>@import "${OUTSIDE}/b.css"; @font-face { font-family: x; src: url(${OUTSIDE}/x.woff2) } .a { fill: url(${OUTSIDE}/c.svg#g); font-family: x }</style>
  <script href="${OUTSIDE}/d.js"/><script>fetch('${OUTSIDE}/script')</script>
  <image href="${OUTSIDE}/e.png" width="9" height="9"/><image xlink:href="${OUTSIDE}/f.png" width="9" height="9"/><use href="${OUTSIDE}/g.svg#a"/>
  <foreignObject width="9" height="9"><img xmlns="http://www.w3.org/1999/xhtml" src="${OUTSIDE}/h.png"/></foreignObject>
  <a href="${OUTSIDE}/"><rect width="5" height="5"/></a>
  <rect class="a" width="50" height="40" style="filter:url(${OUTSIDE}/i.svg#f);stroke:url('${OUTSIDE}/j.svg#g') red"/>
  <text x="5" y="80" font-family="Arial">${OUTSIDE}/k</text></svg>`;

test('drawing, exporting, saving, importing and sharing never load anything outside the app', async ({ page, context, baseURL }) => {
  const requests = [];
  // Of every page and of the service worker.
  context.on('request', (request) => requests.push(request));
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => void (window.copied = text) } });
  });
  await page.goto('./');
  const { button, ready, chips, field, example, choose, drawing } = parts(page);
  const give = (id, name, content) => page.locator(id).setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
  const download = async (target) => {
    const [file] = await Promise.all([page.waitForEvent('download'), target.click()]);
    return fs.readFileSync(await file.path());
  };
  await ready();
  await give('#import-file', 'hostile.svg', HOSTILE);
  await expect(page.locator('#notice-text')).toContainText('Skipped: ');
  await expect(drawing('rect')).toHaveAttribute('stroke', '#f00');

  await choose(null, 'Text');
  await button('Add text').click();
  await field('Text').fill(`<img src="${OUTSIDE}/text.png">`);
  await choose('Fill', 'Gradient');
  await field('Font').selectOption('Other…');
  await page.getByLabel('Name of the font').fill(`url(${OUTSIDE}/font.woff2)`);
  await page.getByRole('textbox', { name: 'Name of the drawing' }).fill(`<img src="${OUTSIDE}/name.png">`);

  await button('Edit').click();
  await page.locator('#code-text').fill(HOSTILE);
  await button('Apply').click();
  await expect(page.locator('#code-status')).toContainText('Skipped: ');
  await button('Edit').click();

  await button('Export').click();
  const box = page.getByRole('dialog', { name: 'Export' });
  await pick(box.getByRole('radio', { name: '2×' }));
  expect(String(await download(box.getByRole('button', { name: 'Download .svg' })))).not.toContain('url(');
  await download(box.getByRole('button', { name: 'Download .png' }));
  for (const name of ['Copy SVG code', 'Copy for CSS']) await box.getByRole('button', { name }).click();
  await page.keyboard.press('Escape');

  await page.keyboard.press(`${CONTROL}+s`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.library-name')).toHaveCount(1);
  const file = await download(page.locator('#library-export'));
  await give('#library-file', 'all.svgstudio', file);
  await expect(page.locator('.library-name')).toHaveCount(2);
  await expect.poll(() => page.locator('.library-picture').first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Alt+KeyL');
  await button('Copy link').click();
  await expect.poll(() => page.evaluate(() => window.copied)).toContain('#s1=');
  const link = await page.evaluate(() => window.copied);
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('#notice-text')).toContainText('was opened from a shared link.');
  await button('More actions').click();
  await button('New drawing').click();
  await button('Start new').click();
  await example();
  await expect(chips).toHaveCount(5);

  const own = requests.filter((request) => !request.url().startsWith('blob:'));
  expect(own.length).toBeGreaterThan(40);
  for (const request of own) {
    const { origin, pathname, search } = new URL(request.url());
    expect(origin + pathname).toContain(baseURL);
    // Nothing is added to an address or sent along.
    expect([search, request.method(), request.postData()]).toEqual(['', 'GET', null]);
  }
});
