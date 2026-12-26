'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor, fakeStorage } = require('./helpers.js');

const { Library, Example, Editor, SvgWrite } = loadEditor('Library');

const DATE = '2026-01-02T03:04:05.678Z';
const BADGE = Example.create();
const PAGE = Editor.newPage();

function start(storage = fakeStorage()) {
  let ids = 0;
  let time = Date.parse(DATE);
  const open = () => Library.create(() => storage, { now: () => new Date((time += 1000)).toISOString(), newId: () => `id${++ids}` });
  return { storage, library: open(), open };
}
const names = (library) => library.list().map(({ name }) => name);

test('saves, renames, copies and deletes drawings', () => {
  const { library } = start();
  const { entry: badge } = library.add('  Badge ', BADGE);
  assert.deepEqual([badge.name, badge.rev, badge.created < badge.updated], ['Badge', 1, true]);
  assert.deepEqual(Library.docOf(library.get(badge.id)), BADGE);
  assert.equal(library.add('Badge', PAGE).entry.name, 'Badge (2)');
  assert.equal(library.duplicate(badge.id).entry.name, 'Badge (3)');
  assert.deepEqual(names(library), ['Badge (2)', 'Badge', 'Badge (3)']);

  assert.equal(library.rename(badge.id, 'Badge (2)').entry.name, 'Badge (4)');
  const { entry: saved } = library.save(badge.id, 2, 'Sun', PAGE);
  assert.deepEqual([saved.name, saved.rev, saved.created, saved.updated > badge.updated], ['Sun', 3, badge.created, true]);
  assert.deepEqual(Library.docOf(saved), PAGE);

  const removed = library.remove(badge.id);
  assert.deepEqual([names(library), removed.at], [['Badge (2)', 'Badge (3)'], 1]);
  library.rename(library.list()[0].id, 'Sun');
  assert.equal(library.restore(removed).entry.name, 'Sun (2)');
  assert.deepEqual(names(library), ['Sun', 'Sun (2)', 'Badge (3)']);
  assert.ok(library.restore(removed).error);
  assert.deepEqual(Library.search(library.list(), ' 2 SUN').map(({ name }) => name), ['Sun (2)']);
});

test('stores nothing beside the drawing itself, such as pictures', () => {
  const { library, storage } = start();
  const { entry } = library.add('Badge', BADGE);
  library.save(entry.id, 1, 'Badge', BADGE);
  library.duplicate(entry.id);
  const { drawings } = JSON.parse(storage.getItem(Library.KEY));
  for (const saved of drawings) assert.deepEqual(Object.keys(saved).sort(), ['created', 'id', 'name', 'project', 'rev', 'updated']);
  // So that 500 small drawings take less than half of 5 MB.
  assert.ok(JSON.stringify(drawings[0]).length < 5000);
});

test('never saves over what another page saved', () => {
  const { library, open } = start();
  const other = open();
  const { entry } = library.add('Badge', BADGE);
  assert.equal(Library.compare(entry, other.get(entry.id)), 'nothing');
  assert.equal(other.save(entry.id, 1, 'Badge', PAGE).entry.rev, 2);
  assert.equal(Library.compare(entry, library.get(entry.id)), 'conflict');
  assert.deepEqual(library.save(entry.id, 1, 'Mine', BADGE), { conflict: true });
  assert.deepEqual(Library.docOf(library.get(entry.id)), PAGE);
  // "Keep mine" is to know the newer one, and save again.
  assert.equal(library.save(entry.id, 2, 'Mine', BADGE).entry.rev, 3);
  assert.equal(Library.compare({ id: entry.id, rev: 2 }, other.get(entry.id)), 'conflict');
  other.remove(entry.id);
  assert.equal(Library.compare(entry, library.get(entry.id)), 'gone');
  assert.equal(library.save(entry.id, 3, 'Mine', BADGE).isGone, true);
  assert.equal(Library.compare(null, null), 'nothing');
});

test('changes nothing when the storage is full or blocked', () => {
  const storage = fakeStorage();
  const { library } = start(storage);
  library.add('Badge', BADGE);
  const before = storage.items.get(Library.KEY);
  storage.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  const [{ id }] = library.list();
  for (const result of [library.add('B', PAGE), library.save(id, 1, 'B', PAGE), library.rename(id, 'B'), library.duplicate(id), library.remove(id), library.importFile(library.exportFile().text)]) {
    assert.deepEqual(result, { error: Library.FULL });
  }
  assert.equal(storage.items.get(Library.KEY), before);
  assert.deepEqual(names(library), ['Badge']);
  const blocked = Library.create(() => {
    throw new Error('blocked');
  });
  assert.deepEqual([blocked.list(), blocked.damaged(), blocked.add('A', PAGE)], [[], false, { error: Library.FULL }]);
});

test('puts aside what it can’t read instead of losing it', () => {
  const good = { id: 'x', rev: 1, name: 'A', project: SvgWrite.projectOf(PAGE), created: DATE, updated: DATE };
  for (const [raw, left] of [
    ['{', 0], ['null', 0], ['{"version":9,"drawings":[]}', 0],
    [JSON.stringify({ version: 1, drawings: [null, good, { ...good, name: 1 }, { ...good, rev: 'x' }, { ...good, project: 'x' }] }), 1],
  ]) {
    const { library, storage } = start(fakeStorage({ [Library.KEY]: raw }));
    assert.deepEqual([library.list().length, library.damaged()], [left, true], raw);
    library.add('New', PAGE);
    assert.equal(storage.items.get('svgstudio.drawings-damaged'), raw);
    assert.deepEqual([library.list().length, library.damaged()], [left + 1, false]);
  }
  const broken = { ...good, id: 'y', project: { ...good.project, document: {} } };
  const { library } = start(fakeStorage({ [Library.KEY]: JSON.stringify({ version: 1, drawings: [good, broken] }) }));
  assert.equal(Library.docOf(library.get('y')), null);
  const { count, left, text } = library.exportFile();
  assert.deepEqual([count, left, Library.parseFile(text).entries.length], [1, 1, 1]);
});

test('exports everything and imports it again', () => {
  const { library } = start();
  library.add('Badge', BADGE);
  library.add('Empty', PAGE);
  const { text } = library.exportFile();
  assert.doesNotMatch(text, /"rev"|"id1"/);
  const { library: other } = start();
  other.add('Badge', PAGE);
  assert.deepEqual(other.importFile(`\ufeff${text}`), { count: 2, renamed: 1 });
  assert.deepEqual(names(other), ['Empty', 'Badge (2)', 'Badge']);
  assert.deepEqual(Library.docOf(other.list()[1]), BADGE);
  assert.equal(other.list()[1].created, library.list()[1].created);
});

test('refuses a file with any mistake, as a whole', () => {
  const good = { name: 'A', project: SvgWrite.projectOf(BADGE), created: DATE, updated: DATE };
  const file = (...drawings) => ({ app: 'SVGStudio', version: 1, drawings });
  const withRect = (properties) => ({ ...good, project: { ...good.project, document: { ...BADGE, children: [{ ...BADGE.children[3], ...properties }] } } });
  assert.equal(Library.parseFile(JSON.stringify(file(good, withRect({})))).entries.length, 2);
  const deep = `{"app":"SVGStudio","version":1,"drawings":[${'['.repeat(200_000)}${']'.repeat(200_000)}]}`;
  for (const [name, given] of Object.entries({
    'not JSON': '{', deep, null: null, list: [], 'a project': good.project, 'another app': { ...file(good), app: 'RegexLab' }, 'no list': { ...file(), drawings: {} },
    newer: { ...file(good), version: 2 }, 'version text': { ...file(good), version: '1' }, 'extra part': { ...file(good), extra: 1 },
    'too many': file(...Array(501).fill(good)),
    'not an object': file(good, null), 'extra field': file(good, { ...good, id: 'x' }), 'no date': file(good, { ...good, created: undefined }), 'bad date': file({ ...good, updated: '2026-13-01T00:00:00Z' }),
    'blank name': file({ ...good, name: ' ' }), 'long name': file({ ...good, name: 'a'.repeat(101) }), 'name number': file({ ...good, name: 1 }),
    'project text': file({ ...good, project: 'x' }), 'project version': file({ ...good, project: { ...good.project, version: 99 } }),
    'unknown property': file(good, withRect({ onclick: 'x' })), 'bad color': file(withRect({ fill: 'url(javascript:x)' })), 'not a number': file(withRect({ width: '1' })),
    'bad id': file(withRect({ id: '__proto__' })), prototype: `{"app":"SVGStudio","version":1,"drawings":[],"__proto__":{}}`,
    'too large': ' '.repeat(Library.MAX_FILE + 1),
  })) {
    const { library, storage } = start();
    const result = library.importFile(typeof given === 'string' ? given : JSON.stringify(given));
    assert.ok(result.error, name);
    assert.equal(storage.items.size, 0, name);
  }
  assert.match(Library.parseFile(JSON.stringify(file(good, withRect({ width: -1 })))).error, /drawing 2 in the file is not valid \(rect: width/);
  const { library } = start();
  assert.deepEqual(library.importFile(JSON.stringify(file(...Array(500).fill(good)))), { count: 500, renamed: 499 });
  assert.match(library.add('B', PAGE).error, /at most 500/);
  assert.match(library.importFile(JSON.stringify(file(good))).error, /at most 500/);
  assert.equal(library.list().length, 500);
});
