'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('../unit/helpers.js');

const { SvgRead } = loadDrawing();
const wrap = (content) => `<svg xmlns="http://www.w3.org/2000/svg">${content}</svg>`;

test('reads the worst files of 5 MB in reasonable time', () => {
  const fill = (unit) => unit.repeat(Math.floor((5 * 1024 * 1024 - 300) / unit.length));
  const shapes = (count) => '<rect class="a b c d e f"/>'.repeat(count);
  const names = (length) => Array.from({ length }, (_, i) => `.a${i.toString(36)}`);
  for (const content of [
    `<path d="M0 0${fill('h1')}"/>`, `<rect style="${fill('(')}"/>`, `<rect style="${fill('a:b;')}"/>`, `<rect fill="${fill('(')}"/>`, `<rect fill="url(${fill(' ')}"/>`,
    `<rect transform="${fill('scale(1)')}"/>`, `<rect transform="${fill(' ')}"/>`, `<text>${fill('&amp;')}</text>`, `<rect${fill(' ')}x`, `<text x="${fill(' ')}">a</text>`,
    `<polygon points="${fill(' ,')}"/>`, `<rect font-family="${fill('a ')}!"/>`, `<rect stroke-dasharray="${fill('1 ')}"/>`,
    `<style>${fill('{')}</style>`, `<style>${fill('/*')}</style>`, `<style>${fill('"\n')}</style>`, `<style>${fill('.a,')}{fill:red}</style>`, `<style>${fill('@a{')}</style>`,
    `<style>${fill('! ')}</style>`, `<style>.a{fill:${fill('! ')}}</style>`, `<rect class="${fill('a ')}"/>`,
    `<style>${'.a{fill:x}'.repeat(480_000)}</style>${shapes(9_000)}`,
    `<style>.a{font-family:${'!'.repeat(4_000_000)}}</style>${shapes(9_000)}`,
    `<style>${['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `.${name}{${`font-family:${'!'.repeat(990)};`.repeat(700)}}`).join('')}</style>${shapes(9_000)}`,
    `<style>${names(200_000).join(',')}{${'fill:x;'.repeat(300_000)}}</style>${shapes(9_000)}`,
  ]) {
    // These take up to 3 seconds alone. A pattern that goes over the text again
    // for every character would take minutes.
    const start = performance.now();
    const { error } = SvgRead.read(wrap(content));
    const seconds = (performance.now() - start) / 1000;
    assert.doesNotMatch(error ?? '', /larger than/);
    assert.ok(seconds < 20, `${content.slice(0, 40)} took ${seconds.toFixed(1)} s`);
  }
});
