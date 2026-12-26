'use strict';

// Gradients: their stops, their direction and their place in the document, where
// elements that look the same share one. Pure.
//
// Angles, centers and radii are in the unit box of the shape, from 0 to 1, as in
// SVG, also for gradients from files that count otherwise. `box` is the box of
// the shape in its own coordinates.
const Gradients = (() => {
  const { multiply, invert, apply } = SvgGeom;
  const MIN_STOPS = 2;

  const neat = (value) => Math.round(value * 1e4) / 1e4 + 0;

  // ===== Stops =====

  const channels = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const colorFrom = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, t) => a + (b - a) * t;

  // The color at an offset, as { color, opacity }.
  function colorAt(stops, offset) {
    const after = stops.findIndex((stop) => stop.offset >= offset);
    if (after < 0) return stops.at(-1);
    if (after === 0) return stops[0];
    const [from, to] = [stops[after - 1], stops[after]];
    const t = (offset - from.offset) / (to.offset - from.offset);
    const [a, b] = [channels(from.color), channels(to.color)];
    return { color: colorFrom(a.map((value, i) => mix(value, b[i], t))), opacity: neat(mix(from.opacity, to.opacity, t)) };
  }

  // These return { stops, index }, with the index of the stop to select.
  function addStop(stops, offset) {
    const { color, opacity } = colorAt(stops, offset);
    const index = stops.findIndex((stop) => stop.offset > offset);
    const at = index < 0 ? stops.length : index;
    return { stops: stops.toSpliced(at, 0, { offset: neat(offset), color, opacity }), index: at };
  }

  // A stop that passes another one changes places with it.
  function moveStop(stops, index, offset) {
    const moved = { ...stops[index], offset: neat(Math.max(0, Math.min(1, offset))) };
    const others = stops.toSpliced(index, 1);
    let at = others.findIndex((stop) => stop.offset > moved.offset);
    if (at < 0) at = others.length;
    // Next to one with the same offset it stays on its side.
    while (at > index && others[at - 1].offset === moved.offset) at--;
    return { stops: others.toSpliced(at, 0, moved), index: at };
  }

  function removeStop(stops, index) {
    if (stops.length <= MIN_STOPS) return { stops, index };
    return { stops: stops.toSpliced(index, 1), index: Math.max(0, index - 1) };
  }

  // For the style of a page.
  function css({ type, stops }, direction = type === 'radial' ? 'circle' : 'to right') {
    const list = stops.map(({ offset, color, opacity }) => `rgba(${channels(color).join(', ')}, ${opacity}) ${offset * 100}%`);
    return `${type === 'radial' ? 'radial' : 'linear'}-gradient(${direction}, ${[...list, ...(list.length < 2 ? list : [])].join(', ')})`;
  }

  // ===== Making and changing =====

  // Through the middle of the shape, where its handles are easy to find.
  const across = (type) => (type === 'linear' ? { y1: 0.5, y2: 0.5 } : {});

  // From a color to white, or from white to black.
  function fromColor(color, type = 'linear') {
    const start = color.toLowerCase();
    return SvgDoc.createGradient(type, {
      ...across(type),
      stops: [
        { offset: 0, color: start, opacity: 1 },
        { offset: 1, color: start === '#ffffff' ? '#000000' : '#ffffff', opacity: 1 },
      ],
    });
  }

  const withType = (gradient, type) => (gradient.type === type ? gradient : SvgDoc.createGradient(type, { ...across(type), stops: gradient.stops, spread: gradient.spread }));

  // The gradient for a shape with this box. SVG shows none that is placed by a
  // box without a width or height, such as that of a level line, so there it
  // gets its place in the drawing.
  function fitted(gradient, box) {
    if (!box || (box.width && box.height) || gradient.units !== 'objectBoundingBox') return gradient;
    const { x, y, width, height } = box;
    const placedAt = gradient.type === 'linear'
      ? { x1: x, y1: y, x2: x + width, y2: y + height }
      : { cx: x + width / 2, cy: y + height / 2, fx: x + width / 2, fy: y + height / 2, r: Math.max(width, height) / 2 || 1 };
    return placed({ ...gradient, units: 'userSpaceOnUse', transform: SvgGeom.IDENTITY }, placedAt);
  }

  // From the gradient's coordinates to those of the shape, and to its unit box.
  const boxMatrix = ({ x, y, width, height }) => [width || 1, 0, 0, height || 1, x, y];
  const toShape = ({ units, transform }, box) => (units === 'objectBoundingBox' ? multiply(boxMatrix(box), transform) : transform);
  const toUnits = (gradient, box) => (gradient.units === 'objectBoundingBox' ? gradient.transform : multiply(invert(boxMatrix(box)), gradient.transform));

  const reach = (degrees) => Math.abs(Math.cos((degrees * Math.PI) / 180)) + Math.abs(Math.sin((degrees * Math.PI) / 180));

  // What the fields show: { angle } for a linear gradient, and { cx, cy, r } for
  // a radial one.
  function read(gradient, box) {
    const m = toUnits(gradient, box);
    if (gradient.type === 'linear') {
      const [[x1, y1], [x2, y2]] = [apply(m, gradient.x1, gradient.y1), apply(m, gradient.x2, gradient.y2)];
      return { angle: neat((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI) };
    }
    const [cx, cy] = apply(m, gradient.cx, gradient.cy);
    return { cx: neat(cx), cy: neat(cy), r: neat(gradient.r * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))) };
  }

  const placed = (gradient, given) => {
    const digits = gradient.units === 'objectBoundingBox' ? neat : Moves.tidy;
    return { ...gradient, ...Object.fromEntries(Object.entries(given).map(([key, value]) => [key, digits(value)])) };
  };

  // Changes one of those. A direction turns around its middle, and gets longer
  // towards the corners, so that it still covers the box.
  function change(gradient, box, key, value) {
    const m = toUnits(gradient, box);
    const inverse = invert(m);
    if (!inverse) return gradient;
    const now = read(gradient, box);
    if (key === 'angle') {
      const [[x1, y1], [x2, y2]] = [apply(m, gradient.x1, gradient.y1), apply(m, gradient.x2, gradient.y2)];
      const length = ((Math.hypot(x2 - x1, y2 - y1) || 1) * reach(value)) / reach(now.angle) / 2;
      const [dx, dy] = SvgGeom.rotation(value).slice(0, 2).map((part) => part * length);
      // Along its stripes the middle can go anywhere, such as closest to that of the box.
      const [sx, sy] = [m[2] * (gradient.x2 - gradient.x1) - m[0] * (gradient.y2 - gradient.y1), m[3] * (gradient.x2 - gradient.x1) - m[1] * (gradient.y2 - gradient.y1)];
      const [ox, oy] = [0.5 - (x1 + x2) / 2, 0.5 - (y1 + y2) / 2];
      const by = (ox * sx + oy * sy) / (sx * sx + sy * sy || 1);
      const [mx, my] = [(x1 + x2) / 2 + by * sx, (y1 + y2) / 2 + by * sy];
      const [from, to] = [apply(inverse, mx - dx, my - dy), apply(inverse, mx + dx, my + dy)];
      return placed(gradient, { x1: from[0], y1: from[1], x2: to[0], y2: to[1] });
    }
    if (key === 'r') return placed(gradient, { r: now.r ? (gradient.r * value) / now.r : value });
    const [cx, cy] = apply(inverse, key === 'cx' ? value : now.cx, key === 'cy' ? value : now.cy);
    return centered(gradient, cx, cy);
  }

  // The focus goes along with the center.
  const centered = (gradient, cx, cy) => placed(gradient, { cx, cy, fx: gradient.fx + cx - gradient.cx, fy: gradient.fy + cy - gradient.cy });

  // ===== Handles on the shape =====

  // Their places in the coordinates of the shape.
  function handles(gradient, box) {
    const m = toShape(gradient, box);
    if (gradient.type === 'linear') return { start: apply(m, gradient.x1, gradient.y1), end: apply(m, gradient.x2, gradient.y2) };
    return { center: apply(m, gradient.cx, gradient.cy), radius: apply(m, gradient.cx + gradient.r, gradient.cy) };
  }

  function moveHandle(gradient, box, handle, x, y) {
    const inverse = invert(toShape(gradient, box));
    if (!inverse) return gradient;
    const [gx, gy] = apply(inverse, x, y);
    if (handle === 'start') return placed(gradient, { x1: gx, y1: gy });
    if (handle === 'end') return placed(gradient, { x2: gx, y2: gy });
    if (handle === 'center') return centered(gradient, gx, gy);
    return placed(gradient, { r: Math.hypot(gx - gradient.cx, gy - gradient.cy) });
  }

  // ===== In the document =====

  const keyOf = ({ id, ...rest }) => JSON.stringify(rest);

  // The document with a gradient for the fill or stroke of an element, and its
  // id. One that only this paint used is changed, unless there is the same one.
  function replace(doc, element, key, gradient) {
    const wanted = keyOf(gradient);
    const old = element[key]?.gradient;
    let uses = 0;
    for (const [{ fill, stroke }] of SvgDoc.walk(doc.children)) uses += (fill?.gradient === old) + (stroke?.gradient === old);
    if (!old || uses > 1 || doc.gradients.some((one) => keyOf(one) === wanted)) return use(doc, gradient);
    const { id: _, type, ...properties } = gradient;
    const changed = SvgDoc.createGradient(type, properties, old);
    const next = { ...doc, gradients: doc.gradients.map((one) => (one.id === old ? changed : one)) };
    return { doc: SvgDoc.checkSize(next), id: old };
  }

  // Finds the same gradient in the document, or adds it. Returns { doc, id }.
  function use(doc, gradient) {
    const key = keyOf(gradient);
    const same = doc.gradients.find((one) => keyOf(one) === key);
    if (same) return { doc, id: same.id };
    const { id: _, type, ...properties } = gradient;
    const added = SvgDoc.addGradient(doc, SvgDoc.createGradient(type, properties));
    return { doc: added.doc, id: added.ids[0] };
  }

  // Properties with gradients written out in `fill` and `stroke`, as those of the
  // document, for a shape with this box. Returns { doc, properties }.
  function resolve(doc, properties, box) {
    let next = doc;
    const resolved = { ...properties };
    for (const key of ['fill', 'stroke']) {
      if (!properties[key]?.stops) continue;
      const { doc: after, id } = use(next, fitted(properties[key], box));
      next = after;
      resolved[key] = { gradient: id };
    }
    return { doc: next, properties: resolved };
  }

  // A paint with the gradient itself instead of its id.
  const lookUp = (paint, gradients) => (paint?.gradient ? (gradients.find(({ id }) => id === paint.gradient) ?? 'none') : paint);

  return { MIN_STOPS, colorAt, addStop, moveStop, removeStop, css, fromColor, withType, fitted, read, change, handles, moveHandle, replace, resolve, lookUp };
})();
