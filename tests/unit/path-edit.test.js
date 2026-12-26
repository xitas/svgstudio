'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { PathEdit, SvgGeom } = loadEditor();
const read = (text) => PathEdit.read(SvgGeom.parsePath(text).commands);
const text = (parts) => PathEdit.write(parts).map(([letter, ...n]) => letter + n.map((value) => Math.round(value * 100) / 100).join(' ')).join(' ');

test('reads every command as points and writes them back', () => {
  for (const [given, expected = given] of [
    ['M0 0 L10 0 L10 10'],
    ['M0 0 L10 0 L10 10 Z'],
    ['M0 0 C1 2 3 4 5 6 L9 9 M20 20 L30 30'],
    ['M0 0 C0 5 10 5 10 0 C10 -5 0 -5 0 0 Z'],
    ['M0 0 H10 V10 H0 L0 0 Z', 'M0 0 L10 0 L10 10 L0 10 Z'],
    ['M0 0 Q5 10 10 0', 'M0 0 C3.33 6.67 6.67 6.67 10 0'],
  ]) {
    assert.equal(text(read(given)), expected);
  }
  const arc = read('M0 0 A10 10 0 0 1 20 0');
  assert.ok(arc[0].nodes.length > 2);
  const box = SvgGeom.localBounds({ type: 'path', d: PathEdit.write(arc) });
  assert.ok(Math.abs(box.height - 10) < 0.001);
});

test('moves points with their handles, and handles alone', () => {
  const parts = read('M0 0 C0 5 5 10 10 10 C15 10 20 5 20 0');
  assert.ok(PathEdit.isSmooth(parts[0].nodes[1]));
  assert.equal(text(PathEdit.movePoint(parts, [0, 1], 10, 20)), 'M0 0 C0 5 5 20 10 20 C15 20 20 5 20 0');
  // The opposite handle of a smooth point turns along and keeps its length.
  assert.equal(text(PathEdit.moveHandle(parts, [0, 1], 'out', 10, 20)), 'M0 0 C0 5 10 5 10 10 C10 20 20 5 20 0');
  assert.equal(text(PathEdit.moveHandle(parts, [0, 1], 'out', 10, 20, { isKeptSmooth: false })), 'M0 0 C0 5 5 10 10 10 C10 20 20 5 20 0');
  // While drawing, both are as long.
  const drawn = PathEdit.moveHandle([{ closed: false, nodes: [PathEdit.node(5, 5)] }], [0, 0], 'out', 8, 5, { isEven: true });
  assert.deepEqual([drawn[0].nodes[0].in, drawn[0].nodes[0].out], [[2, 5], [8, 5]]);
  assert.equal(text(parts), 'M0 0 C0 5 5 10 10 10 C15 10 20 5 20 0', 'the old path is as it was');
});

test('switches between corner and smooth', () => {
  const corner = read('M0 0 L30 30 L60 0');
  const smooth = PathEdit.toggleSmooth(corner, [0, 1]);
  assert.ok(PathEdit.isSmooth(smooth[0].nodes[1]));
  assert.equal(smooth[0].nodes[1].out[1], 30, 'along the line between the neighbors');
  assert.equal(text(PathEdit.toggleSmooth(smooth, [0, 1])), 'M0 0 L30 30 L60 0');
  // An end has one neighbor, and the first point of a closed path has two.
  assert.deepEqual(PathEdit.toggleSmooth(corner, [0, 0])[0].nodes[0].in, null);
  assert.ok(PathEdit.isSmooth(PathEdit.toggleSmooth(read('M0 0 L30 30 L60 0 Z'), [0, 0])[0].nodes[0]));
});

test('adds a point on the outline without changing it', () => {
  const line = read('M0 0 L10 0 L10 10 Z');
  const onLine = PathEdit.nearest(line, 4, 1);
  assert.deepEqual([onLine.segment, onLine.x, onLine.y, onLine.distance], [0, 4, 0, 1]);
  assert.equal(text(PathEdit.addPoint(line, onLine).parts), 'M0 0 L4 0 L10 0 L10 10 Z');
  const closing = PathEdit.addPoint(line, PathEdit.nearest(line, 5, 5));
  assert.deepEqual([text(closing.parts), closing.place], ['M0 0 L10 0 L10 10 L5 5 Z', [0, 3]]);

  const curve = read('M0 0 C0 40 60 40 60 0');
  const { parts } = PathEdit.addPoint(curve, PathEdit.nearest(curve, 30, 35));
  assert.equal(text(parts), 'M0 0 C0 20 15 30 30 30 C45 30 60 20 60 0');
  assert.ok(PathEdit.isSmooth(parts[0].nodes[1]));
  assert.equal(PathEdit.nearest([], 0, 0), null);
});

test('removes points, and parts without a side left', () => {
  const parts = read('M0 0 L10 0 L10 10 M50 50 L60 60');
  assert.equal(text(PathEdit.removePoint(parts, [0, 1])), 'M0 0 L10 10 M50 50 L60 60');
  const one = PathEdit.removePoint(parts, [1, 0]);
  assert.equal(text(one), 'M0 0 L10 0 L10 10');
  assert.deepEqual(PathEdit.removePoint(PathEdit.removePoint(one, [0, 0]), [0, 0]), []);
});
