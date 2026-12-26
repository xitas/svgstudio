'use strict';

// Aligning, distributing and snapping boxes. Pure.
const Arrange = (() => {
  const SIDES = { left: ['x', 0], center: ['x', 0.5], right: ['x', 1], top: ['y', 0], middle: ['y', 0.5], bottom: ['y', 1] };
  const LENGTH = { x: 'width', y: 'height' };
  const at = (box, axis, part) => box[axis] + part * box[LENGTH[axis]];

  // The smallest box around others, or null.
  function union(boxes) {
    const all = boxes.filter(Boolean);
    if (!all.length) return null;
    const [x, y] = ['x', 'y'].map((axis) => Math.min(...all.map((box) => box[axis])));
    const [right, bottom] = ['x', 'y'].map((axis) => Math.max(...all.map((box) => at(box, axis, 1))));
    return { x, y, width: right - x, height: bottom - y };
  }

  const along = (axis, by) => (axis === 'x' ? [by, 0] : [0, by]);

  // How far each box moves, as [dx, dy], to line up with one side of `whole`.
  function align(boxes, side, whole) {
    const [axis, part] = SIDES[side];
    return boxes.map((box) => along(axis, at(whole, axis, part) - at(box, axis, part)));
  }

  // The same for equal gaps between the boxes. The outermost two stay.
  function distribute(boxes, axis) {
    const order = boxes.map((box, index) => ({ box, index })).sort((a, b) => at(a.box, axis, 0.5) - at(b.box, axis, 0.5));
    const moves = boxes.map(() => [0, 0]);
    if (boxes.length < 3) return moves;
    const [first, last] = [order[0].box, order.at(-1).box];
    const sizes = order.reduce((sum, { box }) => sum + box[LENGTH[axis]], 0);
    const gap = (at(last, axis, 1) - first[axis] - sizes) / (boxes.length - 1);
    let place = first[axis];
    for (const { box, index } of order) {
      moves[index] = along(axis, place - box[axis]);
      place += box[LENGTH[axis]] + gap;
    }
    // The last one ends up where it was, except for rounding.
    moves[order.at(-1).index] = [0, 0];
    return moves;
  }

  // ===== Snapping =====

  // The lines that other boxes offer: their sides and centers. Each knows how
  // far its box reaches along it.
  function linesOf(boxes) {
    const lines = { x: [], y: [] };
    for (const box of boxes) {
      for (const [axis, other] of [['x', 'y'], ['y', 'x']]) {
        for (const part of [0, 0.5, 1]) lines[axis].push({ at: at(box, axis, part), from: box[other], to: at(box, other, 1) });
      }
    }
    return lines;
  }

  // How far a box moves to snap, with the guides to show for it. Its sides and
  // center go to lines that are up to `tolerance` away, or its first sides to
  // the next line of a grid if that is closer. What snaps to nothing goes to
  // whole steps. Options: `axes`, to leave one out, and `parts`, to use only
  // some of the sides, such as { x: [1] } for the right one.
  function snap(box, { lines = { x: [], y: [] }, tolerance = 0, grid = 0, step = 0, axes = ['x', 'y'], parts = {} }) {
    const move = { x: 0, y: 0 };
    const isOnLine = { x: false, y: false };
    for (const axis of axes) {
      const sides = parts[axis] ?? (box[LENGTH[axis]] ? [0, 0.5, 1] : [0]);
      let best = tolerance;
      for (const line of lines[axis]) {
        for (const part of sides) {
          const by = line.at - at(box, axis, part);
          if (Math.abs(by) < best || (Math.abs(by) === best && !isOnLine[axis])) [best, move[axis], isOnLine[axis]] = [Math.abs(by), by, true];
        }
      }
      const place = at(box, axis, sides[0]);
      const spacing = grid || step;
      const by = spacing ? Math.round(place / spacing) * spacing - place : 0;
      if (!isOnLine[axis] || (grid && Math.abs(by) < best)) [move[axis], isOnLine[axis]] = [by, false];
    }
    const moved = { ...box, x: box.x + move.x, y: box.y + move.y };
    const isAt = (axis, line) => (parts[axis] ?? [0, 0.5, 1]).some((part) => Math.abs(line.at - at(moved, axis, part)) < 1e-6);
    const guides = axes.flatMap((axis) => {
      if (!isOnLine[axis]) return [];
      const other = axis === 'x' ? 'y' : 'x';
      const found = new Map();
      for (const line of lines[axis]) {
        if (!isAt(axis, line)) continue;
        const guide = found.get(Math.round(line.at * 1e6)) ?? { axis, at: line.at, from: moved[other], to: at(moved, other, 1) };
        guide.from = Math.min(guide.from, line.from);
        guide.to = Math.max(guide.to, line.to);
        found.set(Math.round(line.at * 1e6), guide);
      }
      return [...found.values()];
    });
    return { dx: Moves.tidy(move.x), dy: Moves.tidy(move.y), guides };
  }

  return { SIDES, union, align, distribute, linesOf, snap };
})();
