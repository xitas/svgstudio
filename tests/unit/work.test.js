'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, fakeStorage } = require('./helpers.js');
const { fakeIndexedDB } = require('./fake-indexeddb.js');

const { Work, Store } = loadScripts(['Work', 'Store']);

// A page with the same database and localStorage as the others of one start().
function start(storage = fakeStorage()) {
  const factory = fakeIndexedDB();
  let time = 1000;
  const page = () => Work.create(Store.create(() => factory, { openMs: 500 }), () => storage, { now: () => ++time });
  const stored = () => JSON.parse(factory.control.databases.get('svgstudio')?.places.get('work').get('drawing') ?? 'null');
  return { page, storage, stored, control: factory.control, copy: () => storage.items.get(Work.COPY_KEY) };
}
const isReadable = ({ name }) => name !== 'bad';
const nameIn = async (page) => (await page.load(isReadable)).work?.name;

test('keeps the last drawing of any page', async () => {
  const { page, storage } = start();
  const [one, two] = [page(), page()];
  assert.deepEqual(await one.load(isReadable), { work: null, isDamaged: false });
  assert.equal(await one.save({ name: 'A' }), true);
  assert.equal(await nameIn(two), 'A');
  await Promise.all([one.save({ name: 'B' }), two.save({ name: 'C' })]);
  assert.equal(await nameIn(page()), 'C');
  assert.equal(storage.items.size, 0);
});

test('a page that is left has its copy at once, until the database has it', async () => {
  const { page, copy, stored, control } = start();
  const one = page();
  const saving = one.save({ name: 'A' }, { isLeaving: true });
  assert.equal(JSON.parse(copy()).name, 'A');
  assert.equal(await saving, true);
  assert.deepEqual([copy(), stored().name], [undefined, 'A']);

  // The page was closed before that.
  control.hang = true;
  page().save({ name: 'B' }, { isLeaving: true });
  const left = copy();
  const again = start(fakeStorage({ [Work.COPY_KEY]: left }));
  assert.equal(await nameIn(again.page()), 'B');
  assert.deepEqual([again.copy(), again.stored().name], [undefined, 'B']);
});

test('the newer of the copy and the database counts', async () => {
  for (const [time, expected] of [[1, 'A'], [5000, 'copy']]) {
    const { page, storage, copy, stored } = start();
    await page().save({ name: 'A' });
    storage.setItem(Work.COPY_KEY, JSON.stringify({ name: 'copy', time }));
    assert.equal(await nameIn(page()), expected);
    assert.deepEqual([copy(), stored().name], [undefined, expected]);
  }
});

test('moves the drawing that was only in localStorage', async () => {
  const old = JSON.stringify({ name: 'old', project: {} });
  const { page, copy, stored, control } = start(fakeStorage({ [Work.COPY_KEY]: old }));
  control.isLossy = true;
  assert.equal(await nameIn(page()), 'old');
  assert.equal(copy(), old, 'kept until it is confirmed');
  control.isLossy = false;
  assert.equal(await nameIn(page()), 'old');
  assert.deepEqual([copy(), stored()], [undefined, JSON.parse(old)]);
});

test('passes over what can’t be read', async () => {
  const { page, storage, copy } = start();
  await page().save({ name: 'A' });
  for (const bad of ['{', '1', '{"name":"bad","time":9999}']) {
    storage.setItem(Work.COPY_KEY, bad);
    assert.equal(await nameIn(page()), 'A');
    assert.equal(copy(), bad);
  }
  await page().save({ name: 'bad' });
  assert.deepEqual(await page().load(isReadable), { work: null, isDamaged: true });
  storage.setItem(Work.COPY_KEY, '{"name":"B"}');
  assert.equal(await nameIn(page()), 'B');
  assert.equal(copy(), undefined);
});

test('uses localStorage alone without a database, and says when nothing works', async () => {
  const { page, storage, control, copy } = start();
  control.fail = true;
  const one = page();
  assert.equal(await one.save({ name: 'A' }), true);
  assert.equal(JSON.parse(copy()).name, 'A');
  assert.equal(await nameIn(page()), 'A');
  storage.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  assert.equal(await one.save({ name: 'B' }), false);
  assert.equal(await one.save({ name: 'B' }, { isLeaving: true }), false);
  control.fail = false;
  assert.equal(await one.save({ name: 'B' }), true);
});
