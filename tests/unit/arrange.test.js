'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { Arrange } = loadEditor();
const box = (x, y, width = 10, height = 10) => ({ x, y, width, height });

test('the box around several, some of which have none', () => {
  assert.deepEqual(Arrange.union([box(0, 5), null, box(20, 0, 5, 5)]), { x: 0, y: 0, width: 25, height: 15 });
  assert.equal(Arrange.union([null]), null);
});

test('snaps sides and centers to those of other shapes, with a guide', () => {
  const lines = Arrange.linesOf([box(100, 0, 40, 20)]);
  // The left side near the left side, and the center near the bottom.
  const { dx, dy, guides } = Arrange.snap(box(98, 16), { lines, tolerance: 4 });
  assert.deepEqual([dx, dy], [2, -1]);
  assert.deepEqual(guides, [
    { axis: 'x', at: 100, from: 0, to: 25 },
    { axis: 'y', at: 20, from: 100, to: 140 },
  ]);
  assert.deepEqual(Arrange.snap(box(115.5, 90), { lines, tolerance: 4 }).dx, -0.5, 'the closest of all counts');
  assert.deepEqual(Arrange.snap(box(60, 60), { lines, tolerance: 4, step: 1 }), { dx: 0, dy: 0, guides: [] });
  assert.equal(Arrange.snap(box(98, 60), { lines, tolerance: 4, axes: ['y'] }).dx, 0);
  assert.equal(Arrange.snap(box(92, 60), { lines, tolerance: 4, parts: { x: [1] } }).dx, -2);
});

test('snaps to the grid, unless a shape is closer', () => {
  assert.deepEqual(Arrange.snap(box(13, 27), { grid: 10 }), { dx: -3, dy: 3, guides: [] });
  const lines = Arrange.linesOf([box(14, 100)]);
  assert.equal(Arrange.snap(box(13, 27), { grid: 10, lines, tolerance: 4 }).dx, 1);
  assert.equal(Arrange.snap(box(10.5, 27), { grid: 10, lines, tolerance: 4 }).dx, -0.5);
});
