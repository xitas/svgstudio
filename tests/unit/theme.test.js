'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScripts, fakeStorage } = require('./helpers.js');

function load({ stored, systemDark = false } = {}) {
  const localStorage = fakeStorage(stored);
  const dataset = {};
  const media = { matches: systemDark, addEventListener: (type, listener) => (media.changed = listener) };
  const metas = ['light', 'dark'].map((theme) => ({ media: `(prefers-color-scheme: ${theme})`, dataset: { bg: theme } }));
  const { Theme } = loadScripts(['Settings', 'Theme'], {
    window: { localStorage, matchMedia: () => media },
    document: { documentElement: { dataset }, querySelectorAll: () => metas },
  });
  return { Theme, dataset, localStorage, media, colors: () => metas.map(({ content }) => content) };
}

test('follows the system by default, also when it changes', () => {
  const { Theme, dataset, media } = load({ systemDark: true });
  assert.equal(Theme.current(), 'system');
  assert.deepEqual(dataset, { theme: 'dark', themePref: 'system' });
  media.matches = false;
  media.changed();
  assert.equal(dataset.theme, 'light');
});

test('applies the saved theme as soon as the script loads', () => {
  const { dataset, media } = load({ stored: { 'svgstudio.theme': '"dark"' } });
  assert.deepEqual(dataset, { theme: 'dark', themePref: 'dark' });
  media.changed();
  assert.equal(dataset.theme, 'dark');
});

test('treats an unknown saved theme as system', () => {
  assert.equal(load({ stored: { 'svgstudio.theme': '"sepia"' } }).Theme.current(), 'system');
});

test('choosing a theme applies and saves it', () => {
  const { Theme, dataset, localStorage } = load({ systemDark: true });
  Theme.choose('light');
  assert.equal(dataset.theme, 'light');
  assert.equal(localStorage.items.get('svgstudio.theme'), '"light"');
  Theme.choose('system');
  assert.equal(dataset.theme, 'dark');
  assert.throws(() => Theme.choose('sepia'), RangeError);
  assert.equal(Theme.current(), 'system');
});

test('the color around the page follows the choice', () => {
  const { Theme, colors } = load({ systemDark: true });
  assert.deepEqual(colors(), ['light', 'dark'], 'each for its system theme');
  Theme.choose('light');
  assert.deepEqual(colors(), ['light', 'light']);
  Theme.choose('dark');
  assert.deepEqual(colors(), ['dark', 'dark']);
  Theme.choose('system');
  assert.deepEqual(colors(), ['light', 'dark']);
});

const read = (name) => fs.readFileSync(path.join(ROOT, 'assets', 'css', name), 'utf8');

test('both palettes meet the contrast limits', () => {
  const css = read('tokens.css');
  const palette = (theme) => {
    const block = css.match(new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*)\\}`))[1];
    return Object.fromEntries([...block.matchAll(/--([\w-]+): (#\w{6});/g)].map(([, name, color]) => [name, color]));
  };
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  const tints = [1, 2, 3, 4, 5, 6].map((n) => `tint-${n}`);
  const TEXT = 4.5;
  const CONTROL = 3;
  for (const theme of ['dark', 'light']) {
    const colors = palette(theme);
    for (const [fronts, backs, minimum] of [
      [['text'], ['bg', 'panel', 'field', 'chip-bg', 'button-bg', 'button-hover', 'match-bg', 'match-alt-bg'], TEXT],
      [['text-muted'], ['bg', 'panel', 'chip-bg', 'button-bg', 'seg-bg'], TEXT],
      [['gutter-text', 'removed-text'], ['bg', 'panel'], TEXT],
      [['added-text', 'removed-text'], ['bg', 'chip-bg'], TEXT],
      [['placeholder'], ['field', 'panel'], TEXT],
      [['warn-text', 'warn-text-muted'], ['warn-bg'], TEXT],
      [['warn-text'], ['warn-button'], TEXT],
      [['warn-primary-text'], ['warn-primary-bg'], TEXT],
      [['pattern-soft'], ['bg', 'field', 'panel'], TEXT],
      [['pattern-soft'], ['match-alt-bg'], CONTROL],
      [['removed-text'], ['field'], TEXT],
      [['warn-line'], ['field', 'panel'], CONTROL],
      [tints, ['field'], TEXT],
      [['warn-border', 'warn-primary-bg', 'focus'], ['warn-bg'], CONTROL],
      [['selected-text'], ['selected-bg'], TEXT],
      [tints, ['bg', 'panel', 'button-bg'], TEXT],
      [tints, ['match-bg', 'match-alt-bg'], CONTROL],
      [['match-line'], ['bg', 'panel', 'match-bg', 'match-alt-bg'], CONTROL],
      [['control-border'], ['bg', 'panel', 'chip-bg', 'button-bg'], CONTROL],
    ]) {
      for (const front of fronts) {
        for (const back of backs) {
          const ratio = contrast(colors[front], colors[back]);
          assert.ok(ratio >= minimum, `${theme}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${minimum}`);
        }
      }
    }
  }
});

test('style.css takes every color from tokens.css', () => {
  assert.doesNotMatch(read('style.css'), /#[\da-f]{3,8}\b(?![^{]*\{)|\b(rgb|hsl)a?\(/i);
});
