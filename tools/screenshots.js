'use strict';

// Saves the page in both themes at desktop and phone size to screenshots/: empty,
// with the example, where a shape is selected, with the points of a path, a
// gradient and a group, with each dialog, the code being edited, the offer to install
// and a new version. Also the icon in several sizes.
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'screenshots');
const SIZES = {
  desktop: { viewport: { width: 1280, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function main() {
  const server = createServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch();
    await Promise.all(
      Object.entries(SIZES).map(async ([size, options]) => {
        const page = await browser.newPage(options);
        await page.goto(url);
        const more = page.getByRole('button', { name: 'More actions' });
        const save = async (state, isMenuOpen = false) => {
          for (const name of ['Light', 'Dark']) {
            await more.click();
            await page.getByRole('button', { name: `${name} theme` }).click();
            if (!isMenuOpen) await more.click();
            // The menu took the focus, which hides them.
            if (state === '-gradient') await page.getByRole('button', { name: 'Handles', exact: true }).click();
            const file = path.join(OUTPUT, `${size}${state}-${name.toLowerCase()}.png`);
            await page.screenshot({ path: file, animations: 'disabled' });
            console.log(file);
            if (isMenuOpen) await more.click();
          }
        };
        await save('-empty');
        await page.getByRole('button', { name: 'Try an example' }).click();
        const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true }).click();
        if (size === 'phone') await tab('Shapes');
        await page.getByRole('button', { name: 'Star', exact: true }).click();
        if (size === 'desktop') {
          await page.locator('.code-selected').waitFor();
          await save('');
          await save('-menu', true);
        } else {
          await save('-shapes');
          await tab('Code');
          await page.locator('.code-selected').waitFor();
          await save('-code');
          await tab('Shape');
          await save('');
        }

        const isPhone = size === 'phone';
        const choose = async (...names) => {
          if (isPhone) await tab('Shapes');
          for (const [i, name] of names.entries()) await page.getByRole('button', { name, exact: true }).click(i ? { modifiers: ['Shift'] } : {});
          if (isPhone) await tab('Shape');
        };
        const at = async (x, y) => {
          const box = await page.locator('.sheet').boundingBox();
          return [box.x + (x * box.width) / 480, box.y + (y * box.width) / 480];
        };
        await choose('Badge');
        const fill = page.getByRole('group', { name: 'Fill', exact: true });
        await fill.getByText('Gradient', { exact: true }).click();
        await fill.getByText('Radial').click();
        await fill.locator('.gradient-bar').click();
        await fill.locator('.gradient').scrollIntoViewIfNeeded();
        await save('-gradient');

        await page.getByRole('button', { name: 'Done' }).click();
        await page.locator('.shape-types').getByText('Path').click();
        for (const [x, y, toX, toY] of [[60, 60, 110, 20], [200, 70, 240, 130], [130, 150, 90, 160]]) {
          await page.mouse.move(...(await at(x, y)));
          await page.mouse.down();
          await page.mouse.move(...(await at(toX, toY)), { steps: 3 });
          await page.mouse.up();
        }
        await page.mouse.click(...(await at(60, 60)));
        await page.getByRole('button', { name: 'Edit points' }).click();
        await page.mouse.click(...(await at(200, 70)));
        await save('-path');

        await choose('Star', 'Ring');
        await page.locator('.arrange:visible').getByRole('button', { name: 'Group', exact: true }).click();
        if (isPhone) await tab('Shapes');
        await page.getByRole('button', { name: 'Shapes of Group' }).click();
        await page.getByRole('button', { name: 'Star', exact: true }).click();
        await save('-group');

        // The theme can't be switched behind a dialog, so each is opened twice.
        const saveDialog = async (name, open) => {
          for (const theme of ['Light', 'Dark']) {
            await more.click();
            await page.getByRole('button', { name: `${theme} theme` }).click();
            await more.click();
            await open();
            const file = path.join(OUTPUT, `${size}-${name}-${theme.toLowerCase()}.png`);
            await page.screenshot({ path: file, animations: 'disabled' });
            console.log(file);
            await page.keyboard.press('Escape');
          }
        };
        const fromMenu = (id) => async () => {
          await more.click();
          await page.locator(id).click();
        };
        const openDrawings = isPhone ? fromMenu('#menu-drawings') : () => page.locator('#drawings').click();
        await openDrawings();
        for (const name of ['Badge', 'Badge at night', 'Badge, small']) {
          await page.getByRole('button', { name: 'Save as…' }).click();
          await page.getByLabel('Name', { exact: true }).fill(name);
          await page.keyboard.press('Enter');
        }
        await page.keyboard.press('Escape');
        await saveDialog('export', () => page.getByRole('button', { name: 'Export', exact: true }).click());
        await saveDialog('drawings', async () => {
          await openDrawings();
          await page.waitForFunction(() => [...document.querySelectorAll('.library-picture')].slice(0, 2).every((image) => image.naturalWidth));
        });
        await saveDialog('share', fromMenu('#menu-share'));
        await saveDialog('shortcuts', fromMenu('#menu-shortcuts'));
        await saveDialog('menu-share', () => more.click());
        const switchNote = async () => {
          await more.click();
          await page.getByLabel('Privacy note before sharing').click();
          await more.click();
        };
        await switchNote();
        await saveDialog('share-copied', fromMenu('#menu-share'));
        await switchNote();
        if (isPhone) await tab('Code');
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
        const text = page.locator('#code-text');
        await text.fill((await text.inputValue()).replace('<rect', '<rect x'));
        await page.getByRole('button', { name: 'Apply' }).click();
        await page.locator('#code-status.is-wrong').waitFor();
        await save('-code-edit');
        await page.getByRole('button', { name: 'Edit', exact: true }).click();
        // Only a browser can offer these, so they are shown here by hand.
        await page.evaluate(() => {
          for (const id of ['install-offer', 'menu-install', 'update-bar']) document.getElementById(id).hidden = false;
        });
        await page.locator('#toast').waitFor({ state: 'hidden' });
        await save('-install-update');
        if (isPhone) await save('-install-menu', true);
        await page.close();
      }),
    );
    const icons = await browser.newPage({ viewport: { width: 860, height: 560 } });
    await icons.goto(url);
    await icons.evaluate((sizes) => {
      const show = ([file, size]) => Dom.make('img', { src: `assets/icons/${file}`, width: size, height: size, alt: '' });
      document.body.replaceChildren(...sizes.map(show));
      // Between dark and light, as either could be behind an icon.
      Object.assign(document.body.style, { display: 'flex', gap: '24px', alignItems: 'end', padding: '24px', background: '#808080' });
    }, [['favicon.svg', 16], ['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-512.png', 512]]);
    await icons.screenshot({ path: path.join(OUTPUT, 'icons.png') });
    console.log(path.join(OUTPUT, 'icons.png'));
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
