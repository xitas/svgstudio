'use strict';

const { test: base, expect } = require('@playwright/test');

const CONTROL = process.platform === 'darwin' ? 'Meta' : 'Control';

// Clicks the label of a choice, as its radio button itself can't be seen.
async function pick(radio) {
  await radio.locator('xpath=..').click();
  await expect(radio).toBeChecked();
}

// What the tests need of the page, by the names a person sees.
function parts(page) {
  const chips = page.locator('.chip-main');
  return {
    stage: page.getByRole('application', { name: 'Drawing' }),
    drawing: (selector) => page.locator(`.drawing ${selector}`),
    outline: page.locator('.overlay .handle'),
    chips,
    chip: (name) => page.getByRole('list').getByRole('button', { name, exact: true }),
    field: (name) => page.locator('#shape-panel').getByLabel(name, { exact: true }).and(page.locator('input:not([type="radio"]), select, textarea')),
    button: (name) => page.getByRole('button', { name, exact: true }),
    code: page.locator('#code'),
    announced: page.locator('#announce'),
    choose: (group, name) => pick(page.locator('#shape-panel').getByRole(group === null ? 'radiogroup' : 'group', { name: group ?? 'Kind of shape' }).getByRole('radio', { name, exact: true })),
    // Once the last drawing was looked for. Before that no button works.
    ready: () => expect(page.getByRole('button', { name: 'Add rectangle' })).toBeVisible(),
    example: () => page.getByRole('button', { name: 'Try an example' }).click(),
    // Where a point of a drawing in full size is on the screen.
    async at(x, y) {
      const box = await page.locator('.sheet').boundingBox();
      const width = await page.evaluate(() => Number(document.querySelector('.drawing').getAttribute('viewBox').split(' ')[2]));
      return [box.x + (x * box.width) / width, box.y + (y * box.width) / width];
    },
    // Where the middle of a handle is on the screen.
    async handle(name) {
      const { x, y, width, height } = await page.locator(`.overlay [data-handle="${name}"]`).boundingBox();
      return [x + width / 2, y + height / 2];
    },
    // Drags between points of the screen, with keys that are held after the press.
    async drag([fromX, fromY], [toX, toY], ...keys) {
      await page.mouse.move(fromX, fromY);
      await page.mouse.down();
      for (const key of keys) await page.keyboard.down(key);
      await page.mouse.move(toX, toY, { steps: 4 });
      await page.mouse.up();
      for (const key of keys) await page.keyboard.up(key);
    },
  };
}

// Every control that can be seen has room for a finger, and nothing is wider than
// the screen. Also with letters that take hardly any room, as a control must not
// owe its size to a wide font.
async function checkSizes(page) {
  const found = await page.evaluate(() => {
    const small = [];
    const narrow = new CSSStyleSheet();
    narrow.replaceSync('* { letter-spacing: -0.45em !important; }');
    for (const sheets of [[], [narrow]]) {
      document.adoptedStyleSheets = sheets;
      for (const node of document.querySelectorAll('button, select, summary, textarea, input:not([type="file"], [type="radio"], [type="checkbox"]), .segmented span, .check')) {
        if (!node.checkVisibility()) continue;
        const { width, height } = node.getBoundingClientRect();
        const isField = node.matches('input, select, textarea');
        if (width < 43.99 || height < 43.99 || (isField && parseFloat(getComputedStyle(node).fontSize) < 16 && node.getAttribute('type') !== 'color')) small.push(`${node.outerHTML.slice(0, 90)} ${width}x${height}`);
      }
    }
    document.adoptedStyleSheets = [];
    const { scrollWidth, clientWidth } = document.documentElement;
    return { small, sideways: scrollWidth > clientWidth };
  });
  expect(found).toEqual({ small: [], sideways: false });
}

// Arial and Liberation Sans, which the CI has, have letters of the same widths,
// as do the other two. So the page has the same layout on every system.
const FONTS = { text: 'Arial, "Liberation Sans", sans-serif', mono: '"Courier New", "Liberation Mono", monospace' };

// Collects what goes wrong or leaves the device in any page of a context.
function watch(context, baseURL, problems) {
  context.on('weberror', (error) => problems.push(error.error().message));
  context.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  context.on('request', (request) => {
    if (!request.url().startsWith(baseURL) && !request.url().startsWith('blob:')) problems.push(request.url());
  });
}

// Every test also checks that nothing goes wrong and nothing is requested.
const test = base.extend({
  // Without service workers, which would answer instead of the route below. They
  // have their own tests, in offline.spec.js.
  context: async ({ context }, use) => {
    await context.addInitScript(() => delete Navigator.prototype.serviceWorker);
    await use(context);
  },
  page: async ({ page }, use) => {
    await page.route('**/assets/css/tokens.css', async (route) => {
      const response = await route.fetch();
      const css = await response.text();
      await route.fulfill({ response, body: css.replace(/(--font-(text|mono):)[^;]*/g, (_, name, kind) => `${name} ${FONTS[kind]}`) });
    });
    await use(page);
  },
  problems: [
    async ({ context, baseURL }, use) => {
      const problems = [];
      watch(context, baseURL, problems);
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

module.exports = { test, expect, parts, pick, checkSizes, watch, CONTROL };
