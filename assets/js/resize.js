'use strict';

// Resizing, turning and mirroring elements. Pure. What can go into the numbers
// of a shape goes there, so that its code stays short and its stroke as wide as
// it was; only what can't, such as the size of a group, becomes a transform.
const Resize = (() => {
  const { tidy } = Moves;
  const { multiply, invert, apply } = SvgGeom;

  // The handles by their place on a box, from 0 to 1.
  const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

  const isSame = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const translation = (dx, dy) => [1, 0, 0, 1, dx, dy];
  const around = ([a, b, c, d], x, y) => [a, b, c, d, x - a * x - c * y, y - b * x - d * y];

  // ===== The geometry of a shape, scaled around a point =====

  // Path data through a scale by sx and sy, where mapX and mapY place a point.
  function scaledPath(commands, sx, sy, mapX, mapY) {
    const isEven = isSame(Math.abs(sx), Math.abs(sy));
    const isMirrored = sx * sy < 0;
    let [x, y] = [0, 0];
    let start = [0, 0];
    return commands.flatMap(([letter, ...n]) => {
      const from = [x, y];
      if (letter === 'Z') [x, y] = start;
      else if (letter === 'H') [x] = n;
      else if (letter === 'V') [y] = n;
      else [x, y] = n.slice(-2);
      if (letter === 'M') start = [x, y];
      if (letter === 'H') return [[letter, mapX(n[0])]];
      if (letter === 'V') return [[letter, mapY(n[0])]];
      if (letter !== 'A') return [[letter, ...n.map((value, i) => (i % 2 ? mapY(value) : mapX(value)))]];
      const [rx, ry, angle, large, sweep] = n;
      const turn = isMirrored ? 1 - sweep : sweep;
      if (isEven || angle % 180 === 0) return [[letter, tidy(rx * Math.abs(sx)), tidy(ry * Math.abs(sy)), isMirrored ? -angle : angle, large, turn, mapX(x), mapY(y)]];
      if (angle % 90 === 0) return [[letter, tidy(rx * Math.abs(sy)), tidy(ry * Math.abs(sx)), angle, large, turn, mapX(x), mapY(y)]];
      // A slanted ellipse gets another slant, which curves can follow.
      const curves = [];
      SvgGeom.arcToCurves(...from, n, (...c) => curves.push(['C', ...c.map((value, i) => (i % 2 ? mapY(value) : mapX(value)))]));
      return curves;
    });
  }

  // The element with its own numbers scaled around [ox, oy], or null when they
  // can't hold that.
  function scaledNumbers(element, sx, sy, [ox, oy]) {
    const mapX = (value) => tidy(ox + (value - ox) * sx);
    const mapY = (value) => tidy(oy + (value - oy) * sy);
    const [w, h] = [Math.abs(sx), Math.abs(sy)];
    switch (element.type) {
      case 'rect': {
        const { x, y, width, height } = element;
        return { ...element, x: Math.min(mapX(x), mapX(x + width)), y: Math.min(mapY(y), mapY(y + height)), width: tidy(width * w), height: tidy(height * h) };
      }
      case 'circle': {
        const { r, ...rest } = element;
        const center = { cx: mapX(element.cx), cy: mapY(element.cy) };
        if (isSame(w, h)) return { ...element, ...center, r: tidy(r * w) };
        return { ...rest, type: 'ellipse', ...center, rx: tidy(r * w), ry: tidy(r * h) };
      }
      case 'ellipse':
        return { ...element, cx: mapX(element.cx), cy: mapY(element.cy), rx: tidy(element.rx * w), ry: tidy(element.ry * h) };
      case 'line':
        return { ...element, x1: mapX(element.x1), y1: mapY(element.y1), x2: mapX(element.x2), y2: mapY(element.y2) };
      case 'polyline':
      case 'polygon':
        return { ...element, points: element.points.map(([x, y]) => [mapX(x), mapY(y)]) };
      case 'path':
        return { ...element, d: scaledPath(element.d, sx, sy, mapX, mapY) };
      case 'text':
        if (!isSame(sx, sy) || sx <= 0) return null;
        return { ...element, x: mapX(element.x), y: mapY(element.y), fontSize: tidy(element.fontSize * sx), letterSpacing: tidy(element.letterSpacing * sx) };
      default:
        return null;
    }
  }

  // ===== Whole elements =====

  // The element with other numbers in the same place, although the center it
  // turns around may be another one.
  function withGeometry(element, changes) {
    const next = { ...element, ...changes };
    const { transform } = element;
    if (transform.matrix || SvgGeom.isPlain(transform)) return next;
    return { ...next, transform: SvgGeom.fromMatrix(SvgGeom.matrixOf(element), SvgGeom.pivot(next)) };
  }

  // Scaled along its own axes, so that the point `from` of it comes to `to` in
  // its parent.
  function scaled(element, sx, sy, from, to, gradients) {
    const { transform } = element;
    let next = Moves.hasPlacedGradient(element, gradients) ? null : scaledNumbers(element, sx, sy, from);
    if (!next && transform.matrix) next = { ...element, transform: { matrix: multiply(transform.matrix, around([sx, 0, 0, sy], ...from)) } };
    next ??= { ...element, transform: { ...transform, scaleX: transform.scaleX * sx, scaleY: transform.scaleY * sy } };
    const now = apply(SvgGeom.matrixOf(next), ...from);
    return Moves.moved(next, to[0] - now[0], to[1] - now[1], gradients);
  }

  // The element after a matrix in the coordinates of its parent.
  function transformed(element, matrix, gradients = []) {
    const [a, b, c, d, e, f] = matrix;
    if (isSame(a, 1) && isSame(d, 1) && isSame(b, 0) && isSame(c, 0)) return Moves.moved(element, e, f, gradients);

    const own = SvgGeom.matrixOf(element);
    const whole = multiply(matrix, own);
    const isFree = !Moves.hasPlacedGradient(element, gradients);
    const { type, transform } = element;
    if (type === 'line' && isFree && SvgGeom.isPlain(transform)) {
      const [[x1, y1], [x2, y2]] = [apply(whole, element.x1, element.y1), apply(whole, element.x2, element.y2)].map((point) => point.map(tidy));
      return { ...element, x1, y1, x2, y2, transform: SvgDoc.NO_TRANSFORM };
    }
    const inverse = invert(own);
    if (inverse) {
      const [sx, slant1, slant2, sy] = multiply(inverse, whole);
      const small = 1e-9 * (Math.abs(sx) + Math.abs(sy));
      // Half a turn could be a mirror image both ways, but it is a turn.
      const isHalfTurn = isSame(a, -1) && isSame(d, -1) && isSame(b, 0) && isSame(c, 0);
      if (Math.abs(slant1) <= small && Math.abs(slant2) <= small && !isHalfTurn) {
        const from = SvgGeom.pivot(element);
        return scaled(element, sx, sy, from, apply(whole, ...from), gradients);
      }
      // A turned circle is only in another place.
      const parts = type === 'circle' && isFree && SvgGeom.isPlain(transform) && !element.fill.gradient && !element.stroke.gradient && SvgGeom.decompose(matrix);
      if (parts && isSame(Math.abs(parts.scaleX), Math.abs(parts.scaleY))) {
        const [cx, cy] = apply(whole, element.cx, element.cy).map(tidy);
        return { ...element, cx, cy, r: tidy(element.r * Math.abs(parts.scaleX)), transform: SvgDoc.NO_TRANSFORM };
      }
    }
    const next = SvgGeom.fromMatrix(whole, SvgGeom.pivot(element));
    if (next.matrix) return { ...element, transform: next };
    // The numbers of the shape take the move.
    return Moves.moved({ ...element, transform: { ...next, x: 0, y: 0 } }, next.x, next.y, gradients);
  }

  // ===== Dragging a handle =====

  const placeOn = ({ x, y, width, height }, [px, py]) => [x + px * width, y + py * height];

  // The matrix that brings a handle of a box to a point, with the other side
  // where it is, or the center. `smallest` is the least a side can become.
  function resizeMatrix(box, handle, [x, y], { isProportional = false, isCentered = false, smallest = 0.01 } = {}) {
    const [hx, hy] = HANDLES[handle];
    const [ax, ay] = placeOn(box, isCentered ? [0.5, 0.5] : [1 - hx, 1 - hy]);
    const [fromX, fromY] = placeOn(box, [hx, hy]);
    const factor = (isMoving, to, from, anchor, size) => {
      if (!isMoving || !size) return 1;
      const least = smallest / size;
      const value = (to - anchor) / (from - anchor);
      return Math.abs(value) < least ? (value < 0 ? -least : least) : value;
    };
    let sx = factor(hx !== 0.5, x, fromX, ax, box.width);
    let sy = factor(hy !== 0.5, y, fromY, ay, box.height);
    if (isProportional) {
      if (hx === 0.5) sx = Math.abs(sy);
      else if (hy === 0.5) sy = Math.abs(sx);
      else {
        const most = Math.max(box.width ? Math.abs(sx) : 0, box.height ? Math.abs(sy) : 0);
        [sx, sy] = [most * (Math.sign(sx) || 1), most * (Math.sign(sy) || 1)];
      }
    }
    return around([sx, 0, 0, sy], ax, ay);
  }

  // How far a shape turns when the pointer goes around its center, in degrees.
  // The angle it ends at, which counts from `start`, is a whole one, or one of
  // 15 degrees.
  function turnBy([cx, cy], [fromX, fromY], [toX, toY], start = 0, isSnapped = false) {
    const angle = ((Math.atan2(toY - cy, toX - cx) - Math.atan2(fromY - cy, fromX - cx)) * 180) / Math.PI;
    const step = isSnapped ? 15 : 1;
    const end = Math.round((start + angle) / step) * step;
    const by = tidy(end - start);
    return ((((by + 180) % 360) + 360) % 360) - 180;
  }

  const turnMatrix = ([x, y], degrees) => around(SvgGeom.rotation(degrees), x, y);
  const flipMatrix = ({ x, y, width, height }, isHorizontal) => around(isHorizontal ? [-1, 0, 0, 1] : [1, 0, 0, -1], x + width / 2, y + height / 2);

  return { HANDLES, translation, placeOn, withGeometry, transformed, resizeMatrix, turnBy, turnMatrix, flipMatrix };
})();
