'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect, parts, pick, checkSizes, CONTROL } = require('./parts.js');

const SKIPPING = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><script>x</script>
  <rect x="10" y="10" width="50" height="40" fill="teal"/><image href="https://evil.example/a.png" width="9" height="9"/></svg>`;

test('adds every kind of shape, edits it live and undoes it', async ({ page }) => {
  await page.goto('');
  const { drawing, chips, field, button, code, announced } = parts(page);
  const types = [
    // Paths are drawn, in the tests of the tools.
    ['Rectangle', 'rect'], ['Circle', 'circle'], ['Ellipse', 'ellipse'], ['Line', 'line'], ['Polygon', 'polygon'], ['Star', 'polygon'], ['Text', 'text'],
  ];
  for (const [index, [label, tag]] of types.entries()) {
    await pick(page.getByRole('radio', { name: label }));
    await button(`Add ${label.toLowerCase()}`).click();
    await expect(chips).toHaveCount(index + 1);
    await expect(chips.last()).toHaveText(label);
    await expect(drawing('> *').last()).toHaveJSProperty('localName', tag);
    await expect(announced).toHaveText(new RegExp(`^${label} selected, \\d+ by \\d+$`));
    if (label !== 'Text') await button('Done').click();
  }

  await test.step('a field changes the shape while typing, as one step', async () => {
    const text = drawing('text');
    await field('Text').fill('');
    await field('Text').pressSequentially('Hi <b>');
    await expect(text).toHaveText('Hi <b>');
    await expect(code).toContainText('Hi &lt;b&gt;');
    await field('Font size').fill('50');
    await expect(text).toHaveAttribute('font-size', '50');
    await field('Font size').press('Shift+ArrowUp');
    await expect(text).toHaveAttribute('font-size', '60');
    await field('Fill').fill('oops');
    await expect(page.getByText('Use a color such as #3366cc')).toBeVisible();
    await field('Fill').fill('#f00');
    await expect(text).toHaveAttribute('fill', '#f00');
    await button('Undo').click();
    await expect(field('Fill')).toHaveValue('#4a86c5');
    // On the way to six digits, four of them are a color with transparency.
    await field('Fill').fill('');
    await field('Fill').pressSequentially('#ff8800');
    await expect(text).toHaveAttribute('fill', '#f80');
    await expect(field('Fill opacity %')).toHaveValue('100');
    await field('Fill').fill('');
    await field('Fill').pressSequentially('#ff88');
    await field('Fill').press('Enter');
    await expect(field('Fill opacity %')).toHaveValue('53.333');
    await button('Undo').click();
    await expect(field('Fill')).toHaveValue('#4a86c5');
    await button('Undo').click();
    await expect(text).toHaveAttribute('font-size', '48');
    await button('Undo').click();
    await expect(text).toHaveText('Hello');
    await button('Redo').click();
    await expect(field('Text')).toHaveValue('Hi <b>');
  });

  await test.step('another one has the same settings', async () => {
    await button('Add another').press('Enter');
    await expect(button('Add another')).toBeFocused();
    await expect(chips.last()).toHaveText('Text 2');
    await expect(drawing('text')).toHaveText(['Hi <b>', 'Hi <b>']);
    await expect(field('X')).toHaveValue('250');
    await button('Undo').click();
    await expect(drawing('text')).toHaveCount(1);
    await chips.last().click();
  });

  await test.step('a stroke shows its other fields', async () => {
    const stroke = page.getByRole('group', { name: 'Stroke' });
    await expect(field('Stroke width')).toBeHidden();
    await pick(stroke.getByRole('radio', { name: 'Color' }));
    await stroke.getByText('More').click();
    await field('Dashes').fill('6 4');
    await field('Line ends').selectOption('Round');
    await expect(drawing('text')).toHaveAttribute('stroke-dasharray', '6 4');
    await expect(drawing('text')).toHaveAttribute('stroke-linecap', 'round');
  });

  await test.step('the canvas line changes the page', async () => {
    await page.getByRole('button', { name: /^Canvas 480 × 360 · background transparent/ }).click();
    await page.getByLabel('Canvas width').fill('600');
    await pick(page.locator('#canvas-form').getByRole('radio', { name: 'Color' }));
    await page.getByRole('textbox', { name: 'Background', exact: true }).fill('white');
    await expect(page.getByRole('button', { name: /^Canvas 600 × 360 · background #ffffff/ })).toBeVisible();
    await expect(page.locator('.drawing')).toHaveAttribute('viewBox', '0 0 600 360');
    await expect(drawing('> rect').first()).toHaveAttribute('width', '600');
  });
});

test('selects and moves shapes with the pointer and the keyboard', async ({ page }) => {
  await page.goto('');
  const { stage, drawing, outline, chips, chip, field, at, announced, example } = parts(page);
  await example();
  await expect(chips).toHaveText(['Badge', 'Ring', 'Star', 'Ribbon', 'Title']);
  const ribbon = drawing('rect');
  const press = async (x, y) => page.mouse.click(...(await at(x, y)));

  await test.step('a click selects, and beside the shapes deselects', async () => {
    await press(240, 140);
    await expect(announced).toHaveText('Star selected, 118 by 112');
    await expect(outline).toHaveCount(9);
    await expect(chip('Star')).toHaveAttribute('aria-pressed', 'true');
    await press(5, 5);
    await expect(outline).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Add a shape' })).toBeVisible();
    await chip('Ribbon').click();
    await expect(field('X')).toHaveValue('70');
  });

  await test.step('a drag moves, straight with Shift, and Escape cancels it', async () => {
    const drag = async (from, to) => {
      await page.mouse.move(...(await at(...from)));
      await page.mouse.down();
      await page.mouse.move(...(await at(...to)), { steps: 4 });
    };
    await drag([90, 230], [110, 200]);
    await page.mouse.up();
    await expect(ribbon).toHaveAttribute('x', '90');
    await expect(ribbon).toHaveAttribute('y', '180');
    await page.keyboard.down('Shift');
    await drag([110, 200], [140, 210]);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(ribbon).toHaveAttribute('x', '120');
    await expect(ribbon).toHaveAttribute('y', '180');
    await page.keyboard.down('Control'); // Without snapping.
    await drag([140, 200], [100, 100]);
    await expect(ribbon).toHaveAttribute('y', '80');
    await page.keyboard.up('Control');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(ribbon).toHaveAttribute('x', '120');
    await page.keyboard.press(`${CONTROL}+z`);
    await page.keyboard.press(`${CONTROL}+z`);
    await expect(ribbon).toHaveAttribute('x', '70');
  });

  await test.step('Tab goes through the shapes and on, arrow keys move', async () => {
    await stage.focus();
    await page.keyboard.press('Escape');
    for (const name of ['Badge', 'Ring', 'Star', 'Ribbon']) {
      await stage.evaluate((node) => node === document.activeElement || node.focus());
      if (name === 'Badge') {
        // Escape lets Tab leave, so come back.
        await page.keyboard.press('Tab');
        await expect(stage).not.toBeFocused();
        await stage.focus();
      }
      await page.keyboard.press('Tab');
      await expect(announced).toHaveText(new RegExp(`^${name} selected`));
    }
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(ribbon).toHaveAttribute('x', '69');
    await expect(field('Y')).toHaveValue('220');
    await page.keyboard.press('Tab');
    await expect(chip('Title')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(stage).not.toBeFocused();
  });

  await test.step('zooms by the buttons and the wheel', async () => {
    const sheet = page.locator('.sheet');
    await page.getByRole('button', { name: '200%' }).click();
    await expect(sheet).toHaveCSS('width', '960px');
    await stage.hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await sheet.boundingBox()).width).toBeGreaterThan(1000);
    await page.getByRole('button', { name: 'Fit' }).click();
    await expect.poll(async () => (await sheet.boundingBox()).width).toBeLessThan((await stage.boundingBox()).width);
  });
});

test('the chips reorder, hide, lock, rename and delete', async ({ page }) => {
  await page.goto('');
  const { chips, chip, drawing, button, example } = parts(page);
  await example();
  const choose = async (shape, action) => {
    await button(`Actions for ${shape}`).click();
    await page.getByRole('menuitem', { name: new RegExp(`^${action}`) }).click();
  };
  const expectOrder = (...names) => expect(chips).toHaveText(names);

  await choose('Badge', 'Bring forward');
  await expectOrder('Ring', 'Badge', 'Star', 'Ribbon', 'Title');
  await choose('Badge', 'To front');
  await expectOrder('Ring', 'Star', 'Ribbon', 'Title', 'Badge');
  await expect(drawing('> *').last()).toHaveAttribute('r', '150');
  await chip('Badge').press('Enter');
  await page.keyboard.press(`${CONTROL}+Shift+BracketLeft`);
  await expectOrder('Badge', 'Ring', 'Star', 'Ribbon', 'Title');
  await expect(chip('Badge')).toBeFocused();
  await page.keyboard.press(`${CONTROL}+d`);
  await expectOrder('Badge', 'Badge 2', 'Ring', 'Star', 'Ribbon', 'Title');
  await page.keyboard.press(`${CONTROL}+z`);

  await choose('Star', 'Hide');
  await expect(drawing('polygon')).toHaveCount(0);
  await expect(chip('Star (hidden)')).toBeVisible();
  await choose('Star', 'Show');
  await expect(drawing('polygon')).toHaveCount(1);

  await chip('Star').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Lock' }).press('Enter');
  await chip('Star (locked)').click();
  await expect(page.getByText('This shape is locked.')).toBeVisible();
  await expect(page.locator('#shape-panel').getByLabel('Points')).toBeDisabled();
  await button('Unlock').click();

  // The menu by keyboard, up to the last item but one.
  await button('Actions for Star').press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.getByLabel('New name of Star').fill('Sun');
  await page.keyboard.press('Enter');
  await expectOrder('Badge', 'Ring', 'Sun', 'Ribbon', 'Title');

  const [from, to] = [await chip('Sun').boundingBox(), await chip('Badge').boundingBox()];
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 2, to.y + 10, { steps: 4 });
  await page.mouse.up();
  await expectOrder('Sun', 'Badge', 'Ring', 'Ribbon', 'Title');
  await chip('Ring').press('Delete');
  await expectOrder('Sun', 'Badge', 'Ribbon', 'Title');
});

test('the code follows the drawing, and is copied and downloaded', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto('');
  const { code, chip, button, example } = parts(page);
  await example();
  const lit = page.locator('.code-selected');
  const inView = async () => {
    const [line, view] = [await lit.boundingBox(), await code.boundingBox()];
    return line.y >= view.y && line.y < view.y + view.height;
  };

  await chip('Title').click();
  await expect(lit).toContainText('SVG STUDIO');
  await expect.poll(inView).toBe(true);
  await page.locator('.code-line', { hasText: '<rect' }).click();
  await expect(chip('Ribbon')).toHaveAttribute('aria-pressed', 'true');
  await expect(lit).toContainText('<rect');

  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#code-panel').getByRole('button', { name }).click()]);
    return [file.suggestedFilename(), await fs.readFile(await file.path())];
  };
  const [name, bytes] = await download('Download .svg');
  expect(name).toBe('Badge.svg');
  expect(String(bytes)).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="480" height="360" viewBox="0 0 480 360">\n {2}<circle [^]*<\/svg>\n$/);
  await expect(page.locator('#code-size')).toHaveText(`${bytes.length} bytes`);

  await page.locator('#code-panel').getByLabel('Decimals').selectOption('0');
  await page.locator('#code-panel').getByLabel('Format').selectOption('Minified');
  await expect(lit).toContainText('<rect');
  await page.getByRole('textbox', { name: 'Name of the drawing' }).fill('My: badge');
  const [renamed, small] = await download('Download .svg');
  expect(renamed).toBe('My badge.svg');
  expect(String(small)).not.toMatch(/\n|\.\d/);
  await button('Copy code').click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(String(small));

  await test.step('it folds, and remembers that', async () => {
    await button('Hide the code').click();
    await expect(code).toBeHidden();
    await page.reload();
    await expect(chip('Title')).toBeVisible();
    await expect(code).toBeHidden();
    await button('Show the code').click();
    await expect(code).toContainText('<svg');
    await page.setViewportSize({ width: 1100, height: 700 });
    await expect(code).toBeHidden();
  });
});

test('imports, saves on the device and starts anew', async ({ page }) => {
  await page.goto('');
  const { chips, drawing, button, ready, example, chip, field } = parts(page);
  const importFile = (name, text) => page.locator('#import-file').setInputFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(text) });
  const notice = page.getByRole('alert');

  await ready();
  await importFile('teal.svg', SKIPPING);
  await expect(notice).toContainText('Skipped: 1 image, 1 script');
  await expect(chips).toHaveText(['Rectangle']);
  await expect(page.getByRole('textbox', { name: 'Name of the drawing' })).toHaveValue('teal');
  await importFile('broken.svg', '<svg');
  await expect(notice).toContainText('“broken.svg” wasn’t imported.');
  await expect(chips).toHaveCount(1);

  // Dropped on the preview, which asks before it replaces the drawing.
  await page.evaluate((text) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], 'dropped.svg', { type: 'image/svg+xml' }));
    const stage = document.getElementById('stage');
    for (const type of ['dragover', 'drop']) stage.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
  }, SKIPPING.replace(/<rect/, '<circle r="9"/><rect'));
  await expect(page.getByRole('alertdialog')).toContainText('Replace this drawing with “dropped”?');
  await button('Keep').click();
  await expect(chips).toHaveCount(1);
  await importFile('two.svg', SKIPPING.replace(/<rect/, '<circle r="9"/><rect'));
  await button('Replace').click();
  await expect(chips).toHaveCount(2);

  await test.step('takes files of the app, also older ones, from the button and dropped', async () => {
    const project = await page.evaluate(() => JSON.parse(SvgWrite.toProject(Example.create())));
    const { type, ...older } = project;
    expect(type).toBe('project');
    for (const [name, content] of [['new.svgstudio', project], ['old.json', older]]) {
      await importFile(name, JSON.stringify(content));
      await expect(page.getByRole('alertdialog')).toContainText(/Replace this drawing with “(new|old)”\?/);
      await button('Replace').click();
      await expect(chips).toHaveCount(5);
      await button('Undo').click();
      await expect(chips).toHaveCount(2);
    }
    await importFile('bad.svgstudio', JSON.stringify({ ...project, version: 99 }));
    await expect(notice).toContainText('“bad.svgstudio” wasn’t imported. This project was made with a newer version');
    // One from before with several drawings, dropped on the preview.
    const date = '2026-01-02T03:04:05.678Z';
    await page.evaluate((text) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([text], 'all.json'));
      document.getElementById('stage').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, JSON.stringify({ app: 'SVGStudio', version: 1, drawings: [{ name: 'One', project: older, created: date, updated: date }] }));
    await expect(page.locator('#library-status')).toHaveText('Imported 1 drawing.');
    await page.keyboard.press('Escape');
    await expect(chips).toHaveCount(2);
  });

  await test.step('a reload brings the drawing back, also right after a change', async () => {
    await chip('Rectangle').click();
    await field('Width').fill('33');
    await page.reload();
    await expect(chips).toHaveCount(2);
    await expect(drawing('rect')).toHaveAttribute('width', '33');
  });

  await test.step('a new drawing asks first, and can be undone', async () => {
    await button('More actions').click();
    await button('New drawing').click();
    await button('Start new').click();
    await expect(chips).toHaveCount(0);
    await example();
    await expect(chips).toHaveCount(5);
    await button('Undo').click();
    await button('Undo').click();
    await expect(chips).toHaveCount(2);
    await expect(page.getByRole('textbox', { name: 'Name of the drawing' })).toHaveValue('two');
  });

  await test.step('says when a drawing is too big to save', async () => {
    // No room in the database, and the rest of localStorage taken by something else.
    await page.evaluate(() => {
      window.realPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('Full', 'QuotaExceededError');
      };
      let filler = '';
      for (let size = 2 ** 23; size >= 1; size /= 2) {
        try {
          localStorage.setItem('other', filler + 'x'.repeat(size));
          filler += 'x'.repeat(size);
        } catch {
          // Too much; a smaller piece may fit.
        }
      }
    });
    await button('Add rectangle').click();
    await expect(notice).toContainText('can’t be saved on this device');
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = window.realPut;
    });
    await button('Undo').click();
    await expect(notice).toBeHidden();
  });
});

test('nothing in the header or above the preview overlaps', async ({ page }) => {
  await page.goto('');
  await parts(page).example();
  await page.getByRole('textbox', { name: 'Name of the drawing' }).fill('A badge with quite a long name for its size');
  // With the offer to install, and the dot of unsaved changes.
  await page.evaluate(() => (document.getElementById('install-offer').hidden = false));
  for (const width of [360, 641, 700, 768, 896, 1000, 1024, 1152, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    const overlaps = await page.evaluate(() => {
      const found = [];
      for (const head of ['.site-header', '.canvas-head']) {
        const shown = [...document.querySelector(head).querySelectorAll('.logo, .site-title, .pill, input, #document-size, .zoom-value, button')].filter((node) => node.checkVisibility() && node.getBoundingClientRect().width > 1);
        const boxes = shown.map((node) => [node.id || node.textContent, node.getBoundingClientRect()]);
        for (const [i, [name, box]] of boxes.entries()) {
          if (box.right > innerWidth) found.push(name);
          for (const [other, { left, right }] of boxes.slice(i + 1)) if (box.right > left + 0.5 && right > box.left + 0.5) found.push(`${name} and ${other}`);
        }
      }
      return found;
    });
    expect(overlaps, `at ${width} pixels`).toEqual([]);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  for (const width of [360, 320]) test(`has tabs, large targets and no sideways scrolling at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('');
    const { chips, stage, outline, field, button, code, at, drawing, example, choose } = parts(page);
    const tab = (name) => page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name }).tap();
    await checkSizes(page);
    const { height } = await stage.boundingBox();
    expect(height).toBeGreaterThan(740 * 0.3);
    await example();
    await expect(code).toBeHidden();

    await page.touchscreen.tap(...(await at(240, 140)));
    await expect(outline).toHaveCount(9);
    await field('Points').fill('6');
    await expect(drawing('polygon')).toHaveAttribute('points', /^(\S+ ){11}\S+$/);
    await choose('Fill', 'Gradient');
    await choose('Stroke', 'Gradient');
    for (const name of ['More', 'Arrange']) await page.locator('#shape-panel summary', { hasText: name }).tap();
    await page.getByRole('button', { name: /^Canvas 480/ }).tap();
    await checkSizes(page);
    await page.getByRole('button', { name: /^Canvas 480/ }).tap();
    await button('Done').tap();
    await expect(button('Add rectangle')).toBeInViewport();

    await tab('Shapes');
    await expect(chips).toHaveCount(5);
    await expect(field('Width')).toBeHidden();
    await checkSizes(page);
    await button('Actions for Title').tap();
    await checkSizes(page);
    await page.getByRole('menuitem', { name: /^Delete/ }).tap();
    await expect(chips).toHaveCount(4);

    await tab('Code');
    await expect(code).toContainText('<polygon');
    await expect(button('Copy code')).toBeInViewport();
    await checkSizes(page);
    await button('More actions').tap();
    await checkSizes(page);
    await expect(page.getByText('Your drawings stay on this device.')).toBeVisible();
    await expect(page.getByText('Stays on this device', { exact: true })).toBeHidden();
    await expect(button('Redo')).toBeDisabled();
  });

  test('fingers select, drag, open menus and zoom', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can be sent touches of several fingers.');
    await page.goto('');
    const { chips, stage, outline, button, at, drawing, example, handle } = parts(page);
    await example();
    const ribbon = drawing('rect');
    const place = async () => Number(await ribbon.getAttribute('x'));
    const width = async () => (await page.locator('.sheet').boundingBox()).width;
    const devtools = await context.newCDPSession(page);
    const touch = (type, ...points) =>
      devtools.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const [x, y] = await at(100, 238);
    const scale = (await width()) / 480;
    const drag = async () => {
      await touch('touchStart', [x, y]);
      for (const by of [10, 20, 30]) await touch('touchMove', [x + by * scale, y]);
      await touch('touchEnd');
    };

    await test.step('a drag moves a shape only after a tap on it', async () => {
      await drag();
      await expect(outline).toHaveCount(0);
      await page.touchscreen.tap(x, y);
      await expect(outline).toHaveCount(9);
      await expect(ribbon).toHaveAttribute('x', '70');
      await drag();
      await expect.poll(place).toBeGreaterThan(90);
    });

    await test.step('a finger near a handle resizes', async () => {
      const [fromX, fromY] = await handle('se');
      const before = await place();
      await touch('touchStart', [fromX + 9, fromY + 9]);
      for (const by of [10, 20, 30]) await touch('touchMove', [fromX + 9, fromY + 9 + by * scale]);
      await expect(page.locator('.drag-label')).toHaveText(/^\d+(\.\d+)? × \d+(\.\d+)?$/);
      await touch('touchEnd');
      await expect(page.locator('.drag-label')).toBeHidden();
      await expect.poll(async () => Number(await ribbon.getAttribute('height'))).toBeGreaterThan(76);
      expect(await place()).toBe(before);
      await button('Undo').tap();
      await expect(ribbon).toHaveAttribute('height', '56');
    });

    await test.step('two fingers zoom, and move no shape', async () => {
      const before = await width();
      const wasAt = await place();
      const { x: left, y: top, width: w, height: h } = await stage.boundingBox();
      const [cx, cy] = [left + w / 2, top + h / 2];
      await touch('touchStart', [cx - 40, cy]);
      await touch('touchStart', [cx - 40, cy], [cx + 40, cy]);
      for (const by of [50, 60, 70, 80]) await touch('touchMove', [cx - by, cy], [cx + by, cy]);
      await touch('touchEnd');
      await expect.poll(async () => (await width()) / before).toBeCloseTo(2, 1);
      expect(await place()).toBe(wasAt);
    });

    await test.step('a long press on a chip opens its menu, which stays', async () => {
      await page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name: 'Shapes' }).tap();
      const box = await chips.nth(2).boundingBox();
      await touch('touchStart', [box.x + 30, box.y + 20]);
      const menu = page.getByRole('menu', { name: 'Actions for Star' });
      await expect(menu).toBeVisible();
      await touch('touchEnd');
      await expect(menu).toBeVisible();
      await page.getByRole('menuitem', { name: /^Duplicate/ }).tap();
      await expect(chips).toHaveCount(6);
      await expect(button('Undo')).toBeEnabled();
    });
  });
});
