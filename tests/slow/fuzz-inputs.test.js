'use strict';

// Share links, files and edited code with random damage. Everything is either
// read as a valid drawing or refused with a message, never an unexpected error.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { loadEditor } = require('../unit/helpers.js');
const { SEED, drawings } = require('../random-drawings.js');

const modules = loadEditor('Library', 'Share', 'CodeEdit');
const { CodeEdit, Example, Library, Share, SvgDoc, SvgWrite } = modules;
const ROUNDS = 6000;
const DATE = '2026-01-02T03:04:05.678Z';
const VALUES = [null, true, false, 0, -1, 1e999, 1e21, 0.1, '', 'x', 'none', '#fff', 'url(javascript:x)', '<script>x</script>', [], {}, [[]], ['M', 0, 0], '__proto__', { gradient: 'g1' }, { gradient: '__proto__' }, 'e1', '\ud800'];
const KEYS = ['onclick', '__proto__', 'constructor', 'id', 'type', 'children', 'href', 'toString'];

function repeat(round, use) {
  for (let i = 0; i < round; i++) {
    const tools = drawings(modules, SEED + i);
    use(tools, `round ${i} of seed ${SEED}`);
  }
}

// Changes a few places somewhere in a copy of plain data.
function damage(value, { random, pick, chance }) {
  const text = JSON.stringify(value);
  const copy = JSON.parse(text);
  for (let count = 1 + Math.floor(random() * 3); count > 0; count--) {
    let at = copy;
    for (;;) {
      const key = pick(Object.keys(at));
      const inner = at[key];
      if (inner !== null && typeof inner === 'object' && Object.keys(inner).length && chance(0.85)) {
        at = inner;
        continue;
      }
      if (chance(0.6)) at[key] = structuredClone(pick(VALUES));
      else if (chance(0.5)) delete at[key];
      else if (!Array.isArray(at)) Object.defineProperty(at, pick(KEYS), { value: structuredClone(pick(VALUES)), enumerable: true, configurable: true, writable: true });
      break;
    }
    if (!Object.keys(copy).length) break;
  }
  return copy;
}

// Cuts, repeats and changes pieces of a text.
function damageText(text, { random, pick }) {
  const from = Math.floor(random() * text.length);
  const to = Math.min(text.length, from + Math.floor(random() ** 3 * 100));
  return text.slice(0, from) + pick(['', pick(['"', '{', '}', '[', ']', ',', '\0', '-', '_', 'A', '😀']), text.slice(from, to).repeat(2)]) + text.slice(to);
}

const isWhole = (doc, where) => assert.deepEqual(SvgDoc.validate(JSON.parse(JSON.stringify(doc))), doc, where);

test(`damaged project files (seed ${SEED})`, () => {
  let readable = 0;
  repeat(ROUNDS, (tools, where) => {
    const doc = tools.chance(0.5) ? tools.document() : Example.create();
    const project = { type: 'project', ...SvgWrite.projectOf(doc), ...(tools.chance(0.3) && { version: 1 }) };
    const text = tools.chance(0.8) ? JSON.stringify(damage(project, tools)) : damageText(JSON.stringify(project), tools);
    try {
      isWhole(SvgWrite.fromProject(text), where);
      readable++;
    } catch (error) {
      if (!(error instanceof SvgDoc.DocError)) throw Object.assign(error, { message: `${error.message}\n${where}: ${text.slice(0, 2000)}` });
    }
  });
  assert.ok(readable > 0 && readable < ROUNDS, `${readable} could be read`);
});

test(`damaged files with saved drawings (seed ${SEED})`, () => {
  let readable = 0;
  repeat(ROUNDS / 2, (tools, where) => {
    const drawing = () => ({ name: tools.pick(['A', '<b>B</b>', '😀']), project: SvgWrite.projectOf(tools.chance(0.5) ? tools.document() : Example.create()), created: DATE, updated: DATE });
    const file = { type: 'library', app: 'SVGStudio', version: 2, drawings: [drawing(), drawing()] };
    const text = tools.chance(0.8) ? JSON.stringify(damage(file, tools)) : damageText(JSON.stringify(file), tools);
    const { entries, error } = Library.parseFile(text);
    assert.equal(typeof (error ?? entries), entries ? 'object' : 'string', where);
    for (const { name, text: stored } of entries ?? []) {
      assert.ok(name && name.length <= 100, where);
      isWhole(SvgWrite.readProject(JSON.parse(stored)), where);
      readable++;
    }
  });
  assert.ok(readable > 0, 'none could be read');
});

test(`damaged share links (seed ${SEED})`, async () => {
  const good = Share.fromHash(new URL(await Share.create('https://example.org/', { name: 'Badge', doc: Example.create() })).hash);
  // The right checksum around the wrong content.
  const pack = (content) => {
    const bytes = Buffer.from(JSON.stringify(content));
    const head = Buffer.alloc(5);
    head[0] = 1;
    head.writeUInt32BE(zlib.crc32(bytes), 1);
    return Buffer.concat([head, zlib.deflateRawSync(bytes)]).toString('base64url');
  };
  const whole = { name: 'Badge', project: SvgWrite.projectOf(Example.create()) };
  let readable = 0;
  for (let i = 0; i < ROUNDS / 2; i++) {
    const tools = drawings(modules, SEED + i);
    const data = tools.chance(0.5) ? pack(damage(whole, tools)) : damageText(good, tools);
    const where = `round ${i} of seed ${SEED}: ${data.slice(0, 2000)}`;
    try {
      const { name, doc } = await Share.decode(data);
      assert.ok(name.trim(), where);
      isWhole(doc, where);
      readable++;
    } catch (error) {
      assert.ok(error.message === Share.DAMAGED || /newer version/.test(error.message), `${error.stack}\n${where}`);
    }
  }
  assert.ok(readable > 0 && readable < ROUNDS / 2, `${readable} could be read`);
});

test(`damaged code while it is edited (seed ${SEED})`, () => {
  let readable = 0;
  repeat(ROUNDS / 2, (tools, where) => {
    const before = tools.chance(0.5) ? tools.document() : Example.create();
    const options = { decimals: tools.pick([0, 1, 2, 3]) };
    let text = CodeEdit.write(before, options);
    for (let count = 1 + Math.floor(tools.random() * 2); count > 0; count--) text = damageText(text, tools);
    let result;
    try {
      result = CodeEdit.read(text, before, options);
    } catch (error) {
      error.message += `\n${where}, ${options.decimals} decimals:\n${CodeEdit.write(before, options)}\n->\n${text}`;
      throw error;
    }
    const { doc, error, line } = result;
    if (error) {
      assert.equal(doc, null, where);
      assert.ok(line === null || line >= 1, where);
      return;
    }
    isWhole(doc, where);
    readable++;
  });
  assert.ok(readable > ROUNDS / 50, `only ${readable} could be read`);
});
