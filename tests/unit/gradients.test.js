'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { Gradients, SvgDoc } = loadEditor();
const BOX = { x: 10, y: 20, width: 200, height: 100 };
const STOPS = [
  { offset: 0, color: '#000000', opacity: 1 },
  { offset: 0.5, color: '#ff0000', opacity: 0.5 },
  { offset: 1, color: '#ffffff', opacity: 1 },
];
const offsets = ({ stops, index }) => [stops.map(({ offset }) => offset), index];

test('adds a stop with the color that was there', () => {
  assert.deepEqual(Gradients.colorAt(STOPS, 0.25), { color: '#800000', opacity: 0.75 });
  const { stops, index } = Gradients.addStop(STOPS, 0.25);
  assert.deepEqual([stops.length, index, stops[1]], [4, 1, { offset: 0.25, color: '#800000', opacity: 0.75 }]);
  assert.equal(Gradients.addStop(STOPS, 1).index, 3);
});

test('moves stops past each other and keeps at least two', () => {
  assert.deepEqual(offsets(Gradients.moveStop(STOPS, 0, 0.7)), [[0.5, 0.7, 1], 1]);
  assert.deepEqual(offsets(Gradients.moveStop(STOPS, 2, -3)), [[0, 0, 0.5], 1]);
  assert.deepEqual(offsets(Gradients.moveStop(STOPS, 1, 0.5)), [[0, 0.5, 1], 1]);
  const two = Gradients.removeStop(STOPS, 1);
  assert.deepEqual(offsets(two), [[0, 1], 0]);
  assert.equal(Gradients.removeStop(two.stops, 0).stops.length, 2);
});

test('sets the angle so that the gradient still covers the shape', () => {
  const linear = Gradients.fromColor('#112233');
  assert.deepEqual(Gradients.read(linear, BOX), { angle: 0 });
  const down = Gradients.change(linear, BOX, 'angle', 90);
  assert.deepEqual([down.x1, down.y1, down.x2, down.y2], [0.5, 0, 0.5, 1]);
  const slanted = Gradients.change(down, BOX, 'angle', 45);
  assert.deepEqual([slanted.x1, slanted.y1, slanted.x2, slanted.y2], [0, 0, 1, 1]);
  assert.equal(Gradients.read(slanted, BOX).angle, 45);
  const onTop = Gradients.change(SvgDoc.createGradient('linear'), BOX, 'angle', 90);
  assert.deepEqual([onTop.x1, onTop.y1, onTop.x2, onTop.y2], [0.5, 0, 0.5, 1], 'around the middle of the shape');
});

test('sets the center and radius, also of gradients placed in the drawing', () => {
  const radial = Gradients.withType(Gradients.fromColor('#ffffff'), 'radial');
  assert.deepEqual(Gradients.read(radial, BOX), { cx: 0.5, cy: 0.5, r: 0.5 });
  const moved = Gradients.change(Gradients.change(radial, BOX, 'cx', 0.25), BOX, 'r', 0.8);
  assert.deepEqual([moved.cx, moved.fx, moved.cy, moved.r], [0.25, 0.25, 0.5, 0.8]);
  const placed = SvgDoc.createGradient('radial', { units: 'userSpaceOnUse', cx: 60, cy: 45, r: 50, fx: 60, fy: 45, transform: [2, 0, 0, 2, 0, 0] });
  const after = Gradients.change(placed, BOX, 'cx', 0.5);
  assert.deepEqual([after.cx, after.fx], [55, 55]);
  assert.equal(Gradients.read(after, BOX).cx, 0.5);
});

test('handles sit on the shape and can be dragged', () => {
  const linear = Gradients.fromColor('#112233');
  assert.deepEqual(Gradients.handles(linear, BOX), { start: [10, 70], end: [210, 70] });
  const after = Gradients.moveHandle(linear, BOX, 'end', 110, 120);
  assert.deepEqual([after.x2, after.y2], [0.5, 1]);
  const radial = Gradients.withType(linear, 'radial');
  assert.deepEqual(Gradients.handles(radial, BOX), { center: [110, 70], radius: [210, 70] });
  assert.equal(Gradients.moveHandle(radial, BOX, 'radius', 160, 70).r, 0.25);
  assert.equal(Gradients.moveHandle(radial, BOX, 'center', 10, 20).fx, 0);
});

test('as a style for the page', () => {
  assert.equal(Gradients.css({ type: 'linear', stops: STOPS.slice(0, 2) }), 'linear-gradient(to right, rgba(0, 0, 0, 1) 0%, rgba(255, 0, 0, 0.5) 50%)');
});
