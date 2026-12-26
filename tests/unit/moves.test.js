'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { Moves, SvgDoc, SvgGeom } = loadEditor();
const { createElement } = SvgDoc;

const nearly = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-5, `${actual} is not ${expected}`));
const boxOf = (element) => Object.values(SvgGeom.bounds(element));

test('moving puts the position into the numbers of the shape', () => {
  const { moved } = Moves;
  const rect = moved(createElement('rect', { x: 0.1, y: 5, width: 9, height: 9 }), 0.2, -5);
  assert.deepEqual([rect.x, rect.y, rect.transform], [0.3, 0, { ...SvgDoc.NO_TRANSFORM }]);
  const line = moved(createElement('line', { x1: 1, y1: 2, x2: 3, y2: 4 }), 10, 20);
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [11, 22, 13, 24]);
  const path = moved(createElement('path', { d: 'M1 2 H3 V4 A5 6 7 0 1 8 9 Z' }), 10, 20);
  assert.deepEqual(path.d, [['M', 11, 22], ['H', 13], ['V', 24], ['A', 5, 6, 7, 0, 1, 18, 29], ['Z']]);
});

test('every kind of element moves by exactly the distance, however it is transformed', () => {
  const shapes = [
    ['rect', { x: 5, y: 6, width: 30, height: 20 }],
    ['circle', { cx: 5, cy: 6, r: 9 }],
    ['ellipse', { cx: 5, cy: 6, rx: 9, ry: 4 }],
    ['line', { x1: 1, y1: 2, x2: 30, y2: 14 }],
    ['polygon', { points: [[0, 0], [10, 0], [5, 9]] }],
    ['path', { d: 'M0 0 C10 0 10 10 20 30 L5 6 Z' }],
    ['text', { x: 3, y: 4, content: 'Hello' }],
    ['group', { children: [createElement('rect', { x: 5, y: 6, width: 30, height: 20 })] }],
  ];
  for (const transform of [{}, { x: 7, y: 8, rotate: 30, scaleX: 2, scaleY: -1 }, { matrix: [1, 0.5, 0, 2, 3, 4] }]) {
    for (const [type, properties] of shapes) {
      const element = createElement(type, { ...properties, transform });
      const [x, y, width, height] = boxOf(element);
      nearly(boxOf(Moves.moved(element, 12, -7)), [x + 12, y - 7, width, height]);
    }
  }
});

test('a gradient with a place in the drawing moves along', () => {
  const rect = createElement('rect', { x: 5, width: 9, height: 9, fill: { gradient: 'g1' } });
  const placed = { ...SvgDoc.createGradient('linear', { units: 'userSpaceOnUse' }), id: 'g1' };
  assert.deepEqual([Moves.moved(rect, 3, 0, [placed]).x, Moves.moved(rect, 3, 0, [placed]).transform.x], [5, 3]);
  assert.equal(Moves.moved(rect, 3, 0, [{ ...placed, units: 'objectBoundingBox' }]).x, 8);
});

test('a drag moves in whole units, finer when zoomed in, and straight with Shift', () => {
  assert.deepEqual(Moves.dragDistance(10.4, -3.6, 1), [10, -4]);
  assert.deepEqual(Moves.dragDistance(10, 5, 0.5), [20, 10]);
  assert.deepEqual(Moves.dragDistance(13, 5, 10), [1.3, 0.5]);
  assert.deepEqual(Moves.dragDistance(10, -30, 1, true), [0, -30]);
  assert.deepEqual(Moves.dragDistance(-31, 30, 1, true), [-31, 0]);
});

test('arrow keys move by 1, or 10 with Shift', () => {
  assert.deepEqual(Moves.nudge('ArrowLeft', false), [-1, 0]);
  assert.deepEqual(Moves.nudge('ArrowDown', true), [0, 10]);
  assert.equal(Moves.nudge('Enter', false), null);
});

test('finds the place between chips, also over several lines', () => {
  const box = (left, top) => ({ left, top, right: left + 50, bottom: top + 20 });
  const wrapped = [box(0, 0), box(60, 0), box(0, 30), box(60, 30)];
  for (const [x, y, expected] of [
    [10, 10, 0], [40, 10, 1], [100, 10, 2], [10, 40, 2], [70, 40, 3], [200, 40, 4], [10, 90, 4],
  ]) {
    assert.equal(Moves.dropIndex(wrapped, x, y), expected, `${x}, ${y}`);
  }
  const column = [box(0, 0), box(0, 30)];
  assert.deepEqual([5, 15, 45].map((y) => Moves.dropIndex(column, 300, y, true)), [0, 1, 2]);
  // Dropped right before or after itself, a chip stays.
  assert.deepEqual([0, 1, 2, 4].map((drop) => Moves.indexWithout(1, drop)), [0, 1, 1, 3]);
});

test('fits the page and zooms within limits', () => {
  assert.equal(Moves.fitZoom({ width: 100, height: 50 }, 300, 100), 2);
  assert.ok(Moves.wheelZoom(1, -100) > 1);
  assert.ok(Math.abs(Moves.wheelZoom(Moves.wheelZoom(1, -100), 100) - 1) < 1e-9);
  assert.equal(Moves.wheelZoom(64, -1000), 64);
  assert.deepEqual(Moves.viewMatrix({ width: 200, height: 100, viewBox: { x: 10, y: 0, width: 50, height: 50 } }, 2), [4, 0, 0, 4, 60, 0]);
});
