'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadDrawing } = require('../unit/helpers.js');
const { SEED, drawings } = require('../random-drawings.js');

const modules = loadDrawing();
const { SvgDoc, SvgRead, SvgWrite } = modules;
const ROUNDS = 30_000;

const folder = path.join(ROOT, 'tests', 'fixtures');
const FILES = fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), 'utf8'));
const PIECES = [
  '<script>hacked()</script>', '<script', '</', '/>', '>', '<', '"', "'", '&', ';', '&#0;', '&#x3c;script&#x3e;', '&lt;', '<!--', '-->', '<![CDATA[', ']]>', '<?', '?>',
  '<!DOCTYPE svg [<!ENTITY a "b">]>', '<!ENTITY a "&a;">', '&ns_ai;', '%a;', '&a;', ' onload="hacked()"', ' href="javascript:hacked()"', ' xlink:href="data:text/html,x"', ' style="fill:url(javascript:hacked())"',
  '<foreignObject>', '</g>', '<g>', '<svg>', '<use href="#a"/>', '<defs>', 'NaN', '1e999', '-1e308', '1e308', '-', '.', 'e', '%', '0', ',', '(', ')', 'url(#', 'matrix(', 'scale(0)',
  ' transform="scale(1e9)"', ' transform="matrix(0 0 0 0 0 0)"', ' id="__proto__"', ' fill="url(#__proto__)"', ' type="constructor"', ' d="M0 0A"', 'M', 'z', '\0', '\ud800', '\ufffe', '\u2028',
  ' xmlns=""', '<style>', '</style>', '.st0{fill:red}', '@media x{', '{', '}', '/*', '*/', ':', ' class="st0 st1"', '<!DOCTYPE svg>', ' xmlns:svg="x"', ' font-size="0"', ' viewBox="0 0 1e-9 1e9"', ' width="0.00000001"', '\n', '\t', '😀',
];
// An SVG file from toSvg() has only these tags and attributes.
const TAG =
  /<\/?(?:svg|defs|linearGradient|radialGradient|stop|g|rect|circle|ellipse|line|polyline|polygon|path|text)(?: (?:xmlns|xml:space|id|width|height|viewBox|offset|points|d|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|fx|fy|transform|opacity|gradientUnits|gradientTransform|spreadMethod|stop-color|stop-opacity|fill|fill-opacity|fill-rule|stroke|stroke-(?:width|opacity|dasharray|linecap|linejoin|miterlimit)|font-(?:family|size|weight|style)|text-anchor)="[^"<]*")*\/?>/g;

function check(text) {
  const result = SvgRead.read(text); // Must not throw.
  if (result.error) {
    assert.equal(result.doc, null);
    return false;
  }
  assert.deepEqual(SvgDoc.validate(JSON.parse(JSON.stringify(result.doc))), result.doc);
  const written = SvgWrite.toSvg(result.doc);
  assert.doesNotMatch(written.replace(TAG, ''), /[<>]/);
  // A font can have any name of letters, so NaN is one too.
  assert.doesNotMatch(written.replace(/>[^<]*</g, '><').replace(/ font-family="[^"]*"/g, ''), /NaN|Infinity|undefined|javascript:|url\((?!#g\d+\))/);
  assert.equal(SvgRead.read(written).error, null);
  return true;
}

test(`damaged files never cause an unexpected error (seed ${SEED})`, () => {
  const { random, pick, list } = drawings(modules, SEED);
  let readable = 0;
  for (let round = 0; round < ROUNDS; round++) {
    let text = pick(FILES);
    for (let change = list(1, 4, () => 0).length; change > 0; change--) {
      const from = Math.floor(random() * text.length);
      const to = Math.min(text.length, from + Math.floor(random() ** 4 * 200));
      text = text.slice(0, from) + pick(['', pick(PIECES), pick(PIECES) + pick(PIECES), text.slice(to, to + 50)]) + text.slice(pick([from, to]));
    }
    try {
      if (check(text)) readable++;
    } catch (error) {
      error.message += `\nin round ${round} of seed ${SEED}:\n${text}`;
      throw error;
    }
  }
  assert.ok(readable > ROUNDS / 50, `only ${readable} files could be read`);
});

// Most damage above ends in the XML parser. This damages only the values.
test(`wrong values never cause an unexpected error (seed ${SEED})`, () => {
  const { chance, pick, list } = drawings(modules, SEED);
  const values = [
    ...PIECES, 'a', 'b', 'a b', 'red', 'none', 'url(#a)', 'url(#b) red', 'M0 0h1e9v1e9', 'M1 1a1 1 0 0 1 1e9-1e9z', '1e9', '-1e9', '1e-9', '1e9%', '1e9em', '1e8in', '50%', '1 2 3 4', '#a', '#b', 'inherit',
    'rotate(45)', 'scale(1e-9)', 'scale(1e9 1e-9)', 'translate(1e9)', 'skewX(90)', 'skewX(89.9999)', 'userSpaceOnUse', 'preserve', 'fill:red;stroke:url(#a)', 'bold', 'hidden', 'currentColor',
  ];
  const names = [
    'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'fx', 'fy', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-miterlimit',
    'opacity', 'font-size', 'font-weight', 'font-family', 'style', 'dx', 'dy', 'viewBox', 'offset', 'stop-color', 'gradientUnits', 'gradientTransform', 'href', 'id', 'class', 'xml:space', 'onclick', 'visibility', 'color',
  ];
  const tags = ['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop', 'title', 'use', 'script', 'style'];
  const escape = (value) => value.replace(/[&<"\0\ud800\ufffe]/g, '');
  const sheet = () =>
    list(1, 6, () => {
      const selectors = list(1, 2, () => pick(['.a', '.b', '#a', 'rect', 'g', 'text', 'a b', '*', '@media x', '.a:hover', '', '__proto__', '.constructor']));
      return `${selectors.join(',')}{${list(0, 4, () => `${pick(names)}:${pick(values)}${pick(['', '!important'])}`).join(';')}${pick(['}', '}', '}', ''])}`;
    }).join('');
  const element = (depth) => {
    const tag = depth ? pick(tags) : 'svg';
    if (tag === 'style') return `<style>${escape(sheet())}</style>`;
    const attributes = [...new Set(list(0, 8, () => pick(names)))].map((name) => ` ${name}="${escape(list(1, 2, () => pick(values)).join(' '))}"`);
    return `<${tag}${attributes.join('')}>${depth < 5 ? list(0, 4, () => element(depth + 1)).join(chance(0.5) ? ' a ' : '') : 'b'}</${tag}>`;
  };
  for (let round = 0; round < ROUNDS / 3; round++) {
    const text = element(0);
    try {
      assert.ok(check(text), SvgRead.read(text).error);
    } catch (error) {
      error.message += `\nin round ${round} of seed ${SEED}:\n${text}`;
      throw error;
    }
  }
});
