'use strict';

// Between the shape panel and the model: which fields a shape has, what is in
// them, and what a change of one means for the element. Pure.
//
// Sizes and positions are as drawn, before the shape is turned. So a rectangle
// keeps its corner when it gets wider, and a star its center when it is turned.
const ShapeForm = (() => {
  const { tidy } = Moves;

  // The shapes that can be added by fields. Paths are drawn. The model has stars
  // as polygons.
  const TYPES = ['rect', 'circle', 'ellipse', 'line', 'polygon', 'star', 'text'];
  const LABELS = {
    rect: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse', line: 'Line', polygon: 'Polygon', star: 'Star', text: 'Text',
    polyline: 'Polyline', path: 'Path', group: 'Group',
  };

  const LARGE = 1e6;
  const size = (label) => ({ label, min: 0.001, max: LARGE });
  const place = (label) => ({ label, min: -LARGE, max: LARGE });
  const percent = (label) => ({ label, min: 0, max: 100, factor: 100 });
  const FIELDS = {
    x: place('X'),
    y: place('Y'),
    cx: place('Center X'),
    cy: place('Center Y'),
    x1: place('Start X'),
    y1: place('Start Y'),
    x2: place('End X'),
    y2: place('End Y'),
    width: size('Width'),
    height: size('Height'),
    length: size('Length'),
    r: { label: 'Radius', min: 0.1, max: LARGE },
    rx: size('Radius X'),
    ry: size('Radius Y'),
    radius: { label: 'Corner radius', min: 0, max: LARGE },
    sides: { label: 'Sides', min: 3, max: 100, isWhole: true },
    points: { label: 'Points', min: 3, max: 100, isWhole: true },
    inner: { label: 'Inner radius %', min: 1, max: 99 },
    rotate: { label: 'Rotation °', min: -3600, max: 3600 },
    content: { label: 'Text', kind: 'text' },
    fontFamily: { label: 'Font', kind: 'text' },
    fontSize: { label: 'Font size', min: 0.1, max: LARGE },
    fontWeight: { label: 'Weight', min: 1, max: 1000 },
    anchor: { label: 'Alignment', kind: 'choice', choices: ['start', 'middle', 'end'] },
    letterSpacing: { label: 'Letter spacing', min: -1000, max: 1000 },
    lineHeight: { label: 'Line height', min: 0.1, max: 10 },
    fill: { label: 'Fill', kind: 'paint' },
    fillOpacity: percent('Fill opacity %'),
    stroke: { label: 'Stroke', kind: 'paint' },
    strokeOpacity: percent('Stroke opacity %'),
    strokeWidth: { label: 'Stroke width', min: 0, max: LARGE },
    dasharray: { label: 'Dashes', kind: 'dashes' },
    linecap: { label: 'Line ends', kind: 'choice', choices: ['butt', 'round', 'square'] },
    linejoin: { label: 'Corners', kind: 'choice', choices: ['miter', 'round', 'bevel'] },
    offset: percent('Position %'),
    stopColor: { label: 'Stop color', kind: 'paint' },
    stopOpacity: percent('Stop opacity %'),
    angle: { label: 'Angle °', min: -360, max: 360 },
    gradientX: { label: 'Center X %', min: -1000, max: 1000, factor: 100 },
    gradientY: { label: 'Center Y %', min: -1000, max: 1000, factor: 100 },
    gradientR: { label: 'Radius %', min: 0.1, max: 1000, factor: 100 },
    gridSize: { label: 'Grid size', min: 0.1, max: 10_000 },
    pictureWidth: { label: 'Width in pixels', min: 1, max: 16_384 },
    canvasWidth: { label: 'Canvas width', min: 1, max: 100_000 },
    canvasHeight: { label: 'Canvas height', min: 1, max: 100_000 },
  };

  const TEXT = ['content', 'fontFamily', 'fontSize', 'fontWeight', 'anchor', 'letterSpacing', 'lineHeight'];
  const ADD_FIELDS = {
    rect: ['width', 'height', 'radius', 'rotate'],
    circle: ['r'],
    ellipse: ['rx', 'ry', 'rotate'],
    line: ['length', 'rotate'],
    polygon: ['sides', 'r', 'rotate'],
    star: ['points', 'r', 'inner', 'rotate'],
    text: [...TEXT, 'rotate'],
    path: [],
  };
  const EDIT_FIELDS = {
    rect: ['x', 'y', ...ADD_FIELDS.rect],
    circle: ['cx', 'cy', 'r'],
    ellipse: ['cx', 'cy', ...ADD_FIELDS.ellipse],
    line: ['x1', 'y1', 'x2', 'y2'],
    polygon: ['cx', 'cy', ...ADD_FIELDS.polygon],
    star: ['cx', 'cy', ...ADD_FIELDS.star],
    text: [...TEXT, 'x', 'y', 'rotate'],
    other: ['x', 'y', 'width', 'height', 'rotate'], // Paths, groups and uneven shapes.
    slanted: ['x', 'y'],
  };
  const POSITIONS = { x: 0, cx: 0, y: 1, cy: 1 };
  const LOOK = ['fill', 'fillOpacity', 'stroke', 'strokeOpacity', 'strokeWidth', 'dasharray', 'linecap', 'linejoin'];

  // ===== What is typed =====

  // Returns { value }, or { problem } with a short reason.
  function parse(key, text) {
    const { label, kind = 'number', min, max, isWhole, factor = 1, choices } = FIELDS[key];
    const trimmed = text.trim();
    if (kind === 'choice') return choices.includes(text) ? { value: text } : { problem: `${label}: unknown choice` };
    if (kind === 'paint') {
      if (trimmed.toLowerCase() === 'none') return { value: 'none', opacity: 1 };
      const color = SvgDoc.parseColor(/^([\da-f]{3}|[\da-f]{6})$/i.test(trimmed) ? `#${trimmed}` : trimmed);
      return color ? { value: color.color, opacity: color.opacity } : { problem: 'Use a color such as #3366cc' };
    }
    if (kind === 'text') {
      if (key === 'content') return trimmed ? { value: text } : { problem: 'Type some text' };
      try {
        return { value: SvgDoc.createElement('text', { fontFamily: trimmed })[key] };
      } catch {
        return { problem: 'Use font names, such as Arial, sans-serif' };
      }
    }
    if (kind === 'dashes') {
      const lengths = trimmed.split(/[\s,]+/).filter(Boolean).map(Number);
      if (lengths.length > 20 || !lengths.every((length) => length >= 0 && length <= LARGE)) return { problem: 'Use lengths such as 6 4' };
      return { value: lengths };
    }
    const number = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(number)) return { problem: `${label} needs a number` };
    if (number < min || number > max) return { problem: `${label} goes from ${min} to ${max}` };
    if (isWhole && !Number.isInteger(number)) return { problem: `${label} needs a whole number` };
    return { value: number / factor };
  }

  // A value as the text of its field.
  function format(key, value) {
    const { kind = 'number', factor = 1 } = FIELDS[key];
    if (kind === 'dashes') return value.map((length) => String(Math.round(length * 1000) / 1000)).join(' ');
    if (kind !== 'number') return String(value);
    return String(Math.round(value * factor * 1000) / 1000 + 0);
  }

  // ===== Regular polygons and stars =====

  // Corners around a center, the first one straight up when `phase` is 0. With
  // `inner`, every other one is closer to the center.
  function corners(cx, cy, count, r, inner = null, phase = 0) {
    const total = inner === null ? count : count * 2;
    return Array.from({ length: total }, (_, i) => {
      const angle = ((phase - 90 + (360 * i) / total) * Math.PI) / 180;
      const radius = inner !== null && i % 2 ? inner : r;
      return [tidy(cx + radius * Math.cos(angle)), tidy(cy + radius * Math.sin(angle))];
    });
  }

  // Recognizes such corners: { kind, cx, cy, count, r, inner, phase }, or null.
  // The second try is for files with numbers rounded to two decimals.
  function recognize(points) {
    const total = points.length;
    if (total < 3 || total > 200) return null;
    const [cx, cy] = [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / total);
    const radii = points.map(([x, y]) => Math.hypot(x - cx, y - cy));

    const fits = (count, inner, start, tolerance) => {
      const [x, y] = points[start];
      const r = radii[start];
      const turn = 360 / count;
      const angle = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90;
      const phase = tidy(angle - Math.round(angle / turn) * turn);
      const ideal = corners(cx, cy, count, r, inner, angle);
      const mirrored = [ideal[0], ...ideal.slice(1).reverse()];
      const matches = (list) => list.every(([px, py], i) => Math.hypot(px - points[(start + i) % total][0], py - points[(start + i) % total][1]) <= tolerance);
      if (!matches(ideal) && !matches(mirrored)) return null;
      return { kind: inner === null ? 'polygon' : 'star', cx: tidy(cx), cy: tidy(cy), count, r: tidy(r), inner, phase };
    };
    for (const tolerance of [1e-5, 0.03]) {
      const found = fits(total, null, 0, tolerance);
      if (found) return found;
      if (total >= 6 && total % 2 === 0) {
        const start = radii[0] >= radii[1] ? 0 : 1;
        const star = fits(total / 2, tidy(radii[1 - start]), start, tolerance);
        if (star) return star;
      }
    }
    return null;
  }

  // ===== Reading an element =====

  const isEven = ({ matrix, scaleX, scaleY }) => !matrix && Math.abs(Math.abs(scaleX) - Math.abs(scaleY)) < 1e-6;

  // Which set of EDIT_FIELDS an element has, and its regular corners.
  function describe(element) {
    const { type, transform } = element;
    if (transform.matrix) return { kind: 'slanted' };
    if (type === 'rect' || type === 'ellipse' || type === 'text') return { kind: type };
    if (type === 'circle' && isEven(transform)) return { kind: type };
    if (type === 'line' && isEven(transform) && Math.abs(transform.scaleX) === 1) return { kind: type };
    if (type === 'polygon' && isEven(transform)) {
      const shape = recognize(element.points);
      if (shape) return { kind: shape.kind, shape };
    }
    return { kind: 'other' };
  }

  // The box of an element before it is turned: { x, y, width, height }.
  function frame(element) {
    const box = SvgGeom.localBounds(element, { hidden: true }) ?? { x: 0, y: 0, width: 0, height: 0 };
    const { scaleX, scaleY } = element.transform;
    const [x, y] = SvgGeom.apply(SvgGeom.matrixOf(element), box.x + box.width / 2, box.y + box.height / 2);
    const [width, height] = [box.width * Math.abs(scaleX), box.height * Math.abs(scaleY)];
    return { x: x - width / 2, y: y - height / 2, width, height };
  }

  // The point that the position fields show.
  function position(element, { kind, shape } = describe(element)) {
    const at = (x, y) => SvgGeom.apply(SvgGeom.matrixOf(element), x, y);
    if (kind === 'text') return at(element.x, element.y);
    if (kind === 'circle' || kind === 'ellipse') return at(element.cx, element.cy);
    if (shape) return at(shape.cx, shape.cy);
    const { x, y } = kind === 'slanted' ? (SvgGeom.bounds(element, { hidden: true }) ?? { x: 0, y: 0 }) : frame(element);
    return [x, y];
  }

  const lookOf = (element) => Object.fromEntries(LOOK.filter((key) => key in element).map((key) => [key, element[key]]));

  // Returns { kind, fields, look, values } for an element: the names of its own
  // fields and of those for its look, and the values of both.
  function read(element) {
    const about = describe(element);
    const { kind, shape } = about;
    const { transform } = element;
    const [scaleX, scaleY] = [Math.abs(transform.scaleX), Math.abs(transform.scaleY)];
    const [x, y] = position(element, about);
    const values = { ...lookOf(element), x, y, cx: x, cy: y, rotate: transform.rotate };
    if (kind === 'rect' || kind === 'other') {
      const { width, height } = frame(element);
      Object.assign(values, { width, height, radius: element.rx });
    } else if (kind === 'circle') values.r = element.r * scaleX;
    else if (kind === 'ellipse') Object.assign(values, { rx: element.rx * scaleX, ry: element.ry * scaleY });
    else if (kind === 'line') {
      const m = SvgGeom.matrixOf(element);
      [values.x1, values.y1] = SvgGeom.apply(m, element.x1, element.y1);
      [values.x2, values.y2] = SvgGeom.apply(m, element.x2, element.y2);
    } else if (shape) {
      const rotate = transform.rotate + shape.phase;
      Object.assign(values, { r: shape.r * scaleX, sides: shape.count, points: shape.count, rotate });
      if (shape.inner !== null) values.inner = (100 * shape.inner) / shape.r;
    } else if (kind === 'text') {
      for (const key of TEXT) values[key] = element[key];
      values.fontSize *= scaleY;
      values.letterSpacing *= scaleX;
    }
    let fields = EDIT_FIELDS[kind];
    if (kind === 'other') fields = fields.filter((key) => (key !== 'width' && key !== 'height') || values[key] > 0);
    const look = LOOK.filter((key) => key in element && !(element.type === 'line' && key.startsWith('fill')));
    return { kind, fields, look, values };
  }

  // ===== Changing an element =====

  // The properties to update when a field gets a new value from parse().
  function change(element, key, value, gradients = []) {
    const about = describe(element);
    const { kind, shape } = about;
    const { transform } = element;
    let next = { ...element };
    const [scaleX, scaleY] = [Math.abs(transform.scaleX) || 1, Math.abs(transform.scaleY) || 1];

    if (LOOK.includes(key) || ['content', 'fontFamily', 'fontWeight', 'anchor', 'lineHeight'].includes(key)) next[key] = value;
    else if (key === 'radius') next.rx = next.ry = value;
    else if (kind === 'line') {
      const { x1, y1, x2, y2 } = { ...read(element).values, [key]: value };
      if (Moves.hasPlacedGradient(element, gradients) && SvgGeom.isPlain(transform)) {
        // The gradient stays with the transform.
        const { x, y } = transform;
        return difference(element, { ...element, x1: tidy(x1 - x), y1: tidy(y1 - y), x2: tidy(x2 - x), y2: tidy(y2 - y) });
      }
      next = { ...element, x1: tidy(x1), y1: tidy(y1), x2: tidy(x2), y2: tidy(y2), transform: SvgDoc.NO_TRANSFORM };
    } else {
      const from = position(element, about);
      const to = [...from];
      if (key in POSITIONS) to[POSITIONS[key]] = value;
      else if (key === 'rotate') next.transform = { ...transform, rotate: tidy(value - (shape?.phase ?? 0)) };
      else if (key === 'fontSize') next.fontSize = value / scaleY;
      else if (shape) {
        const { cx, cy, phase } = shape;
        const count = key === 'sides' || key === 'points' ? value : shape.count;
        const r = key === 'r' ? value / scaleX : shape.r;
        const inner = key === 'inner' ? (r * value) / 100 : shape.inner === null ? null : (r * shape.inner) / shape.r;
        next.points = corners(cx, cy, count, r, inner, phase);
      } else if (kind === 'other') {
        const box = SvgGeom.localBounds(element, { hidden: true });
        const axis = key === 'width' ? 'scaleX' : 'scaleY';
        next.transform = { ...transform, [axis]: (value / box[key]) * (Math.sign(transform[axis]) || 1) };
      } else next[key] = value / (['height', 'ry'].includes(key) ? scaleY : scaleX);
      // A new size or angle also moves the point that should stay.
      const now = position(next);
      const [dx, dy] = [to[0] - now[0], to[1] - now[1]];
      if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) next = Moves.moved(next, dx, dy, gradients);
    }
    return difference(element, next);
  }

  function difference(element, next) {
    return Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== element[key]));
  }

  // ===== Adding a shape =====

  const DEFAULT_LOOK = {
    fill: '#4a86c5', fillOpacity: 1, stroke: 'none', strokeOpacity: 1, strokeWidth: 2, dasharray: [], linecap: 'butt', linejoin: 'miter',
  };

  // A number near `value` with at most two digits, such as 120 for 118.7.
  function rounded(value) {
    const unit = 10 ** (Math.floor(Math.log10(value)) - 1);
    return tidy(Math.round(value / unit) * unit);
  }

  // What the fields for a new shape start with, by the size of the drawing.
  function defaults(type, { viewBox }) {
    const base = Math.min(viewBox.width, viewBox.height) / 3; // 120 on a new page.
    const part = (factor) => rounded(base * factor);
    const own = {
      rect: { width: part(4 / 3), height: part(5 / 6), radius: part(0.1), rotate: 0 },
      circle: { r: part(0.5) },
      ellipse: { rx: part(2 / 3), ry: part(5 / 12), rotate: 0 },
      line: { length: part(4 / 3), rotate: 0 },
      polygon: { sides: 6, r: part(0.5), rotate: 0 },
      star: { points: 5, r: part(0.5), inner: 45, rotate: 0 },
      text: { content: 'Hello', fontFamily: 'sans-serif', fontSize: part(0.4), fontWeight: 700, anchor: 'middle', letterSpacing: 0, lineHeight: 1.2, rotate: 0 },
      path: { fill: 'none', stroke: '#4a86c5', strokeWidth: part(1 / 30) },
    }[type];
    const look = { ...DEFAULT_LOOK, strokeWidth: part(1 / 60) };
    return { ...look, ...(type === 'line' && { stroke: '#4a86c5', strokeWidth: part(1 / 30) }), ...own };
  }

  const addFields = (type) => ({ fields: ADD_FIELDS[type], look: LOOK.filter((key) => type !== 'line' || !key.startsWith('fill')) });

  // Why a shape with these values can't be added, or an empty text.
  function problemWith(type, { fill, stroke, strokeWidth }) {
    const hasStroke = stroke !== 'none' && strokeWidth > 0;
    if (type === 'line' ? hasStroke : hasStroke || fill !== 'none') return '';
    return type === 'line' ? 'A line needs a stroke to be seen.' : 'Choose a fill or a stroke, or nothing will be seen.';
  }

  // A new element in the middle of the drawing.
  function create(type, values, { viewBox }) {
    const [cx, cy] = [viewBox.x + viewBox.width / 2, viewBox.y + viewBox.height / 2];
    const { rotate = 0 } = values;
    const look = Object.fromEntries(LOOK.map((key) => [key, values[key]]));
    const make = (name, geometry, angle = rotate) => SvgDoc.createElement(name, { ...geometry, ...look, transform: { rotate: angle } });
    switch (type) {
      case 'rect': {
        const { width, height, radius } = values;
        return make('rect', { x: tidy(cx - width / 2), y: tidy(cy - height / 2), width, height, rx: radius, ry: radius });
      }
      case 'circle':
        return make('circle', { cx, cy, r: values.r }, 0);
      case 'ellipse':
        return make('ellipse', { cx, cy, rx: values.rx, ry: values.ry });
      case 'line': {
        const [x, y] = SvgGeom.apply(SvgGeom.rotation(rotate), values.length / 2, 0);
        const line = { x1: tidy(cx - x), y1: tidy(cy - y), x2: tidy(cx + x), y2: tidy(cy + y) };
        return make('line', { ...line }, 0);
      }
      case 'path': // Drawn where it should be.
        return make('path', { d: values.d }, 0);
      case 'polygon':
      case 'star': {
        const inner = type === 'star' ? (values.r * values.inner) / 100 : null;
        const count = type === 'star' ? values.points : values.sides;
        const upright = make('polygon', { points: corners(cx, cy, count, values.r, inner) }, 0);
        return rotate ? { ...upright, ...change(upright, 'rotate', rotate) } : upright;
      }
      default: {
        const { content, fontFamily, fontSize, fontWeight, anchor, letterSpacing, lineHeight } = values;
        // Letters reach up from the line they stand on by about 0.7 of the size.
        const below = ((content.split('\n').length - 1) * lineHeight * fontSize) / 2;
        return make('text', { x: cx, y: tidy(cy + 0.35 * fontSize - below), content, fontFamily, fontSize, fontWeight, anchor, letterSpacing, lineHeight });
      }
    }
  }

  // ===== Names =====

  function labelOf(element) {
    if (element.name) return element.name;
    const { kind } = element.type === 'polygon' ? describe(element) : element;
    return LABELS[kind] ?? LABELS[element.type];
  }

  // `wanted`, or with the first number that makes it different from the names
  // of the other elements: "Star 2".
  function freeName(elements, wanted) {
    const taken = new Set(elements.map(labelOf));
    if (!taken.has(wanted)) return wanted;
    const base = wanted.replace(/ \d+$/, '');
    for (let number = 2; ; number++) if (!taken.has(`${base} ${number}`)) return `${base} ${number}`;
  }

  return { TYPES, LABELS, FIELDS, parse, format, recognize, read, change, defaults, addFields, problemWith, create, labelOf, freeName };
})();
