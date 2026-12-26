'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));
const background = (theme) => read('assets/css/tokens.css').match(new RegExp(`:root\\[data-theme="${theme}"\\] \\{[^}]*?--bg: ([^;]+);`))[1];

test('the app has its name and stays in its own folder', () => {
  assert.equal(manifest.name, 'SVGStudio');
  assert.equal(manifest.display, 'standalone');
  for (const key of ['id', 'start_url', 'scope']) assert.equal(manifest[key], './', key);
});

test('its colors are those of the page', () => {
  assert.equal(manifest.background_color, background('dark'));
  assert.equal(manifest.theme_color, background('dark'));
  const metas = [...read('index.html').matchAll(/<meta name="theme-color" media="\(prefers-color-scheme: (\w+)\)" content="([^"]+)" data-bg="([^"]+)">/g)];
  assert.deepEqual(
    metas.map(([, ...values]) => values),
    ['light', 'dark'].map((theme) => [theme, background(theme), background(theme)]),
  );
});

test('its icons exist in the sizes it says', () => {
  for (const { src, sizes } of manifest.icons) {
    const bytes = fs.readFileSync(path.join(ROOT, src));
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, sizes, src);
  }
  assert.deepEqual(manifest.icons.map(({ purpose }) => purpose), ['any', 'any', 'maskable']);
});

test('it opens drawings, and files with drawings', () => {
  assert.deepEqual(manifest.file_handlers, [{ action: './', accept: { 'image/svg+xml': ['.svg'], 'application/x-svgstudio+json': ['.svgstudio'] } }]);
});

test('the page links it only from a script, so not when opened from disk', () => {
  assert.doesNotMatch(read('index.html'), /rel="manifest"|sw\.js/);
});
