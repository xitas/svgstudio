'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const zlib = require('node:zlib');
const { loadEditor } = require('./helpers.js');

const { Share, Example, SvgDoc, SvgWrite } = loadEditor('Library', 'Share');

const WORK = { name: 'Badge 😀 "x"', doc: SvgDoc.update(Example.create(), ['e2'], { visible: false, locked: true }).doc };
const PAGE = 'https://example.org/svgstudio/?a=1#old';

// Data as encode() makes it, but from any bytes.
function pack(content, { version = 1, crc, compress = zlib.deflateRawSync } = {}) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(typeof content === 'string' ? content : JSON.stringify(content));
  const head = Buffer.alloc(5);
  head[0] = version;
  head.writeUInt32BE(crc ?? zlib.crc32(bytes), 1);
  return Buffer.concat([head, compress(bytes)]).toString('base64url');
}

test('a link holds the whole drawing and reads back the same', async () => {
  const link = await Share.create(PAGE, WORK);
  assert.match(link, /^https:\/\/example\.org\/svgstudio\/#s1=[\w-]+$/);
  assert.deepEqual(await Share.decode(Share.fromHash(new URL(link).hash)), WORK);
  const bytes = Buffer.from(link.split('#s1=')[1], 'base64url');
  assert.equal(bytes[0], 1);
  assert.equal(bytes.readUInt32BE(1), zlib.crc32(zlib.inflateRawSync(bytes.subarray(5))));
});

test('a link from a file on disk points to the public page', async () => {
  const link = await Share.create('file:///C:/Users/someone/index.html', WORK);
  assert.ok(link.startsWith('https://xitas.github.io/svgstudio/#s1='));
  assert.ok(!link.includes('someone'));
});

test('says when a drawing is too long for a link', async () => {
  // Random letters, so that compressing does not help.
  const text = (size) => ({ ...WORK, doc: SvgDoc.add(WORK.doc, SvgDoc.createElement('text', { content: randomBytes(size).toString('base64') })).doc });
  assert.equal(await Share.create(PAGE, text(30_000)), null);
  assert.ok((await Share.create(PAGE, text(15_000))).length <= Share.MAX_LINK);
  assert.equal(await Share.create(PAGE, { ...WORK, doc: SvgDoc.add(WORK.doc, SvgDoc.createElement('text', { content: 'x'.repeat(3 * 1024 * 1024) })).doc }), null);
});

test('finds the data in an address', () => {
  assert.equal(Share.fromHash('#s1=abc'), 'abc');
  for (const hash of ['', '#', '#s2=abc', '#xs1=abc', 's1=abc']) assert.equal(Share.fromHash(hash), null);
});

test('refuses anything damaged or made up', async () => {
  const project = SvgWrite.projectOf(WORK.doc);
  const good = { name: 'a', project };
  const data = pack(good);
  assert.equal((await Share.decode(data)).name, 'a');
  const withRect = (properties) => pack({ name: 'a', project: { ...project, document: { ...WORK.doc, children: [{ ...WORK.doc.children[3], ...properties }] } } });
  assert.ok(await Share.decode(withRect({})));
  for (const [name, value] of Object.entries({
    empty: '',
    short: data.slice(0, 6),
    'cut off': data.slice(0, -3),
    'with other characters': `${data.slice(0, 10)}+${data.slice(11)}`,
    'with padding': `${data}==`,
    'with a space': `${data} `,
    changed: data.slice(0, 12) + (data[12] === 'A' ? 'B' : 'A') + data.slice(13),
    'wrong checksum': pack(good, { crc: 1 }),
    'other compression': pack(good, { compress: zlib.gzipSync }),
    'a bomb': pack(Buffer.alloc(20 * 1024 * 1024)),
    'over 32,000 characters': 'A'.repeat(32_001),
    'not UTF-8': pack(Buffer.from([0x22, 0xff, 0x22])),
    'not JSON': pack('{'),
    null: pack('null'),
    'a list': pack([good]),
    'unknown part': pack({ ...good, z: 1 }),
    'no name': pack({ project }),
    'blank name': pack({ name: ' ', project }),
    'long name': pack({ name: 'a'.repeat(101), project }),
    'no project': pack({ name: 'a', project: null }),
    'another app': pack({ name: 'a', project: { ...project, app: 'Other' } }),
    'unknown property': withRect({ onclick: 'x' }),
    'bad number': withRect({ width: -1 }),
    'bad color': withRect({ fill: 'url(javascript:x)' }),
    'bad id': withRect({ id: '__proto__' }),
  })) {
    await assert.rejects(Share.decode(value), { message: Share.DAMAGED }, name);
  }
  await assert.rejects(Share.decode(pack(good, { version: 2 })), /newer version/);
  await assert.rejects(Share.decode(pack({ name: 'a', project: { ...project, version: 99 } })), /newer version/);
});
