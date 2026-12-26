'use strict';

// The saved drawings, in localStorage under one key. Every change starts from
// what is stored now, so that two open pages don't undo each other's work. A
// change that can't be stored is not made, and says so. No DOM.
//
// A drawing is { id, rev, name, project, created, updated }, with the project as
// SvgWrite makes it. `rev` goes up with every change: a page that knows an older
// one has missed what another page saved.
const Library = (() => {
  const KEY = 'svgstudio.drawings';
  const DAMAGED_KEY = 'svgstudio.drawings-damaged';
  const APP = 'SVGStudio';
  const VERSION = 1;
  const MAX_DRAWINGS = 500;
  const MAX_FILE = 20 * 1024 * 1024;
  const MAX_NAME = 100;

  const FULL = 'This browser’s storage is full or turned off, so nothing was changed. Export your drawings, or delete some.';
  const TOO_MANY = `There can be at most ${MAX_DRAWINGS} saved drawings.`;
  const NOT_A_FILE = 'This is not a file with exported drawings.';

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isName = (value) => typeof value === 'string' && value.length <= MAX_NAME && value.trim() !== '';
  const isDate = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
  const hasOnly = (value, keys) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

  // The document of a drawing, or null when it is damaged.
  function docOf(entry) {
    try {
      return SvgWrite.readProject(entry.project);
    } catch (error) {
      if (!(error instanceof SvgDoc.DocError)) throw error;
      return null;
    }
  }

  // The name, or with " (2)" or a higher number when it is taken.
  function freeName(name, taken) {
    const used = new Set(taken);
    if (!used.has(name)) return name;
    const base = name.replace(/ \(\d+\)$/, '');
    for (let number = 2; ; number++) {
      const ending = ` (${number})`;
      const next = base.slice(0, MAX_NAME - ending.length) + ending;
      if (!used.has(next)) return next;
    }
  }

  // Reads an exported file. Returns { entries } or { error }: a file with any
  // mistake is refused as a whole.
  function parseFile(text) {
    if (text.length > MAX_FILE) return { error: 'The file is over the 20 MB limit.' };
    let file;
    try {
      file = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch {
      return { error: NOT_A_FILE };
    }
    if (!isObject(file) || file.app !== APP || !Array.isArray(file.drawings)) return { error: NOT_A_FILE };
    if (Number.isInteger(file.version) && file.version > VERSION) return { error: 'This file was made by a newer version of SVGStudio.' };
    if (file.version !== VERSION || !hasOnly(file, ['app', 'version', 'drawings'])) return { error: 'This file is damaged, so nothing was imported.' };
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
        entries.push({ name: name.trim(), project: SvgWrite.projectOf(SvgWrite.readProject(given.project)), created, updated });
      } catch (error) {
        if (!(error instanceof SvgDoc.DocError)) throw error;
        return fail(error.message);
      }
    }
    return { entries };
  }

  // getStorage() returns localStorage, or throws. `now` and `newId` can be
  // replaced in tests.
  function create(getStorage, { now = () => new Date().toISOString(), newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-') } = {}) {
    let last = { raw: null, result: { entries: [], damaged: false } }; // Reading it takes a while.

    // Whether something is a saved drawing. What is drawn in it is only checked
    // when it is opened.
    const isEntry = (entry) =>
      isObject(entry) && typeof entry.id === 'string' && Number.isSafeInteger(entry.rev) && isName(entry.name) && isObject(entry.project) && isDate(entry.created) && isDate(entry.updated);

    // Returns { entries, damaged }: `damaged` when something stored could not be
    // read.
    function read() {
      let raw;
      try {
        raw = getStorage().getItem(KEY);
      } catch {
        raw = null;
      }
      if (raw === last.raw) return last.result;
      let result = { entries: [], damaged: raw !== null };
      try {
        const { version, drawings } = JSON.parse(raw) ?? {};
        if (version === VERSION && Array.isArray(drawings)) {
          const entries = drawings.filter(isEntry);
          result = { entries, damaged: entries.length < drawings.length };
        }
      } catch {
        // Not JSON.
      }
      last = { raw, result };
      return result;
    }

    // Changes the list with change(entries), which returns { entries, … }, or
    // something else to change nothing. Adds an error when it can't be stored.
    function update(change) {
      const { entries, damaged } = read();
      const { raw } = last;
      const result = change(entries);
      if (!result.entries) return result;
      if (result.entries.length > MAX_DRAWINGS) return { error: TOO_MANY };
      try {
        const storage = getStorage();
        // What can't be read is put aside, not overwritten.
        if (damaged) storage.setItem(DAMAGED_KEY, raw);
        storage.setItem(KEY, JSON.stringify({ version: VERSION, drawings: result.entries }));
      } catch {
        return { error: FULL };
      }
      return result;
    }

    const namesOf = (entries, except) => entries.filter(({ id }) => id !== except).map(({ name }) => name);
    const cleanName = (name) => name.trim().slice(0, MAX_NAME).trim() || 'Untitled';
    const GONE = { isGone: true, error: 'This drawing is no longer saved.' };

    const change = (id, edit) =>
      update((entries) => {
        const at = entries.findIndex((entry) => entry.id === id);
        if (at < 0) return GONE;
        const edited = edit(entries[at], entries);
        if (!edited.id) return edited;
        const entry = { ...edited, rev: entries[at].rev + 1, updated: now() };
        return { entries: entries.with(at, entry), entry };
      });

    const fresh = (name, project) => ({ id: newId(), rev: 1, name, project, created: now(), updated: now() });

    return {
      list: () => read().entries,
      damaged: () => read().damaged,
      get: (id) => read().entries.find((entry) => entry.id === id) ?? null,
      // Each returns { entry } or { error }.
      add: (name, doc) =>
        update((entries) => {
          const entry = fresh(freeName(cleanName(name), namesOf(entries)), SvgWrite.projectOf(doc));
          return { entries: [entry, ...entries], entry };
        }),
      // Saves over the version `rev`. When there is a newer one, nothing is
      // changed and it returns { conflict: true }.
      save: (id, rev, name, doc) =>
        change(id, (entry, entries) =>
          entry.rev === rev ? { ...entry, name: freeName(cleanName(name), namesOf(entries, id)), project: SvgWrite.projectOf(doc) } : { conflict: true },
        ),
      rename: (id, name) => change(id, (entry, entries) => ({ ...entry, name: freeName(cleanName(name), namesOf(entries, id)) })),
      duplicate: (id) =>
        update((entries) => {
          const at = entries.findIndex((entry) => entry.id === id);
          if (at < 0) return GONE;
          const entry = fresh(freeName(entries[at].name, namesOf(entries)), entries[at].project);
          return { entries: entries.toSpliced(at + 1, 0, entry), entry };
        }),
      // Returns { entry, at } for restore().
      remove: (id) =>
        update((entries) => {
          const at = entries.findIndex((entry) => entry.id === id);
          return at < 0 ? GONE : { entries: entries.toSpliced(at, 1), entry: entries[at], at };
        }),
      restore: ({ entry, at }) =>
        update((entries) => {
          if (entries.some(({ id }) => id === entry.id)) return { error: 'It is already back.' };
          const back = { ...entry, name: freeName(entry.name, namesOf(entries)) };
          return { entries: entries.toSpliced(at, 0, back), entry: back };
        }),
      // Returns { count, renamed } or { error }.
      importFile(text) {
        const { entries: added, error } = parseFile(text);
        if (error) return { error };
        let renamed = 0;
        const result = update((entries) => {
          if (entries.length + added.length > MAX_DRAWINGS) return { error: `Nothing was imported. ${TOO_MANY}` };
          const names = namesOf(entries);
          const made = added.map((entry) => {
            const name = freeName(entry.name, names);
            if (name !== entry.name) renamed++;
            names.push(name);
            return { id: newId(), rev: 1, ...entry, name };
          });
          return { entries: [...made, ...entries] };
        });
        return result.error ? result : { count: added.length, renamed };
      },
      // Returns { text, count, left }, where `left` counts damaged drawings that
      // would make the file unusable.
      exportFile() {
        const { entries } = read();
        const drawings = entries.flatMap((entry) => {
          const doc = docOf(entry);
          return doc ? [{ name: entry.name, project: SvgWrite.projectOf(doc), created: entry.created, updated: entry.updated }] : [];
        });
        return { text: `${JSON.stringify({ app: APP, version: VERSION, drawings })}\n`, count: drawings.length, left: entries.length - drawings.length };
      },
    };
  }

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

  return { KEY, MAX_FILE, MAX_DRAWINGS, MAX_NAME, FULL, isName, docOf, parseFile, create, search, compare };
})();
