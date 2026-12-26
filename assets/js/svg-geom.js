'use strict';

// Geometry of drawing elements: matrices, path data, bounding boxes and hit
// tests. Pure: it needs no page. See svg-doc.js for the elements.
//
// A matrix is [a, b, c, d, e, f], as in SVG. A box is { x, y, width, height },
// or null when there is nothing to measure.
const SvgGeom = (() => {
  const MAX_NUMBER = 1e9; // Larger numbers in a drawing are refused.
  const IDENTITY = Object.freeze([1, 0, 0, 1, 0, 0]);
  const DEGREE = Math.PI / 180;

  // ===== Matrices =====

  // The matrix that applies n first and m after it.
  function multiply(m, n) {
    return [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ];
  }

  // Returns null for a matrix that flattens everything.
  function invert([a, b, c, d, e, f]) {
    const det = a * d - b * c;
    const inverse = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
    return inverse.every(Number.isFinite) ? inverse : null;
  }

  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  function rotation(degrees) {
    // Exact for right angles, where Math.cos is slightly off.
    const quarter = degrees / 90;
    if (Number.isInteger(quarter)) {
      const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][((quarter % 4) + 4) % 4];
      return [cos, sin, -sin, cos, 0, 0];
    }
    const cos = Math.cos(degrees * DEGREE);
    const sin = Math.sin(degrees * DEGREE);
    return [cos, sin, -sin, cos, 0, 0];
  }

  // Removes the noise of floating point, so that 45 does not become 45.00000001.
  const snap = (value) => (Math.abs(value) < 1e5 ? Math.round(value * 1e10) / 1e10 : value) + 0;

  // Splits a matrix into a scale followed by a rotation, or returns null when it
  // also slants. The same matrix always gives the same parts: a mirrored shape
  // has one negative scale and turns by more than -90 and at most 90 degrees.
  function decompose([a, b, c, d]) {
    let scaleX = Math.hypot(a, b);
    let scaleY = Math.hypot(c, d);
    if (Math.abs(a * c + b * d) > 1e-6 * scaleX * scaleY) return null;
    if (scaleX === 0 && scaleY === 0) return { rotate: 0, scaleX, scaleY };
    let rotate = snap((scaleX > 0 ? Math.atan2(b, a) : Math.atan2(-c, d)) / DEGREE);
    if (a * d - b * c < 0) {
      scaleY = -scaleY;
      if (rotate > 90 || rotate <= -90) {
        rotate += rotate > 0 ? -180 : 180;
        scaleX = -scaleX;
        scaleY = -scaleY;
      }
    }
    if (rotate === -180) rotate = 180;
    return { rotate: rotate + 0, scaleX: snap(scaleX), scaleY: snap(scaleY) };
  }

  // ===== Transforms of elements =====
  // Either { x, y, rotate, scaleX, scaleY }, which scales and turns the element
  // around its pivot and then moves it by x and y, or { matrix }.

  const isPlain = (transform) => !transform.matrix && transform.rotate === 0 && transform.scaleX === 1 && transform.scaleY === 1;

  function toMatrix(transform, [px, py]) {
    if (transform.matrix) return transform.matrix;
    const m = multiply(rotation(transform.rotate), [transform.scaleX, 0, 0, transform.scaleY, 0, 0]);
    m[4] = transform.x + px - (m[0] * px + m[2] * py);
    m[5] = transform.y + py - (m[1] * px + m[3] * py);
    return m;
  }

  function fromMatrix(m, [px, py]) {
    const parts = decompose(m);
    if (!parts) return { matrix: [...m] };
    const [x, y] = apply(m, px, py);
    return { x: snap(x - px), y: snap(y - py), ...parts };
  }

  const pivots = new WeakMap(); // Of groups. Elements never change, so these stay right.

  // The point an element turns around: its center. For text it is the position,
  // because the size of a text depends on the fonts of the device.
  function pivot(element) {
    if (element.type === 'text') return [element.x, element.y];
    let point = pivots.get(element);
    if (!point) {
      const box = localBounds(element, { hidden: true });
      point = box ? [box.x + box.width / 2, box.y + box.height / 2] : [0, 0];
      if (element.type === 'group') pivots.set(element, point);
    }
    return point;
  }

  // From the element's own coordinates to those of its parent.
  function matrixOf(element) {
    const { transform } = element;
    if (transform.matrix) return transform.matrix;
    if (isPlain(transform)) return [1, 0, 0, 1, transform.x, transform.y];
    return toMatrix(transform, pivot(element));
  }

  // ===== Path data =====
  // A list of commands with absolute coordinates, such as ['M', 10, 20].

  const COMMAND = /[ \t\n\r\f]*([a-z])/iy;
  const NUMBER = /[ \t\n\r\f]*(?:,[ \t\n\r\f]*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)/iy;
  const FLAG = /[ \t\n\r\f]*(?:,[ \t\n\r\f]*)?([01])/y;
  const COUNTS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

  // Reads path data as browsers do: up to the first mistake. `valid` tells
  // whether there was none.
  function parsePath(text) {
    const commands = [];
    let at = 0;
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;

    const read = (pattern) => {
      pattern.lastIndex = at;
      const match = pattern.exec(text);
      if (match) at = pattern.lastIndex;
      return match?.[1];
    };

    // Reads the numbers of one command, or returns null.
    const readNumbers = (letter) => {
      const numbers = [];
      for (let i = 0; i < COUNTS[letter]; i++) {
        const isFlag = letter === 'A' && (i === 3 || i === 4);
        const number = Number(read(isFlag ? FLAG : NUMBER) ?? NaN);
        if (!(Math.abs(number) <= MAX_NUMBER)) return null;
        numbers.push(number);
      }
      return numbers;
    };

    const add = (letter, numbers, relative) => {
      const [dx, dy] = relative ? [x, y] : [0, 0];
      if (letter === 'Z') {
        [x, y] = [startX, startY];
      } else if (letter === 'H') {
        x = numbers[0] += dx;
      } else if (letter === 'V') {
        y = numbers[0] += dy;
      } else {
        if (letter === 'A') {
          numbers[0] = Math.abs(numbers[0]);
          numbers[1] = Math.abs(numbers[1]);
        }
        for (let i = letter === 'A' ? 5 : 0; i < numbers.length; i += 2) {
          numbers[i] += dx;
          numbers[i + 1] += dy;
        }
        [x, y] = numbers.slice(-2);
        if (letter === 'M') [startX, startY] = [x, y];
      }
      if (numbers.some((number) => Math.abs(number) > MAX_NUMBER)) return false;
      commands.push([letter, ...numbers]);
      return true;
    };

    for (;;) {
      const name = read(COMMAND);
      if (!name) return { commands, valid: /^[ \t\n\r\f]*$/.test(text.slice(at)) };
      let letter = name.toUpperCase();
      const relative = name !== letter;
      if (!(letter in COUNTS) || (!commands.length && letter !== 'M')) return { commands, valid: false };
      let numbers = readNumbers(letter);
      if (!numbers || !add(letter, numbers, relative)) return { commands, valid: false };
      // More numbers repeat the command. After M they draw lines.
      if (letter === 'M') letter = 'L';
      while (letter !== 'Z') {
        const before = at;
        NUMBER.lastIndex = at;
        if (!NUMBER.test(text)) break;
        numbers = readNumbers(letter);
        if (!numbers || !add(letter, numbers, relative)) return { commands, valid: false };
        if (at === before) break;
      }
    }
  }

  // An elliptical arc as cubic curves of at most an eighth of a turn, which are
  // less than 0.0005% of the radius away from it. Calls curve(x1, y1, x2, y2, x, y) for each.
  function arcToCurves(x0, y0, [rx, ry, angle, large, sweep, x, y], curve) {
    if (x0 === x && y0 === y) return;
    if (!rx || !ry) {
      curve(x0, y0, x, y, x, y);
      return;
    }
    const [cos, sin] = rotation(angle);
    const halfX = (x0 - x) / 2;
    const halfY = (y0 - y) / 2;
    const px = (cos * halfX + sin * halfY) / rx;
    const py = (cos * halfY - sin * halfX) / ry;
    // On a circle of radius 1. Radii that are too small grow until they reach.
    const distance = px * px + py * py;
    const grow = Math.max(1, Math.sqrt(distance));
    const side = Math.sqrt(Math.max(0, 1 / distance - 1)) * (large === sweep ? -1 : 1);
    const cx = distance > 1 ? 0 : side * py;
    const cy = distance > 1 ? 0 : -side * px;
    const from = Math.atan2(py / grow - cy, px / grow - cx);
    let turn = Math.atan2(-py / grow - cy, -px / grow - cx) - from;
    if (sweep && turn < 0) turn += 2 * Math.PI;
    if (!sweep && turn > 0) turn -= 2 * Math.PI;

    const m = [cos * rx * grow, sin * rx * grow, -sin * ry * grow, cos * ry * grow, 0, 0];
    const [offsetX, offsetY] = apply(m, cx, cy);
    m[4] = (x0 + x) / 2 + offsetX;
    m[5] = (y0 + y) / 2 + offsetY;
    const count = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 4 + 1e-3)));
    const step = turn / count;
    const reach = (4 / 3) * Math.tan(step / 4);
    for (let i = 0; i < count; i++) {
      const a = from + i * step;
      const b = a + step;
      const end = i === count - 1 ? [x, y] : apply(m, Math.cos(b), Math.sin(b));
      curve(
        ...apply(m, Math.cos(a) - reach * Math.sin(a), Math.sin(a) + reach * Math.cos(a)),
        ...apply(m, Math.cos(b) + reach * Math.sin(b), Math.sin(b) - reach * Math.cos(b)),
        ...end,
      );
    }
  }

  // Path commands as parts: { closed, segments }, one for each piece drawn
  // without lifting the pen. A segment is a line [x0, y0, x1, y1] or a cubic
  // curve [x0, y0, x1, y1, x2, y2, x3, y3].
  function trace(commands) {
    const parts = [];
    let part = null;
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;
    // The last control point, which S and T mirror.
    let cubic = null;
    let quadratic = null;

    const draw = (...rest) => {
      if (!part) parts.push((part = { closed: false, segments: [] }));
      part.segments.push([x, y, ...rest]);
      [x, y] = rest.slice(-2);
    };
    const drawQuadratic = (cx, cy, endX, endY) => {
      draw(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), endX + (2 / 3) * (cx - endX), endY + (2 / 3) * (cy - endY), endX, endY);
      quadratic = [cx, cy];
    };

    for (const [letter, ...n] of commands) {
      const [oldCubic, oldQuadratic] = [cubic, quadratic];
      cubic = quadratic = null;
      if (letter === 'M') {
        part = null;
        [x, y] = [startX, startY] = n;
      } else if (letter === 'L') {
        draw(n[0], n[1]);
      } else if (letter === 'H') {
        draw(n[0], y);
      } else if (letter === 'V') {
        draw(x, n[0]);
      } else if (letter === 'C') {
        draw(...n);
        cubic = [n[2], n[3]];
      } else if (letter === 'S') {
        draw(...(oldCubic ? [2 * x - oldCubic[0], 2 * y - oldCubic[1]] : [x, y]), ...n);
        cubic = [n[0], n[1]];
      } else if (letter === 'Q') {
        drawQuadratic(...n);
      } else if (letter === 'T') {
        drawQuadratic(...(oldQuadratic ? [2 * x - oldQuadratic[0], 2 * y - oldQuadratic[1]] : [x, y]), ...n);
      } else if (letter === 'A') {
        arcToCurves(x, y, n, draw);
      } else if (letter === 'Z') {
        if (x !== startX || y !== startY || !part) draw(startX, startY);
        part.closed = true;
        part = null;
      }
    }
    return parts;
  }

  function roundedRect({ x, y, width, height, rx, ry }) {
    const w = Math.min(rx, width / 2);
    const h = Math.min(ry, height / 2);
    if (!w || !h) return [['M', x, y], ['H', x + width], ['V', y + height], ['H', x], ['Z']];
    const corner = (endX, endY) => ['A', w, h, 0, 0, 1, endX, endY];
    return [
      ['M', x + w, y],
      ['H', x + width - w],
      corner(x + width, y + h),
      ['V', y + height - h],
      corner(x + width - w, y + height),
      ['H', x + w],
      corner(x, y + height - h),
      ['V', y + h],
      corner(x + w, y),
      ['Z'],
    ];
  }

  function radii(element) {
    return element.type === 'circle' ? [element.r, element.r] : [element.rx, element.ry];
  }

  // The path commands that draw a shape. Text and groups have none.
  function toPath(element) {
    switch (element.type) {
      case 'path':
        return element.d;
      case 'rect':
        return roundedRect(element);
      case 'circle':
      case 'ellipse': {
        const { cx, cy } = element;
        const [rx, ry] = radii(element);
        const quarter = (x, y) => ['A', rx, ry, 0, 0, 1, x, y];
        return [['M', cx + rx, cy], quarter(cx, cy + ry), quarter(cx - rx, cy), quarter(cx, cy - ry), quarter(cx + rx, cy), ['Z']];
      }
      case 'line':
        return [['M', element.x1, element.y1], ['L', element.x2, element.y2]];
      case 'polyline':
      case 'polygon': {
        const commands = element.points.map(([x, y], index) => [index ? 'L' : 'M', x, y]);
        if (element.type === 'polygon' && commands.length) commands.push(['Z']);
        return commands;
      }
      default:
        return [];
    }
  }

  // ===== Curves =====

  function pointAt(s, t) {
    if (s.length === 4) return [s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t];
    const u = 1 - t;
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]];
  }

  // Where a cubic curve turns back in one coordinate, between 0 and 1.
  function turns(p0, p1, p2, p3) {
    const a = p3 - p0 + 3 * (p1 - p2);
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const under = b * b - 4 * a * c;
    if (under < 0) return [];
    const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(under)) / 2;
    return [q / a, c / q].filter((t) => t > 0 && t < 1);
  }

  // The positions on a segment that can be outermost after a transform.
  function outermost(s, m) {
    if (s.length === 4) return [0, 1];
    const [x0, y0] = apply(m, s[0], s[1]);
    const [x1, y1] = apply(m, s[2], s[3]);
    const [x2, y2] = apply(m, s[4], s[5]);
    const [x3, y3] = apply(m, s[6], s[7]);
    return [0, ...turns(x0, x1, x2, x3), ...turns(y0, y1, y2, y3), 1];
  }

  function unit(x, y) {
    const length = Math.hypot(x, y);
    return length > 0 ? [x / length, y / length] : null;
  }

  // The direction in which a segment leaves, or null when it has no length.
  function startDirection(s) {
    for (let i = 2; i < s.length; i += 2) {
      const direction = unit(s[i] - s[0], s[i + 1] - s[1]);
      if (direction) return direction;
    }
    return null;
  }

  function endDirection(s) {
    const end = s.length - 2;
    for (let i = end - 2; i >= 0; i -= 2) {
      const direction = unit(s[end] - s[i], s[end + 1] - s[i + 1]);
      if (direction) return direction;
    }
    return null;
  }

  function directionAt(s, t) {
    if (t === 0 || s.length === 4) return startDirection(s);
    if (t === 1) return endDirection(s);
    const u = 1 - t;
    const along = (i) => u * u * (s[i + 2] - s[i]) + 2 * u * t * (s[i + 4] - s[i + 2]) + t * t * (s[i + 6] - s[i + 4]);
    return unit(along(0), along(1)) ?? startDirection(s);
  }

  // ===== Strokes =====

  const hasStroke = (element) => element.type !== 'group' && element.stroke !== 'none' && element.strokeWidth > 0;

  // What joins and caps add to a stroke, besides the band along each segment:
  // { x, y } for a disc as wide as the stroke, or { points } for a polygon.
  function joinsAndCaps({ closed, segments }, { linecap, linejoin, miterlimit }, half) {
    const added = [];
    const drawn = segments.filter(startDirection);

    const cap = (x, y, [dx, dy]) => {
      if (linecap === 'round') added.push({ x, y });
      if (linecap !== 'square') return;
      const [nx, ny] = [-dy * half, dx * half];
      const [ax, ay] = [dx * half, dy * half];
      added.push({ points: [[x + nx, y + ny], [x + nx + ax, y + ny + ay], [x - nx + ax, y - ny + ay], [x - nx, y - ny]] });
    };
    const join = (x, y, [ax, ay], [bx, by]) => {
      if (linejoin === 'round') {
        added.push({ x, y });
        return;
      }
      const cross = ax * by - ay * bx;
      if (Math.abs(cross) < 1e-9) return;
      const side = cross > 0 ? -half : half; // The outer side of the corner.
      const points = [[x, y], [x - ay * side, y + ax * side], [x - by * side, y + bx * side]];
      const halfTurn = Math.sqrt((1 + ax * bx + ay * by) / 2); // Its cosine.
      if (linejoin === 'miter' && halfTurn * miterlimit >= 1) {
        const [nx, ny] = unit(-ay - by, ax + bx);
        points.splice(2, 0, [x + (nx * side) / halfTurn, y + (ny * side) / halfTurn]);
      }
      added.push({ points });
    };

    if (!drawn.length) {
      // A line without length still shows its caps.
      const [x, y] = segments[0];
      cap(x, y, [1, 0]);
      cap(x, y, [-1, 0]);
      return added;
    }
    drawn.forEach((segment, index) => {
      const next = drawn[index + 1] ?? (closed ? drawn[0] : null);
      if (next) join(next[0], next[1], endDirection(segment), startDirection(next));
    });
    if (!closed) {
      const [first, last] = [drawn[0], drawn.at(-1)];
      const [dx, dy] = startDirection(first);
      cap(first[0], first[1], [-dx, -dy]);
      cap(...last.slice(-2), endDirection(last));
    }
    return added;
  }

  // ===== Bounding boxes =====

  class Extent {
    left = Infinity;
    top = Infinity;
    right = -Infinity;
    bottom = -Infinity;

    // Adds a point, and what is up to rx and ry away from it.
    add([x, y], rx = 0, ry = 0) {
      this.left = Math.min(this.left, x - rx);
      this.top = Math.min(this.top, y - ry);
      this.right = Math.max(this.right, x + rx);
      this.bottom = Math.max(this.bottom, y + ry);
    }

    box() {
      const box = { x: this.left, y: this.top, width: this.right - this.left, height: this.bottom - this.top };
      return Object.values(box).every(Number.isFinite) ? box : null;
    }
  }

  // A rough size for text, the same on every device. The page can pass
  // `measureText` to use the real one.
  function estimateText({ x, y, content, fontSize, fontWeight, anchor, letterSpacing, lineHeight }) {
    const lines = content.split('\n');
    const isShown = (line) => line.trim() !== '';
    const [first, last] = [Math.max(0, lines.findIndex(isShown)), Math.max(0, lines.findLastIndex(isShown))];
    const width = Math.max(...lines.map((line) => Math.max(0, estimateWidth(line, fontSize, fontWeight) + [...line].length * letterSpacing)));
    const left = { start: 0, middle: width / 2, end: width }[anchor];
    const step = lineHeight * fontSize;
    return { x: x - left, y: y - 0.9 * fontSize + first * step, width, height: 1.12 * fontSize + (last - first) * step };
  }

  function estimateWidth(line, fontSize, fontWeight) {
    let width = 0;
    for (const char of line) {
      if (/[iljtfrI.,:;'|! ()[\]]/.test(char)) width += 0.3;
      else if (/[mwMW@%]/.test(char)) width += 0.88;
      else if (/\p{Lu}/u.test(char)) width += 0.68;
      else if (char.codePointAt(0) >= 0x2e80) width += 1;
      else if (!/\p{M}/u.test(char)) width += 0.55;
    }
    return width * fontSize * (fontWeight >= 600 ? 1.06 : 1);
  }

  function addText(extent, element, m, options) {
    const { x, y, width, height } = options.measureText?.(element) ?? estimateText(element);
    const half = options.stroke && hasStroke(element) ? element.strokeWidth / 2 : 0;
    for (const px of [x - half, x + width + half]) {
      for (const py of [y - half, y + height + half]) extent.add(apply(m, px, py));
    }
  }

  // Adds an element, whose own coordinates become the box's with m.
  function addTo(extent, element, m, options) {
    if (element.type === 'group') {
      for (const child of element.children) {
        if (child.visible || options.hidden) addTo(extent, child, multiply(m, matrixOf(child)), options);
      }
      return;
    }
    if (element.type === 'text') {
      addText(extent, element, m, options);
      return;
    }
    const stroked = options.stroke && hasStroke(element);
    if (element.type === 'circle' || element.type === 'ellipse') {
      const [rx, ry] = radii(element);
      extent.add(apply(m, element.cx, element.cy), Math.hypot(m[0] * rx, m[2] * ry), Math.hypot(m[1] * rx, m[3] * ry));
      if (!stroked) return;
    }
    const half = element.strokeWidth / 2;
    for (const part of trace(toPath(element))) {
      for (const segment of part.segments) {
        // The outer edge of a stroke is outermost where its middle is.
        for (const t of outermost(segment, m)) {
          const [x, y] = pointAt(segment, t);
          extent.add(apply(m, x, y));
          const direction = stroked && directionAt(segment, t);
          if (!direction) continue;
          const [nx, ny] = [-direction[1] * half, direction[0] * half];
          extent.add(apply(m, x + nx, y + ny));
          extent.add(apply(m, x - nx, y - ny));
        }
      }
      if (!stroked) continue;
      for (const { x, y, points } of joinsAndCaps(part, element, half)) {
        if (points) for (const [px, py] of points) extent.add(apply(m, px, py));
        else extent.add(apply(m, x, y), Math.hypot(m[0], m[2]) * half, Math.hypot(m[1], m[3]) * half);
      }
    }
  }

  // The box in the element's own coordinates, like getBBox(). Options:
  // `stroke` includes strokes, taking dashes for solid lines; `hidden` includes
  // hidden elements in groups; `measureText` returns the box of a text.
  function localBounds(element, options = {}) {
    const extent = new Extent();
    addTo(extent, element, IDENTITY, options);
    return extent.box();
  }

  // The smallest box around the transformed element, in the coordinates of its
  // parent, or of whatever `parentMatrix` leads to.
  function bounds(element, { parentMatrix = IDENTITY, ...options } = {}) {
    const extent = new Extent();
    addTo(extent, element, multiply(parentMatrix, matrixOf(element)), options);
    return extent.box();
  }

  // ===== Hit tests =====

  // Positions along a segment, so close that the lines between them are less
  // than `flatness` away from it.
  function sample(s, flatness) {
    if (s.length === 4) return [0, 1];
    const bend = Math.max(
      Math.hypot(s[0] - 2 * s[2] + s[4], s[1] - 2 * s[3] + s[5]),
      Math.hypot(s[2] - 2 * s[4] + s[6], s[3] - 2 * s[5] + s[7]),
    );
    const count = Math.min(200, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / flatness)))) || 1;
    return Array.from({ length: count + 1 }, (_, i) => i / count);
  }

  const flatten = (s, flatness) => sample(s, flatness).map((t) => pointAt(s, t));

  // How often the lines go around a point: clockwise minus counterclockwise.
  function winding(points, x, y) {
    let count = 0;
    let [x0, y0] = points.at(-1);
    for (const [x1, y1] of points) {
      if (y0 <= y !== y1 <= y) {
        const isLeft = (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0;
        if (y1 > y0 && isLeft) count += 1;
        if (y1 < y0 && !isLeft) count -= 1;
      }
      [x0, y0] = [x1, y1];
    }
    return count;
  }

  function onStroke(part, element, x, y, half, flatness) {
    const inDisc = (px, py) => Math.hypot(x - px, y - py) <= half;
    for (const segment of part.segments) {
      let last = null;
      for (const t of sample(segment, flatness)) {
        const direction = directionAt(segment, t);
        if (!direction) break; // It has no length.
        const [px, py] = pointAt(segment, t);
        const [nx, ny] = [-direction[1] * half, direction[0] * half];
        const edge = [[px + nx, py + ny], [px - nx, py - ny]];
        // The piece of the stroke since the last position.
        if (last && winding([...last, edge[1], edge[0]], x, y) !== 0) return true;
        if (t > 0 && t < 1 && inDisc(px, py)) return true;
        last = edge;
      }
    }
    return joinsAndCaps(part, element, half).some(({ x: px, y: py, points }) =>
      points ? winding(points, x, y) !== 0 : inDisc(px, py),
    );
  }

  // Whether a point, in the coordinates of the element's parent, is on the
  // element: 'stroke', 'fill' or null. `tolerance` makes strokes easier to hit.
  // Dashes count as solid, and text as its box.
  function hit(element, x, y, { tolerance = 0, ...options } = {}) {
    const m = matrixOf(element);
    const inverse = invert(m);
    if (!inverse) return null;
    const [px, py] = apply(inverse, x, y);
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const margin = tolerance / scale;

    if (element.type === 'group') {
      for (const child of element.children) {
        const found = child.visible && hit(child, px, py, { tolerance: margin, ...options });
        if (found) return found;
      }
      return null;
    }
    if (element.type === 'text') {
      const box = localBounds(element, options);
      return px >= box.x && px <= box.x + box.width && py >= box.y && py <= box.y + box.height ? 'fill' : null;
    }
    const parts = trace(toPath(element));
    const flatness = 0.02 / scale;
    if (hasStroke(element)) {
      const half = element.strokeWidth / 2 + margin;
      if (parts.some((part) => onStroke(part, element, px, py, half, flatness))) return 'stroke';
    }
    if (element.fill === 'none' || element.type === 'line') return null;
    let around = 0;
    for (const { segments } of parts) {
      around += winding(segments.flatMap((segment) => flatten(segment, flatness)), px, py);
    }
    return (element.fillRule === 'evenodd' ? around % 2 : around) !== 0 ? 'fill' : null;
  }

  const usable = (element) => element.visible && !element.locked;

  // The ids that lead to the topmost shape at a point, from the outermost group
  // to the shape, or null. Hidden and locked elements are passed over.
  function pick(children, x, y, options = {}) {
    for (const element of children.toReversed()) {
      if (!usable(element)) continue;
      if (element.type !== 'group') {
        if (hit(element, x, y, options)) return [element.id];
        continue;
      }
      const m = matrixOf(element);
      const inverse = invert(m);
      if (!inverse) continue;
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      const found = pick(element.children, ...apply(inverse, x, y), { ...options, tolerance: (options.tolerance ?? 0) / scale });
      if (found) return [element.id, ...found];
    }
    return null;
  }

  // The ids of the elements that lie completely inside a box. Hidden and locked
  // ones are passed over.
  function inside(children, box, options = {}) {
    return children
      .filter(usable)
      .filter((element) => {
        const own = bounds(element, options);
        return (
          own &&
          own.x >= box.x &&
          own.y >= box.y &&
          own.x + own.width <= box.x + box.width &&
          own.y + own.height <= box.y + box.height
        );
      })
      .map(({ id }) => id);
  }

  return {
    MAX_NUMBER,
    IDENTITY,
    multiply,
    invert,
    apply,
    rotation,
    decompose,
    isPlain,
    toMatrix,
    fromMatrix,
    pivot,
    matrixOf,
    parsePath,
    toPath,
    trace,
    arcToCurves,
    localBounds,
    bounds,
    hit,
    pick,
    inside,
  };
})();
