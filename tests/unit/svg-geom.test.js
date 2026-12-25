'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('./helpers.js');

const { SvgGeom, SvgDoc } = loadDrawing();
const { createElement } = SvgDoc;

function near(actual, expected, message) {
  assert.equal(actual?.length, expected.length, message);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${message ?? ''} ${actual} is not ${expected}`));
}
const box = (value) => value && [value.x, value.y, value.width, value.height];
const path = (d, look) => createElement('path', { d, ...look });
const turned = (rotate, more) => ({ x: 0, y: 0, rotate, scaleX: 1, scaleY: 1, ...more });

// ===== Path data =====

test('reads every path command, absolute and relative', () => {
  for (const [d, expected] of [
    ['M1 2 L3 4', [['M', 1, 2], ['L', 3, 4]]],
    ['m1 2 l3 4', [['M', 1, 2], ['L', 4, 6]]],
    ['M1 2 H5 h2 V9 v-1', [['M', 1, 2], ['H', 5], ['H', 7], ['V', 9], ['V', 8]]],
    ['M1 2 C1 1 2 2 3 3 c1 1 2 2 3 3', [['M', 1, 2], ['C', 1, 1, 2, 2, 3, 3], ['C', 4, 4, 5, 5, 6, 6]]],
    ['M1 2 S2 2 3 3 s2 2 3 3', [['M', 1, 2], ['S', 2, 2, 3, 3], ['S', 5, 5, 6, 6]]],
    ['M1 2 Q2 2 3 3 q2 2 3 3', [['M', 1, 2], ['Q', 2, 2, 3, 3], ['Q', 5, 5, 6, 6]]],
    ['M1 2 T3 3 t3 3', [['M', 1, 2], ['T', 3, 3], ['T', 6, 6]]],
    ['M1 2 A5 6 7 0 1 8 9 a5 6 7 1 0 1 1', [['M', 1, 2], ['A', 5, 6, 7, 0, 1, 8, 9], ['A', 5, 6, 7, 1, 0, 9, 10]]],
    ['m5 5 l1 0 z l0 1 z m1 1', [['M', 5, 5], ['L', 6, 5], ['Z'], ['L', 5, 6], ['Z'], ['M', 6, 6]]],
  ]) {
    assert.deepEqual(SvgGeom.parsePath(d), { commands: expected, valid: true }, d);
  }
});

test('reads path data written as short as possible', () => {
  assert.deepEqual(SvgGeom.parsePath('M.5.5-1-1,2e1 3').commands, [['M', 0.5, 0.5], ['L', -1, -1], ['L', 20, 3]]);
  assert.deepEqual(SvgGeom.parsePath('m1 1 1 1').commands, [['M', 1, 1], ['L', 2, 2]]);
  assert.deepEqual(SvgGeom.parsePath('M0 0a-5 5 0 01.5.5').commands, [['M', 0, 0], ['A', 5, 5, 0, 0, 1, 0.5, 0.5]]);
});

test('keeps path data up to the first mistake', () => {
  for (const [d, count] of [
    ['', 0], ['L1 1', 0], ['M1', 0], ['M1 1 L2', 1], ['M1 1 L2 2 X', 2], ['M1 1 L1e999 2', 1], ['M1 1 LNaN 2', 1], ['M1 1 A5 5 0 2 0 1 1', 1],
    ['M9e8 0 h9e8', 1], ['M1 1,,2 2', 1], ['M1 1 Z 5', 2],
  ]) {
    const { commands, valid } = SvgGeom.parsePath(d);
    assert.equal(commands.length, count, d);
    assert.equal(valid, d === '', d);
  }
});

// ===== Matrices =====

test('splits a matrix into turn and scale and puts it together again', () => {
  for (const parts of [
    { rotate: 30, scaleX: 2, scaleY: 3 }, { rotate: 180, scaleX: 1, scaleY: 1 }, { rotate: -135, scaleX: 1, scaleY: 0.5 },
    { rotate: 0, scaleX: -1, scaleY: 1 }, { rotate: 0, scaleX: 1, scaleY: -1 }, { rotate: 90, scaleX: 2, scaleY: -1 }, { rotate: 0, scaleX: 0, scaleY: 0 },
  ]) {
    const transform = { x: 4, y: -5, ...parts };
    const m = SvgGeom.toMatrix(transform, [10, 20]);
    assert.deepEqual(SvgGeom.decompose(m), parts);
    assert.deepEqual(SvgGeom.fromMatrix(m, [10, 20]), transform);
  }
  assert.equal(SvgGeom.decompose([1, 0, 0.5, 1, 0, 0]), null);
  assert.deepEqual(SvgGeom.fromMatrix([1, 0, 0.5, 1, 0, 0], [0, 0]), { matrix: [1, 0, 0.5, 1, 0, 0] });
});

test('inverts matrices', () => {
  const m = [2, 1, -1, 3, 10, 20];
  near(SvgGeom.multiply(m, SvgGeom.invert(m)), SvgGeom.IDENTITY);
  assert.equal(SvgGeom.invert([1, 1, 1, 1, 0, 0]), null);
});

// ===== Bounding boxes =====

test('measures every type of element', () => {
  for (const [type, properties, expected] of [
    ['rect', { x: 1, y: 2, width: 30, height: 40, rx: 5, ry: 5 }, [1, 2, 30, 40]],
    ['circle', { cx: 10, cy: 20, r: 5 }, [5, 15, 10, 10]],
    ['ellipse', { cx: 10, cy: 20, rx: 5, ry: 2 }, [5, 18, 10, 4]],
    ['line', { x1: 5, y1: 9, x2: 1, y2: 2 }, [1, 2, 4, 7]],
    ['polyline', { points: [[0, 0], [5, 9], [-1, 3]] }, [-1, 0, 6, 9]],
    ['polygon', { points: [[0, 0], [5, 9], [-1, 3]] }, [-1, 0, 6, 9]],
    ['path', { d: 'M0 0 C0 40 100 40 100 0' }, [0, 0, 100, 30]],
    ['path', { d: 'M0 0 Q50 40 100 0 T200 0' }, [0, -20, 200, 40]],
    ['path', { d: 'M0 0 A50 50 0 0 1 100 0' }, [0, -50, 100, 50]],
    ['path', { d: 'M0 0 A1 1 0 0 0 100 0' }, [0, 0, 100, 50]],
    ['path', { d: 'M0 0 C0 40 100 40 100 0 S200 -40 200 0' }, [0, -30, 200, 60]],
    ['path', { d: 'M500 500 M0 0 H5 V5' }, [0, 0, 5, 5]],
  ]) {
    near(box(SvgGeom.localBounds(createElement(type, properties))), expected, type);
  }
});

test('measures arcs exactly, also when their radius has to grow', () => {
  for (let i = 0; i < 60; i++) {
    const [rx, ry, angle, from] = [20 + 13 * (i % 7), 20 + 17 * (i % 5), i * 37, i * 0.7];
    const grows = i % 3 === 0; // Half an ellipse, from radii that are too small.
    const turn = grows ? Math.PI : 0.3 + ((i * 0.41) % 5.6);
    const pointAt = (t) => SvgGeom.apply(SvgGeom.rotation(angle), rx * Math.cos(t), ry * Math.sin(t));
    const steps = Array.from({ length: 5001 }, (_, step) => pointAt(from + (turn * step) / 5000));
    const [xs, ys] = [0, 1].map((axis) => steps.map((point) => point[axis]));
    const factor = grows ? 0.4 : 1;
    const d = [['M', ...steps[0]], ['A', rx * factor, ry * factor, angle, turn > Math.PI ? 1 : 0, 1, ...steps.at(-1)]];
    const { x, y, width, height } = SvgGeom.localBounds(path(d));
    const expected = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    [x, y, x + width, y + height].forEach((value, side) => assert.ok(Math.abs(value - expected[side]) < 0.001, JSON.stringify(d)));
  }
});

test('has no box where there is nothing', () => {
  for (const element of [createElement('group'), createElement('polygon'), path('M5 5')]) {
    assert.equal(SvgGeom.bounds(element), null);
    assert.deepEqual(SvgGeom.pivot(element), [0, 0]);
  }
});

test('measures text roughly, by its anchor, or as the page says', () => {
  const at = (anchor) => SvgGeom.bounds(createElement('text', { x: 100, y: 50, content: 'Hello', anchor }));
  const { width, y, height } = at('start');
  assert.ok(width > 30 && width < 50 && y < 50 && y + height > 50);
  near([at('middle').x, at('end').x], [100 - width / 2, 100 - width]);
  const measureText = () => ({ x: 1, y: 2, width: 3, height: 4 });
  near(box(SvgGeom.bounds(createElement('text', { content: 'a' }), { measureText })), [1, 2, 3, 4]);
});

test('measures transformed elements tightly', () => {
  const square = { x: 0, y: 0, width: 10, height: 10 };
  const half = 5 * Math.SQRT2;
  near(box(SvgGeom.bounds(createElement('rect', { ...square, transform: turned(45) }))), [5 - half, 5 - half, 2 * half, 2 * half]);
  near(box(SvgGeom.bounds(createElement('rect', { ...square, transform: turned(0, { x: 3, scaleX: 2 }) }))), [-2, 0, 20, 10]);
  near(box(SvgGeom.bounds(createElement('circle', { r: 5, transform: turned(30) }))), [-5, -5, 10, 10]);
  near(box(SvgGeom.bounds(createElement('rect', { ...square, transform: { matrix: [1, 0, 1, 1, 0, 0] } }))), [0, 0, 20, 10]);
  near(box(SvgGeom.bounds(createElement('rect', square), { parentMatrix: [2, 0, 0, 2, 1, 1] })), [1, 1, 20, 20]);
});

test('measures groups through the transforms inside them, without what is hidden', () => {
  const inner = createElement('group', { transform: turned(90), children: [createElement('rect', { width: 20, height: 10 })] });
  const hidden = createElement('rect', { x: 500, width: 5, height: 5, visible: false });
  const outer = createElement('group', { transform: turned(0, { x: 100 }), children: [inner, hidden] });
  near(box(SvgGeom.bounds(outer)), [105, -5, 10, 20]);
  near(box(SvgGeom.localBounds(outer)), [5, -5, 10, 20]);
});

test('measures strokes with their joins and caps', () => {
  const stroke = { stroke: '#000', strokeWidth: 2 };
  const corner = 'M0 10 L10 0 L20 10';
  const miter = Math.SQRT2;
  for (const [element, expected] of [
    [createElement('rect', { width: 10, height: 10, ...stroke }), [-1, -1, 12, 12]],
    [createElement('circle', { r: 5, ...stroke }), [-6, -6, 12, 12]],
    [path('M0 0 H10', stroke), [0, -1, 10, 2]],
    [path('M0 0 H10', { ...stroke, linecap: 'square' }), [-1, -1, 12, 2]],
    [path('M0 0 H10', { ...stroke, linecap: 'round' }), [-1, -1, 12, 2]],
    [path('M5 5 H5', { ...stroke, linecap: 'round' }), [4, 4, 2, 2]],
    [path(corner, stroke), [-miter / 2, -miter, 20 + miter, 10 + miter * 1.5]],
    [path(corner, { ...stroke, linejoin: 'round' }), [-miter / 2, -1, 20 + miter, 11 + miter / 2]],
    [path(corner, { ...stroke, linejoin: 'bevel' }), [-miter / 2, -miter / 2, 20 + miter, 10 + miter]],
    [path(corner, { ...stroke, miterlimit: 1 }), [-miter / 2, -miter / 2, 20 + miter, 10 + miter]],
    [path('M0 0 H10', { ...stroke, stroke: 'none' }), [0, 0, 10, 0]],
    [createElement('rect', { width: 10, height: 10, ...stroke, transform: turned(0, { scaleX: 2 }) }), [-7, -1, 24, 12]],
  ]) {
    near(box(SvgGeom.bounds(element, { stroke: true })), expected, JSON.stringify(element));
  }
});

// ===== Hit tests =====

test('tells the fill, the stroke and the outside apart', () => {
  const circle = createElement('circle', { cx: 50, cy: 50, r: 20, stroke: 'red', strokeWidth: 4 });
  assert.equal(SvgGeom.hit(circle, 50, 50), 'fill');
  assert.equal(SvgGeom.hit(circle, 71.5, 50), 'stroke');
  assert.equal(SvgGeom.hit(circle, 68.5, 50), 'stroke');
  assert.equal(SvgGeom.hit(circle, 73, 50), null);
  assert.equal(SvgGeom.hit(circle, 73, 50, { tolerance: 2 }), 'stroke');
  assert.equal(SvgGeom.hit(createElement('circle', { r: 20, fill: 'none' }), 0, 0), null);
  assert.equal(SvgGeom.hit(createElement('rect', { width: 20, height: 20, rx: 10, ry: 10 }), 1, 1), null);
  assert.equal(SvgGeom.hit(createElement('text', { x: 0, y: 20, content: 'Hello' }), 5, 15), 'fill');
});

test('follows the fill rule and closes open shapes', () => {
  const rings = 'M0 0 H30 V30 H0 Z M10 10 H20 V20 H10 Z';
  assert.equal(SvgGeom.hit(path(rings), 15, 15), 'fill');
  assert.equal(SvgGeom.hit(path(rings, { fillRule: 'evenodd' }), 15, 15), null);
  assert.equal(SvgGeom.hit(path('M0 0 H30 V30 H0 Z M10 10 V20 H20 V10 Z'), 15, 15), null);
  assert.equal(SvgGeom.hit(createElement('polyline', { points: [[0, 0], [20, 0], [0, 20]] }), 4, 4), 'fill');
});

test('hits strokes at their caps and corners', () => {
  const line = (linecap) => createElement('line', { x2: 10, stroke: 'red', strokeWidth: 4, linecap });
  assert.deepEqual(['butt', 'square', 'round'].map((cap) => SvgGeom.hit(line(cap), 11.7, 1.7)), [null, 'stroke', null]);
  assert.deepEqual(['butt', 'square', 'round'].map((cap) => SvgGeom.hit(line(cap), 11.7, 0)), [null, 'stroke', 'stroke']);
  const corner = (linejoin) => path('M0 10 L10 0 L20 10', { fill: 'none', stroke: 'red', strokeWidth: 4, linejoin });
  assert.deepEqual(['miter', 'round', 'bevel'].map((join) => SvgGeom.hit(corner(join), 10, -2.5)), ['stroke', null, null]);
  assert.deepEqual(['miter', 'round', 'bevel'].map((join) => SvgGeom.hit(corner(join), 10, -1.8)), ['stroke', 'stroke', null]);
});

test('hits transformed elements where they are drawn', () => {
  const bar = createElement('rect', { width: 100, height: 10, transform: turned(90) });
  assert.equal(SvgGeom.hit(bar, 50, 40), 'fill');
  assert.equal(SvgGeom.hit(bar, 10, 5), null);
  assert.equal(SvgGeom.hit(createElement('rect', { width: 9, height: 9, transform: turned(0, { scaleX: 0 }) }), 4.5, 4), null);
});

test('picks the topmost element and the groups around it', () => {
  let { doc } = SvgDoc.add(SvgDoc.create(), [
    createElement('rect', { width: 50, height: 50 }),
    createElement('group', { transform: turned(0, { x: 10 }), children: [createElement('rect', { width: 20, height: 20 })] }),
  ]);
  assert.deepEqual(SvgGeom.pick(doc.children, 25, 10), ['e2', 'e3']);
  assert.deepEqual(SvgGeom.pick(doc.children, 5, 10), ['e1']);
  assert.equal(SvgGeom.pick(doc.children, 60, 10), null);
  ({ doc } = SvgDoc.update(doc, ['e2'], { locked: true }));
  assert.deepEqual(SvgGeom.pick(doc.children, 25, 10), ['e1']);
  ({ doc } = SvgDoc.update(doc, ['e1'], { visible: false }));
  assert.equal(SvgGeom.pick(doc.children, 25, 10), null);
});

test('finds what is completely inside a selection rectangle', () => {
  const { doc } = SvgDoc.add(SvgDoc.create(), [
    createElement('rect', { x: 10, y: 10, width: 20, height: 20, stroke: 'red', strokeWidth: 4 }),
    createElement('circle', { cx: 50, cy: 20, r: 10 }),
    createElement('rect', { x: 12, y: 12, width: 1, height: 1, locked: true }),
    createElement('group'),
  ]);
  const inside = (x, y, width, height, options) => SvgGeom.inside(doc.children, { x, y, width, height }, options);
  assert.deepEqual(inside(0, 0, 100, 100), ['e1', 'e2']);
  assert.deepEqual(inside(10, 10, 40, 40), ['e1']);
  assert.deepEqual(inside(10, 10, 40, 40, { stroke: true }), []);
});
