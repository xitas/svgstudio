'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { loadDrawing } = require('../unit/helpers.js');
const { SEED, drawings } = require('../random-drawings.js');

const modules = loadDrawing();
const { SvgDoc, SvgGeom } = modules;
const HOSTILE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'hostile.svg'), 'utf8');

// How far a box may be from the browser's. Browsers draw arcs as curves that are
// a little beside them, by up to 0.05% of the radius, and measure paths in
// 32-bit numbers. The radii are as written, since getBBox() comes before the
// transform of the element.
const LIMIT = 0.01;
const ARC_ERROR = 0.0005;
const FLOAT_ERROR = 4 * 2 ** -23; // A few roundings, as a share of the coordinate.
function limitFor({ type, d }, box) {
  const arcs = type === 'path' ? d.filter(([letter]) => letter === 'A') : [];
  if (!arcs.length) return LIMIT;
  const radius = Math.max(...arcs.flatMap(([, rx, ry]) => [rx, ry]));
  const coordinate = Math.max(...[box.x, box.y, box.x + box.width, box.y + box.height].map(Math.abs));
  return LIMIT + ARC_ERROR * radius + FLOAT_ERROR * coordinate;
}

const farthest = (a, b) => Math.max(...['x', 'y', 'width', 'height'].map((key) => Math.abs(a[key] - b[key])));

test('bounding boxes are those of the browser', async ({ page }) => {
  const make = drawings(modules, SEED);
  const cases = [];
  for (const type of ['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path']) {
    for (let i = 0; i < 150; i++) {
      const element = { ...make.shape([], type), visible: true };
      // Chromium is less exact when it has to enlarge the radius of an arc. The
      // unit tests check that, and large arcs.
      if (type === 'path') element.d = make.pathData({ smallArcs: true });
      cases.push({ element });
    }
  }
  // Through a transform, browsers may take the box of a box. So the points of a
  // path are transformed instead, which bends its curves just the same.
  for (let i = 0; i < 150; i++) {
    const element = SvgDoc.createElement('path', { d: make.pathData({ onlyPoints: true }), transform: make.transform() });
    cases.push({ element, matrix: SvgGeom.matrixOf(element) });
  }
  await page.goto('');
  const boxes = await page.evaluate((all) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.body.appendChild(document.createElementNS(NS, 'svg'));
    return all.map(({ element, matrix }) => {
      const node = svg.appendChild(document.createElementNS(NS, element.type));
      const { d, points, ...numbers } = element;
      const m = new DOMMatrix(matrix ?? [1, 0, 0, 1, 0, 0]);
      if (d) {
        const place = (numbersOf) => {
          const placed = [];
          for (let i = 0; i < numbersOf.length; i += 2) {
            const { x, y } = m.transformPoint({ x: numbersOf[i], y: numbersOf[i + 1] });
            placed.push(x, y);
          }
          return placed;
        };
        node.setAttribute('d', d.map(([letter, ...n]) => letter + (matrix ? place(n) : n).join(' ')).join(''));
      }
      if (points) node.setAttribute('points', points.join(' '));
      for (const name of ['x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2']) {
        if (name in numbers) node.setAttribute(name, numbers[name]);
      }
      const { x, y, width, height } = node.getBBox();
      return { x, y, width, height };
    });
  }, cases);
  cases.forEach(({ element, matrix }, index) => {
    const own = matrix ? SvgGeom.bounds(element) : SvgGeom.localBounds(element);
    expect(farthest(own, boxes[index]), `seed ${SEED}\n${JSON.stringify(element)}\n${JSON.stringify([own, boxes[index]])}`).toBeLessThan(limitFor(element, own));
  });
});

test('an imported hostile file runs no script', async ({ browser, baseURL }) => {
  // Without the page's policy, so that only the import itself protects.
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();
  const requests = [];
  await page.goto(baseURL);
  await context.route(/evil\.example/, (route) => route.abort());
  page.on('request', (request) => requests.push(request.url()));

  // Puts markup on the page, pokes everything in it and waits for its images.
  const show = (markup) =>
    page.evaluate(async (html) => {
      const box = document.body.appendChild(document.createElement('div'));
      box.innerHTML = html;
      for (const node of box.querySelectorAll('*')) node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const image = new Image();
      image.src = 'data:image/png;base64,broken'; // Fails after the images above.
      await new Promise((resolve) => image.addEventListener('error', resolve));
      box.remove();
      return window.hacked;
    }, markup);

  const written = await page.evaluate((text) => {
    const { doc } = SvgRead.read(text);
    return SvgWrite.toSvg(doc);
  }, HOSTILE);
  expect(written).toContain('<rect');
  expect(await show(written)).toBeUndefined();
  expect(requests.filter((url) => !url.startsWith('data:'))).toEqual([]);
  // The same check does find the scripts of the file itself.
  expect(await show(HOSTILE)).toBeDefined();
  await context.close();
});

test('does not run inside another page', async ({ page, baseURL }) => {
  await page.setContent(`<!DOCTYPE html><iframe src="${baseURL}#x" width="800" height="400" title="Embedded"></iframe>`);
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('SVGStudio can’t run inside another page.')).toBeVisible();
  const link = frame.getByRole('link', { name: 'Open SVGStudio in its own tab' });
  await expect(link).toHaveAttribute('href', baseURL);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');
  await expect(frame.getByRole('button')).toHaveCount(0);
});
