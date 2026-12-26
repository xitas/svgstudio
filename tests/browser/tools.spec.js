'use strict';

// What is done in the preview with handles, points, gradients and groups.
const { test, expect, parts, CONTROL } = require('./parts.js');

test('handles resize and turn one or several shapes', async ({ page }) => {
  await page.goto('');
  const { drawing, chip, chips, field, button, at, handle, drag, announced, example } = parts(page);
  const by = ([x, y], dx, dy) => [x + dx, y + dy];

  await test.step('a side, a corner and the center', async () => {
    await button('Add rectangle').click(); // 160 by 100 around 240, 180.
    const rect = drawing('rect');
    await drag(await handle('e'), await at(340, 190));
    await expect(rect).toHaveAttribute('width', '180');
    await expect(rect).toHaveAttribute('height', '100');
    await drag(await handle('e'), await at(330, 180), 'Alt');
    await expect(rect).toHaveAttribute('width', '160');
    await expect(rect).toHaveAttribute('x', '170');
    await drag(await handle('se'), await at(410, 240), 'Shift', 'Control');
    await expect.poll(async () => Number(await rect.getAttribute('width')) / Number(await rect.getAttribute('height'))).toBeCloseTo(1.6, 2);
    await expect.poll(async () => Number(await rect.getAttribute('width'))).toBeCloseTo(240, 0);
    await button('Undo').click();
    await expect(rect).toHaveAttribute('width', '160');
  });

  await test.step('the round handle turns, and Shift goes by 15 degrees', async () => {
    const [x, y] = await handle('rotate');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 5, { steps: 3 });
    await page.keyboard.down('Shift'); // Counts without a move.
    await expect(page.locator('.drag-label')).toHaveText(/^(30|45|60)°$/);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(field('Rotation °')).toHaveValue(/^(30|45|60)$/);
    await field('Rotation °').fill('90');
    const height = Number(await field('Height').inputValue());
    // Its lower side is now on the left.
    const from = await handle('s');
    await drag(from, by(from, -50, 0));
    await expect.poll(async () => Number(await field('Height').inputValue())).toBeGreaterThan(height + 20);
  });

  await test.step('Escape during a drag changes nothing', async () => {
    const height = await field('Height').inputValue();
    await page.mouse.move(...(await handle('nw')));
    await page.mouse.down();
    await page.mouse.move(...(await at(60, 30)), { steps: 3 });
    await expect(field('Height')).not.toHaveValue(height);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(field('Height')).toHaveValue(height);
    await page.mouse.move(...(await handle('nw')));
    await page.mouse.down();
    await page.mouse.move(...(await at(60, 30)), { steps: 3 });
    await page.keyboard.press(`${CONTROL}+z`); // As does undo.
    await page.mouse.up();
    await expect(field('Height')).toHaveValue(height);
    await field('Height').press('Enter');
    await button('Delete').click();
  });

  await test.step('a frame or Shift selects several, which change as one', async () => {
    await example();
    const [ring, star] = [chip('Ring'), chip('Star')];
    await drag(await at(3, 3), await at(420, 230)); // Around the star, not the ring.
    await expect(announced).toHaveText(/^Star selected/);
    await drag(await at(3, 3), await at(470, 350));
    await expect(page.getByRole('heading', { name: '5 shapes' })).toBeVisible();
    await star.click();
    await ring.click({ modifiers: ['Shift'] });
    await expect(ring).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.down('Shift');
    await page.mouse.click(...(await at(90, 238)));
    await page.keyboard.up('Shift');
    await expect(page.getByRole('heading', { name: '3 shapes' })).toBeVisible();
    await expect(chip('Ribbon')).toHaveAttribute('aria-pressed', 'true');
    const before = await drawing('polygon').getAttribute('points');
    const corner = await handle('nw');
    await drag(corner, by(corner, 80, 60));
    await expect(drawing('polygon')).not.toHaveAttribute('points', before);
    await expect.poll(async () => Number(await drawing('rect').getAttribute('width'))).toBeLessThan(330);
    await button('Undo').click();
    await expect(drawing('polygon')).toHaveAttribute('points', before);
    await button('Delete').click();
    await expect(chips).toHaveText(['Badge', 'Title']);
  });
});

test('draws a path and changes its points', async ({ page }) => {
  await page.goto('');
  const { stage, drawing, chips, button, at, handle, drag, choose, announced } = parts(page);
  const click = async (x, y) => page.mouse.click(...(await at(x, y)));
  const path = drawing('path');

  await test.step('clicks make corners, a drag a curve, and the first point closes', async () => {
    await choose(null, 'Path');
    await expect(button('Finish path')).toBeDisabled();
    await click(100, 100);
    await drag(await at(200, 100), await at(240, 100));
    await click(5, 200); // Taken back.
    await page.keyboard.press(`${CONTROL}+z`);
    await click(200, 200);
    await click(100, 100);
    await expect(chips).toHaveText(['Path']);
    await expect(path).toHaveAttribute('d', 'M100 100 C100 100 160 100 200 100 C240 100 200 200 200 200 Z');
    await expect(path).toHaveAttribute('fill', 'none');
  });

  await test.step('Escape cancels a point, Enter finishes an open path', async () => {
    await button('Done').click();
    await drag(await at(300, 50), await at(300, 20));
    await page.mouse.move(...(await at(350, 80)));
    await page.mouse.down();
    await page.mouse.move(...(await at(380, 90)), { steps: 3 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(button('Finish path')).toBeDisabled();
    await click(400, 50);
    await page.keyboard.press('Enter');
    await expect(path.last()).toHaveAttribute('d', 'M300 50 C300 20 400 50 400 50');
    await page.keyboard.press(`${CONTROL}+z`);
    await expect(path).toHaveCount(1);
  });

  await test.step('points and their handles move, and turn smooth', async () => {
    await page.keyboard.press('Escape');
    await expect(button('Add rectangle')).toBeVisible();
    await page.mouse.dblclick(...(await at(150, 150)));
    await expect(button('Edit points')).toHaveAttribute('aria-pressed', 'true');
    await drag(await at(100, 100), await at(80, 120));
    await expect(path).toHaveAttribute('d', 'M80 120 C80 120 160 100 200 100 C240 100 200 200 200 200 Z');
    await expect(announced).toHaveText('Point 1 of 3');
    await click(200, 100);
    await drag(await handle('out'), await at(200, 60)); // The other one stays opposite.
    await expect(path).toHaveAttribute('d', 'M80 120 C80 120 200 140 200 100 C200 60 200 200 200 200 Z');
    await page.mouse.dblclick(...(await at(200, 100)));
    await expect(path).toHaveAttribute('d', 'M80 120 L200 100 L200 200 Z');
    await expect(button('Make smooth')).toBeEnabled();
    await page.mouse.dblclick(...(await at(200, 200)));
    await expect(path).toHaveAttribute('d', /^M80 120 L200 100 C.* Z$/);
    await page.keyboard.press(`${CONTROL}+z`);
  });

  await test.step('Alt adds a point on the outline, Delete and the arrows', async () => {
    await page.keyboard.down('Alt');
    await click(200, 150);
    await page.keyboard.up('Alt');
    await expect(path).toHaveAttribute('d', 'M80 120 L200 100 L200 150 L200 200 Z');
    await stage.press('Shift+ArrowRight');
    await expect(path).toHaveAttribute('d', 'M80 120 L200 100 L210 150 L200 200 Z');
    await page.keyboard.press('Tab');
    await expect(announced).toHaveText('Point 4 of 4');
    await page.keyboard.press('Delete');
    await expect(path).toHaveAttribute('d', 'M80 120 L200 100 L210 150 Z');
    await page.keyboard.press('Escape');
    await expect(button('Edit points')).toHaveAttribute('aria-pressed', 'false');
    await expect(chips).toHaveCount(1);
  });

  await test.step('so does a path from a file, also when it is turned', async () => {
    const text = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><path d="M100 100h100v50h-100z" transform="rotate(90 150 125)"/></svg>';
    await page.locator('#import-file').setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(text) });
    await button('Replace').click();
    await page.mouse.dblclick(...(await at(150, 125)));
    // The first corner is on the upper right now.
    await drag(await at(175, 75), await at(195, 55));
    await expect(path).toHaveAttribute('d', 'M80 80 L200 100 L200 150 L100 150 Z');
  });
});

test('gradients are changed on the bar and on the shape', async ({ page }) => {
  await page.goto('');
  const { drawing, field, button, code, choose, handle, drag, at, chips } = parts(page);
  const fill = page.getByRole('group', { name: 'Fill', exact: true });
  const stops = fill.getByRole('slider');
  await button('Add rectangle').click();
  await choose('Fill', 'Gradient');
  await expect(drawing('rect')).toHaveAttribute('fill', 'url(#g1)');
  await expect(code).toContainText('<linearGradient id="g1"');
  await expect(stops).toHaveCount(2);

  await test.step('stops are added, moved, colored and deleted', async () => {
    const bar = await fill.locator('.gradient-track').boundingBox();
    const on = (share) => [bar.x + share * bar.width, bar.y + bar.height / 2];
    await page.mouse.click(...on(0.5));
    await expect(stops).toHaveCount(3);
    await field('Stop color').fill('#ff0000');
    await field('Stop opacity %').fill('50');
    await drag(on(0.5), on(0.25));
    await expect(field('Position %')).toHaveValue('25');
    await expect(code).toContainText('<stop offset="0.25" stop-color="#f00" stop-opacity="0.5"/>');
    await expect(drawing('stop')).toHaveCount(3);
    await stops.nth(1).press('Shift+ArrowRight');
    await expect(stops.nth(1)).toHaveAttribute('aria-valuenow', '35');
    await stops.nth(1).press('Delete');
    await expect(drawing('stop')).toHaveCount(2);
    await expect(button('Delete stop')).toBeDisabled();
  });

  await test.step('the angle, the center and their handles', async () => {
    await field('Angle °').fill('90');
    await expect(drawing('linearGradient')).toHaveAttribute('y2', '1');
    await drag(await handle('end'), await at(320, 230));
    await expect(field('Angle °')).toHaveValue('63.435');
    await fill.getByRole('radio', { name: 'Radial' }).check({ force: true });
    await expect(code).toContainText('<radialGradient');
    await drag(await handle('center'), await at(200, 180));
    await expect(field('Center X %')).toHaveValue('25');
    await field('Radius %').fill('80');
    await expect(drawing('radialGradient')).toHaveAttribute('r', '0.8');
    await button('Handles').click();
    await expect(page.locator('[data-handle="se"]')).toBeVisible();
  });

  await test.step('the handles that resize come back with a click on the shape or with another field', async () => {
    const [center, corner] = [page.locator('[data-handle="center"]'), page.locator('[data-handle="se"]')];
    const isOnGradient = async () => {
      await expect(center).toBeVisible();
      await expect(corner).toHaveCount(0);
      await expect(button('Handles')).toHaveAttribute('aria-pressed', 'true');
    };
    const isOnShape = async () => {
      await expect(corner).toBeVisible();
      await expect(center).toHaveCount(0);
      await expect(button('Handles')).toHaveAttribute('aria-pressed', 'false');
    };
    await button('Handles').click();
    await field('Radius %').click();
    await isOnGradient();
    await page.mouse.click(...(await at(290, 150)));
    await isOnShape();

    await choose('Fill', 'Color');
    await choose('Fill', 'Gradient');
    await isOnGradient();
    await drag(await handle('center'), await at(210, 180)); // Has the focus in the drawing.
    await button('Fit').click();
    await isOnGradient();
    await field('Center X %').focus();
    await isOnGradient();
    await field('Width').focus();
    await isOnShape();
  });

  await test.step('the same gradient is there once, and an unused one goes', async () => {
    await button('Add another').click();
    await expect(chips).toHaveCount(2);
    await expect(drawing('radialGradient')).toHaveCount(1);
    await field('Radius %').fill('60');
    await expect(drawing('radialGradient')).toHaveCount(2);
    await choose('Fill', 'Color');
    await expect(drawing('radialGradient')).toHaveCount(1);
    await choose('Stroke', 'Gradient');
    await expect(drawing('rect').last()).toHaveAttribute('stroke', /^url\(#g\d+\)$/);
  });
});

test('arranges, groups and works inside a group', async ({ page }) => {
  await page.goto('');
  const { drawing, chips, chip, button, at, drag, field } = parts(page);
  const importing = (body) =>
    page.locator('#import-file').setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360">${body}</svg>`) });
  await importing('<rect x="20" y="20" width="60" height="40"/><circle cx="180" cy="120" r="20"/><rect x="360" y="200" width="80" height="60"/>');
  const [first, last] = [drawing('rect').first(), drawing('rect').last()];
  const circle = drawing('circle');
  const panel = page.locator('#shape-panel');

  await test.step('lines up and distributes', async () => {
    await page.locator('#stage').focus();
    await page.keyboard.press(`${CONTROL}+a`);
    await panel.getByRole('button', { name: 'Align top' }).click();
    await expect(circle).toHaveAttribute('cy', '40');
    await expect(last).toHaveAttribute('y', '20');
    await panel.getByRole('button', { name: 'Distribute horizontally' }).click();
    await expect(circle).toHaveAttribute('cx', '220');
    await chip('Circle').click();
    await button('More actions').click();
    await page.locator('#more-menu').getByRole('button', { name: 'Align middles' }).click();
    await page.keyboard.press('Escape');
    await expect(circle).toHaveAttribute('cy', '180');
  });

  await test.step('groups, and shows the shapes of a group', async () => {
    await chip('Circle').click({ modifiers: ['Shift'] }); // Out, and in again.
    await expect(page.getByRole('heading', { name: 'Add a shape' })).toBeVisible();
    await chip('Circle').click();
    await chips.last().click({ modifiers: ['Shift'] });
    await page.keyboard.press(`${CONTROL}+g`);
    await expect(chips).toHaveText(['Rectangle', 'Group']);
    await expect(drawing('g > circle')).toHaveAttribute('cy', '180');
    await button('Shapes of Group').click();
    await expect(page.getByRole('list', { name: 'Shapes of Group' }).locator('.chip-main')).toHaveText(['Circle', /^Rectangle/]);
    await button('Shapes of Group').click();
    await expect(chips).toHaveCount(2);
  });

  await test.step('a double click goes inside, Escape back out', async () => {
    await page.mouse.dblclick(...(await at(220, 180)));
    await expect(page.getByText('Inside “Group”')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Circle' })).toBeVisible();
    await drag(await at(220, 180), await at(220, 300), 'Control');
    await expect(circle).toHaveAttribute('cy', '300');
    await expect(last).toHaveAttribute('y', '20');
    await page.keyboard.press('Escape');
    await expect(page.getByText('Inside “Group”')).toBeHidden();
    await expect(chip('Group')).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('a turned group comes apart in the same place', async () => {
    await field('Rotation °').fill('90');
    const before = await circle.boundingBox();
    await page.locator('#stage').focus();
    await page.keyboard.press(`${CONTROL}+Shift+g`);
    await expect(drawing('g')).toHaveCount(0);
    await expect(chips).toHaveCount(3);
    const after = await circle.boundingBox();
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
    await chips.first().click();
    await panel.getByText('Arrange').click();
    await panel.getByRole('button', { name: 'Flip horizontally' }).click();
    await expect(first).toHaveAttribute('x', '20');
  });
});

test('snaps to the grid, and texts have lines', async ({ page }) => {
  await page.goto('');
  const { drawing, button, field, at, handle, drag, code, choose } = parts(page);

  await test.step('moves and sizes go to the lines of the grid', async () => {
    await button('Add rectangle').click();
    await button('Grid').click();
    await page.getByRole('button', { name: /^Canvas 480/ }).click();
    await expect(page.getByLabel('Grid size')).toHaveValue('20');
    await page.getByLabel('Grid size').fill('25');
    await expect(page.locator('.grid-lines')).toBeVisible();
    const rect = drawing('rect');
    await drag(await at(240, 180), await at(203, 139));
    await expect(rect).toHaveAttribute('x', '125');
    await expect(rect).toHaveAttribute('y', '100');
    await drag(await handle('se'), await at(337, 209));
    await expect(rect).toHaveAttribute('width', '200');
    await expect(rect).toHaveAttribute('height', '100');
    await drag(await at(200, 150), await at(208, 153), 'Alt');
    await expect(rect).toHaveAttribute('x', '133');
    await expect(rect).toHaveAttribute('y', '103');
    await page.reload();
    await expect(button('Grid')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Grid size')).toHaveValue('25');
    await expect(rect).toHaveAttribute('x', '133');
    await button('Grid').click();
    await expect(page.locator('.grid-lines')).toBeHidden();
  });

  await test.step('a guide shows what a shape lines up with', async () => {
    // Its middle comes near that of the page.
    await page.mouse.move(...(await at(200, 150)));
    await page.mouse.down();
    await page.mouse.move(...(await at(206, 300)), { steps: 4 });
    await expect(page.locator('.guide')).not.toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('.guide')).toHaveCount(0);
    await expect(drawing('rect')).toHaveAttribute('x', '140');
  });

  await test.step('several lines, with their options', async () => {
    await button('Done').click();
    await choose(null, 'Text');
    await field('Text').fill('One');
    await field('Text').press('Enter');
    await field('Text').pressSequentially('Two');
    await button('Add text').click();
    const text = drawing('text');
    await expect(text.locator('tspan')).toHaveText(['One', 'Two']);
    await field('Line height').fill('1.5');
    await field('Letter spacing').fill('2');
    await field('Alignment').selectOption('End');
    await field('Font').selectOption('Georgia');
    await expect(text).toHaveAttribute('text-anchor', 'end');
    await expect(text).toHaveAttribute('letter-spacing', '2');
    await expect(text).toHaveAttribute('font-family', 'Georgia, serif');
    await expect(code).toContainText('dy="1.5em"');
    await field('Font').selectOption('Other…');
    await page.getByLabel('Name of the font').fill('Futura, sans-serif');
    await expect(text).toHaveAttribute('font-family', 'Futura, sans-serif');
  });
});
