'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('./helpers.js');

const { SvgDoc, SvgWrite } = loadDrawing();
const { createElement, createGradient } = SvgDoc;

const docWith = (...elements) => SvgDoc.add(SvgDoc.create({ width: 100, height: 50 }), elements).doc;
const line = (element, options) => SvgWrite.toSvg(docWith(element), options).split('\n').slice(1, -2).join('\n').trim();

test('writes a standalone file, pretty or minified', () => {
  const doc = docWith(createElement('group', { children: [createElement('path', { d: 'M1 2 L-3 -4 A5 6 7 0 1 -8 9 Z' })] }));
  assert.equal(
    SvgWrite.toSvg(doc),
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">\n  <g>\n    <path d="M1 2 L-3 -4 A5 6 7 0 1 -8 9 Z"/>\n  </g>\n</svg>\n',
  );
  assert.equal(
    SvgWrite.toSvg(doc, { pretty: false }),
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><g><path d="M1 2L-3-4A5 6 7 0 1-8 9Z"/></g></svg>',
  );
});

test('writes every type of element without its default values', () => {
  for (const [type, properties, expected] of [
    ['rect', {}, '<rect/>'],
    ['rect', { x: 1, y: 2, width: 3, height: 4, rx: 1, ry: 1 }, '<rect x="1" y="2" width="3" height="4" rx="1"/>'],
    ['rect', { rx: 1 }, '<rect rx="1" ry="0"/>'],
    ['circle', { cx: 1, r: 3 }, '<circle cx="1" r="3"/>'],
    ['ellipse', { cy: 1, rx: 3, ry: 2 }, '<ellipse cy="1" rx="3" ry="2"/>'],
    ['line', { x2: 5, stroke: '#112233', fill: 'red' }, '<line x2="5" stroke="#123"/>'],
    ['polyline', { points: [[1, 2], [3, 4]] }, '<polyline points="1,2 3,4"/>'],
    ['polygon', { points: [[1, 2]], fillRule: 'evenodd' }, '<polygon points="1,2" fill-rule="evenodd"/>'],
    ['text', { content: 'Hi', x: 1 }, '<text x="1" font-family="sans-serif" font-size="16">Hi</text>'],
    [
      'text',
      { content: 'Hi', fontSize: 9, fontWeight: 700, fontStyle: 'italic', anchor: 'end' },
      '<text font-family="sans-serif" font-size="9" font-weight="700" font-style="italic" text-anchor="end">Hi</text>',
    ],
    [
      'rect',
      { fill: '#ff0001', fillOpacity: 0.5, stroke: 'black', strokeWidth: 2, strokeOpacity: 0.25, dasharray: [1, 2], linecap: 'round', linejoin: 'bevel', miterlimit: 9, opacity: 0.1 },
      '<rect fill="#ff0001" fill-opacity="0.5" stroke="#000" stroke-width="2" stroke-opacity="0.25" stroke-dasharray="1 2" stroke-linecap="round" stroke-linejoin="bevel" stroke-miterlimit="9" opacity="0.1"/>',
    ],
    ['rect', { fill: 'none', fillOpacity: 0.5, strokeWidth: 5 }, '<rect fill="none"/>'],
  ]) {
    assert.equal(line(createElement(type, properties)), expected);
  }
});

test('leaves out editor data and what can not be seen', () => {
  const text = SvgWrite.toSvg(
    docWith(
      createElement('rect', { name: 'secret', locked: true }),
      createElement('circle', { visible: false }),
      createElement('group', { children: [createElement('circle', { visible: false })] }),
      createElement('text', { content: ' ' }),
      createElement('polygon'),
    ),
  );
  assert.equal(text.split('\n')[1], '  <rect/>');
  assert.equal(text.split('\n').length, 4);
});

test('rounds numbers to the chosen decimals', () => {
  const rect = createElement('rect', { x: 1.23456, y: -0.0001, width: 2.675, height: 1 / 3, opacity: 0.12345 });
  assert.deepEqual(
    [0, 1, 2, 3].map((decimals) => line(rect, { decimals })),
    [
      '<rect x="1" width="3" opacity="0.123"/>',
      '<rect x="1.2" width="2.7" height="0.3" opacity="0.123"/>',
      '<rect x="1.23" width="2.68" height="0.33" opacity="0.123"/>',
      '<rect x="1.235" width="2.675" height="0.333" opacity="0.123"/>',
    ],
  );
  for (const decimals of [-1, 4, 1.5, '2']) assert.throws(() => SvgWrite.toSvg(docWith(), { decimals }), RangeError);
  const tiny = SvgDoc.create({ width: 0.0004, height: 1 });
  assert.match(SvgWrite.toSvg(tiny), /width="0.0004" height="1" viewBox="0 0 0.0004 1"/);
});

test('writes transforms in the shortest readable way', () => {
  const box = { x: 10, y: 10, width: 20, height: 10 };
  for (const [transform, expected] of [
    [{}, ''],
    [{ x: 5 }, 'translate(5)'],
    [{ x: 5, y: -2.5 }, 'translate(5 -2.5)'],
    [{ rotate: 45 }, 'rotate(45 20 15)'],
    [{ rotate: 270 }, 'rotate(-90 20 15)'],
    [{ scaleX: 2, scaleY: 2 }, 'translate(-20 -15) scale(2)'],
    [{ scaleX: -1 }, 'translate(40) scale(-1 1)'],
    [{ x: 1, rotate: 90 }, 'translate(36 -5) rotate(90)'],
    [{ matrix: [1, 0, 0.5, 1, 3, 4] }, 'matrix(1 0 0.5 1 3 4)'],
    [{ matrix: [0, 2, -2, 0, 0, 0] }, 'rotate(90) scale(2)'],
  ]) {
    assert.equal(line(createElement('rect', { ...box, transform })).match(/transform="(.*)"/)?.[1] ?? '', expected, JSON.stringify(transform));
  }
});

test('escapes text and keeps its spaces', () => {
  const text = (content) => line(createElement('text', { content })).replace(/ font-\w+="[^"]*"/g, '');
  assert.equal(text('<b> & "x" \u0000\ud800'), '<text xml:space="preserve">&lt;b&gt; &amp; &quot;x&quot; </text>');
  assert.equal(text('a  b'), '<text xml:space="preserve">a  b</text>');
  assert.equal(text('a\nb'), '<text><tspan>a</tspan><tspan x="0" dy="1.2em">b</tspan></text>');
  assert.match(line(createElement('text', { content: 'a', fontFamily: '"Open Sans", serif' })), /font-family="&quot;Open Sans&quot;, serif"/);
});

test('writes the background and the gradients that are used', () => {
  let { doc } = SvgDoc.addGradient(SvgDoc.create({ width: 10, height: 10, background: 'white' }), createGradient('linear'));
  ({ doc } = SvgDoc.addGradient(doc, createGradient('radial', { fx: 0.25, spread: 'reflect', transform: [1, 0, 0, 2, 0, 0], stops: [{ offset: 0.5, color: 'red', opacity: 0.5 }] })));
  ({ doc } = SvgDoc.addGradient(doc, createGradient('linear', { units: 'userSpaceOnUse' })));
  ({ doc } = SvgDoc.add(doc, [createElement('rect', { fill: { gradient: 'g3' } }), createElement('rect', { stroke: { gradient: 'g2' } })]));
  assert.equal(
    SvgWrite.toSvg(doc, { pretty: false }).replace(/^<svg[^>]*>/, ''),
    '<defs><radialGradient id="g1" fx="0.25" spreadMethod="reflect" gradientTransform="matrix(1 0 0 2 0 0)"><stop offset="0.5" stop-color="#f00" stop-opacity="0.5"/></radialGradient>' +
      '<linearGradient id="g2" x1="0" y1="0" x2="1" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="#fff"/><rect fill="url(#g2)"/><rect stroke="url(#g1)"/></svg>',
  );
});

test('gives the same text for the same document', () => {
  const make = () => docWith(createElement('rect', { x: 1.005, transform: { rotate: 33.3 } }), createElement('circle', { r: 2 }));
  assert.equal(SvgWrite.toSvg(make()), SvgWrite.toSvg(make()));
  assert.equal(SvgWrite.toSvg(make()), SvgWrite.toSvg(SvgWrite.fromProject(SvgWrite.toProject(make()))));
});

// ===== Project files =====

function sampleProject() {
  let { doc } = SvgDoc.addGradient(SvgDoc.create({ background: 'red' }), createGradient('radial'));
  ({ doc } = SvgDoc.add(doc, [
    createElement('group', { name: 'Läyer', locked: true, children: [createElement('path', { d: 'M1.23456789 2 h1', visible: false })] }),
    createElement('text', { content: ' a\n<b> ', fill: { gradient: 'g1' } }),
  ]));
  return doc;
}

test('a project file keeps everything', () => {
  const doc = sampleProject();
  const text = SvgWrite.toProject(doc);
  assert.match(text, /^\{"type":"project","app":"SVGStudio","version":2,"document":/);
  for (const file of [text, `\ufeff${text}`, JSON.stringify(SvgWrite.projectOf(doc))]) assert.deepEqual(SvgWrite.fromProject(file), doc);
});

test('opens project files from before texts had lines', () => {
  const project = JSON.parse(SvgWrite.toProject(sampleProject()));
  const text = project.document.children[1];
  project.version = 1;
  delete text.letterSpacing;
  delete text.lineHeight;
  const [, opened] = SvgWrite.fromProject(JSON.stringify(project)).children;
  assert.deepEqual([opened.content, opened.letterSpacing, opened.lineHeight], [' a <b> ', 0, 1.2], 'line breaks were shown as spaces');
});

test('refuses project files that are not exactly right', () => {
  const load = (change) => {
    const project = JSON.parse(SvgWrite.toProject(sampleProject()));
    change(project, project.document, project.document.children);
    return () => SvgWrite.fromProject(JSON.stringify(project));
  };
  assert.doesNotThrow(load(() => {}));
  for (const [change, reason] of [
    [(p) => (p.app = 'Other'), /not a project file/],
    [(p) => (p.type = 'library'), /not a project file/],
    [(p) => (p.type = null), /not a project file/],
    [(p) => (p.version = 3), /newer version/],
    [(p) => (p.version = 0), /damaged/],
    [(p) => (p.extra = 1), /damaged/],
    [(p) => delete p.document, /damaged/],
    [(p) => (p.document = null), /missing or unknown/],
    [(p, d) => (d.extra = 1), /missing or unknown/],
    [(p, d) => (d.width = 0), /width and a height/],
    [(p, d) => (d.width = '5'), /width must be/],
    [(p, d) => (d.children = {}), /no list of elements/],
    [(p, d) => (d.nextId = 3), /bad or repeated id/],
    [(p, d) => (d.gradients = []), /There is no gradient g1/],
    [(p, d) => (d.gradients[0].stops = []), /stops must be/],
    [(p, d, c) => (c[1].id = c[0].id), /bad or repeated id/],
    [(p, d, c) => (c[1].id = 'e01'), /bad or repeated id/],
    [(p, d, c) => (c[1].type = 'script'), /unknown type/],
    [(p, d, c) => (c[1].type = '__proto__'), /unknown type/],
    [(p, d, c) => (c[1].onclick = 'x'), /missing or unknown/],
    [(p, d, c) => delete c[1].fill, /missing or unknown/],
    [(p, d, c) => (c[1].children = []), /missing or unknown/],
    [(p, d, c) => (c[1].fill = 'url(javascript:x)'), /fill must be/],
    [(p, d, c) => (c[1].x = null), /x must be a number/],
    [(p, d, c) => (c[0].children[0].d = [['M', 1]]), /d must be path data/],
    [(p, d, c) => (c[0].children = null), /no list of children/],
    [(p, d, c) => (c[0] = null), /unknown type/],
  ]) {
    assert.throws(load(change), (error) => error instanceof SvgDoc.DocError && reason.test(error.message), String(change));
  }
  for (const text of ['', 'null', '[]', '<svg/>', '{"app":"SVGStudio"']) assert.throws(() => SvgWrite.fromProject(text), /not a project file/);
  const deep = load((p, d) => {
    for (let i = 0; i < 100; i++) d.children = [{ ...d.children[0], id: `e${100 + i}`, children: d.children }];
    d.nextId = 1000;
  });
  assert.throws(deep, /levels deep/);
});
