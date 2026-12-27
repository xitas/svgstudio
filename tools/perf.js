'use strict';

// Measures the size of the first load, the time until the page can be used, and
// dragging in large drawings, in Playwright's Chromium. For the README's table.
// Usage: node tools/perf.js
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const LOADS = 5;
// The "Slow 4G" setting of Chromium's developer tools.
const SLOW_4G = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const SHAPES = [500, 5000];
const MOVES = 60;

const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
const percentile95 = (list) => list.toSorted((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1];

// One visit with nothing cached. "Usable" is when the last drawing was looked for
// and the controls work.
async function load(browser, url, slow) {
  // Without the service worker, which fetches everything again to save it.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  await devtools.send('Network.enable');
  let bytes = 0;
  let requests = 0;
  devtools.on('Network.loadingFinished', ({ encodedDataLength }) => {
    bytes += encodedDataLength;
    requests++;
  });
  if (slow) {
    await devtools.send('Network.emulateNetworkConditions', SLOW_4G);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.goto(url, { waitUntil: 'commit' });
  const usable = await (await page.waitForFunction(() => document.getElementById('canvas-line')?.textContent && performance.now())).jsonValue();
  await page.waitForLoadState('load');
  await context.close();
  return { usable, bytes, requests };
}

// Drags one of many shapes over the others. Times each move of the pointer until
// the page has drawn it.
async function drag(browser, url, count) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.goto(url);
  await page.getByRole('button', { name: 'Add rectangle' }).waitFor();
  const columns = Math.ceil(Math.sqrt(count));
  const shapes = Array.from({ length: count }, (_, i) => {
    const [x, y] = [(i % columns) * 10, Math.floor(i / columns) * 10];
    return i % 2 ? `<circle cx="${x + 5}" cy="${y + 5}" r="4" fill="#4a86c5"/>` : `<rect x="${x + 1}" y="${y + 1}" width="8" height="8" rx="2" fill="#e2a03f"/>`;
  });
  const size = columns * 10;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${shapes.join('')}</svg>`;
  await page.locator('#import-file').setInputFiles({ name: 'many.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.waitForFunction((shown) => document.querySelectorAll('.drawing > *').length === shown, count);
  const box = await page.locator('.sheet').boundingBox();
  await page.evaluate(() => {
    window.times = [];
    document.getElementById('stage').addEventListener('pointermove', ({ timeStamp }) =>
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => window.times.push(performance.now() - timeStamp);
        port2.postMessage(null);
      }),
    );
  });
  await page.mouse.move(box.x + box.width * (5 / size), box.y + box.height * (5 / size));
  await page.mouse.down();
  for (let i = 1; i <= MOVES; i++) await page.mouse.move(box.x + (box.width * i) / (MOVES + 10), box.y + (box.height * i) / (MOVES + 10));
  await page.mouse.up();
  await page.waitForFunction((moves) => window.times.length > moves, MOVES);
  const times = (await page.evaluate(() => window.times)).slice(2); // The first ones only point.
  await page.close();
  return { move: middle(times), slowest: percentile95(times) };
}

async function main() {
  const server = createServer(undefined, { likePages: true });
  const url = await listen(server);
  const browser = await chromium.launch();
  try {
    for (const slow of [false, true]) {
      const visits = [];
      for (let i = 0; i < LOADS; i++) visits.push(await load(browser, url, slow));
      const { bytes, requests } = visits[0];
      if (!slow) console.log(`First load: ${Math.round(bytes / 1000)} KB compressed, ${requests} files`);
      console.log(`Usable after ${(middle(visits.map(({ usable }) => usable)) / 1000).toFixed(2)} s, ${slow ? 'on Slow 4G with a 4 times slower processor' : 'on this computer'}`);
    }
    for (const count of SHAPES) {
      const { move, slowest } = await drag(browser, url, count);
      console.log(`Dragging among ${count} shapes: ${Math.round(move)} ms per move, 95% under ${Math.round(slowest)} ms`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
