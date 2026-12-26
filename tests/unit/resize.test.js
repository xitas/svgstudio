'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { Resize, SvgDoc, SvgGeom } = loadEditor();
const { createElement } = SvgDoc;

const nearly = (actual, expected, what = '') =>
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-4, `${what}: ${actual} is not ${expected}`));
const boxOf = (element) => Object.values(SvgGeom.bounds(element));
const BOX = { x: 10, y: 20, width: 100, height: 50 };
const moved = (handle, point, options) => {
  const m = Resize.resizeMatrix(BOX, handle, point, options);
  const [[x1, y1], [x2, y2]] = [SvgGeom.apply(m, 10, 20), SvgGeom.apply(m, 110, 70)];
  return [x1, y1, x2, y2];
};

test('a handle moves its sides, and the others stay', () => {
  nearly(moved('se', [130, 90]), [10, 20, 130, 90]);
  nearly(moved('nw', [0, 0]), [0, 0, 110, 70]);
  nearly(moved('e', [60, 999]), [10, 20, 60, 70]);
  nearly(moved('n', [999, 45]), [10, 45, 110, 70]);
  nearly(moved('se', [-40, 90]), [10, 20, -40, 90], 'past the other side');
});

test('Shift keeps the proportions and Alt the center', () => {
  nearly(moved('se', [210, 90], { isProportional: true }), [10, 20, 210, 120]);
  nearly(moved('e', [210, 0], { isProportional: true }), [10, -5, 210, 95]);
  nearly(moved('se', [120, 80], { isCentered: true }), [0, 10, 120, 80]);
  nearly(moved('w', [-40, 0], { isCentered: true, isProportional: true }), [-40, -5, 160, 95]);
});

test('a side never gets to nothing, and a flat box has one side to change', () => {
  const [x1, , x2] = moved('e', [10, 0], { smallest: 1 });
  assert.equal(Math.round((x2 - x1) * 1e6) / 1e6, 1);
  assert.deepEqual(Resize.resizeMatrix({ x: 0, y: 5, width: 10, height: 0 }, 'se', [20, 90]).slice(0, 4), [2, 0, 0, 1]);
});

test('turns by whole degrees, or to steps of 15 with Shift', () => {
  assert.equal(Resize.turnBy([0, 0], [10, 0], [10, 10.1]), 45);
  assert.equal(Resize.turnBy([0, 0], [10, 0], [10, 9], 10, true), 35, 'from 10 to 45');
  assert.equal(Resize.turnBy([0, 0], [10, 1], [10, -1], 0), -11);
  assert.equal(Resize.turnBy([0, 0], [-10, 1], [-10, -1], 0), 11, 'the short way');
});

test('every element follows a matrix exactly, whatever it was before', () => {
  const shapes = [
    ['rect', { x: 5, y: 6, width: 30, height: 20, rx: 0 }],
    ['circle', { cx: 5, cy: 6, r: 9 }],
    ['ellipse', { cx: 5, cy: 6, rx: 9, ry: 4 }],
    ['line', { x1: 1, y1: 2, x2: 30, y2: 14 }],
    ['polygon', { points: [[0, 0], [10, 0], [5, 9]] }],
    ['path', { d: 'M0 0 H20 V5 C10 0 10 10 20 30 S3 4 5 6 Q9 9 1 2 T7 7 A9 5 30 0 1 12 12 A4 6 90 1 0 3 5 L5 6 Z' }],
    ['text', { x: 3, y: 4, content: 'Hello', letterSpacing: 2 }],
    ['group', { children: [createElement('rect', { x: 5, y: 6, width: 30, height: 20 })] }],
  ];
  const befores = [{}, { rotate: 90 }, { x: 7, y: 8, rotate: 30, scaleX: 2, scaleY: -1 }, { matrix: [1, 0.5, 0, 2, 3, 4] }];
  const matrices = {
    move: Resize.translation(3, -4),
    wider: Resize.resizeMatrix(BOX, 'e', [210, 0]),
    larger: Resize.resizeMatrix(BOX, 'se', [210, 120]),
    turn: Resize.turnMatrix([50, 50], 33),
    half: Resize.turnMatrix([50, 50], 180),
    flip: Resize.flipMatrix(BOX, true),
    uneven: Resize.resizeMatrix(BOX, 'nw', [-30, 60]),
  };
  const points = (element, matrix) => {
    if (element.type === 'group') return SvgGeom.bounds(element.children[0], { parentMatrix: matrix });
    return SvgGeom.bounds({ ...element, transform: { matrix } });
  };
  for (const transform of befores) {
    for (const [type, properties] of shapes) {
      const element = createElement(type, { ...properties, transform }, 'e1');
      for (const [name, matrix] of Object.entries(matrices)) {
        const after = Resize.transformed(element, matrix);
        const expected = points(element, SvgGeom.multiply(matrix, SvgGeom.matrixOf(element)));
        nearly(boxOf(after), Object.values(expected), `${type} ${JSON.stringify(transform)} ${name}`);
        const { doc } = SvgDoc.add(SvgDoc.create(), element);
        assert.doesNotThrow(() => SvgDoc.put(doc, [after]), `${type} ${name}`);
      }
    }
  }
});

test('the new size goes into the numbers, and strokes stay as wide', () => {
  const wider = Resize.resizeMatrix(BOX, 'e', [210, 0]);
  const rect = Resize.transformed(createElement('rect', { x: 10, y: 20, width: 100, height: 50, rx: 4, ry: 4 }), wider);
  assert.deepEqual([rect.x, rect.width, rect.rx, rect.transform], [10, 200, 4, { ...SvgDoc.NO_TRANSFORM }]);
  const circle = Resize.transformed(createElement('circle', { cx: 60, cy: 45, r: 25 }), wider);
  assert.deepEqual([circle.type, circle.rx, circle.ry, 'r' in circle], ['ellipse', 50, 25, false]);
  const text = Resize.transformed(createElement('text', { content: 'A', fontSize: 10, letterSpacing: 1 }), Resize.resizeMatrix(BOX, 'se', [210, 120]));
  assert.deepEqual([text.fontSize, text.letterSpacing, SvgGeom.isPlain(text.transform)], [20, 2, true]);
  const turned = Resize.transformed(createElement('circle', { cx: 60, cy: 45, r: 25 }), Resize.turnMatrix([10, 45], 90));
  assert.deepEqual([turned.cx, turned.cy, turned.transform.rotate], [10, 95, 0]);
  const half = Resize.transformed(createElement('rect', { width: 10, height: 10 }), Resize.turnMatrix([5, 5], 180));
  assert.deepEqual([half.transform.rotate, half.transform.scaleX], [180, 1]);
});

test('a gradient with a place in the drawing is resized along', () => {
  const gradients = [{ ...SvgDoc.createGradient('linear', { units: 'userSpaceOnUse', x2: 100 }), id: 'g1' }];
  const rect = createElement('rect', { x: 10, y: 20, width: 100, height: 50, fill: { gradient: 'g1' } });
  const after = Resize.transformed(rect, Resize.resizeMatrix(BOX, 'e', [210, 0]), gradients);
  assert.deepEqual([after.width, after.transform.scaleX], [100, 2]);
  nearly(boxOf(after), [10, 20, 200, 50]);
});

test('new geometry stays in place when the shape is turned', () => {
  const path = createElement('path', { d: 'M0 0 L10 0 L10 10', transform: { rotate: 45 } });
  const place = SvgGeom.apply(SvgGeom.matrixOf(path), 10, 0);
  const next = Resize.withGeometry(path, { d: [['M', 0, 0], ['L', 10, 0], ['L', 90, 40]] });
  nearly(SvgGeom.apply(SvgGeom.matrixOf(next), 10, 0), place);
});
