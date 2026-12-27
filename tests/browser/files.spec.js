'use strict';

const fs = require('node:fs/promises');
const { test, expect, parts, pick, checkSizes, watch, CONTROL } = require('./parts.js');

const nameOf = (page) => page.getByRole('textbox', { name: 'Name of the drawing' });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const importSvg = (page, name, text) => page.locator('#import-file').setInputFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(text) });

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: await fs.readFile(await file.path()) };
}

// Keeps what the page copies in window.copied, as the clipboard belongs to the
// whole computer and other tests use it at the same time.
const catchCopies = (context) =>
  context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => void (window.copied = text) } });
  });
const copied = (page) => page.evaluate(() => window.copied);

// The open drawing as a new tab would find it: its name, how many shapes it has,
// and which saved version it comes from.
const stored = (page) =>
  page.evaluate(async () => {
    const inDatabase = await Store.create(() => indexedDB).read(['work'], (tx) => tx.get('work', 'drawing'));
    const all = [localStorage.getItem('svgstudio.drawing'), inDatabase ?? null].map(JSON.parse).filter(Boolean);
    const [work = null] = all.sort((one, other) => other.time - one.time);
    return work && { name: work.name, shapes: work.project.document.children.length, rev: work.origin?.rev ?? null };
  });

// Saves the drawing under its name, with the keyboard.
async function saveNew(page) {
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toContainText('Saved');
}

test('exports SVG and PNG files, and copies them', async ({ page, context }) => {
  await catchCopies(context);
  await page.goto('');
  await parts(page).ready();
  await importSvg(page, 'My: flag.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="50" height="50" fill="#ff0000"/><circle cx="75" cy="25" r="10.123" fill="#0000ff"/></svg>');
  const { button, chips } = parts(page);
  await expect(chips).toHaveCount(2);
  await page.getByRole('button', { name: /^Canvas/ }).click();
  await pick(page.locator('#canvas-form').getByRole('radio', { name: 'Color' }));
  await page.getByRole('textbox', { name: 'Background', exact: true }).fill('#00ff00');
  await button('Actions for Circle').click();
  await page.getByRole('menuitem', { name: /^Hide/ }).click();
  await button('Export').click();
  const box = dialog(page, 'Export');
  const [svg, png] = [box.getByRole('region', { name: 'SVG' }), box.getByRole('region', { name: 'PNG' })];

  await test.step('SVG', async () => {
    const first = await download(page, svg.getByRole('button', { name: 'Download .svg' }));
    expect(first.name).toBe('My flag.svg');
    expect(String(first.bytes)).toContain('#0f0');
    expect(String(first.bytes)).not.toContain('<circle');
    await expect(page.locator('#svg-size')).toHaveText(`${first.bytes.length} bytes`);

    await svg.getByLabel('Decimals').selectOption('1');
    await svg.getByLabel('Format').selectOption('Minified');
    await svg.getByLabel('Hidden shapes').check();
    await svg.getByLabel('Background').uncheck();
    const { bytes } = await download(page, svg.getByRole('button', { name: 'Download .svg' }));
    expect(String(bytes)).toMatch(/<circle [^>]*r="10\.1"/);
    expect(String(bytes)).not.toMatch(/#0f0|\n./);
    await expect(page.locator('#svg-size')).toHaveText(`${bytes.length} bytes`);
    await svg.getByRole('button', { name: 'Copy SVG code' }).click();
    await expect.poll(() => copied(page)).toBe(String(bytes));
  });

  await test.step('for CSS, which the browser can draw', async () => {
    await svg.getByRole('button', { name: 'Copy for CSS' }).click();
    await expect.poll(() => copied(page)).toMatch(/^url\("data:image\/svg\+xml,[^"\n#<>]+"\)$/);
    const uri = await copied(page);
    // In an empty page, as the policy of this one allows no data: pictures.
    const other = await context.browser().newPage();
    const width = await other.evaluate(async (css) => {
      const node = document.createElement('div');
      node.style.backgroundImage = css;
      const image = new Image();
      image.src = node.style.backgroundImage.slice(5, -2);
      await image.decode();
      return image.naturalWidth;
    }, uri);
    expect(width).toBe(100);
    await other.close();
  });

  // The size of a PNG file and the colors at some places, from 0 to 1.
  const look = (bytes) =>
    page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/png' }));
      const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d');
      canvas.drawImage(bitmap, 0, 0);
      const at = (x, y) => [...canvas.getImageData(x * bitmap.width, y * bitmap.height, 1, 1).data];
      return { size: [bitmap.width, bitmap.height], left: at(0.25, 0.5), right: at(0.75, 0.5), corner: at(0.98, 0.95) };
    }, [...bytes]);
  const getPng = async () => {
    const { name, bytes } = await download(page, png.getByRole('button', { name: 'Download .png' }));
    expect(name).toBe('My flag.png');
    return look(bytes);
  };

  await test.step('PNG', async () => {
    const [red, green, clear] = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 0, 0]];
    // The hidden circle is never in it.
    expect(await getPng()).toEqual({ size: [100, 50], left: red, right: green, corner: green });
    await pick(png.getByRole('radio', { name: '4×' }));
    await png.getByLabel('Background').uncheck();
    await expect(page.locator('#png-size')).toHaveText('400 × 200 pixels');
    expect(await getPng()).toEqual({ size: [400, 200], left: red, right: clear, corner: clear });
    await pick(png.getByRole('radio', { name: 'Custom' }));
    await png.getByLabel('Width in pixels').fill('333');
    await expect(page.locator('#png-size')).toHaveText('333 × 167 pixels');
    expect((await getPng()).size).toEqual([333, 167]);
    await expect(box.getByText('fonts installed on this device')).toBeVisible();
  });
});

test('keeps drawings: save, open, rename, delete, export and import', async ({ page, browser, baseURL, problems }) => {
  await page.goto('');
  const { button, chips, chip, field, drawing, example } = parts(page);
  const box = dialog(page, 'Drawings');
  const rows = box.locator('.library-name');
  const [status, state, unsaved] = [page.locator('#library-status'), page.locator('#library-state'), page.locator('#unsaved')];
  await expect(unsaved).toBeHidden();
  await example();
  await expect(unsaved).toBeVisible();
  await saveNew(page);
  await expect(rows).toHaveText(['Badge']);
  await expect(state).toHaveText('Badge · saved');
  await expect(unsaved).toBeHidden();
  await expect.poll(() => box.locator('.library-picture').evaluate((image) => image.naturalWidth)).toBeGreaterThan(50);
  await page.keyboard.press('Escape');

  await test.step('the dot follows changes, also when they are undone', async () => {
    await chip('Ribbon').click();
    await field('Width').fill('200');
    await expect(unsaved).toBeVisible();
    await button('Undo').click();
    await expect(unsaved).toBeHidden();
    await button('Redo').click();
    await page.keyboard.press(`${CONTROL}+s`);
    await expect(unsaved).toBeHidden();
    await page.reload();
    await expect(chips).toHaveCount(5);
    await expect(unsaved).toBeHidden();
  });

  await test.step('saves under another name, renames, and finds', async () => {
    await page.locator('#drawings').click();
    await button('Save as…').click();
    await page.getByLabel('Name', { exact: true }).fill('Second');
    await box.locator('#library-confirm').click();
    await expect(rows).toHaveText(['Second', 'Badge']);
    await expect(nameOf(page)).toHaveValue('Second');
    await button('Rename “Badge”').click();
    await page.getByLabel('New name').fill('<b>First</b>');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Renamed to “<b>First</b>”.');
    await expect(rows).toHaveCount(2);
    await button('Duplicate “Second”').click();
    await expect(rows).toHaveCount(3);
    await page.getByLabel('Search the saved drawings').fill('fir');
    await expect(rows).toHaveText(['<b>First</b>']);
    await page.getByLabel('Search the saved drawings').fill('');
  });

  await test.step('deletes, with undo in its place', async () => {
    await expect(rows).toHaveCount(3);
    const before = await rows.allTextContents();
    await button('Delete “Second”').click();
    await expect(box.getByText('“Second” deleted')).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(state).toHaveText('Second · not saved yet');
    await button('Undo').and(box.locator('button')).click();
    await expect(rows).toHaveText(before);
    await expect(state).toHaveText('Second · saved');
    await button('Delete “Second (2)”').click();
    await expect(rows).toHaveCount(2);
  });

  await test.step('opens one, and brings the previous work back', async () => {
    await page.keyboard.press('Escape');
    await chip('Star').press('Delete');
    await expect(chips).toHaveCount(4);
    await page.locator('#drawings').click();
    await rows.filter({ hasText: 'First' }).click();
    await expect(box).toBeHidden();
    await expect(nameOf(page)).toHaveValue('<b>First</b>');
    await expect(chips).toHaveCount(5);
    await expect(drawing('rect')).toHaveAttribute('width', '200');
    await button('Restore my previous work').click();
    await expect(chips).toHaveCount(4);
    await expect(nameOf(page)).toHaveValue('Second');
    await expect(unsaved).toBeVisible();
  });

  await test.step('exports all to a file that another browser imports', async () => {
    await page.locator('#drawings').click();
    const file = await download(page, button('Export all'));
    expect(file.name).toBe('drawings.svgstudio');
    const context = await browser.newContext({ baseURL });
    watch(context, baseURL, problems);
    const other = await context.newPage();
    await other.goto('');
    await other.locator('#drawings').click();
    const give = (text) => other.locator('#library-file').setInputFiles({ name: 'a.svgstudio', mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    const [said, names] = [other.locator('#library-status'), other.locator('.library-name')];
    const hostile = JSON.parse(file.bytes);
    hostile.drawings[1].project.document.children[0].type = 'script';
    await give(JSON.stringify(hostile));
    await expect(said).toContainText('Nothing was imported: drawing 2 in the file is not valid');
    await expect(names).toHaveCount(0);
    await give(file.bytes);
    await expect(said).toHaveText('Imported 2 drawings.');
    await expect(names).toHaveCount(2);
    // Pictures are only drawn for the rows that are in view.
    const many = JSON.parse(file.bytes);
    many.drawings = Array.from({ length: 40 }, (_, i) => ({ ...many.drawings[0], name: `Copy ${i}` }));
    await give(JSON.stringify(many));
    await expect(names).toHaveCount(42);
    const picture = (row) => row.locator('.library-picture');
    const rows = other.locator('.library-row');
    await expect(picture(rows.first())).toHaveAttribute('src', /^blob:/);
    expect(await picture(rows.nth(39)).getAttribute('src')).toBeNull();
    await rows.nth(39).scrollIntoViewIfNeeded();
    await expect(picture(rows.nth(39))).toHaveAttribute('src', /^blob:/);
    await names.filter({ hasText: 'First' }).click();
    await expect(parts(other).chips).toHaveCount(5);
    await context.close();
  });

  await test.step('warns only when the browser may really delete them', async () => {
    const note = page.locator('#library-note');
    await expect(note).toHaveText('Saved in this browser. Export your drawings now and then to keep a copy of your own.');
    await expect(page.locator('#library-space')).toHaveText(/ used, .* free$/);
    await page.evaluate(() => {
      localStorage.setItem('svgstudio.persist', '"refused"');
      Object.defineProperty(navigator, 'storage', { value: { estimate: async () => ({ usage: 95e6, quota: 100e6 }), persisted: async () => false } });
    });
    await page.keyboard.press('Escape');
    await page.locator('#drawings').click();
    await expect(note).toHaveText(/^When the device runs out of space, the browser may delete them\./);
    await expect(page.locator('#library-space')).toHaveText(/ used, 5\.0 MB free$/);
  });

  await test.step('says when the storage is full, and loses nothing', async () => {
    await page.evaluate(() => {
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === 'projects') throw new DOMException('Full', 'QuotaExceededError');
        return put.call(this, value, key);
      };
    });
    await box.locator('#library-save').click();
    await expect(status).toContainText('no more room for drawings');
    await expect(state).toHaveText('Second · unsaved changes');
    await expect(rows).toHaveCount(2);
  });
});

test('two tabs with the same drawing do not overwrite each other', async ({ page, context }) => {
  await page.goto('');
  await parts(page).example();
  await saveNew(page);
  await page.keyboard.press('Escape');
  await expect.poll(() => stored(page)).toEqual({ name: 'Badge', shapes: 5, rev: 1 });
  const other = await context.newPage();
  await other.goto('');
  await expect(parts(other).chips).toHaveCount(5);
  const conflict = (tab) => tab.getByText('This drawing was changed in another tab');
  const change = async (tab, shape) => {
    await parts(tab).chip(shape).press('Delete');
    await expect(tab.locator('#unsaved')).toBeVisible();
  };
  const save = async (tab) => {
    await tab.keyboard.press(`${CONTROL}+s`);
    await expect(tab.locator('#unsaved')).toBeHidden();
  };

  await change(page, 'Star');
  await expect(conflict(other)).toBeHidden(); // Only saving counts.
  await change(other, 'Title');
  await save(page);
  await expect(conflict(other)).toBeVisible();
  await parts(other).button('Load theirs').click();
  await expect(parts(other).chips).toHaveText(['Badge', 'Ring', 'Ribbon', 'Title']);
  await expect(conflict(other)).toBeHidden();
  await parts(other).button('Undo').click(); // Mine is not lost.
  await expect(parts(other).chips).toHaveText(['Badge', 'Ring', 'Star', 'Ribbon']);
  await parts(other).button('Redo').click();

  await change(page, 'Ring');
  await change(other, 'Title');
  await save(other);
  await expect(conflict(page)).toBeVisible();
  // Saving without an answer overwrites nothing.
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(parts(page).button('Load theirs')).toBeFocused();
  await expect(page.locator('#unsaved')).toBeVisible();
  await parts(page).button('Keep mine').click();
  await expect(conflict(page)).toBeHidden();
  await expect(conflict(other)).toBeHidden();
  await save(page);
  await expect(conflict(other)).toBeVisible();
  await parts(other).button('Load theirs').click();
  await expect(parts(other).chips).toHaveText(['Badge', 'Ribbon', 'Title']);
});

test('a new tab opens the last change, however the other tab is left', async ({ page, context }) => {
  // The pause before saving never ends here, so only saving at once can pass.
  await page.addInitScript(() => {
    const { setTimeout } = window;
    window.setTimeout = (run, ms, ...rest) => (ms === 300 ? 0 : setTimeout(run, ms, ...rest));
  });
  await page.goto('');
  await parts(page).example();
  expect(await stored(page)).toBeNull();
  await saveNew(page);
  expect(await stored(page)).toEqual({ name: 'Badge', shapes: 5, rev: 1 });
  await page.keyboard.press('Escape');

  await parts(page).chip('Star').press('Delete');
  await expect(parts(page).chips).toHaveCount(4);
  await page.keyboard.press(`${CONTROL}+s`);
  await expect(page.locator('#unsaved')).toBeHidden();
  expect(await stored(page)).toEqual({ name: 'Badge', shapes: 4, rev: 2 });

  await parts(page).chip('Ring').press('Delete');
  await expect(parts(page).chips).toHaveCount(3);
  expect((await stored(page)).shapes).toBe(4);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  expect((await stored(page)).shapes).toBe(3);

  await parts(page).chip('Title').press('Delete');
  await expect(parts(page).chips).toHaveCount(2);
  await page.goto('about:blank'); // As closing the tab, this sends pagehide.
  const other = await context.newPage();
  await other.goto('');
  await expect(parts(other).chips).toHaveText(['Badge', 'Ribbon']);
  await expect(other.locator('#unsaved')).toBeVisible();
});

test('a share link opens in another browser and gives the previous work back', async ({ page, context, browser, baseURL, problems }) => {
  await catchCopies(context);
  await page.goto('');
  await parts(page).example();
  await page.keyboard.press('Alt+KeyL');
  const box = dialog(page, 'Copy share link');
  await expect(box).toContainText('Anyone with this link can see the whole drawing');
  expect(await copied(page)).toBeUndefined();
  await page.keyboard.press('Enter');
  await expect.poll(() => copied(page)).toMatch(/#s1=[\w-]+$/);
  const link = await copied(page);
  expect(link.startsWith(`${baseURL}#s1=`)).toBe(true);
  await page.keyboard.press('Escape');

  await test.step('the note can be turned off, and on again in the menu', async () => {
    const toast = page.locator('#toast');
    await page.keyboard.press('Alt+KeyL');
    await page.getByLabel('Don’t show this again').check();
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(parts(page).chips).toHaveCount(5);
    await page.keyboard.press('Alt+KeyL');
    await expect(toast).toHaveText('Link copied');
    await expect(box).toBeHidden();
    expect(await copied(page)).toBe(link);
    await expect(toast).toBeHidden();

    // Where the browser refuses to copy, the button is still there.
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('No'));
      document.execCommand = () => false;
    });
    await page.keyboard.press('Alt+KeyL');
    await expect(box).toContainText('The link isn’t copied yet');
    await page.keyboard.press('Escape');

    await parts(page).button('More actions').click();
    await page.getByLabel('Privacy note before sharing').check();
    await page.locator('#menu-share').click();
    await expect(box).toContainText('Anyone with this link');
    await expect(page.getByLabel('Don’t show this again')).not.toBeChecked();
    await page.keyboard.press('Escape');
  });

  await test.step('it opens in place of other work, which can be restored', async () => {
    const theirs = await browser.newContext({ baseURL });
    watch(theirs, baseURL, problems);
    const other = await theirs.newPage();
    const { chips, button } = parts(other);
    await other.goto('');
    await button('Add rectangle').click();
    await nameOf(other).fill('Mine');
    await other.goto('about:blank');
    await other.goto(link);
    await expect(chips).toHaveText(['Badge', 'Ring', 'Star', 'Ribbon', 'Title']);
    await expect(nameOf(other)).toHaveValue('Badge');
    expect(other.url()).toBe(baseURL);
    await other.reload();
    await expect(chips).toHaveCount(5);
    await button('More actions').click();
    await other.locator('#menu-restore').click();
    await expect(chips).toHaveText(['Rectangle']);
    await expect(nameOf(other)).toHaveValue('Mine');

    // In a page that is open already, and with a letter missing.
    await other.goto(link.slice(0, -1));
    await expect(other.getByRole('alert')).toContainText('damaged or incomplete. Nothing was opened.');
    await expect(chips).toHaveText(['Rectangle']);
    expect(other.url()).toBe(baseURL);
    await other.goto(link);
    await button('Restore my previous work').click();
    await expect(chips).toHaveText(['Rectangle']);
    await theirs.close();
  });

  await test.step('says when it would be too long', async () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) % 100000;
    const long = Array.from({ length: 9000 }, () => `L${random() / 100} ${random() / 100}`).join('');
    await importSvg(page, 'long.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><path d="M0 0${long}"/></svg>`);
    await parts(page).button('Replace').click();
    await parts(page).button('More actions').click();
    await page.locator('#menu-share').click();
    await expect(box).toContainText('too long for a link');
    const { name } = await download(page, box.getByRole('button', { name: 'Download .svg' }));
    expect(name).toBe('long.svg');
  });
});

test('the code can be edited, and mistakes keep the drawing', async ({ page }) => {
  await page.goto('');
  const { drawing, chips, chip, button, code, example } = parts(page);
  await example();
  const [toggle, text, status, mark] = [button('Edit'), page.locator('#code-text'), page.locator('#code-status'), page.locator('#code-mark')];
  await toggle.click();
  await expect(text).toBeFocused();
  const original = await text.inputValue();

  // Applied after a pause.
  await text.fill(original.replace('width="340"', 'width="300"'));
  await expect(drawing('rect')).toHaveAttribute('width', '300');
  await expect(chips).toHaveText(['Badge', 'Ring', 'Star', 'Ribbon', 'Title']);

  await text.fill(original.replace('width="340"', 'width="280" x'));
  await expect(status).toContainText('(line 5)');
  await expect(text).toHaveAttribute('aria-invalid', 'true');
  await expect(mark).toBeVisible();
  const { y } = await text.boundingBox();
  const line = await text.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
  expect(Math.floor(((await mark.boundingBox()).y - y) / line)).toBe(4);
  await expect(drawing('rect')).toHaveAttribute('width', '300');

  // Mended, with something that is not safe.
  await text.fill(original.replace('width="340"', 'width="280" onclick="window.ran = 1"').replace('</svg>', '<script>window.ran = 1</script></svg>'));
  await button('Apply').click();
  await expect(drawing('rect')).toHaveAttribute('width', '280');
  await expect(status).toContainText('Skipped: ');
  await expect(mark).toBeHidden();
  expect(await page.evaluate(() => window.ran)).toBeUndefined();

  // Throwing a text away does not use it first.
  await text.fill(original.replace('width="340"', 'width="111"'));
  await button('Discard').click();
  await expect(text).toHaveValue(/width="280"/);

  await toggle.click();
  await expect(text).toBeHidden();
  await expect(code).toContainText('width="280"');
  await expect(code).not.toContainText(/onclick|script/);
  await button('Undo').click();
  await expect(drawing('rect')).toHaveAttribute('width', '300');
  await button('Undo').click();
  await expect(drawing('rect')).toHaveAttribute('width', '340');
  await expect(chip('Ribbon')).toBeVisible();
});

test('the list of shortcuts opens with ? but not while typing', async ({ page }) => {
  await page.goto('');
  const { chip, chips, button, example } = parts(page);
  const box = dialog(page, 'Keyboard shortcuts');
  await example();
  await nameOf(page).fill('');
  await nameOf(page).press('?');
  await expect(nameOf(page)).toHaveValue('?');
  await expect(box).toBeHidden();

  await chip('Star').click();
  await page.keyboard.press('?');
  await expect(box).toBeVisible();
  await expect(box.getByRole('row', { name: /^Redo/ })).toContainText('⌘ + ⇧ + Z');
  // The page behind it gets no keys, and Escape does nothing but close it.
  await page.keyboard.press('Delete');
  await page.keyboard.press(`${CONTROL}+z`);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(chips).toHaveCount(5);
  await expect(chip('Star')).toHaveAttribute('aria-pressed', 'true');

  await button('More actions').click();
  await page.locator('#menu-shortcuts').click();
  await expect(box).toBeVisible();
  await box.getByRole('button', { name: 'Close' }).click();
  await expect(box).toBeHidden();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  for (const width of [360, 320]) test(`the dialogs and the code editor fit at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('');
    const { button, example } = parts(page);
    await example();
    await expect(page.locator('#unsaved-phone')).toBeVisible();
    const close = async (name) => {
      const { x, width: wide } = await dialog(page, name).boundingBox();
      expect(x >= 0 && x + wide <= width).toBe(true);
      expect(await dialog(page, name).evaluate((node) => [...node.querySelectorAll('*'), node].some((each) => getComputedStyle(each).overflowX !== 'visible' && !each.matches('input, select, .sr-only, .library-name') && each.scrollWidth > each.clientWidth + 1))).toBe(false);
      await checkSizes(page);
      await dialog(page, name).getByRole('button', { name: 'Close' }).tap();
    };
    const choose = async (id) => {
      await button('More actions').tap();
      await page.locator(id).tap();
    };

    await button('Export').tap();
    await pick(page.getByRole('radio', { name: 'Custom' }));
    await close('Export');

    await choose('#menu-drawings');
    await page.locator('#library-save').tap();
    await checkSizes(page);
    await page.locator('#library-confirm').tap();
    await button('Duplicate “Badge”').tap();
    await button('Delete “Badge”').tap();
    await button('Rename “Badge (2)”').tap();
    await close('Drawings');

    await choose('#menu-share');
    await close('Copy share link');
    await choose('#menu-shortcuts');
    await close('Keyboard shortcuts');

    await page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name: 'Code' }).tap();
    await button('Edit').tap();
    await page.locator('#code-text').fill('<svg');
    await expect(page.locator('#code-status')).toHaveClass('is-wrong');
    await expect(button('Discard')).toBeInViewport();
    await checkSizes(page);
  });
});
