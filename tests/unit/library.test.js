'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor, fakeStorage } = require('./helpers.js');
const { fakeIndexedDB } = require('./fake-indexeddb.js');

const { Library, Store, Example, Editor, SvgWrite } = loadEditor('Library', 'Store');

const DATE = '2026-01-02T03:04:05.678Z';
const BADGE = Example.create();
const PAGE = Editor.newPage();

// open() is another page with the same database.
function start(factory = fakeIndexedDB()) {
  let ids = 0;
  let time = Date.parse(DATE);
  let changes = 0;
  const open = () => Library.create(Store.create(() => factory), { onChange: () => changes++, now: () => new Date((time += 1000)).toISOString(), newId: () => `id${++ids}` });
  const places = () => factory.control.databases.get('svgstudio')?.places;
  return { factory, control: factory.control, places, library: open(), open, changes: () => changes };
}
const names = (library) => library.list().map(({ name }) => name);
const docOf = async (library, id) => (await library.open(id)).doc;

test('saves, renames, copies and deletes drawings', async () => {
  const { library, places, changes } = start();
  assert.equal(library.isKnown(), false);
  const { entry: badge } = await library.add('  Badge ', BADGE);
  assert.deepEqual([badge.name, badge.rev, badge.created < badge.updated, library.isKnown()], ['Badge', 1, true, true]);
  assert.deepEqual(await docOf(library, badge.id), BADGE);
  assert.equal((await library.add('Badge', PAGE)).entry.name, 'Badge (2)');
  assert.equal((await library.duplicate(badge.id)).entry.name, 'Badge (3)');
  assert.deepEqual(names(library), ['Badge (2)', 'Badge', 'Badge (3)']);

  assert.equal((await library.rename(badge.id, 'Badge (2)')).entry.name, 'Badge (4)');
  const { entry: saved } = await library.save(badge.id, 2, 'Sun', PAGE);
  assert.deepEqual([saved.name, saved.rev, saved.created, saved.updated > badge.updated, saved.size < badge.size], ['Sun', 3, badge.created, true, true]);
  assert.deepEqual(await docOf(library, badge.id), PAGE);

  const removed = await library.remove(badge.id);
  assert.deepEqual([names(library), removed.at, places().get('projects').size], [['Badge (2)', 'Badge (3)'], 1, 2]);
  assert.deepEqual(await library.open(badge.id), { entry: null, doc: null });
  await library.rename(library.list()[0].id, 'Sun');
  assert.equal((await library.restore(removed)).entry.name, 'Sun (2)');
  assert.deepEqual(await docOf(library, badge.id), PAGE);
  assert.deepEqual(names(library), ['Sun', 'Sun (2)', 'Badge (3)']);
  assert.ok((await library.restore(removed)).error);
  assert.equal(changes(), 8);
  assert.deepEqual(Library.search(library.list(), ' 2 SUN').map(({ name }) => name), ['Sun (2)']);
});

test('stores nothing beside the drawing itself, such as pictures', async () => {
  const { library, places } = start();
  const { entry } = await library.add('Badge', BADGE);
  await library.save(entry.id, 1, 'Badge', BADGE);
  await library.duplicate(entry.id);
  const [list, projects] = [places().get('library').get('list'), places().get('projects')];
  assert.deepEqual([...projects.keys()].sort(), list.map(({ id }) => id).sort());
  for (const saved of list) {
    assert.deepEqual(Object.keys(saved).sort(), ['created', 'id', 'name', 'rev', 'size', 'updated']);
    const text = projects.get(saved.id);
    assert.deepEqual([text, saved.size], [JSON.stringify(SvgWrite.projectOf(BADGE)), Buffer.byteLength(text)]);
  }
  assert.equal(library.size(), 2 * list[0].size);
});

test('never saves over what another page saved', async () => {
  const { library, open } = start();
  const other = open();
  const { entry } = await library.add('Badge', BADGE);
  assert.equal(other.get(entry.id), null);
  await other.refresh();
  assert.equal(Library.compare(entry, other.get(entry.id)), 'nothing');
  assert.equal((await other.save(entry.id, 1, 'Badge', PAGE)).entry.rev, 2);
  assert.deepEqual(await library.save(entry.id, 1, 'Mine', BADGE), { conflict: true });
  await library.refresh();
  assert.equal(Library.compare(entry, library.get(entry.id)), 'conflict');
  assert.deepEqual(await docOf(library, entry.id), PAGE);
  // "Keep mine" is to know the newer one, and save again.
  assert.equal((await library.save(entry.id, 2, 'Mine', BADGE)).entry.rev, 3);
  // Two at the same moment: the second finds what the first one did.
  const both = await Promise.all([library.save(entry.id, 3, 'A', PAGE), other.save(entry.id, 3, 'B', PAGE)]);
  assert.deepEqual([both[0].entry.rev, both[1]], [4, { conflict: true }]);
  await other.remove(entry.id);
  await library.refresh();
  assert.equal(Library.compare(entry, library.get(entry.id)), 'gone');
  assert.equal((await library.save(entry.id, 4, 'Mine', BADGE)).isGone, true);
  assert.equal(Library.compare(null, null), 'nothing');
});

test('changes nothing when there is no more room, or no database', async () => {
  const { library, control, changes } = start();
  await library.add('Badge', BADGE);
  const [{ id }] = library.list();
  const file = (await library.exportFile()).parts.join('');
  control.room = 0;
  const all = (one) => [one.add('B', PAGE), one.save(id, 1, 'B', PAGE), one.rename(id, 'B'), one.duplicate(id), one.importFile(file)];
  for (const result of await Promise.all(all(library))) assert.deepEqual(result, { error: Library.FULL });
  assert.deepEqual([names(library), changes()], [['Badge'], 1]);
  control.room = Infinity;
  assert.deepEqual(await docOf(library, id), BADGE);

  for (const factory of [Object.assign(fakeIndexedDB(), {}), null]) {
    if (factory) factory.control.fail = true;
    const blocked = Library.create(Store.create(() => factory));
    await blocked.refresh();
    assert.deepEqual([blocked.list(), blocked.isKnown(), await blocked.add('A', PAGE)], [[], false, { error: Library.BLOCKED }]);
  }
  const hanging = fakeIndexedDB();
  hanging.control.hang = true;
  const slow = Library.create(Store.create(() => hanging, { openMs: 5 }));
  assert.deepEqual(await slow.add('A', PAGE), { error: Library.BLOCKED });
  hanging.control.hang = false; // The next one tries again.
  assert.equal((await slow.add('A', PAGE)).entry.name, 'A');
});

test('exports everything that can be read, and imports it again', async () => {
  const { library, places } = start();
  await library.add('Badge', BADGE);
  await library.add('Empty', PAGE);
  const { parts, count, left } = await library.exportFile();
  const text = parts.join('');
  assert.deepEqual([count, left], [2, 0]);
  assert.match(text, /^\{"type":"library","app":"SVGStudio","version":2,"drawings":\[/);
  assert.doesNotMatch(text, /"rev"|"id1"|"size"/);
  const { library: other } = start();
  await other.add('Badge', PAGE);
  assert.deepEqual(await other.importFile(`\ufeff${text}`), { count: 2, renamed: 1 });
  assert.deepEqual(names(other), ['Empty', 'Badge (2)', 'Badge']);
  assert.deepEqual(await docOf(other, other.list()[1].id), BADGE);
  assert.equal(other.list()[1].created, library.list()[1].created);

  places().get('projects').set(library.list()[0].id, '{"app":');
  assert.equal(await docOf(library, library.list()[0].id), null);
  const rest = await library.exportFile();
  assert.deepEqual([rest.count, rest.left, Library.parseFile(rest.parts.join('')).entries.length], [1, 1, 1]);
});

const oldEntry = (id, name, doc = PAGE, more = {}) => ({ id, rev: 1, name, project: SvgWrite.projectOf(doc), created: DATE, updated: DATE, ...more });
const oldStorage = (...drawings) => fakeStorage({ [Library.OLD_KEY]: JSON.stringify({ version: 1, drawings }) });

test('moves the drawings that were in localStorage, once', async () => {
  const { library, open, control } = start();
  const storage = oldStorage(oldEntry('a', 'Badge', BADGE, { rev: 7 }), oldEntry('b', 'Page'));
  assert.deepEqual(await library.migrate(() => fakeStorage()), { moved: 0, isDamaged: false });
  assert.equal(control.databases.size, 0, 'nothing to do needs no database');
  const other = open(); // Two pages that open at the same time.
  const both = await Promise.all([library.migrate(() => storage), other.migrate(() => storage)]);
  assert.deepEqual(both.map(({ error }) => error), [undefined, undefined]);
  await library.refresh();
  assert.deepEqual(library.list().map(({ id, rev, name }) => [id, rev, name]), [['a', 7, 'Badge'], ['b', 1, 'Page']]);
  assert.deepEqual(await docOf(library, 'a'), BADGE);
  assert.equal(storage.items.has(Library.OLD_KEY), false);

  // A page of the older version saves again.
  await library.rename('b', 'Mine');
  const late = oldStorage(oldEntry('a', 'Badge', PAGE, { rev: 8 }), oldEntry('b', 'Page', BADGE), oldEntry('c', 'Mine'));
  assert.equal((await library.migrate(() => late)).moved, 2);
  assert.deepEqual(names(library), ['Mine (2)', 'Badge', 'Mine']);
  assert.deepEqual([await docOf(library, 'a'), await docOf(library, 'b')], [PAGE, PAGE]);
});

test('keeps the old copy until the new one is confirmed', async () => {
  for (const [name, spoil] of Object.entries({
    'no room': (control) => (control.room = 10),
    'no database': (control) => (control.fail = true),
    'lost writes': (control) => (control.isLossy = true),
  })) {
    const { library, control } = start();
    const storage = oldStorage(oldEntry('a', 'Badge', BADGE));
    const before = storage.items.get(Library.OLD_KEY);
    spoil(control);
    const result = await library.migrate(() => storage);
    assert.equal(storage.items.get(Library.OLD_KEY), before, name);
    assert.equal(Boolean(result.error), name !== 'lost writes', name);
    Object.assign(control, { room: Infinity, fail: false, isLossy: false });
    assert.equal((await library.migrate(() => storage)).moved, 1, name);
    assert.deepEqual([await docOf(library, 'a'), storage.items.size], [BADGE, 0], name);
  }
});

test('puts aside what can’t be read when moving', async () => {
  const good = oldEntry('x', 'A');
  for (const [raw, left] of [
    ['{', 0], ['null', 0], ['{"version":9,"drawings":[]}', 0],
    [JSON.stringify({ version: 1, drawings: [null, good, { ...good, name: 1 }, { ...good, rev: 'x' }, { ...good, project: 'x' }] }), 1],
  ]) {
    const { library, places } = start();
    const storage = fakeStorage({ [Library.OLD_KEY]: raw });
    assert.deepEqual(await library.migrate(() => storage), { moved: left, isDamaged: true }, raw);
    assert.deepEqual([places().get('library').get('unreadable'), library.list().length, storage.items.size], [raw, left, 0]);
  }
});

test('refuses a file with any mistake, as a whole', async () => {
  const good = { name: 'A', project: SvgWrite.projectOf(BADGE), created: DATE, updated: DATE };
  const file = (...drawings) => ({ app: 'SVGStudio', version: 1, drawings });
  const withRect = (properties) => ({ ...good, project: { ...good.project, document: { ...BADGE, children: [{ ...BADGE.children[3], ...properties }] } } });
  assert.equal(Library.parseFile(JSON.stringify(file(good, withRect({})))).entries.length, 2);
  const deep = `{"app":"SVGStudio","version":1,"drawings":[${'['.repeat(200_000)}${']'.repeat(200_000)}]}`;
  for (const [name, given] of Object.entries({
    'not JSON': '{', deep, null: null, list: [], 'a project': good.project, 'another app': { ...file(good), app: 'RegexLab' }, 'no list': { ...file(), drawings: {} },
    newer: { ...file(good), type: 'library', version: 3 }, 'no type': { ...file(good), version: 2 }, 'another type': { ...file(good), type: 'project', version: 2 }, 'a type too early': { ...file(good), type: 'library' }, 'version text': { ...file(good), version: '1' }, 'extra part': { ...file(good), extra: 1 },
    'too many': file(...Array(2001).fill(good)),
    'not an object': file(good, null), 'extra field': file(good, { ...good, id: 'x' }), 'no date': file(good, { ...good, created: undefined }), 'bad date': file({ ...good, updated: '2026-13-01T00:00:00Z' }),
    'blank name': file({ ...good, name: ' ' }), 'long name': file({ ...good, name: 'a'.repeat(101) }), 'name number': file({ ...good, name: 1 }),
    'project text': file({ ...good, project: 'x' }), 'project version': file({ ...good, project: { ...good.project, version: 99 } }),
    'unknown property': file(good, withRect({ onclick: 'x' })), 'bad color': file(withRect({ fill: 'url(javascript:x)' })), 'not a number': file(withRect({ width: '1' })),
    'bad id': file(withRect({ id: '__proto__' })), prototype: `{"app":"SVGStudio","version":1,"drawings":[],"__proto__":{}}`,
    'too large': ' '.repeat(Library.MAX_FILE + 1),
  })) {
    const { library, control } = start();
    const result = await library.importFile(typeof given === 'string' ? given : JSON.stringify(given));
    assert.ok(result.error, name);
    assert.equal(control.databases.size, 0, name);
  }
  for (const given of [good.project, { type: 'project', ...good.project }]) assert.match(Library.parseFile(JSON.stringify(given)).error, /a single drawing/);
  assert.match(Library.parseFile(JSON.stringify(file(good, withRect({ width: -1 })))).error, /drawing 2 in the file is not valid \(rect: width/);
});

test('holds 2,000 drawings and 200 MB', async () => {
  const good = { name: 'A', project: SvgWrite.projectOf(PAGE), created: DATE, updated: DATE };
  const file = (count) => JSON.stringify({ app: 'SVGStudio', version: 1, drawings: Array(count).fill(good) });
  const { library, places } = start();
  assert.deepEqual(await library.importFile(file(2000)), { count: 2000, renamed: 1999 });
  assert.match((await library.add('B', PAGE)).error, /at most 2,000/);
  assert.match((await library.importFile(file(1))).error, /Nothing was imported.*at most 2,000/);
  assert.equal(library.list().length, 2000);

  const list = places().get('library').get('list').slice(0, 2);
  list[0].size = Library.MAX_SIZE - 10;
  places().get('library').set('list', list);
  assert.deepEqual(await library.add('B', PAGE), { error: Library.TOO_BIG });
  // What doesn't take more room is still possible.
  assert.equal((await library.rename(list[0].id, 'C')).entry.name, 'C');
  assert.ok(Library.MAX_FILE > Library.MAX_SIZE + 2000 * 300);
});

test('warns only when the browser refused to keep the drawings and has little room', () => {
  const [MB, GB] = [1e6, 1e9];
  for (const [isRefused, free, quota, expected] of [
    [true, 49 * MB, 100 * MB, true], // Less than 50 MB.
    [true, 50 * MB, 100 * MB, false],
    [true, 0.9 * GB, 10 * GB, true], // Less than a tenth.
    [true, 1 * GB, 10 * GB, false],
    [false, 49 * MB, 100 * MB, false],
    [false, 0, 10 * GB, false],
  ]) {
    assert.equal(Library.isAtRisk({ isRefused, free, quota }), expected, `${isRefused} ${free} ${quota}`);
  }
});
