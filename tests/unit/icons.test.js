'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { ROOT } = require('./helpers.js');
const { build, DARK } = require('../../tools/make-icons.js');

const FOLDER = path.join(ROOT, 'assets', 'icons');
const SIZES = { 'favicon-32.png': 32, 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512 };
const committed = (name) => fs.readFileSync(path.join(FOLDER, name));

// Reads a PNG file as the tool writes it: RGBA without filters.
function readPng(bytes) {
  assert.equal(bytes.toString('latin1', 0, 8), '\x89PNG\r\n\x1a\n');
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const at = bytes.indexOf('IDAT');
  const rows = zlib.inflateSync(bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at - 4)));
  const pixel = (x, y) => [...rows.subarray(y * (width * 4 + 1) + 1 + x * 4).subarray(0, 4)];
  return { width, height, rows, pixel };
}

const icons = build();

test('the committed icons are what the tool makes', () => {
  assert.deepEqual(fs.readdirSync(FOLDER).sort(), [...Object.keys(icons), 'icon.svg'].sort());
  assert.ok(icons['favicon.svg'].equals(committed('favicon.svg')));
  for (const name of Object.keys(SIZES)) {
    // The pixels, since other versions of zlib may pack them differently.
    assert.ok(readPng(icons[name]).rows.equals(readPng(committed(name)).rows), `${name}: run node tools/make-icons.js`);
  }
});

test('two runs make the same bytes', () => {
  for (const [name, bytes] of Object.entries(build())) assert.ok(bytes.equals(icons[name]), name);
});

test('the PNG icons have their size, a light square and a dark mark', () => {
  const color = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  for (const [name, size] of Object.entries(SIZES)) {
    const { width, height, pixel } = readPng(committed(name));
    assert.deepEqual([width, height], [size, size], name);
    assert.deepEqual(pixel(size / 2, Math.floor(size * 0.95)), [...color(DARK.square), 255], name);
    // On the left side of the lower square.
    const scale = name.includes('maskable') ? 0.8 : 1;
    const side = [7, 22].map((at) => Math.floor(size * (0.5 + (at / 32 - 0.5) * scale)));
    assert.deepEqual(pixel(...side), [...color(DARK.lines), 255], name);
    // Systems that crop an icon need one without empty corners.
    assert.equal(pixel(0, 0)[3], /maskable|apple/.test(name) ? 255 : 0, name);
  }
});

test('the favicon follows the theme and shows the mark of the header', () => {
  const svg = committed('favicon.svg').toString();
  assert.match(svg, /\.s\{fill:#222222\}\.l\{stroke:#f2f2f2\}@media \(prefers-color-scheme:dark\)\{\.s\{fill:#e8e8e8\}\.l\{stroke:#1c1c1c\}\}/);
  const [, shape] = / d="([^"]+)"/.exec(svg);
  assert.ok(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').includes(`<path d="${shape}" class="logo-lines"/>`));
});
