'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadDrawing } = require('./helpers.js');

const { SvgDoc, SvgGeom, SvgRead, SvgWrite } = loadDrawing();

const fixture = (name) => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', name), 'utf8');
const wrap = (content, attributes = 'width="100" height="100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;

function read(text) {
  const result = SvgRead.read(text);
  assert.equal(result.error, null, text.slice(0, 200));
  return result;
}
const first = (content, attributes) => read(wrap(content, attributes)).doc.children[0];
const pick = (element, ...keys) => Object.fromEntries(keys.map((key) => [key, element[key]]));

test('reads every type of element', () => {
  for (const [content, type, expected] of [
    ['<rect x="1" y="2" width="3" height="4" rx="1"/>', 'rect', { x: 1, y: 2, width: 3, height: 4, rx: 1, ry: 1 }],
    ['<rect rx="auto" ry="2"/>', 'rect', { rx: 2, ry: 2 }],
    ['<circle cx="1" cy="2" r="3"/>', 'circle', { cx: 1, cy: 2, r: 3 }],
    ['<ellipse cx="1" rx="3" ry="4"/>', 'ellipse', { cx: 1, cy: 0, rx: 3, ry: 4 }],
    ['<line x1="1" y2="4"/>', 'line', { x1: 1, y1: 0, x2: 0, y2: 4 }],
    ['<polyline points="1,2 3 4,5"/>', 'polyline', { points: [[1, 2], [3, 4]] }],
    ['<polygon points="1-2.5.5 3"/>', 'polygon', { points: [[1, -2.5], [0.5, 3]] }],
    ['<path d="M1 1h2"/>', 'path', { d: [['M', 1, 1], ['H', 3]] }],
    ['<text x="1 5" y="2">a</text>', 'text', { x: 1, y: 2, content: 'a' }],
    ['<g><rect/></g>', 'group', {}],
  ]) {
    const element = first(content);
    assert.equal(element.type, type);
    assert.deepEqual(pick(element, ...Object.keys(expected)), expected, content);
  }
});

test('reads units and percentages', () => {
  const rect = first('<rect x="10%" y="10%" width="1in" height="2mm" stroke-width="1em"/>', 'viewBox="0 0 200 50"');
  assert.deepEqual(pick(rect, 'x', 'y', 'width', 'strokeWidth'), { x: 20, y: 5, width: 96, strokeWidth: 16 });
  assert.ok(Math.abs(rect.height - 7.559) < 0.001);
});

test('takes the size from the width, height and viewBox there are', () => {
  for (const [attributes, expected] of [
    ['', [300, 150, 0, 0, 300, 150]],
    ['width="20" height="10"', [20, 10, 0, 0, 20, 10]],
    ['viewBox="1 2 30 40"', [30, 40, 1, 2, 30, 40]],
    ['viewBox="0 0 30 40" width="60"', [60, 80, 0, 0, 30, 40]],
    ['viewBox="0,0,30,40" width="100%" height="100%"', [30, 40, 0, 0, 30, 40]],
    ['viewBox="0 0 0 40" width="-5"', [300, 150, 0, 0, 300, 150]],
  ]) {
    const { width, height, viewBox } = read(wrap('', attributes)).doc;
    assert.deepEqual([width, height, ...Object.values(viewBox)], expected, attributes);
  }
});

test('passes styles down to the shapes, the style attribute first', () => {
  const group = first(
    `<g fill="red" stroke="currentColor" color="blue" style="stroke-width: 3; fill-opacity: 50% !important; fill-rule:evenodd" opacity=".5">
      <rect fill="lime" style="fill: rgba(0, 0, 255, .5)"/><path d="M0 0" fill="inherit"/><g visibility="hidden"><circle/><circle visibility="visible"/></g>
      <line display="none" stroke="none"/><rect style="fill:nonsense;stroke:transparent"/>
    </g>`,
  );
  const [rect, path_, inner, line, wrong] = group.children;
  assert.equal(group.opacity, 0.5);
  assert.deepEqual(pick(rect, 'fill', 'fillOpacity', 'stroke', 'strokeWidth', 'opacity'), { fill: '#0000ff', fillOpacity: 0.25, stroke: '#0000ff', strokeWidth: 3, opacity: 1 });
  assert.deepEqual(pick(path_, 'fill', 'fillRule'), { fill: '#ff0000', fillRule: 'evenodd' });
  assert.deepEqual(inner.children.map(({ visible }) => visible), [false, true]);
  assert.deepEqual([line.visible, line.stroke], [false, 'none']);
  assert.deepEqual([wrong.fill, wrong.stroke], ['#ff0000', 'none']);
});

test('reads the style properties of strokes and text', () => {
  const text = first(
    `<text stroke="red" stroke-dasharray="1, 2" stroke-linecap="round" stroke-linejoin="bevel" stroke-miterlimit="7" stroke-opacity=".5"
      style="font-family: 'Open Sans', &quot;A;B&quot;; font-family: 'Open Sans'; font-size: 200%; font-weight: bold; font-style: italic; text-anchor: middle">a</text>`,
  );
  assert.deepEqual(pick(text, 'dasharray', 'linecap', 'linejoin', 'miterlimit', 'strokeOpacity', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'anchor'), {
    dasharray: [1, 2], linecap: 'round', linejoin: 'bevel', miterlimit: 7, strokeOpacity: 0.5,
    fontFamily: "'Open Sans'", fontSize: 32, fontWeight: 700, fontStyle: 'italic', anchor: 'middle',
  });
});

test('flattens tspans, and starts a new text where one has its own place', () => {
  const texts = read(
    wrap('<text x="5" y="10" fill="red">\n  One <tspan fill="blue">two</tspan>  three\n <tspan x="5" dy="12" fill="lime"> next </tspan></text><text><tspan x="7" y="8" xml:space="preserve"> a  b</tspan></text>'),
  ).doc.children;
  assert.deepEqual(
    texts.map(({ x, y, content, fill }) => [x, y, content, fill]),
    [[5, 10, 'One two three', '#ff0000'], [5, 22, 'next', '#00ff00'], [7, 8, ' a  b', '#000000']],
  );
});

test('reads transforms and keeps them around the center when possible', () => {
  const matrix = (text) => SvgRead.parseTransform(text)?.map((value) => Math.round(value * 1e6) / 1e6 + 0) ?? null;
  assert.deepEqual(matrix('translate(5) scale(2,3)'), [2, 0, 0, 3, 5, 0]);
  assert.deepEqual(matrix('rotate(90 10 20)'), [0, 1, -1, 0, 30, 10]);
  assert.deepEqual(matrix('matrix(1 2 3 4 5 6),skewX(45)'), [1, 2, 4, 6, 5, 6]);
  assert.deepEqual(matrix('skewY(45)'), [1, 1, 0, 1, 0, 0]);
  for (const bad of ['rotate(1 2)', 'spin(4)', 'translate(1', 'scale()', 'translate(1) x', 'translate(1e999)', 'rotate(NaN)', 'translate(1 x 2)']) assert.equal(matrix(bad), null, bad);

  const at = (transform) => first(`<rect width="20" height="10" transform="${transform}"/>`).transform;
  assert.deepEqual(at('rotate(30 10 5)'), { x: 0, y: 0, rotate: 30, scaleX: 1, scaleY: 1 });
  assert.deepEqual(at('translate(3 4) scale(-1 1)'), { x: -17, y: 4, rotate: 0, scaleX: -1, scaleY: 1 });
  assert.deepEqual(Object.keys(at('skewX(10)')), ['matrix']);
});

test('reads gradients, also ones that build on another', () => {
  const { doc } = read(
    wrap(`<g><rect fill="url(#b)" stroke="url('#c') red"/><rect fill="url(#missing) #0f0" stroke="url(#empty)"/></g>
      <defs><linearGradient id="a" x2="50%" spreadMethod="repeat"><stop offset="20%" stop-color="red"/><stop offset=".1" style="stop-color:#00f8"/></linearGradient>
      <radialGradient id="b" href="#a" r="1"/><linearGradient id="c" href="#a" gradientTransform="rotate(90)" gradientUnits="userSpaceOnUse" x1="10%"/>
      <linearGradient id="empty" href="#empty"/><linearGradient id="unused"><stop/></linearGradient></defs>`),
  );
  const [radial, linear] = doc.gradients;
  const stops = [{ offset: 0.2, color: '#ff0000', opacity: 1 }, { offset: 0.2, color: '#0000ff', opacity: 136 / 255 }];
  assert.equal(doc.gradients.length, 2);
  assert.deepEqual(pick(radial, 'type', 'cx', 'r', 'fx', 'spread', 'stops'), { type: 'radial', cx: 0.5, r: 1, fx: 0.5, spread: 'repeat', stops });
  assert.deepEqual(pick(linear, 'type', 'x1', 'x2', 'units', 'transform'), { type: 'linear', x1: 10, x2: 50, units: 'userSpaceOnUse', transform: [0, 1, -1, 0, 0, 0] });
  const [used, fallback] = doc.children[0].children;
  assert.deepEqual([used.fill, used.stroke, fallback.fill, fallback.stroke], [{ gradient: radial.id }, { gradient: linear.id }, '#00ff00', 'none']);
});

test('turns an inner svg into a group that fits its place', () => {
  const group = first('<svg x="10" y="20" width="50" height="100" viewBox="0 0 10 10"><rect width="100%" height="10"/></svg>');
  assert.deepEqual(SvgGeom.bounds(group), { x: 10, y: 45, width: 50, height: 50 });
});

test('names elements after their label, title or id', () => {
  const { children } = read(wrap('<rect id="a"/><rect id="b"><title> The\n box </title></rect><rect xmlns:i="http://www.inkscape.org/namespaces/inkscape" id="c" i:label="Label"/><rect/>')).doc;
  assert.deepEqual(children.map(({ name }) => name), ['a', 'The box', 'Label', '']);
});

test('reports what was skipped', () => {
  const { summary, skipped } = read(wrap('<filter/><script/><filter/><image/><metadata/><title/><desc/><blink/><rect width="x"/><path d="M1 1 L"/><rect><animate/></rect><defs><mask/><rect/></defs>'));
  assert.equal(summary, 'Skipped: 1 animation, 2 filters, 1 image, 2 invalid values, 1 mask, 1 other element, 1 script');
  assert.equal(skipped.filter, 2);
  assert.equal(read(wrap('<rect/>')).summary, '');
});

// ===== Files from editors =====

const types = (doc) => [...SvgDoc.walk(doc.children)].map(([{ type }]) => type).join(' ');

test('reads a file from Inkscape', () => {
  const { doc, summary } = read(fixture('inkscape.svg'));
  assert.equal(summary, 'Skipped: 1 filter');
  assert.equal(types(doc), 'group rect path text text group circle');
  assert.deepEqual([doc.width.toFixed(1), doc.viewBox.width], ['793.7', 210]);
  const [layer, hidden] = doc.children;
  const [rect, star, line1, line2] = layer.children;
  assert.deepEqual([layer.name, star.name, hidden.name, hidden.visible], ['Layer 1', 'Star', 'Hidden', false]);
  assert.deepEqual(pick(rect, 'fill', 'rx', 'ry', 'strokeWidth'), { fill: { gradient: doc.gradients[0].id }, rx: 4, ry: 4, strokeWidth: 0.264583 });
  assert.deepEqual(pick(doc.gradients[0], 'x1', 'x2', 'transform'), { x1: 20, x2: 80, transform: [1, 0, 0, 1, 5, 0] });
  assert.deepEqual([star.fill, star.dasharray, line1.content, line2.content, line2.y], ['none', [1, 0.5], 'First line', 'Second line', 103.2]);
});

test('reads a file from Figma', () => {
  const { doc, summary } = read(fixture('figma.svg'));
  assert.equal(summary, 'Skipped: 1 clip path');
  assert.equal(types(doc), 'group rect path circle text');
  const [rect, shape, circle, text] = doc.children[0].children;
  assert.deepEqual([rect.fill, shape.fillRule, circle.fill, circle.strokeOpacity], ['#f5f5f5', 'evenodd', 'none', 0.4]);
  assert.deepEqual(pick(text, 'x', 'y', 'content', 'fontFamily', 'fontWeight', 'fill'), { x: 52, y: 37.0909, content: 'Save & go', fontFamily: 'Inter', fontWeight: 600, fill: '#ffffff' });
});

test('reads a file from Illustrator', () => {
  const { doc, summary } = read(fixture('illustrator.svg'));
  assert.equal(summary, 'Skipped: 1 image, 1 style sheet');
  assert.equal(types(doc), 'polygon polyline ellipse line');
  assert.equal(doc.children[1].miterlimit, 10);
  assert.deepEqual(pick(doc.gradients[0], 'cx', 'fx', 'fy', 'r'), { cx: 50, fx: 45, fy: 50, r: 30 });
});

test('files from editors stay the same once written', () => {
  for (const name of ['inkscape.svg', 'figma.svg', 'illustrator.svg', 'hostile.svg']) {
    for (const options of [{}, { decimals: 0 }, { decimals: 3, pretty: false }]) {
      const written = SvgWrite.toSvg(read(fixture(name)).doc, options);
      const { doc, summary } = read(written);
      assert.equal(summary, '', name);
      assert.equal(SvgWrite.toSvg(doc, options), written, name);
    }
  }
});

// ===== Files that mean harm =====

test('nothing harmful survives', () => {
  const { doc, summary } = read(fixture('hostile.svg'));
  assert.equal(
    summary,
    'Skipped: 2 animations, 1 embedded page, 4 event attributes, 1 image, 1 invalid value, 1 link, 4 outside references, 1 reused element, 3 scripts, 2 style sheets',
  );
  assert.equal(types(doc), 'rect circle text');
  // Only as harmless letters of the text.
  assert.equal(doc.children[2].content, '<script>window.hacked = 16</script>');
  const written = SvgWrite.toSvg(doc).replace(/>&lt;script&gt;.*<\/text>/, '></text>');
  assert.doesNotMatch(written + JSON.stringify(doc.children.slice(0, 2)), /script|hacked|evil|\bon\w+=|href|import|url\((?!#g1\))/i);
});

test('refuses entity bombs, other files and files over the limits', () => {
  const bomb = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;&a;">]>${wrap('<text>&b;</text>')}`;
  for (const [text, reason] of [
    [bomb, /DOCTYPE with its own declarations, which is not allowed/],
    [wrap('<text>&b;</text>'), /Unknown entity/],
    [wrap('<g>'.repeat(64) + '</g>'.repeat(64)), /64 levels/],
    [wrap('<rect/>'.repeat(10_000)), /10000 elements/],
    [wrap(`<!--${'x'.repeat(5 * 1024 * 1024)}-->`), /larger than 5 MB/],
    [wrap(`<!--${'é'.repeat(3 * 1024 * 1024)}-->`), /larger than 5 MB/],
    ['<html xmlns="http://www.w3.org/1999/xhtml"/>', /not an SVG file/],
    ['<svg xmlns="http://www.w3.org/1999/xhtml"/>', /not an SVG file/],
    ['', /No element/],
    [null, /not an SVG file/],
  ]) {
    const result = SvgRead.read(text);
    assert.equal(result.doc, null);
    assert.match(result.error, reason);
  }
  assert.ok(read(wrap(`${'<g>'.repeat(62)}<rect/>${'</g>'.repeat(62)}`)));
  assert.equal(read(wrap('<rect/>'.repeat(9_997))).doc.children.length, 9_997);
});

test('numbers that are huge or not numbers never get in', () => {
  const { doc, skipped } = read(
    wrap(
      `<rect x="NaN" y="Infinity" width="1e999" height="-5" stroke-width="1e10" opacity="NaN"/><circle r="1e400" transform="scale(1e999)"/>
       <rect width="1e9" height="1e9" transform="scale(1e9)"/><path d="M0 0 L1e400 5"/><polygon points="1 1 1e99 5"/><text font-size="-1" x="1e11">a</text>`,
      'width="1e999" viewBox="0 0 NaN 5"',
    ),
  );
  assert.ok(skipped['invalid value'] >= 12);
  assert.deepEqual(SvgWrite.fromProject(SvgWrite.toProject(doc)), doc, 'a valid document');
  assert.doesNotMatch(SvgWrite.toSvg(doc), /NaN|Infinity|e\+/);
});
