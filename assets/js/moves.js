'use strict';

// The arithmetic of moving, zooming and reordering. Pure: positions go in and
// come out as numbers.
const Moves = (() => {
  const MIN_ZOOM = 0.02;
  const MAX_ZOOM = 64;

  // Drops the noise of floating point, such as 0.30000000000000004.
  const tidy = (value) => Math.round(value * 1e6) / 1e6 + 0;

  // ===== Moving shapes =====

  function movedPath(commands, dx, dy) {
    return commands.map(([letter, ...n]) => {
      if (letter === 'H') return [letter, tidy(n[0] + dx)];
      if (letter === 'V') return [letter, tidy(n[0] + dy)];
      const first = letter === 'A' ? 5 : 0; // Before that are the radii.
      return [letter, ...n.map((value, i) => (i < first ? value : tidy(value + ((i - first) % 2 ? dy : dx))))];
    });
  }

  // Whether a gradient of the element has its place in the drawing, so that it
  // stays behind when only the numbers of the shape change.
  function hasPlacedGradient({ fill, stroke }, gradients) {
    return gradients.some(({ id, units }) => units === 'userSpaceOnUse' && (fill?.gradient === id || stroke?.gradient === id));
  }

  // The element moved in the coordinates of its parent. The position goes into
  // the shape's own numbers when it can, which keeps the code short.
  function moved(element, dx, dy, gradients = []) {
    const { type, transform } = element;
    if (transform.matrix) {
      const [a, b, c, d, e, f] = transform.matrix;
      return { ...element, transform: { matrix: [a, b, c, d, tidy(e + dx), tidy(f + dy)] } };
    }
    const [x, y] = [transform.x + dx, transform.y + dy];
    if (type === 'group' || hasPlacedGradient(element, gradients)) return { ...element, transform: { ...transform, x: tidy(x), y: tidy(y) } };

    const next = { ...element, transform: { ...transform, x: 0, y: 0 } };
    for (const key of ['x', 'cx', 'x1', 'x2']) if (key in element) next[key] = tidy(element[key] + x);
    for (const key of ['y', 'cy', 'y1', 'y2']) if (key in element) next[key] = tidy(element[key] + y);
    if (element.points) next.points = element.points.map(([px, py]) => [tidy(px + x), tidy(py + y)]);
    if (element.d) next.d = movedPath(element.d, x, y);
    return next;
  }

  // The steps a drag moves in: whole units, or finer ones when zoomed in.
  const stepFor = (scale) => Math.min(1, 10 ** Math.round(Math.log10(1 / scale)));

  // How far a drag moves a shape, from the distance on the screen. `straight`
  // keeps to the longer direction.
  function dragDistance(screenX, screenY, scale, straight = false) {
    const step = stepFor(scale);
    const snap = (distance) => tidy(Math.round(distance / scale / step) * step);
    const [x, y] = [snap(screenX), snap(screenY)];
    if (!straight) return [x, y];
    return Math.abs(screenX) >= Math.abs(screenY) ? [x, 0] : [0, y];
  }

  // What an arrow key moves by, or null for another key.
  function nudge(key, isLarge) {
    const by = isLarge ? 10 : 1;
    return { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[key] ?? null;
  }

  // ===== Reordering =====

  // Where something dropped at a point goes between boxes with left, top, right
  // and bottom: before the box with the index returned, or after the last. The
  // boxes are in rows that can wrap, or one below the other.
  function dropIndex(boxes, x, y, isColumn = false) {
    const index = boxes.findIndex(({ left, top, right, bottom }) => {
      if (isColumn) return y < (top + bottom) / 2;
      return y < top || (y <= bottom && x < (left + right) / 2);
    });
    return index < 0 ? boxes.length : index;
  }

  // The same place, counted without the one that is moved.
  const indexWithout = (from, drop) => (drop > from ? drop - 1 : drop);

  // ===== The view =====

  const clampZoom = (zoom) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

  // The zoom at which the page fits into a space.
  const fitZoom = (page, width, height) => clampZoom(Math.min(width / page.width, height / page.height));

  // The zoom after a turn of the wheel. `mode` is WheelEvent.deltaMode.
  function wheelZoom(zoom, delta, mode = 0) {
    const pixels = Math.max(-120, Math.min(120, delta * [1, 16, 120][mode]));
    return clampZoom(zoom * Math.exp(-pixels / 400));
  }

  // The matrix from the drawing to the screen: the viewBox as large as fits into
  // the page, in its middle, as browsers show it.
  function viewMatrix({ width, height, viewBox }, zoom) {
    const scale = Math.min(width / viewBox.width, height / viewBox.height) * zoom;
    return [
      scale,
      0,
      0,
      scale,
      (width * zoom - viewBox.width * scale) / 2 - viewBox.x * scale,
      (height * zoom - viewBox.height * scale) / 2 - viewBox.y * scale,
    ];
  }

  return { tidy, moved, hasPlacedGradient, stepFor, dragDistance, nudge, dropIndex, indexWithout, clampZoom, fitZoom, wheelZoom, viewMatrix };
})();
