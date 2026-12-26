'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('./helpers.js');

const { SvgGeom, SvgDoc } = loadDrawing();
const { createElement, createGradient, DocError } = SvgDoc;

// Documents must never change, so a change to one of these throws.
function freeze(value) {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

const square = (x, more) => createElement('rect', { x, width: 10, height: 10, ...more });
const docWith = (...elements) => freeze(SvgDoc.add(SvgDoc.create(), elements).doc);
const run = (command, doc, ...rest) => freeze(SvgDoc[command](doc, ...rest));
const order = (doc) => doc.children.map(({ id }) => id).join(' ');
const boxes = (doc, ids) =>
  ids.map((id) => {
    let found;
    const visit = (children, parentMatrix) => {
      for (const element of children) {
        if (element.id === id) found = SvgGeom.bounds(element, { parentMatrix });
        if (element.type === 'group') visit(element.children, SvgGeom.multiply(parentMatrix, SvgGeom.matrixOf(element)));
      }
    };
    visit(doc.children, SvgGeom.IDENTITY);
    return Object.values(found).map((value) => Math.round(value * 1e6) / 1e6 + 0);
  });

test('makes a document with a size and a background', () => {
  const doc = SvgDoc.create({ width: 20, height: 10, background: 'White' });
  assert.deepEqual(doc, {
    width: 20, height: 10, viewBox: { x: 0, y: 0, width: 20, height: 10 }, background: '#ffffff', gradients: [], children: [], nextId: 1,
  });
  assert.equal(run('setPage', doc, { background: 'none' }).doc.background, 'none');
  for (const bad of [{ width: 0 }, { height: NaN }, { background: 'url(#a)' }, { viewBox: { x: 0, y: 0, width: 0, height: 1 } }, { size: 1 }]) {
    assert.throws(() => SvgDoc.setPage(doc, bad), DocError, JSON.stringify(bad));
  }
});

test('makes every type of element with all its properties', () => {
  const common = ['name', 'visible', 'locked', 'opacity', 'transform'];
  const look = ['fill', 'fillOpacity', 'fillRule', 'stroke', 'strokeWidth', 'strokeOpacity', 'dasharray', 'linecap', 'linejoin', 'miterlimit'];
  for (const [type, own] of Object.entries({
    rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
    circle: ['cx', 'cy', 'r'],
    ellipse: ['cx', 'cy', 'rx', 'ry'],
    line: ['x1', 'y1', 'x2', 'y2'],
    polyline: ['points'],
    polygon: ['points'],
    path: ['d'],
    text: ['x', 'y', 'content', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'anchor', 'letterSpacing', 'lineHeight'],
  })) {
    assert.deepEqual(Object.keys(createElement(type)).sort(), ['id', 'type', ...own, ...look, ...common].sort(), type);
  }
  assert.deepEqual(Object.keys(createElement('group')).sort(), ['id', 'type', 'children', ...common].sort());
});

test('stores values in one form', () => {
  const element = createElement('path', { d: 'm1 1 l2 2', fill: 'RED', stroke: '#ABC', transform: { rotate: 5 }, dasharray: [0, 0] });
  assert.deepEqual(element.d, [['M', 1, 1], ['L', 3, 3]]);
  assert.deepEqual([element.fill, element.stroke, element.dasharray], ['#ff0000', '#aabbcc', []]);
  assert.deepEqual(element.transform, { x: 0, y: 0, rotate: 5, scaleX: 1, scaleY: 1 });
});

test('refuses values that are not allowed', () => {
  for (const [type, properties] of [
    ['rect', { width: -1 }], ['rect', { x: NaN }], ['rect', { x: Infinity }], ['rect', { x: 1e10 }], ['rect', { x: '5' }], ['rect', { r: 5 }],
    ['rect', { fill: 'url(#a)' }], ['rect', { fill: 'rgb(0 0 0 / 50%)' }], ['rect', { fill: { gradient: 'x' } }], ['rect', { opacity: 2 }],
    ['rect', { linecap: 'flat' }], ['rect', { miterlimit: 0 }], ['rect', { visible: 1 }], ['rect', { name: null }], ['rect', { dasharray: [-1] }],
    ['rect', { transform: { matrix: [1, 2, 3] } }], ['rect', { transform: { skew: 1 } }], ['rect', { children: [] }], ['rect', { onclick: 'x' }],
    ['path', { d: '' }], ['path', { d: 'M1 1 X' }], ['path', { d: [['L', 1, 1]] }], ['path', { d: [['M', 1]] }], ['path', { d: [['M', 0, 0], ['A', 1, 1, 0, 2, 0, 1, 1]] }],
    ['polygon', { points: [[1]] }], ['text', { fontFamily: 'a;b' }], ['text', { fontFamily: '' }], ['text', { content: 5 }], ['text', { anchor: 'left' }],
    ['script', {}], ['constructor', {}],
  ]) {
    assert.throws(() => createElement(type, properties), DocError, `${type} ${JSON.stringify(properties)}`);
  }
  assert.throws(() => createElement('rect', { width: -1 }), { message: 'rect: width must be a number, 0 or more' });
});

test('reads colors', () => {
  for (const [text, color, opacity = 1] of [
    ['red', '#ff0000'], ['#F0a', '#ff00aa'], ['#ff00aa80', '#ff00aa', 128 / 255], ['#f0a8', '#ff00aa', 136 / 255], ['rgb(1,2,3)', '#010203'],
    ['rgba(1, 2, 3, .5)', '#010203', 0.5], ['rgb(100% 0% 50% / 20%)', '#ff0080', 0.2], ['rgb(300 -5 0)', '#ff0000'], ['hsl(120, 100%, 25%)', '#008000'],
    ['hsl(-120deg 100% 50%)', '#0000ff'], ['transparent', '#000000', 0], [' Navy ', '#000080'],
  ]) {
    assert.deepEqual(SvgDoc.parseColor(text), { color, opacity }, text);
  }
  for (const text of ['', 'none', '#12', '#12345', 'rgb(1,2)', 'rgb(a,b,c)', 'constructor', 'url(#a)', 'rgb(1,2,3', null, `#${'0'.repeat(1e6)}`]) {
    assert.equal(SvgDoc.parseColor(text), null, String(text).slice(0, 20));
  }
});

// ===== Commands =====

test('adds elements on top or in a place, with new ids', () => {
  let doc = docWith(square(0), square(20), createElement('group', { children: [square(5)] }));
  assert.equal(order(doc), 'e1 e2 e3');
  assert.equal(doc.children[2].children[0].id, 'e4');
  let ids;
  ({ doc, ids } = run('add', doc, square(40), { index: 1 }));
  assert.deepEqual([order(doc), ids], ['e1 e5 e2 e3', ['e5']]);
  ({ doc } = run('add', doc, square(60), { parent: 'e3' }));
  assert.deepEqual(doc.children[3].children.map(({ id }) => id), ['e4', 'e6']);
  assert.throws(() => SvgDoc.add(doc, square(0), { parent: 'e1' }), DocError);
  assert.throws(() => SvgDoc.add(doc, square(0, { fill: { gradient: 'g9' } })), DocError);
});

test('removes elements, also inside groups', () => {
  const doc = docWith(square(0), createElement('group', { children: [square(5), square(9)] }));
  const { doc: next } = run('remove', doc, ['e1', 'e3']);
  assert.equal(order(next), 'e2');
  assert.equal(next.children[0].children.length, 1);
  assert.throws(() => SvgDoc.remove(doc, ['e9']), { message: 'There is no element e9' });
});

test('updates properties and shares what stays the same', () => {
  const doc = docWith(square(0), square(20), createElement('group', { children: [square(5)] }));
  const { doc: next } = run('update', doc, ['e2'], { x: 25, name: 'Box' });
  assert.deepEqual([next.children[1].x, next.children[1].name, doc.children[1].x], [25, 'Box', 20]);
  assert.equal(next.children[0], doc.children[0]);
  assert.equal(next.children[2], doc.children[2]);
  const { doc: shifted } = run('update', doc, ['e1', 'e2'], ({ x }) => ({ x: x + 1 }));
  assert.deepEqual(shifted.children.slice(0, 2).map(({ x }) => x), [1, 21]);
  for (const bad of [{ id: 'e9' }, { type: 'path' }, { children: [] }, { r: 1 }, { x: NaN }]) {
    assert.throws(() => SvgDoc.update(doc, ['e1'], bad), DocError, JSON.stringify(bad));
  }
});

test('a change in a turned group moves nothing else', () => {
  const transform = { x: 5, y: 0, rotate: 30, scaleX: 2, scaleY: 1 };
  const doc = docWith(createElement('group', { transform, children: [square(0), square(100)] }));
  const before = boxes(doc, ['e2']);
  for (const next of [
    run('update', doc, ['e3'], { x: 400 }).doc,
    run('remove', doc, ['e3']).doc,
    run('add', doc, square(-300), { parent: 'e1' }).doc,
  ]) {
    assert.deepEqual(boxes(next, ['e2']), before);
    assert.equal(next.children[0].transform.rotate, 30);
  }
});

test('reorders one or several elements', () => {
  const doc = docWith(square(1), square(2), square(3), square(4), square(5));
  for (const [ids, to, expected] of [
    [['e2'], 'forward', 'e1 e3 e2 e4 e5'], [['e2'], 'back', 'e2 e1 e3 e4 e5'], [['e2'], 'front', 'e1 e3 e4 e5 e2'], [['e4'], 'bottom', 'e4 e1 e2 e3 e5'],
    [['e2', 'e3'], 'forward', 'e1 e4 e2 e3 e5'], [['e4', 'e5'], 'forward', 'e1 e2 e3 e4 e5'], [['e1', 'e3'], 'back', 'e1 e3 e2 e4 e5'],
    [['e4', 'e2'], 'front', 'e1 e3 e5 e2 e4'], [['e4', 'e2'], 'bottom', 'e2 e4 e1 e3 e5'],
  ]) {
    assert.equal(order(run('reorder', doc, ids, to).doc), expected, `${ids} ${to}`);
  }
  assert.equal(run('reorder', doc, ['e5'], 'front').doc, doc, 'nothing to do gives the same document');
  assert.throws(() => SvgDoc.reorder(doc, ['e1'], 'up'), DocError);
});

test('groups siblings in the place of the topmost', () => {
  const doc = docWith(square(1), square(2), square(3), square(4));
  const { doc: next, ids } = run('group', doc, ['e3', 'e1']);
  assert.deepEqual([order(next), ids], ['e2 e5 e4', ['e5']]);
  assert.deepEqual(next.children[1].children.map(({ id }) => id), ['e1', 'e3']);
  assert.throws(() => SvgDoc.group(next, ['e1', 'e2']), DocError);
  assert.throws(() => SvgDoc.group(next, []), DocError);
});

test('ungrouping leaves everything where it was', () => {
  const children = [square(0, { transform: { rotate: 20 } }), createElement('path', { d: 'M50 0 L70 30 H40 Z', opacity: 0.5 })];
  for (const transform of [{ x: 7, y: 8 }, { rotate: 40, scaleX: 3, scaleY: 3 }, { rotate: 10, scaleX: 2 }, { matrix: [1, 0, 0.5, 1, 3, 4] }]) {
    const doc = docWith(square(500), createElement('group', { transform, opacity: 0.5, locked: true, children }));
    const { doc: next, ids } = run('ungroup', doc, ['e2']);
    assert.deepEqual([order(next), ids], ['e1 e3 e4', ['e3', 'e4']]);
    assert.deepEqual(boxes(next, ids), boxes(doc, ids), JSON.stringify(transform));
    assert.deepEqual([next.children[2].opacity, next.children[2].locked], [0.25, true]);
  }
});

test('duplicates with new ids above the originals', () => {
  const doc = docWith(square(1), createElement('group', { children: [square(2)] }), square(3));
  const { doc: next, ids } = run('duplicate', doc, ['e1', 'e2', 'e3'], { dx: 10, dy: 5 });
  assert.deepEqual([order(next), ids], ['e1 e2 e5 e6 e4', ['e5', 'e6']]);
  assert.equal(next.children[3].children[0].id, 'e7');
  assert.deepEqual(boxes(next, ['e5']), [[11, 5, 10, 10]]);
});

test('keeps gradients and what uses them together', () => {
  let { doc, ids: [id] } = run('addGradient', docWith(square(0)), createGradient('linear'));
  ({ doc } = run('update', doc, ['e1'], { fill: { gradient: id }, stroke: { gradient: id } }));
  ({ doc } = run('updateGradient', doc, id, { x2: 0, y2: 1, stops: [{ offset: 0, color: 'lime', opacity: 1 }] }));
  assert.deepEqual([doc.gradients[0].y2, doc.gradients[0].spread], [1, 'pad']);
  assert.throws(() => SvgDoc.updateGradient(doc, id, { stops: [] }), DocError);
  assert.throws(() => SvgDoc.update(doc, ['e1'], { fill: { gradient: 'g99' } }), DocError);
  ({ doc } = run('removeGradient', doc, id));
  assert.deepEqual([doc.gradients, doc.children[0].fill, doc.children[0].stroke], [[], '#00ff00', '#00ff00']);
});

test('limits the number of elements and the depth', () => {
  const many = Array.from({ length: SvgDoc.LIMITS.elements - 3 }, () => square(0));
  const full = SvgDoc.add(SvgDoc.create(), many).doc;
  assert.throws(() => SvgDoc.add(full, square(0)), /at most 10000 elements/);
  let { doc } = SvgDoc.add(SvgDoc.create(), square(0));
  for (let i = 1; i < SvgDoc.LIMITS.depth - 1; i++) ({ doc } = SvgDoc.group(doc, [doc.children[0].id]));
  assert.throws(() => SvgDoc.group(doc, [doc.children[0].id]), /at most 63 levels deep/);
});

// ===== Undo and redo =====

test('undoes and redoes every command', () => {
  const steps = [
    (doc) => SvgDoc.add(doc, [square(0), square(20)]),
    (doc) => SvgDoc.update(doc, ['e1'], { fill: 'red' }),
    (doc) => SvgDoc.group(doc, ['e1', 'e2']),
    (doc) => SvgDoc.duplicate(doc, ['e3']),
    (doc) => SvgDoc.reorder(doc, ['e3'], 'front'),
    (doc) => SvgDoc.ungroup(doc, ['e3']),
    (doc) => SvgDoc.remove(doc, ['e1']),
    (doc) => SvgDoc.setPage(doc, { width: 5 }),
  ];
  let history = SvgDoc.startHistory(freeze(SvgDoc.create()));
  const seen = [history.doc];
  for (const step of steps) {
    history = freeze(SvgDoc.commit(history, step(history.doc).doc));
    seen.push(history.doc);
  }
  for (let i = steps.length; i > 0; i--) {
    history = freeze(SvgDoc.undo(history));
    assert.equal(history.doc, seen[i - 1]);
  }
  assert.equal(SvgDoc.undo(history).doc, seen[0], 'nothing left to undo');
  for (let i = 1; i <= steps.length; i++) {
    history = freeze(SvgDoc.redo(history));
    assert.equal(history.doc, seen[i]);
  }
  assert.equal(SvgDoc.redo(history).doc, seen.at(-1), 'nothing left to redo');
});

test('a drag is one step, and the next one another', () => {
  let history = SvgDoc.startHistory(docWith(square(0)));
  const drag = (from) => {
    for (let x = from; x <= from + 50; x++) history = SvgDoc.commit(history, SvgDoc.update(history.doc, ['e1'], { x }).doc, { merge: 'move' });
    history = SvgDoc.endMerge(history);
  };
  drag(1);
  drag(101);
  assert.equal(history.past.length, 2);
  history = SvgDoc.undo(history);
  assert.equal(history.doc.children[0].x, 51);
  history = SvgDoc.commit(history, SvgDoc.update(history.doc, ['e1'], { x: 7 }).doc, { merge: 'move' });
  assert.equal(history.future.length, 0, 'a new change ends redo');
  history = SvgDoc.undo(SvgDoc.undo(history));
  assert.equal(history.doc.children[0].x, 0);
});

test('keeps at most 200 steps and ignores commits without a change', () => {
  let history = SvgDoc.startHistory(docWith(square(0)));
  assert.equal(SvgDoc.commit(history, history.doc), history);
  for (let x = 1; x <= 250; x++) history = SvgDoc.commit(history, SvgDoc.update(history.doc, ['e1'], { x }).doc);
  assert.equal(history.past.length, 200);
  for (let i = 0; i < 300; i++) history = SvgDoc.undo(history);
  assert.equal(history.doc.children[0].x, 50);
});
