'use strict';

const { test: base, expect } = require('@playwright/test');

const CONTROL = process.platform === 'darwin' ? 'Meta' : 'Control';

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
    choose: (group, name) => page.locator('#shape-panel').getByRole(group === null ? 'radiogroup' : 'group', { name: group ?? 'Kind of shape' }).getByRole('radio', { name, exact: true }).check({ force: true }),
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

// Every test also checks that nothing goes wrong and nothing is requested.
const test = base.extend({
  problems: [
    async ({ page, baseURL }, use) => {
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('request', (request) => {
        if (!request.url().startsWith(baseURL) && !request.url().startsWith('blob:')) problems.push(request.url());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

module.exports = { test, expect, parts, CONTROL };
