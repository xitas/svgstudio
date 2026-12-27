'use strict';

// Takes the README's pictures in Playwright's Chromium:
//
//   media/hero-light.png, media/hero-dark.png           the example with its star selected
//   media/gradient-light.png, media/gradient-dark.png   a gradient with its handles
//   media/phone-light.png, media/phone-dark.png         the example on a phone
//   media/demo.gif   the example → a star is added, resized and turned → a
//                    gradient → the code is edited → a PNG file is exported
//
// The same on every run: reduced motion and no service worker. The pictures are
// for the README only; the app never loads them.
// Usage: node tools/make-readme-media.js
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const gif = require('./gif.js');
const png = require('./png.js');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'media');
const DEMO_WIDTH = 720;

// Screenshots don't show the real pointer.
function addPointer() {
  addEventListener('DOMContentLoaded', () => {
    const make = (name, attributes) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      return node;
    };
    const pointer = make('svg', { id: 'pointer', width: 22, height: 30, viewBox: '0 0 22 30' });
    pointer.append(make('path', { d: 'M2 2v22l6-6 4 9 4-2-4-9h8z', fill: '#1f1f1f', stroke: '#fafafa', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    pointer.style.cssText = 'position:fixed;left:-40px;top:-40px;z-index:99;pointer-events:none';
    document.body.append(pointer);
    addEventListener(
      'mousemove',
      ({ clientX, clientY }) => {
        // Above open dialogs too.
        const place = document.querySelector('dialog[open]') ?? document.body;
        if (pointer.parentNode !== place) place.append(pointer);
        pointer.style.left = `${clientX - 2}px`;
        pointer.style.top = `${clientY - 2}px`;
      },
      true,
    );
  });
}

async function openPage(browser, url, options, scripts = []) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'en-US', ...options });
  for (const script of scripts) await context.addInitScript(script);
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole('button', { name: 'Add rectangle' }).waitFor();
  return page;
}

const chip = (page, name) => page.getByRole('list').getByRole('button', { name, exact: true });
const fill = (page) => page.getByRole('group', { name: 'Fill', exact: true });

async function savePicture(browser, url, name, theme, options, steps) {
  const page = await openPage(browser, url, { colorScheme: theme, ...options });
  await page.getByRole('button', { name: 'Try an example' }).click();
  await steps(page);
  await page.mouse.move(0, 0);
  const file = path.join(OUTPUT, `${name}-${theme}.png`);
  await page.screenshot({ path: file });
  console.log(`media/${name}-${theme}.png: ${Math.round(fs.statSync(file).size / 1024)} KB`);
  await page.context().close();
}

function savePictures(browser, url) {
  const desktop = { viewport: { width: 1280, height: 800 } };
  return ['light', 'dark'].flatMap((theme) => [
    savePicture(browser, url, 'hero', theme, { ...desktop, deviceScaleFactor: 1.5 }, (page) => chip(page, 'Star').click()),
    savePicture(browser, url, 'gradient', theme, desktop, async (page) => {
      await chip(page, 'Badge').click();
      await fill(page).getByText('Gradient', { exact: true }).click();
      await fill(page).getByText('Radial').click();
      await page.locator('[data-handle="center"]').waitFor();
      await fill(page).getByRole('slider').last().click();
      await fill(page).getByLabel('Stop color', { exact: true }).fill('#4a86c5');
      await page.locator('stop[stop-color="#4a86c5"]').waitFor({ state: 'attached' });
    }),
    savePicture(browser, url, 'phone', theme, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, async (page) => {
      const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true }).click();
      await tab('Shapes');
      await chip(page, 'Star').click();
      await tab('Shape');
    }),
  ]);
}

async function saveDemo(browser, url) {
  const page = await openPage(browser, url, { viewport: { width: 1200, height: 750 }, colorScheme: 'light' }, [addPointer]);
  const frames = [];
  const shoot = async (delay) => frames.push({ pixels: png.shrink(png.decode(await page.screenshot()), DEMO_WIDTH), delay });
  let at = [600, 560];
  // Moves the pointer in a few pictures, also with a button held down.
  const goTo = async ([x, y], steps = 6) => {
    const [fromX, fromY] = at;
    at = [x, y];
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(fromX + ((x - fromX) * i) / steps, fromY + ((y - fromY) * i) / steps);
      await shoot(50);
    }
  };
  const middleOf = async (target) => {
    const { x, y, width, height } = await target.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const click = async (target, delay) => {
    await goTo(await middleOf(target));
    await page.mouse.down();
    await page.mouse.up();
    await shoot(delay);
  };
  const drag = async (from, to, delay) => {
    await goTo(from);
    await page.mouse.down();
    await goTo(to, 9);
    await page.mouse.up();
    await shoot(delay);
  };
  // Where a point of the drawing, and a handle, is on the screen.
  const inDrawing = async (x, y) => {
    const box = await page.locator('.sheet').boundingBox();
    return [box.x + (x * box.width) / 480, box.y + (y * box.width) / 480];
  };
  const handle = (name) => middleOf(page.locator(`.overlay [data-handle="${name}"]`));
  const button = (name) => page.getByRole('button', { name, exact: true });

  await page.mouse.move(...at);
  await shoot(900);
  await click(button('Try an example'), 1300);

  await click(page.locator('.shape-types').getByText('Star', { exact: true }), 500);
  await click(button('Add star'), 900);
  await drag(await handle('se'), await inDrawing(262, 200), 400);
  await drag(await middleOf(page.locator('.drawing > polygon').last()), await inDrawing(395, 75), 400);
  const [x, y] = await handle('rotate');
  await drag([x, y], [x + 38, y + 14], 900);

  await click(fill(page).getByText('Gradient', { exact: true }), 700);
  const stop = fill(page).getByRole('slider').last();
  await click(stop, 300);
  await click(fill(page).getByLabel('Stop color', { exact: true }), 200);
  await page.keyboard.press('Control+a');
  for (const part of ['#f2', 'c1', '4e']) {
    await page.keyboard.type(part);
    await shoot(150);
  }
  await page.keyboard.press('Enter');
  await shoot(1300);

  await click(button('Edit'), 700);
  // As a double click and a drag would select it, with the text in sight.
  await page.locator('#code-text').evaluate((field) => {
    const start = field.value.indexOf('SVG STUDIO');
    field.setSelectionRange(start, start + 'SVG STUDIO'.length);
    const lines = field.value.split('\n');
    const column = start - field.value.lastIndexOf('\n', start) - 1;
    field.scrollLeft = (field.scrollWidth * (column - 14)) / Math.max(...lines.map((line) => line.length));
  });
  await goTo(await middleOf(page.locator('#code-text')));
  await shoot(700);
  for (const part of ['HE', 'LL', 'O ', 'WO', 'RL', 'D']) {
    await page.keyboard.type(part);
    await shoot(110);
  }
  await page.locator('.drawing text', { hasText: 'HELLO WORLD' }).waitFor();
  await shoot(1600);

  await click(page.locator('#export'), 900);
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await click(dialog.getByText('2×'), 500);
  await click(dialog.getByRole('button', { name: 'Download .png' }), 100);
  await page.getByText(/^Badge\.png downloaded/).waitFor();
  await shoot(2600);
  await page.context().close();

  const image = gif.encode(frames);
  fs.writeFileSync(path.join(OUTPUT, 'demo.gif'), image);
  console.log(`media/demo.gif: ${frames.length} frames, ${(image.length / 1024 / 1024).toFixed(2)} MB`);
}

async function main() {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const server = createServer();
  const url = await listen(server);
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] });
  try {
    await Promise.all([saveDemo(browser, url), ...savePictures(browser, url)]);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
