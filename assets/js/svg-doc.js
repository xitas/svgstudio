'use strict';

// The drawing. A document is plain data that never changes: every command
// returns a new one, which shares the parts that stayed the same. That makes
// undo a matter of keeping the old documents.
//
//   { width, height, viewBox: { x, y, width, height }, background,
//     gradients: [gradient], children: [element], nextId }
//
// The last child is on top. ELEMENTS and GRADIENTS below list the properties of
// everything in it. Groups pass nothing on to their children, so each shape has
// its complete look itself.
//
// Commands return { doc, ids }, with the ids of the elements to select after it.
// They throw a DocError when something can't be done, and leave the refusal to
// change locked elements to the editor.
const SvgDoc = (() => {
  const LIMITS = Object.freeze({ elements: 10_000, depth: 64 });
  const MAX_HISTORY = 200;
  const MAX_TRANSFORM = 1e20; // A large scale moves things far away.

  class DocError extends Error {}

  // ===== Colors =====

  // prettier-ignore
  const NAMED_COLORS = new Map(Object.entries({
    aliceblue: 'f0f8ff', antiquewhite: 'faebd7', aqua: '00ffff', aquamarine: '7fffd4', azure: 'f0ffff', beige: 'f5f5dc',
    bisque: 'ffe4c4', black: '000000', blanchedalmond: 'ffebcd', blue: '0000ff', blueviolet: '8a2be2', brown: 'a52a2a',
    burlywood: 'deb887', cadetblue: '5f9ea0', chartreuse: '7fff00', chocolate: 'd2691e', coral: 'ff7f50',
    cornflowerblue: '6495ed', cornsilk: 'fff8dc', crimson: 'dc143c', cyan: '00ffff', darkblue: '00008b', darkcyan: '008b8b',
    darkgoldenrod: 'b8860b', darkgray: 'a9a9a9', darkgreen: '006400', darkgrey: 'a9a9a9', darkkhaki: 'bdb76b',
    darkmagenta: '8b008b', darkolivegreen: '556b2f', darkorange: 'ff8c00', darkorchid: '9932cc', darkred: '8b0000',
    darksalmon: 'e9967a', darkseagreen: '8fbc8f', darkslateblue: '483d8b', darkslategray: '2f4f4f', darkslategrey: '2f4f4f',
    darkturquoise: '00ced1', darkviolet: '9400d3', deeppink: 'ff1493', deepskyblue: '00bfff', dimgray: '696969',
    dimgrey: '696969', dodgerblue: '1e90ff', firebrick: 'b22222', floralwhite: 'fffaf0', forestgreen: '228b22',
    fuchsia: 'ff00ff', gainsboro: 'dcdcdc', ghostwhite: 'f8f8ff', gold: 'ffd700', goldenrod: 'daa520', gray: '808080',
    green: '008000', greenyellow: 'adff2f', grey: '808080', honeydew: 'f0fff0', hotpink: 'ff69b4', indianred: 'cd5c5c',
    indigo: '4b0082', ivory: 'fffff0', khaki: 'f0e68c', lavender: 'e6e6fa', lavenderblush: 'fff0f5', lawngreen: '7cfc00',
    lemonchiffon: 'fffacd', lightblue: 'add8e6', lightcoral: 'f08080', lightcyan: 'e0ffff', lightgoldenrodyellow: 'fafad2',
    lightgray: 'd3d3d3', lightgreen: '90ee90', lightgrey: 'd3d3d3', lightpink: 'ffb6c1', lightsalmon: 'ffa07a',
    lightseagreen: '20b2aa', lightskyblue: '87cefa', lightslategray: '778899', lightslategrey: '778899',
    lightsteelblue: 'b0c4de', lightyellow: 'ffffe0', lime: '00ff00', limegreen: '32cd32', linen: 'faf0e6', magenta: 'ff00ff',
    maroon: '800000', mediumaquamarine: '66cdaa', mediumblue: '0000cd', mediumorchid: 'ba55d3', mediumpurple: '9370db',
    mediumseagreen: '3cb371', mediumslateblue: '7b68ee', mediumspringgreen: '00fa9a', mediumturquoise: '48d1cc',
    mediumvioletred: 'c71585', midnightblue: '191970', mintcream: 'f5fffa', mistyrose: 'ffe4e1', moccasin: 'ffe4b5',
    navajowhite: 'ffdead', navy: '000080', oldlace: 'fdf5e6', olive: '808000', olivedrab: '6b8e23', orange: 'ffa500',
    orangered: 'ff4500', orchid: 'da70d6', palegoldenrod: 'eee8aa', palegreen: '98fb98', paleturquoise: 'afeeee',
    palevioletred: 'db7093', papayawhip: 'ffefd5', peachpuff: 'ffdab9', peru: 'cd853f', pink: 'ffc0cb', plum: 'dda0dd',
    powderblue: 'b0e0e6', purple: '800080', rebeccapurple: '663399', red: 'ff0000', rosybrown: 'bc8f8f', royalblue: '4169e1',
    saddlebrown: '8b4513', salmon: 'fa8072', sandybrown: 'f4a460', seagreen: '2e8b57', seashell: 'fff5ee', sienna: 'a0522d',
    silver: 'c0c0c0', skyblue: '87ceeb', slateblue: '6a5acd', slategray: '708090', slategrey: '708090', snow: 'fffafa',
    springgreen: '00ff7f', steelblue: '4682b4', tan: 'd2b48c', teal: '008080', thistle: 'd8bfd8', tomato: 'ff6347',
    turquoise: '40e0d0', violet: 'ee82ee', wheat: 'f5deb3', white: 'ffffff', whitesmoke: 'f5f5f5', yellow: 'ffff00',
    yellowgreen: '9acd32',
  }));

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const toHex = (channels) => `#${channels.map((c) => Math.round(clamp(c, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

  function hslToRgb(hue, saturation, lightness) {
    const reach = saturation * Math.min(lightness, 1 - lightness);
    return [0, 8, 4].map((n) => {
      const k = (((n + hue / 30) % 12) + 12) % 12;
      return 255 * (lightness - reach * clamp(Math.min(k - 3, 9 - k), -1, 1));
    });
  }

  // Reads a CSS color: a name, #rgb, #rrggbb, either with alpha, rgb() or hsl().
  // Returns { color: '#rrggbb', opacity }, or null for anything else.
  function parseColor(text) {
    if (typeof text !== 'string' || text.length > 100) return null;
    const value = text.trim().toLowerCase();
    if (value === 'transparent') return { color: '#000000', opacity: 0 };
    if (NAMED_COLORS.has(value)) return { color: `#${NAMED_COLORS.get(value)}`, opacity: 1 };
    if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value)) {
      const digits = value.length < 6 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1);
      return { color: `#${digits.slice(0, 6)}`, opacity: digits.length === 8 ? parseInt(digits.slice(6), 16) / 255 : 1 };
    }
    const [, name, inner] = value.match(/^(rgb|hsl)a?\(([^()]*)\)$/) ?? [];
    if (!name) return null;
    const parts = inner.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) return null;
    const numbers = parts.map((part) => Number(part.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:%|deg)?$/)?.[1] ?? NaN));
    if (!numbers.every(Number.isFinite)) return null;
    const isPercent = parts.map((part) => part.endsWith('%'));
    const opacity = clamp((numbers[3] ?? 1) / (isPercent[3] ? 100 : 1), 0, 1);
    if (name === 'rgb') return { color: toHex([0, 1, 2].map((i) => (isPercent[i] ? (numbers[i] * 255) / 100 : numbers[i]))), opacity };
    return { color: toHex(hslToRgb(numbers[0], clamp(numbers[1] / 100, 0, 1), clamp(numbers[2] / 100, 0, 1))), opacity };
  }

  // ===== Kinds of values =====
  // Each takes a value and returns it in its one stored form, or throws the
  // rest of the sentence "<property> must be …".

  const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

  function need(ok, what) {
    if (!ok) throw new DocError(what);
  }

  const number = (low, high) => (value) => {
    const range = low === -SvgGeom.MAX_NUMBER ? '' : low === 0 && high === SvgGeom.MAX_NUMBER ? ', 0 or more' : ` from ${low} to ${high}`;
    need(typeof value === 'number' && value >= low && value <= high, `a number${range}`);
    return value + 0; // Not -0, which JSON can't hold.
  };
  const any = number(-SvgGeom.MAX_NUMBER, SvgGeom.MAX_NUMBER);
  const positive = number(0, SvgGeom.MAX_NUMBER);
  const share = number(0, 1);

  const oneOf = (...values) => (value) => {
    need(values.includes(value), `one of ${values.join(', ')}`);
    return value;
  };

  function flag(value) {
    need(typeof value === 'boolean', 'true or false');
    return value;
  }

  function string(value) {
    need(typeof value === 'string', 'text');
    return value;
  }

  function fontFamily(value) {
    need(typeof value === 'string' && value.length <= 200 && /^[\p{L}\p{N} ,'"._-]*[\p{L}\p{N}][\p{L}\p{N} ,'"._-]*$/u.test(value), 'a list of font names');
    return value.trim();
  }

  function color(value) {
    const parsed = parseColor(value);
    need(parsed?.opacity === 1, 'a color without transparency');
    return parsed.color;
  }

  const colorOrNone = (value) => (value === 'none' ? value : color(value));

  function hasKeys(value, keys) {
    return isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  }

  // 'none', a color, or { gradient: id }.
  function paint(value) {
    if (!isObject(value)) return colorOrNone(value);
    need(hasKeys(value, ['gradient']) && isId(value.gradient, 'g'), 'none, a color or a gradient');
    return { gradient: value.gradient };
  }

  function list(check, what) {
    return (value) => {
      need(Array.isArray(value), what);
      return value.map(check);
    };
  }

  function dashes(value) {
    const lengths = list(positive, 'a list of lengths')(value);
    return lengths.some((length) => length > 0) ? lengths : [];
  }

  const points = list((point) => {
    need(Array.isArray(point) && point.length === 2, 'a list of points');
    return point.map(any);
  }, 'a list of points');

  const PATH_COUNTS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

  // Path data as text or as SvgGeom's commands. Stored as commands.
  function pathData(value) {
    if (typeof value === 'string') {
      const { commands, valid } = SvgGeom.parsePath(value);
      need(valid && commands.length, 'path data that starts with M');
      return commands;
    }
    need(Array.isArray(value) && value.length && value[0]?.[0] === 'M', 'path data that starts with M');
    return value.map((command) => {
      need(Array.isArray(command) && Object.hasOwn(PATH_COUNTS, command[0]), 'path data');
      const [letter, ...numbers] = command;
      need(numbers.length === PATH_COUNTS[letter], 'path data');
      const checked = numbers.map(any);
      if (letter === 'A') {
        need(checked[0] >= 0 && checked[1] >= 0 && [0, 1].includes(checked[3]) && [0, 1].includes(checked[4]), 'path data');
      }
      return [letter, ...checked];
    });
  }

  const finite = number(-MAX_TRANSFORM, MAX_TRANSFORM);
  const NO_TRANSFORM = Object.freeze({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 });

  function matrix(value) {
    need(Array.isArray(value) && value.length === 6, 'a matrix of 6 numbers');
    return value.map(finite);
  }

  // Parts that are left out move, turn and scale nothing.
  function transform(value) {
    need(isObject(value), 'a transform');
    if (Object.hasOwn(value, 'matrix')) {
      need(hasKeys(value, ['matrix']), 'a transform');
      return { matrix: matrix(value.matrix) };
    }
    need(Object.keys(value).every((key) => Object.hasOwn(NO_TRANSFORM, key)), 'a transform');
    const whole = { ...NO_TRANSFORM, ...value };
    return Object.fromEntries(Object.keys(NO_TRANSFORM).map((key) => [key, finite(whole[key])]));
  }

  function isTransform(value) {
    try {
      transform(value);
      return true;
    } catch {
      return false;
    }
  }

  // ===== Elements and gradients: { property: [default, kind] } =====

  const COMMON = {
    name: ['', string],
    visible: [true, flag],
    locked: [false, flag],
    opacity: [1, share],
    transform: [NO_TRANSFORM, transform],
  };
  const LOOK = {
    fill: ['#000000', paint],
    fillOpacity: [1, share],
    fillRule: ['nonzero', oneOf('nonzero', 'evenodd')],
    stroke: ['none', paint],
    strokeWidth: [1, positive],
    strokeOpacity: [1, share],
    dasharray: [[], dashes],
    linecap: ['butt', oneOf('butt', 'round', 'square')],
    linejoin: ['miter', oneOf('miter', 'round', 'bevel')],
    miterlimit: [4, number(1, SvgGeom.MAX_NUMBER)],
  };
  const all = (names, kind) => Object.fromEntries(names.map((name) => [name, [0, kind]]));
  const shape = (geometry) => ({ ...geometry, ...LOOK, ...COMMON });
  const ELEMENTS = {
    rect: shape({ ...all(['x', 'y'], any), ...all(['width', 'height', 'rx', 'ry'], positive) }),
    circle: shape({ ...all(['cx', 'cy'], any), ...all(['r'], positive) }),
    ellipse: shape({ ...all(['cx', 'cy'], any), ...all(['rx', 'ry'], positive) }),
    line: shape(all(['x1', 'y1', 'x2', 'y2'], any)),
    polyline: shape({ points: [[], points] }),
    polygon: shape({ points: [[], points] }),
    path: shape({ d: [[['M', 0, 0]], pathData] }),
    text: shape({
      ...all(['x', 'y'], any),
      content: ['', string],
      fontFamily: ['sans-serif', fontFamily],
      fontSize: [16, positive],
      fontWeight: [400, number(1, 1000)],
      fontStyle: ['normal', oneOf('normal', 'italic', 'oblique')],
      anchor: ['start', oneOf('start', 'middle', 'end')],
      letterSpacing: [0, any],
      lineHeight: [1.2, number(0, 100)], // Of the font size, between the lines of the content.
    }),
    group: COMMON,
  };

  const GRADIENT = {
    units: ['objectBoundingBox', oneOf('objectBoundingBox', 'userSpaceOnUse')],
    spread: ['pad', oneOf('pad', 'reflect', 'repeat')],
    transform: [[...SvgGeom.IDENTITY], matrix],
    stops: [
      [
        { offset: 0, color: '#000000', opacity: 1 },
        { offset: 1, color: '#ffffff', opacity: 1 },
      ],
      (value) => {
        need(Array.isArray(value) && value.length > 0, 'a list of stops');
        let last = 0;
        return value.map((stop) => {
          need(hasKeys(stop, ['offset', 'color', 'opacity']), 'a list of stops, each with offset, color and opacity');
          need(stop.offset >= last, 'a list of stops in order');
          last = share(stop.offset);
          return { offset: last + 0, color: color(stop.color), opacity: share(stop.opacity) };
        });
      },
    ],
  };
  const GRADIENTS = {
    linear: { x1: [0, any], y1: [0, any], x2: [1, any], y2: [0, any], ...GRADIENT },
    radial: { cx: [0.5, any], cy: [0.5, any], r: [0.5, positive], fx: [0.5, any], fy: [0.5, any], ...GRADIENT },
  };

  // ===== Making things =====

  function checked(kind, key, value, what) {
    try {
      return kind(value);
    } catch (error) {
      if (!(error instanceof DocError)) throw error;
      throw new DocError(`${what}: ${key} must be ${error.message}`);
    }
  }

  function refuseUnknown(given, known, what) {
    for (const key of Object.keys(given)) {
      if (!Object.hasOwn(known, key)) throw new DocError(`${what} has no ${key.slice(0, 50)}`);
    }
  }

  function make(table, type, given, id) {
    if (!Object.hasOwn(table, type)) throw new DocError(`Unknown type: ${String(type).slice(0, 50)}`);
    const known = table[type];
    refuseUnknown(given, known, type);
    const made = { id, type };
    for (const [key, [fallback, kind]] of Object.entries(known)) {
      made[key] = Object.hasOwn(given, key) ? checked(kind, key, given[key], type) : fallback;
    }
    return made;
  }

  // An element that is not in a document yet, so without an id of its own. A
  // group can bring its children.
  function createElement(type, { children, ...given } = {}, id = null) {
    const element = make(ELEMENTS, type, given, id);
    if (type === 'group') element.children = children ?? [];
    else if (children) throw new DocError(`${type} has no children`);
    return element;
  }

  const createGradient = (type, given = {}, id = null) => make(GRADIENTS, type, given, id);

  const PAGE = {
    width: positive,
    height: positive,
    viewBox(value) {
      need(hasKeys(value, ['x', 'y', 'width', 'height']), 'a box');
      need(value.width > 0 && value.height > 0, 'a box with a size');
      return { x: any(value.x), y: any(value.y), width: positive(value.width), height: positive(value.height) };
    },
    background: colorOrNone,
  };

  function pageProperties(given) {
    refuseUnknown(given, PAGE, 'The document');
    const page = Object.fromEntries(Object.entries(given).map(([key, value]) => [key, checked(PAGE[key], key, value, 'The document')]));
    if (page.width === 0 || page.height === 0) throw new DocError('The document needs a width and a height');
    return page;
  }

  function create({ width = 800, height = 600, viewBox = { x: 0, y: 0, width, height }, background = 'none' } = {}) {
    return { ...pageProperties({ width, height, viewBox, background }), gradients: [], children: [], nextId: 1 };
  }

  // ===== Reading the tree =====

  function* walk(children, depth = 1) {
    for (const element of children) {
      yield [element, depth];
      if (element.type === 'group') yield* walk(element.children, depth + 1);
    }
  }

  function find(doc, id) {
    for (const [element] of walk(doc.children)) if (element.id === id) return element;
    return null;
  }

  // The elements that lead to one, from the outermost group to itself. Empty
  // when there is no such element.
  function pathTo(doc, id) {
    const visit = (children) => {
      for (const element of children) {
        if (element.id === id) return [element];
        const inner = element.type === 'group' && visit(element.children);
        if (inner) return [element, ...inner];
      }
      return null;
    };
    return visit(doc.children) ?? [];
  }

  // Counted as the elements of an SVG file, where the root, the definitions,
  // the background and the gradients with their stops are elements too.
  function checkSize(doc) {
    let elements = 3;
    for (const { stops } of doc.gradients) elements += 1 + stops.length;
    for (const [, depth] of walk(doc.children)) {
      elements += 1;
      if (depth >= LIMITS.depth) throw new DocError(`Groups can be at most ${LIMITS.depth - 1} levels deep`);
    }
    if (elements > LIMITS.elements) throw new DocError(`A drawing can have at most ${LIMITS.elements} elements`);
    return doc;
  }

  function checkGradients(doc) {
    const known = new Set(doc.gradients.map(({ id }) => id));
    for (const [{ fill, stroke }] of walk(doc.children)) {
      for (const used of [fill, stroke]) {
        if (used?.gradient && !known.has(used.gradient)) throw new DocError(`There is no gradient ${used.gradient}`);
      }
    }
    return doc;
  }

  // ===== Changing the tree =====

  // A group turns around the center of its children. When those change, its x
  // and y make up for the new center, so that nothing else moves.
  function withChildren(group, children) {
    const next = { ...group, children };
    if (group.transform.matrix || SvgGeom.isPlain(group.transform)) return next;
    const m = SvgGeom.matrixOf(group);
    const [px, py] = SvgGeom.pivot(next);
    const [x, y] = SvgGeom.apply(m, px, py);
    next.transform = { ...group.transform, x: x - px, y: y - py };
    return next;
  }

  // Calls change(siblings, parent) for every list of siblings, the innermost
  // first. It returns a new list, or the same one to leave it as it is.
  function rewrite(children, change, parent = null) {
    let same = true;
    const next = children.map((element) => {
      if (element.type !== 'group') return element;
      const inner = rewrite(element.children, change, element);
      if (inner === element.children) return element;
      same = false;
      return withChildren(element, inner);
    });
    return change(same ? children : next, parent);
  }

  const withTree = (doc, change) => {
    const children = rewrite(doc.children, change);
    return children === doc.children ? doc : { ...doc, children };
  };

  // The ids as a set, after checking that all of them exist.
  function known(doc, ids) {
    const wanted = new Set(ids);
    const missing = new Set(wanted);
    for (const [{ id }] of walk(doc.children)) missing.delete(id);
    if (missing.size) throw new DocError(`There is no element ${[...missing][0]}`);
    return wanted;
  }

  // Without the elements inside a group that is in the set itself.
  function outermostOf(doc, wanted) {
    const result = new Set();
    const visit = (children) => {
      for (const element of children) {
        if (wanted.has(element.id)) result.add(element.id);
        else if (element.type === 'group') visit(element.children);
      }
    };
    visit(doc.children);
    return result;
  }

  const inOrder = (doc, wanted) => [...walk(doc.children)].map(([{ id }]) => id).filter((id) => wanted.has(id));

  // Gives an element and everything in it new ids, counting on from `counter`.
  function withNewIds(element, counter) {
    const copy = { ...element, id: `e${counter.next++}` };
    if (copy.type === 'group') copy.children = copy.children.map((child) => withNewIds(child, counter));
    return copy;
  }

  function moved(element, dx, dy) {
    const { transform: old } = element;
    if (old.matrix) {
      const [a, b, c, d, e, f] = old.matrix;
      return { ...element, transform: { matrix: [a, b, c, d, e + dx, f + dy] } };
    }
    return { ...element, transform: { ...old, x: old.x + dx, y: old.y + dy } };
  }

  // ===== Commands =====

  // Adds elements from createElement, on top of the others or at `index` in the
  // group with the id `parent`.
  function add(doc, elements, { parent = null, index = Infinity } = {}) {
    if (parent !== null && find(doc, parent)?.type !== 'group') throw new DocError(`There is no group ${parent}`);
    const counter = { next: doc.nextId };
    const added = [elements].flat().map((element) => withNewIds(element, counter));
    const next = withTree(doc, (siblings, group) => ((group?.id ?? null) === parent ? siblings.toSpliced(index, 0, ...added) : siblings));
    return { doc: checkGradients(checkSize({ ...next, nextId: counter.next })), ids: added.map(({ id }) => id) };
  }

  function remove(doc, ids) {
    const wanted = known(doc, ids);
    const next = withTree(doc, (siblings) => {
      const kept = siblings.filter(({ id }) => !wanted.has(id));
      return kept.length === siblings.length ? siblings : kept;
    });
    return { doc: next, ids: [] };
  }

  // Sets properties. `given` can be a function that returns them for an element.
  function update(doc, ids, given) {
    const wanted = known(doc, ids);
    const change = (element) => {
      if (!wanted.has(element.id)) return element;
      const properties = typeof given === 'function' ? given(element) : given;
      const table = ELEMENTS[element.type];
      refuseUnknown(properties, table, element.type);
      const next = { ...element };
      for (const [key, value] of Object.entries(properties)) next[key] = checked(table[key][1], key, value, element.type);
      return next;
    };
    const next = withTree(doc, (siblings) => (siblings.some(({ id }) => wanted.has(id)) ? siblings.map(change) : siblings));
    return { doc: checkGradients(next), ids: [...ids] };
  }

  // Puts changed copies in the place of elements with the same ids. Unlike with
  // update(), a shape can become one of another type.
  function put(doc, elements) {
    const given = new Map(elements.map((element) => [element.id, element]));
    const wanted = known(doc, given.keys());
    const swap = (old) => {
      if (!wanted.has(old.id)) return old;
      const { id, type, children, ...properties } = given.get(old.id);
      const next = make(ELEMENTS, type, properties, id);
      if (type === 'group') next.children = children;
      return next;
    };
    const next = withTree(doc, (siblings) => (siblings.some(({ id }) => wanted.has(id)) ? siblings.map(swap) : siblings));
    return { doc: checkGradients(checkSize(next)), ids: [...wanted] };
  }

  // Moves elements among their siblings: 'forward' and 'back' by one step,
  // 'front' and 'bottom' all the way. Several keep their order.
  function reorder(doc, ids, to) {
    if (!['forward', 'back', 'front', 'bottom'].includes(to)) throw new DocError(`Unknown order: ${to}`);
    const wanted = known(doc, ids);
    const isWanted = ({ id }) => wanted.has(id);
    const next = withTree(doc, (siblings) => {
      if (!siblings.some(isWanted)) return siblings;
      const others = siblings.filter((element) => !isWanted(element));
      let result = [...siblings];
      if (to === 'front') result = [...others, ...siblings.filter(isWanted)];
      if (to === 'bottom') result = [...siblings.filter(isWanted), ...others];
      const swap = (i, j) => {
        if (isWanted(result[i]) && !isWanted(result[j])) [result[i], result[j]] = [result[j], result[i]];
      };
      if (to === 'forward') for (let i = result.length - 2; i >= 0; i--) swap(i, i + 1);
      if (to === 'back') for (let i = 1; i < result.length; i++) swap(i, i - 1);
      return result.every((element, i) => element === siblings[i]) ? siblings : result;
    });
    return { doc: next, ids: [...ids] };
  }

  // Moves one element to an index among its siblings, counted without it.
  function moveTo(doc, id, index) {
    known(doc, [id]);
    const next = withTree(doc, (siblings) => {
      const from = siblings.findIndex((element) => element.id === id);
      if (from < 0 || from === index) return siblings;
      return siblings.toSpliced(from, 1).toSpliced(index, 0, siblings[from]);
    });
    return { doc: next, ids: [id] };
  }

  // Puts siblings into a new group, in the place of the topmost.
  function group(doc, ids) {
    const wanted = known(doc, ids);
    if (!wanted.size) throw new DocError('There is nothing to group');
    const made = createElement('group', {}, `e${doc.nextId}`);
    const next = withTree(doc, (siblings) => {
      const members = siblings.filter(({ id }) => wanted.has(id));
      if (!members.length) return siblings;
      if (members.length < wanted.size) throw new DocError('Only elements in the same group can be grouped');
      const holder = { ...made, children: members };
      return siblings.flatMap((element) => (element === members.at(-1) ? [holder] : wanted.has(element.id) ? [] : [element]));
    });
    return { doc: checkSize({ ...next, nextId: doc.nextId + 1 }), ids: [made.id] };
  }

  // Puts the children of groups in the place of the group, looking the same,
  // except that overlapping children of a see-through group show through.
  function ungroup(doc, ids) {
    const wanted = known(doc, ids);
    const freed = new Set();
    const release = (holder) => {
      if (!wanted.has(holder.id) || holder.type !== 'group') return [holder];
      const m = SvgGeom.matrixOf(holder);
      return holder.children.map((child) => {
        freed.add(child.id);
        const next = { ...child, opacity: child.opacity * holder.opacity, visible: child.visible && holder.visible, locked: child.locked || holder.locked };
        if (SvgGeom.isPlain(holder.transform)) return moved(next, m[4], m[5]);
        const whole = SvgGeom.fromMatrix(SvgGeom.multiply(m, SvgGeom.matrixOf(child)), SvgGeom.pivot(child));
        next.transform = checked(transform, 'transform', whole, child.type);
        return next;
      });
    };
    const next = withTree(doc, (siblings) =>
      siblings.some(({ id, type }) => wanted.has(id) && type === 'group') ? siblings.flatMap(release) : siblings,
    );
    return { doc: next, ids: inOrder(next, freed) };
  }

  // Puts copies above the topmost original, moved by dx and dy.
  function duplicate(doc, ids, { dx = 0, dy = 0 } = {}) {
    const wanted = outermostOf(doc, known(doc, ids));
    const counter = { next: doc.nextId };
    const copied = [];
    const next = withTree(doc, (siblings) => {
      const originals = siblings.filter(({ id }) => wanted.has(id));
      if (!originals.length) return siblings;
      const copies = originals.map((element) => moved(withNewIds(element, counter), dx, dy));
      copied.push(...copies.map(({ id }) => id));
      return siblings.toSpliced(siblings.indexOf(originals.at(-1)) + 1, 0, ...copies);
    });
    return { doc: checkSize({ ...next, nextId: counter.next }), ids: copied };
  }

  function setPage(doc, given) {
    return { doc: { ...doc, ...pageProperties(given) }, ids: [] };
  }

  // ===== Commands for gradients. The ids they return are the gradients'. =====

  function addGradient(doc, gradient) {
    const id = `g${doc.nextId}`;
    return { doc: checkSize({ ...doc, gradients: [...doc.gradients, { ...gradient, id }], nextId: doc.nextId + 1 }), ids: [id] };
  }

  function gradientIndex(doc, id) {
    const index = doc.gradients.findIndex((gradient) => gradient.id === id);
    if (index < 0) throw new DocError(`There is no gradient ${id}`);
    return index;
  }

  // Drops the gradients that no element uses.
  function cleanGradients(doc) {
    const used = new Set();
    for (const [{ fill, stroke }] of walk(doc.children)) used.add(fill?.gradient).add(stroke?.gradient);
    const gradients = doc.gradients.filter(({ id }) => used.has(id));
    return gradients.length === doc.gradients.length ? doc : { ...doc, gradients };
  }

  function updateGradient(doc, id, given) {
    const index = gradientIndex(doc, id);
    const { id: _, type, ...old } = doc.gradients[index];
    return { doc: checkSize({ ...doc, gradients: doc.gradients.with(index, createGradient(type, { ...old, ...given }, id)) }), ids: [id] };
  }

  // Elements that used the gradient get its first color.
  function removeGradient(doc, id) {
    const index = gradientIndex(doc, id);
    const [first] = doc.gradients[index].stops;
    const swap = (element) => {
      const next = { ...element };
      for (const key of ['fill', 'stroke']) if (next[key]?.gradient === id) next[key] = first.color;
      return next;
    };
    const uses = ({ fill, stroke }) => fill?.gradient === id || stroke?.gradient === id;
    const next = withTree(doc, (siblings) => (siblings.some(uses) ? siblings.map((element) => (uses(element) ? swap(element) : element)) : siblings));
    return { doc: { ...next, gradients: doc.gradients.toSpliced(index, 1) }, ids: [] };
  }

  // ===== Loading =====

  function isId(value, letter) {
    return typeof value === 'string' && value.length < 16 && value[0] === letter && /^[1-9]\d*$/.test(value.slice(1));
  }

  // Checks a document that comes from outside and returns a clean copy. Every
  // property has to be there, and nothing else.
  function validate(given) {
    const fail = (message) => {
      throw new DocError(message);
    };
    if (!hasKeys(given, ['width', 'height', 'viewBox', 'background', 'gradients', 'children', 'nextId'])) fail('The document has missing or unknown properties');
    const { gradients, children, nextId, ...page } = given;
    if (!Number.isSafeInteger(nextId) || nextId < 1) fail('The document has a bad nextId');
    if (!Array.isArray(gradients) || !Array.isArray(children)) fail('The document has no list of elements');
    if (gradients.length > LIMITS.elements) fail(`A drawing can have at most ${LIMITS.elements} elements`);

    const seen = new Set();
    const strict = (table, item, letter, extra = []) => {
      if (!isObject(item) || typeof item.type !== 'string' || !Object.hasOwn(table, item.type)) fail('The document has something of an unknown type');
      const { id, type, ...properties } = item;
      if (!isId(id, letter) || Number(id.slice(1)) >= nextId || seen.has(id)) fail(`The document has a bad or repeated id for a ${type}`);
      seen.add(id);
      const { children: _, ...own } = properties;
      if (!hasKeys(properties, [...Object.keys(table[type]), ...extra])) fail(`${id} (${type}) has missing or unknown properties`);
      return make(table, type, extra.length ? own : properties, id);
    };
    let count = 0;
    const read = (list, depth) => {
      if (!Array.isArray(list)) fail('A group has no list of children');
      if (depth >= LIMITS.depth && list.length) fail(`Groups can be at most ${LIMITS.depth - 1} levels deep`);
      return list.map((item) => {
        if (++count > LIMITS.elements) fail(`A drawing can have at most ${LIMITS.elements} elements`);
        const isGroup = item?.type === 'group';
        const element = strict(ELEMENTS, item, 'e', isGroup ? ['children'] : []);
        if (isGroup) element.children = read(item.children, depth + 1);
        return element;
      });
    };
    const doc = {
      ...pageProperties(page),
      gradients: gradients.map((item) => strict(GRADIENTS, item, 'g')),
      children: read(children, 1),
      nextId,
    };
    return checkGradients(checkSize(doc));
  }

  // ===== Undo and redo =====
  // A history is { past, doc, future, merge }, which never changes either.

  const startHistory = (doc) => ({ past: [], doc, future: [], merge: null });

  // Makes `doc` the current document. Commits in a row with the same `merge`
  // value, such as the many small ones of a drag, are undone as one step.
  function commit(history, doc, { merge = null } = {}) {
    if (doc === history.doc) return history;
    if (merge !== null && merge === history.merge) return { ...history, doc };
    return { past: [...history.past, history.doc].slice(-MAX_HISTORY), doc, future: [], merge };
  }

  // Ends the current step: the next commit starts a new one.
  const endMerge = (history) => (history.merge === null ? history : { ...history, merge: null });

  function undo({ past, doc, future }) {
    if (!past.length) return { past, doc, future, merge: null };
    return { past: past.slice(0, -1), doc: past.at(-1), future: [doc, ...future], merge: null };
  }

  function redo({ past, doc, future }) {
    if (!future.length) return { past, doc, future, merge: null };
    return { past: [...past, doc], doc: future[0], future: future.slice(1), merge: null };
  }

  return {
    LIMITS,
    MAX_HISTORY,
    NO_TRANSFORM,
    DocError,
    parseColor,
    isTransform,
    create,
    createElement,
    createGradient,
    find,
    pathTo,
    walk,
    checkSize,
    add,
    remove,
    update,
    put,
    reorder,
    moveTo,
    group,
    ungroup,
    duplicate,
    setPage,
    addGradient,
    cleanGradients,
    updateGradient,
    removeGradient,
    validate,
    startHistory,
    commit,
    endMerge,
    undo,
    redo,
  };
})();
