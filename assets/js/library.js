'use strict';

// The saved drawings, in the database of store.js. Every change reads what is
// stored and writes in one go, so that two open pages can't undo each other's work.
// A change that can't be stored is not made, and says so. No DOM.
//
// The list has an entry for each drawing: { id, rev, name, created, updated, size }.
// `rev` goes up with every change: a page that knows an older one has missed what
// another page saved. The drawing itself is kept apart, as the text of its project,
// and is only read when it is needed. `size` is the bytes of that text.
const Library = (() => {
  const LIST = 'list';
  const UNREADABLE = 'unreadable';
  const OLD_KEY = 'svgstudio.drawings'; // In localStorage, where they were at first.
  const APP = 'SVGStudio';
  const TYPE = 'library';
  const VERSION = 2; // Of exported files. Version 1 had no type, and .json as its extension.
  const MAX_DRAWINGS = 2000;
  const MAX_SIZE = 200_000_000; // Bytes of all drawings.
  const MAX_FILE = 210_000_000; // So that a file with all of them can be imported.
  const MAX_NAME = 100;
  const LOW_SPACE = 50_000_000;

  const FULL = 'This browser has no more room for drawings, so nothing was changed. Delete some, or export them first.';
  const BLOCKED = 'This browser doesn’t let the app store drawings, so nothing was changed. Export them to keep them.';
  const TOO_MANY = `There can be at most ${MAX_DRAWINGS.toLocaleString('en')} saved drawings.`;
  const TOO_BIG = `The saved drawings can take at most ${MAX_SIZE / 1e6} MB together.`;
  const FILE_TOO_BIG = `The file is over the ${MAX_FILE / 1e6} MB limit.`;
  const ONE_DRAWING = 'This file has a single drawing. Open it with “Import SVG” at the top of the page.';
  const NOT_A_FILE = 'This is not a file with exported drawings.';

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isName = (value) => typeof value === 'string' && value.length <= MAX_NAME && value.trim() !== '';
  const isDate = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
  const hasOnly = (value, keys) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

  const textOf = (doc) => JSON.stringify(SvgWrite.projectOf(doc));
  const sizeOf = (text) => new TextEncoder().encode(text).length;
  const totalOf = (entries) => entries.reduce((sum, { size }) => sum + size, 0);

  // The document in the text of a project, or null when it is damaged.
  function docOf(text) {
    try {
      return SvgWrite.readProject(JSON.parse(text));
    } catch (error) {
      if (!(error instanceof SvgDoc.DocError || error instanceof SyntaxError)) throw error;
      return null;
    }
  }

  // The name, or with " (2)" or a higher number when it is taken.
  function freeName(name, taken) {
    const used = taken instanceof Set ? taken : new Set(taken);
    if (!used.has(name)) return name;
    const base = name.replace(/ \(\d+\)$/, '');
    for (let number = 2; ; number++) {
      const ending = ` (${number})`;
      const next = base.slice(0, MAX_NAME - ending.length) + ending;
      if (!used.has(next)) return next;
    }
  }

  // Whether something in localStorage was a saved drawing. What is drawn in it is
  // only checked when it is opened.
  const isOldEntry = (entry) =>
    isObject(entry) && typeof entry.id === 'string' && Number.isSafeInteger(entry.rev) && isName(entry.name) && isObject(entry.project) && isDate(entry.created) && isDate(entry.updated);

  // Reads an exported file. Returns { entries } or { error }: a file with any
  // mistake is refused as a whole.
  function parseFile(text) {
    if (text.length > MAX_FILE) return { error: FILE_TOO_BIG };
    let file;
    try {
      file = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch {
      return { error: NOT_A_FILE };
    }
    if (isObject(file) && file.app === APP && Object.hasOwn(file, 'document')) return { error: ONE_DRAWING };
    if (!isObject(file) || file.app !== APP || !Array.isArray(file.drawings)) return { error: NOT_A_FILE };
    if (Number.isInteger(file.version) && file.version > VERSION) return { error: 'This file was made by a newer version of SVGStudio.' };
    const isRight = file.version === 1 ? hasOnly(file, ['app', 'version', 'drawings']) : file.version === VERSION && file.type === TYPE && hasOnly(file, ['type', 'app', 'version', 'drawings']);
    if (!isRight) return { error: 'This file is damaged, so nothing was imported.' };
    if (file.drawings.length > MAX_DRAWINGS) return { error: TOO_MANY };
    const entries = [];
    for (const [i, given] of file.drawings.entries()) {
      const fail = (what) => ({ error: `Nothing was imported: drawing ${i + 1} in the file is not valid (${what}).` });
      if (!isObject(given)) return fail('it is not a drawing');
      if (!hasOnly(given, ['name', 'project', 'created', 'updated'])) return fail('missing or unknown parts');
      const { name, created, updated } = given;
      if (!isName(name)) return fail('the name');
      if (!isDate(created) || !isDate(updated)) return fail('a date');
      try {
        entries.push({ name: name.trim(), text: textOf(SvgWrite.readProject(given.project)), created, updated });
      } catch (error) {
        if (!(error instanceof SvgDoc.DocError)) throw error;
        return fail(error.message);
      }
    }
    return { entries };
  }

  // onChange() is called after a change is stored, to tell other tabs. `now` and
  // `newId` can be replaced in tests.
  function create(store, { onChange = () => {}, now = () => new Date().toISOString(), newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-') } = {}) {
    let known = []; // The list as it was read last.
    let isKnown = false;

    // Reads the list again, after another tab changed it.
    async function refresh() {
      try {
        known = (await store.read(['library'], (tx) => tx.get('library', LIST))) ?? [];
        isKnown = true;
      } catch {
        // It stays as it was.
      }
    }

    // Changes the list with change(entries, tx). That returns { entries, … }, with
    // the `texts` to store and the ids that are `gone`, or something else to change
    // nothing. Resolves to the same without the texts, or to { error }.
    async function update(change) {
      let result;
      try {
        result = await store.run(['library', 'projects'], async (tx) => {
          const before = (await tx.get('library', LIST)) ?? [];
          const { texts = [], gone = [], ...made } = await change(before, tx);
          if (!made.entries) return made;
          if (made.entries.length > MAX_DRAWINGS) return { error: TOO_MANY };
          if (totalOf(made.entries) > Math.max(MAX_SIZE, totalOf(before))) return { error: TOO_BIG };
          for (const [id, text] of texts) tx.put('projects', id, text);
          for (const id of gone) tx.remove('projects', id);
          tx.put('library', LIST, made.entries);
          return made;
        });
      } catch (error) {
        return { error: error?.name === 'QuotaExceededError' ? FULL : BLOCKED };
      }
      if (result.entries) {
        known = result.entries;
        isKnown = true;
        onChange();
      }
      return result;
    }

    const namesOf = (entries, except) => entries.filter(({ id }) => id !== except).map(({ name }) => name);
    const cleanName = (name) => name.trim().slice(0, MAX_NAME).trim() || 'Untitled';
    const GONE = { isGone: true, error: 'This drawing is no longer saved.' };
    const LOST = { error: 'This drawing can’t be read.' };

    const change = (id, edit) =>
      update((entries) => {
        const at = entries.findIndex((entry) => entry.id === id);
        if (at < 0) return GONE;
        const { texts, ...edited } = edit(entries[at], entries);
        if (!edited.id) return edited;
        const entry = { ...edited, rev: entries[at].rev + 1, updated: now() };
        return { entries: entries.with(at, entry), entry, texts };
      });

    const fresh = (name, text) => ({ id: newId(), rev: 1, name, created: now(), updated: now(), size: sizeOf(text) });

    // Moves the drawings that were saved in localStorage. They are only removed
    // there after they were read back from the database. An older version of the
    // page, still open in a tab, may save there again: then what is newer is taken
    // over the next time. Returns { moved, isDamaged } or { error }.
    async function migrate(getStorage) {
      let raw = null;
      try {
        raw = getStorage().getItem(OLD_KEY);
      } catch {
        // Nothing can be there.
      }
      if (raw === null) return { moved: 0, isDamaged: false };
      let old = [];
      let isDamaged = true;
      try {
        const { version, drawings } = JSON.parse(raw) ?? {};
        if (version === 1 && Array.isArray(drawings)) {
          old = drawings.filter(isOldEntry);
          isDamaged = old.length < drawings.length;
        }
      } catch {
        // Not JSON.
      }
      const texts = new Map();
      const result = await update((entries, tx) => {
        const next = [...entries];
        const names = new Set(namesOf(entries));
        const added = [];
        for (const { id, rev, name, project, created, updated } of old) {
          const at = next.findIndex((entry) => entry.id === id);
          if (at >= 0 && next[at].rev >= rev) continue;
          const text = JSON.stringify(project);
          texts.set(id, text);
          const entry = { id, rev, name, created, updated, size: sizeOf(text) };
          if (at >= 0) next[at] = { ...entry, name: next[at].name };
          else {
            entry.name = freeName(name, names);
            names.add(entry.name);
            added.push(entry);
          }
        }
        if (isDamaged) tx.put('library', UNREADABLE, raw);
        return { entries: [...added, ...next], texts };
      });
      if (result.error) return { error: result.error };
      try {
        const isThere = await store.read(['library', 'projects'], async (tx) => {
          const ids = new Set(((await tx.get('library', LIST)) ?? []).map(({ id }) => id));
          for (const [id, text] of texts) if (!ids.has(id) || (await tx.get('projects', id)) !== text) return false;
          return true;
        });
        // Not when another tab saved there in the meantime.
        if (isThere && getStorage().getItem(OLD_KEY) === raw) getStorage().removeItem(OLD_KEY);
      } catch {
        // The old ones stay, and are compared again the next time.
      }
      return { moved: texts.size, isDamaged };
    }

    // One drawing as { entry, doc }, straight from the database. No entry when it is
    // gone, and no doc when it can't be read.
    async function open(id) {
      try {
        const [entries, text] = await store.read(['library', 'projects'], async (tx) => [(await tx.get('library', LIST)) ?? [], await tx.get('projects', id)]);
        const entry = entries.find((one) => one.id === id) ?? null;
        return { entry, doc: entry && docOf(text) };
      } catch {
        return { entry: known.find((one) => one.id === id) ?? null, doc: null };
      }
    }

    return {
      refresh,
      migrate,
      open,
      // As of the last change or refresh().
      list: () => known,
      get: (id) => known.find((entry) => entry.id === id) ?? null,
      size: () => totalOf(known),
      isKnown: () => isKnown,
      // Each resolves to { entry } or { error }.
      add: (name, doc) =>
        update((entries) => {
          const text = textOf(doc);
          const entry = fresh(freeName(cleanName(name), namesOf(entries)), text);
          return { entries: [entry, ...entries], entry, texts: [[entry.id, text]] };
        }),
      // Saves over the version `rev`. When there is a newer one, nothing is
      // changed and it resolves to { conflict: true }.
      save: (id, rev, name, doc) =>
        change(id, (entry, entries) => {
          if (entry.rev !== rev) return { conflict: true };
          const text = textOf(doc);
          return { ...entry, name: freeName(cleanName(name), namesOf(entries, id)), size: sizeOf(text), texts: [[id, text]] };
        }),
      rename: (id, name) => change(id, (entry, entries) => ({ ...entry, name: freeName(cleanName(name), namesOf(entries, id)) })),
      duplicate: (id) =>
        update(async (entries, tx) => {
          const at = entries.findIndex((entry) => entry.id === id);
          if (at < 0) return GONE;
          const text = await tx.get('projects', id);
          if (typeof text !== 'string') return LOST;
          const entry = fresh(freeName(entries[at].name, namesOf(entries)), text);
          return { entries: entries.toSpliced(at + 1, 0, entry), entry, texts: [[entry.id, text]] };
        }),
      // Resolves to { entry, at, text } for restore().
      remove: (id) =>
        update(async (entries, tx) => {
          const at = entries.findIndex((entry) => entry.id === id);
          return at < 0 ? GONE : { entries: entries.toSpliced(at, 1), entry: entries[at], at, text: await tx.get('projects', id), gone: [id] };
        }),
      restore: ({ entry, at, text }) =>
        update((entries) => {
          if (entries.some(({ id }) => id === entry.id)) return { error: 'It is already back.' };
          const back = { ...entry, name: freeName(entry.name, namesOf(entries)) };
          return { entries: entries.toSpliced(at, 0, back), entry: back, texts: text === undefined ? [] : [[entry.id, text]] };
        }),
      // Resolves to { count, renamed } or { error }.
      async importFile(source) {
        const { entries: added, error } = parseFile(source);
        if (error) return { error };
        let renamed = 0;
        const result = await update((entries) => {
          if (entries.length + added.length > MAX_DRAWINGS) return { error: `Nothing was imported. ${TOO_MANY}` };
          renamed = 0;
          const names = new Set(namesOf(entries));
          const texts = [];
          const made = added.map(({ name: wanted, text, created, updated }) => {
            const name = freeName(wanted, names);
            if (name !== wanted) renamed++;
            names.add(name);
            const entry = { id: newId(), rev: 1, name, created, updated, size: sizeOf(text) };
            texts.push([entry.id, text]);
            return entry;
          });
          return { entries: [...made, ...entries], texts };
        });
        return result.error ? { error: result.error } : { count: added.length, renamed };
      },
      // Resolves to { parts, count, left }: the file in parts, as one text could be
      // too long, and how many drawings can't be read, which would make the file
      // unusable.
      async exportFile() {
        await refresh();
        const parts = [];
        let left = 0;
        for (const { id } of known) {
          const { entry, doc } = await open(id);
          if (!doc) left++;
          else parts.push(`${parts.length ? ',' : ''}{"name":${JSON.stringify(entry.name)},"project":${textOf(doc)},"created":"${entry.created}","updated":"${entry.updated}"}`);
        }
        const count = parts.length;
        return { parts: [`{"type":"${TYPE}","app":"${APP}","version":${VERSION},"drawings":[`, ...parts, ']}\n'], count, left };
      },
    };
  }

  // Whether the browser may really delete the drawings: it was asked to keep them
  // and refused, and there is little room left for it, in bytes.
  const isAtRisk = ({ isRefused, free, quota }) => isRefused && (free < LOW_SPACE || free < quota / 10);

  // The drawings whose name has every word of the query.
  function search(entries, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
  }

  // What a page should do about a drawing it has open, from the version it knows
  // and what is saved now (null for nothing): 'nothing', 'gone' or 'conflict'.
  function compare(known, saved) {
    if (!known) return 'nothing';
    if (!saved) return 'gone';
    return saved.rev === known.rev ? 'nothing' : 'conflict';
  }

  return { OLD_KEY, MAX_FILE, MAX_SIZE, MAX_DRAWINGS, MAX_NAME, FULL, BLOCKED, TOO_BIG, FILE_TOO_BIG, isName, docOf, parseFile, create, search, compare, isAtRisk };
})();
