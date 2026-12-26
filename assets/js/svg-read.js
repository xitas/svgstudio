'use strict';

// Reads SVG files that can't be trusted. The text goes through a strict XML
// parser, and a new document is built from what is on the lists below. Nothing
// of the file itself ever becomes part of the page.
//
// read(text) returns { doc, skipped, summary, error }. `skipped` counts what was
// left out by kind, and `summary` says so in one line, or is empty. When the
// file can't be read, `doc` is null and `error` says why, with its `line` where
// that is known.
const SvgRead = (() => {
  const MAX_BYTES = 5 * 1024 * 1024;
  const SVG = 'http://www.w3.org/2000/svg';

  // What is left out, by the name of the element.
  const KINDS = {
    script: ['script', 'scripts'],
    style: ['style sheet', 'style sheets'],
    foreignObject: ['embedded page', 'embedded pages'],
    image: ['image', 'images'],
    use: ['reused element', 'reused elements'],
    a: ['link', 'links'],
    filter: ['filter', 'filters'],
    clipPath: ['clip path', 'clip paths'],
    mask: ['mask', 'masks'],
    pattern: ['pattern', 'patterns'],
    marker: ['marker', 'markers'],
    symbol: ['symbol', 'symbols'],
    animate: ['animation', 'animations'],
    animateMotion: ['animation', 'animations'],
    animateTransform: ['animation', 'animations'],
    set: ['animation', 'animations'],
  };
  const RULE = ['style rule', 'style rules'];
  const OTHER = ['other element', 'other elements'];
  const EVENT = ['event attribute', 'event attributes'];
  const REFERENCE = ['outside reference', 'outside references'];
  const INVALID = ['invalid value', 'invalid values'];

  const SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path']);
  const GRADIENTS = { linearGradient: 'linear', radialGradient: 'radial' };

  // The style properties that are read, from attributes, style sheets and style
  // attributes.
  const STYLE_PROPERTIES = new Set([
    'color', 'display', 'fill', 'fill-opacity', 'fill-rule', 'font-family', 'font-size', 'font-style', 'font-weight', 'letter-spacing', 'opacity',
    'stop-color', 'stop-opacity', 'stroke', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
    'stroke-opacity', 'stroke-width', 'text-anchor', 'visibility',
  ]);

  // What an element inherits when nothing is set, as in browsers.
  const INITIAL_STYLE = {
    color: { color: '#000000', opacity: 1 },
    fill: { paint: '#000000', opacity: 1 },
    fillOpacity: 1,
    fillRule: 'nonzero',
    stroke: { paint: 'none', opacity: 1 },
    strokeWidth: 1,
    strokeOpacity: 1,
    dasharray: [],
    linecap: 'butt',
    linejoin: 'miter',
    miterlimit: 4,
    fontFamily: 'serif',
    fontSize: 16,
    fontWeight: 400,
    fontStyle: 'normal',
    anchor: 'start',
    letterSpacing: 0,
    visible: true,
  };

  // ===== Values =====

  const UNITS = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
  const FONT_SIZES = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 };
  const LENGTH = /^[ \t\n\r]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([a-z]{0,3}|%)[ \t\n\r]*$/i;
  const isUsable = (number) => Math.abs(number) <= SvgGeom.MAX_NUMBER;

  // A length in pixels, or null when it is not one. A percentage is of `whole`.
  function parseLength(text, { whole = 100, fontSize = 16 } = {}) {
    const [, digits, unit] = (text.length < 100 && text.match(LENGTH)) || [];
    if (digits === undefined) return null;
    const factor = { '%': whole / 100, em: fontSize, rem: 16, ex: fontSize / 2 }[unit.toLowerCase()] ?? UNITS[unit.toLowerCase()];
    const length = Number(digits) * factor;
    return isUsable(length) ? length : null;
  }

  // A number or percentage from 0 to 1.
  function parseShare(text) {
    const [, digits, unit] = (text.length < 100 && text.match(LENGTH)) || [];
    if (digits === undefined || (unit && unit !== '%')) return null;
    return Math.min(1, Math.max(0, Number(digits) / (unit ? 100 : 1))) + 0;
  }

  const words = (text) => text.split(/[\s,]+/).filter(Boolean);

  // The numbers of a list up to the first mistake.
  function parseNumbers(text) {
    const numbers = [];
    const pattern = /[ \t\n\r]*(?:,[ \t\n\r]*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)/iy;
    let at = 0;
    for (let match; (match = pattern.exec(text)); at = pattern.lastIndex) {
      const number = Number(match[1]);
      if (!isUsable(number)) return { numbers, valid: false };
      numbers.push(number);
    }
    return { numbers, valid: !/[^ \t\n\r]/.test(text.slice(at)) };
  }

  // Multiplies a list such as "translate(5) rotate(45)" into one matrix. Returns
  // null when any part of it is wrong, as browsers do.
  function parseTransform(text) {
    const step = /[ \t\n\r,]*([a-z]+)[ \t\n\r]*\(([^()]*)\)/iy;
    let matrix = SvgGeom.IDENTITY;
    let at = 0;
    for (let match; (match = step.exec(text)); at = step.lastIndex) {
      const { numbers: n, valid } = parseNumbers(match[2].trim());
      const slant = (degrees) => Math.tan((degrees * Math.PI) / 180);
      const around = (degrees, x = 0, y = 0) => SvgGeom.toMatrix({ x: 0, y: 0, rotate: degrees, scaleX: 1, scaleY: 1 }, [x, y]);
      const [counts, make] = {
        matrix: [[6], () => n],
        translate: [[1, 2], () => [1, 0, 0, 1, n[0], n[1] ?? 0]],
        scale: [[1, 2], () => [n[0], 0, 0, n[1] ?? n[0], 0, 0]],
        rotate: [[1, 3], () => around(...n)],
        skewX: [[1], () => [1, 0, slant(n[0]), 1, 0, 0]],
        skewY: [[1], () => [1, slant(n[0]), 0, 1, 0, 0]],
      }[match[1]] ?? [[]];
      if (!valid || !counts.includes(n.length)) return null;
      matrix = SvgGeom.multiply(matrix, make());
      if (!matrix.every(isUsable)) return null;
    }
    return /[^ \t\n\r]/.test(text.slice(at)) ? null : matrix;
  }

  // Values for one property, the strongest first, as CSS orders them: those
  // marked important, then by where they are from, then the later ones.
  const LEVELS = { attribute: 0, element: 1, class: 2, id: 3, style: 4 };
  const MAX_VALUES = 4; // Of a property that are kept from style sheets.
  const byStrength = (a, b) => b.important - a.important || b.level - a.level || b.order - a.order;

  function keepStrongest(values, name, added) {
    const strongest = [...(values.get(name) ?? []), ...added].sort(byStrength).slice(0, MAX_VALUES);
    values.set(name, strongest);
  }

  // ===== Reading a file =====

  function readRoot({ root, instructions }) {
    const skipped = new Map(); // From a name in the singular to [count, plural].
    let isMuted = false; // While a value is read that was reported before.
    const skip = ([one, many], count = 1) => {
      if (count && !isMuted) skipped.set(one, [(skipped.get(one)?.[0] ?? 0) + count, many]);
    };
    let nextId = 1;

    const isSvg = ({ namespace }) => namespace === SVG || namespace === '';
    const elementsOf = (node) => node.children.filter((child) => typeof child !== 'string');

    // Calls use() with the value of an attribute, if it has one. When that
    // returns null, the value is invalid and `fallback` is used.
    function value(text, use, fallback) {
      if (text === undefined) return fallback;
      const result = use(text);
      if (result !== null) return result;
      skip(INVALID);
      return fallback;
    }

    const hrefOf = (node) => node.attributes.get('href') ?? node.attributes.get('xlink:href');

    // Counts what the attributes of an element try to do besides drawing.
    function checkAttributes(node) {
      for (const name of node.attributes.keys()) if (/^on/i.test(name)) skip(EVENT);
      const href = hrefOf(node);
      if (href !== undefined && !href.trim().startsWith('#')) skip(REFERENCE);
    }

    // ===== Style sheets =====

    // What applies to a selector such as '.st0': values by their property.
    const sheets = new Map();
    let order = 0;

    function readSheet(node) {
      const { type = '', media = '' } = Object.fromEntries(node.attributes);
      if (!/^\s*(?:text\/css\s*)?$/i.test(type) || !/^\s*(?:(?:all|screen)\s*)?$/i.test(media)) {
        skip(KINDS.style);
        return;
      }
      const css = node.children.filter((child) => typeof child === 'string').join('');
      const { rules, skipped: left } = SvgCss.parseSheet(css, STYLE_PROPERTIES);
      skip(RULE, left);
      for (const { selectors, declarations } of rules) {
        const strongest = new Map();
        for (const { name, value: text, important } of declarations) {
          keepStrongest(strongest, name, [{ text, important, level: 0, order: order++ }]);
        }
        for (const selector of selectors) {
          const level = { '.': LEVELS.class, '#': LEVELS.id }[selector[0]] ?? LEVELS.element;
          if (!sheets.has(selector)) sheets.set(selector, new Map());
          for (const [name, values] of strongest) keepStrongest(sheets.get(selector), name, values.map((one) => ({ ...one, level })));
        }
      }
    }

    // A style sheet counts for the whole file, wherever it is.
    function findSheets(node) {
      for (const child of elementsOf(node)) {
        if (!isSvg(child)) continue;
        if (child.name === 'style') readSheet(child);
        else if (child.name !== 'foreignObject') findSheets(child);
      }
    }

    // ===== Gradients =====

    const gradientNodes = new Map(); // By the id in the file.
    const gradients = new Map(); // By the id in the file: a gradient, or null.

    function findGradients(node) {
      for (const child of elementsOf(node)) {
        if (!isSvg(child)) continue;
        const id = child.attributes.get('id');
        if (Object.hasOwn(GRADIENTS, child.name)) {
          checkAttributes(child);
          if (id && !gradientNodes.has(id)) gradientNodes.set(id, child);
        } else if (['svg', 'g', 'defs'].includes(child.name)) findGradients(child);
      }
    }

    // The style of an element itself: for each property the values set for it,
    // the strongest first.
    function ownProperties(node) {
      const { attributes } = node;
      const own = new Map();
      const classes = (attributes.get('class') ?? '').split(/\s+/).filter(Boolean).map((name) => `.${name}`);
      for (const selector of new Set([node.name, `#${attributes.get('id')}`, ...classes])) {
        for (const [name, values] of sheets.get(selector) ?? []) keepStrongest(own, name, values);
      }
      const add = (name, one) => own.set(name, [...(own.get(name) ?? []), one]);
      for (const name of STYLE_PROPERTIES) {
        const text = attributes.get(name)?.trim();
        if (text) add(name, { text, important: false, level: LEVELS.attribute, order: 0 });
      }
      SvgCss.parseDeclarations(attributes.get('style') ?? '', STYLE_PROPERTIES)
        .slice(-100)
        .forEach(({ name, value: text, important }, index) => add(name, { text, important, level: LEVELS.style, order: index }));
      for (const [name, values] of own) {
        values.sort(byStrength);
        // Everything weaker than "inherit" is out.
        const end = values.findIndex(({ text }) => /^(inherit|unset)$/i.test(text));
        if (end === 0) own.delete(name);
        else if (end > 0) own.set(name, values.slice(0, end));
      }
      return own;
    }

    // Like value(), for a list from ownProperties(): the first valid one counts,
    // as in browsers. A mistake in a style sheet is reported once, not for each
    // element it applies to.
    function styleValue(values, use, fallback) {
      if (!values) return fallback;
      const wasMuted = isMuted;
      try {
        for (const one of values) {
          isMuted = wasMuted || Boolean(one.isSeen);
          const result = use(one.text);
          if (result === null) continue;
          one.isSeen = true;
          return result;
        }
        isMuted = wasMuted || Boolean(values[0].isSeen);
        skip(INVALID);
        values[0].isSeen = true;
        return fallback;
      } finally {
        isMuted = wasMuted;
      }
    }

    const isShown = (own) => own.get('display')?.[0].text.toLowerCase() !== 'none';

    function parseColor(text, current) {
      return /^currentcolor$/i.test(text) ? current : SvgDoc.parseColor(text);
    }

    function readStops(node) {
      const stops = [];
      for (const stop of elementsOf(node)) {
        if (stop.name !== 'stop' || !isSvg(stop)) continue;
        checkAttributes(stop);
        const own = ownProperties(stop);
        const current = styleValue(own.get('color'), SvgDoc.parseColor, INITIAL_STYLE.color);
        const { color, opacity } = styleValue(own.get('stop-color'), (text) => parseColor(text, current), INITIAL_STYLE.color);
        const offset = value(stop.attributes.get('offset'), parseShare, 0);
        stops.push({
          offset: Math.max(offset, stops.at(-1)?.offset ?? 0),
          color,
          opacity: opacity * styleValue(own.get('stop-opacity'), parseShare, 1),
        });
      }
      return stops;
    }

    // Finds a gradient by its id in the file. It can take what it does not say
    // itself from another one, which can do the same.
    function gradientFor(fileId, view) {
      if (gradients.has(fileId)) return gradients.get(fileId);
      const node = gradientNodes.get(fileId);
      if (!node) return null;
      const chain = [];
      for (let next = node; next && !chain.includes(next) && chain.length < 100; ) {
        chain.push(next);
        next = gradientNodes.get(hrefOf(next)?.trim().slice(1));
      }
      const attribute = (name, sameType = false) =>
        chain.find((link) => (!sameType || link.name === node.name) && link.attributes.has(name))?.attributes.get(name);

      let stops = [];
      for (const link of chain) if (!stops.length) stops = readStops(link);
      let gradient = null;
      if (stops.length) {
        const units = attribute('gradientUnits') === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox';
        const inBox = units === 'objectBoundingBox';
        const place = (name, whole, fallback) =>
          value(attribute(name, true), (text) => parseLength(text, { whole: inBox ? 1 : whole }), fallback * (inBox ? 1 : whole));
        const { width, height, diagonal } = view;
        const spread = attribute('spreadMethod');
        const type = GRADIENTS[node.name];
        const given = {
          units,
          spread: ['reflect', 'repeat'].includes(spread) ? spread : 'pad',
          transform: [...value(attribute('gradientTransform'), parseTransform, SvgGeom.IDENTITY)],
          stops,
        };
        if (type === 'linear') {
          Object.assign(given, { x1: place('x1', width, 0), y1: place('y1', height, 0), x2: place('x2', width, 1), y2: place('y2', height, 0) });
        } else {
          const [cx, cy] = [place('cx', width, 0.5), place('cy', height, 0.5)];
          const has = (name) => attribute(name, true) !== undefined;
          Object.assign(given, {
            cx,
            cy,
            r: Math.max(0, place('r', diagonal, 0.5)),
            fx: has('fx') ? place('fx', width, 0.5) : cx,
            fy: has('fy') ? place('fy', height, 0.5) : cy,
          });
        }
        gradient = SvgDoc.createGradient(type, given, `g${nextId++}`);
      }
      gradients.set(fileId, gradient);
      return gradient;
    }

    // ===== Styles =====

    // Returns { paint, opacity }, or null when it is invalid.
    function parsePaint(text, current, view) {
      const [, , reference, rest] = text.match(/^url\(\s*(["']?)([^"'()]*)\1\s*\)\s*([^]*)$/i) ?? [];
      if (reference === undefined) {
        if (/^none$/i.test(text)) return { paint: 'none', opacity: 1 };
        const parsed = parseColor(text, current);
        if (!parsed) return null;
        return parsed.opacity ? { paint: parsed.color, opacity: parsed.opacity } : { paint: 'none', opacity: 1 };
      }
      if (reference.startsWith('#')) {
        const gradient = gradientFor(reference.slice(1), view);
        if (gradient) return { paint: { gradient: gradient.id }, opacity: 1 };
      } else skip(REFERENCE);
      // A color can follow, for when there is no such gradient.
      return (rest && !/^url/i.test(rest) && parsePaint(rest, current, view)) || { paint: 'none', opacity: 1 };
    }

    const oneOf = (...known) => (text) => (known.includes(text.toLowerCase()) ? text.toLowerCase() : null);

    function readStyle(own, inherited, view) {
      const style = { ...inherited };
      const set = (name, key, use) => (style[key] = styleValue(own.get(name), use, inherited[key]));
      const fontSize = (text) => FONT_SIZES[text.toLowerCase()] ?? notNegative(parseLength(text, { whole: inherited.fontSize, fontSize: inherited.fontSize }));
      const notNegative = (number) => (number === null || number < 0 ? null : number);
      const length = (text) => notNegative(parseLength(text, { whole: view.diagonal, fontSize: style.fontSize }));

      set('color', 'color', (text) => parseColor(text, inherited.color));
      set('font-size', 'fontSize', fontSize);
      set('fill', 'fill', (text) => parsePaint(text, style.color, view));
      set('stroke', 'stroke', (text) => parsePaint(text, style.color, view));
      set('fill-opacity', 'fillOpacity', parseShare);
      set('stroke-opacity', 'strokeOpacity', parseShare);
      set('fill-rule', 'fillRule', oneOf('nonzero', 'evenodd'));
      set('stroke-width', 'strokeWidth', length);
      set('stroke-linecap', 'linecap', oneOf('butt', 'round', 'square'));
      set('stroke-linejoin', 'linejoin', oneOf('miter', 'round', 'bevel'));
      set('stroke-miterlimit', 'miterlimit', (text) => {
        const limit = parseLength(text);
        return limit >= 1 ? limit : null;
      });
      set('stroke-dasharray', 'dasharray', (text) => {
        if (/^none$/i.test(text)) return [];
        const lengths = words(text).map(length);
        return lengths.includes(null) ? null : lengths;
      });
      set('font-family', 'fontFamily', (text) => {
        const family = text.replace(/\s+/g, ' ');
        return family.length <= 200 && /^[\p{L}\p{N} ,'"._-]*[\p{L}\p{N}][\p{L}\p{N} ,'"._-]*$/u.test(family) ? family : null;
      });
      set('font-style', 'fontStyle', oneOf('normal', 'italic', 'oblique'));
      set('font-weight', 'fontWeight', (text) => {
        const named = { normal: 400, bold: 700, bolder: 700, lighter: 300 }[text.toLowerCase()];
        const weight = named ?? parseLength(text);
        return weight >= 1 && weight <= 1000 ? Math.round(weight) : null;
      });
      set('text-anchor', 'anchor', oneOf('start', 'middle', 'end'));
      set('letter-spacing', 'letterSpacing', (text) => (/^normal$/i.test(text) ? 0 : parseLength(text, { fontSize: style.fontSize })));
      set('visibility', 'visible', (text) => ({ visible: true, hidden: false, collapse: false })[text.toLowerCase()] ?? null);
      return style;
    }

    // The style as the properties of a shape.
    const lookOf = ({ fill, stroke, fillOpacity, strokeOpacity, fillRule, strokeWidth, dasharray, linecap, linejoin, miterlimit }) => ({
      fill: fill.paint,
      fillOpacity: fillOpacity * fill.opacity,
      fillRule,
      stroke: stroke.paint,
      strokeWidth,
      strokeOpacity: strokeOpacity * stroke.opacity,
      dasharray,
      linecap,
      linejoin,
      miterlimit,
    });

    // ===== Elements =====

    function nameOf(node) {
      const title = elementsOf(node).find((child) => child.name === 'title' && isSvg(child));
      const texts = title?.children.filter((child) => typeof child === 'string').join('') ?? '';
      const name = node.attributes.get('inkscape:label') ?? (texts.trim() || node.attributes.get('id')) ?? '';
      return name.replace(/\s+/g, ' ').trim().slice(0, 200);
    }

    const add = (type, properties) => SvgDoc.createElement(type, properties, `e${nextId++}`);

    // Sets the transform once the element is complete, because it is kept
    // around the element's center.
    function withMatrix(element, matrix) {
      if (matrix === SvgGeom.IDENTITY) return element;
      const transform = SvgGeom.fromMatrix(matrix, SvgGeom.pivot(element));
      if (SvgDoc.isTransform(transform)) return { ...element, transform };
      skip(INVALID);
      return element;
    }

    function geometryOf(node, style, view) {
      const { attributes, name } = node;
      const get = (key, whole, low = -Infinity) =>
        value(
          attributes.get(key),
          (text) => {
            const length = parseLength(text, { whole, fontSize: style.fontSize });
            return length === null || length < low ? null : length;
          },
          0,
        );
      const { width, height, diagonal } = view;
      switch (name) {
        case 'rect': {
          const radius = (key, whole) => (/^\s*auto\s*$/i.test(attributes.get(key) ?? 'auto') ? null : get(key, whole, 0));
          const [rx, ry] = [radius('rx', width), radius('ry', height)];
          return {
            x: get('x', width),
            y: get('y', height),
            width: get('width', width, 0),
            height: get('height', height, 0),
            rx: rx ?? ry ?? 0,
            ry: ry ?? rx ?? 0,
          };
        }
        case 'circle':
          return { cx: get('cx', width), cy: get('cy', height), r: get('r', diagonal, 0) };
        case 'ellipse':
          return { cx: get('cx', width), cy: get('cy', height), rx: get('rx', width, 0), ry: get('ry', height, 0) };
        case 'line':
          return { x1: get('x1', width), y1: get('y1', height), x2: get('x2', width), y2: get('y2', height) };
        case 'path': {
          const { commands, valid } = SvgGeom.parsePath(attributes.get('d') ?? '');
          if (!valid) skip(INVALID);
          return commands.length ? { d: commands } : null;
        }
        default: {
          const { numbers, valid } = parseNumbers(attributes.get('points') ?? '');
          if (!valid) skip(INVALID);
          const points = [];
          for (let i = 1; i < numbers.length; i += 2) points.push([numbers[i - 1], numbers[i]]);
          return points.length ? { points } : null;
        }
      }
    }

    // A text element, with its tspans flattened into it. A tspan with a place of
    // its own starts a new text, unless it is the next line of the same one.
    function readText(node, outerStyle, view, common) {
      const pieces = [];
      const place = { x: 0, y: 0 };
      const visit = (part, style, keepsSpace, shows) => {
        const { attributes } = part;
        const space = attributes.get('xml:space');
        const keeps = space ? space === 'preserve' : keepsSpace;
        const first = (key, whole) => {
          const text = words(attributes.get(key) ?? '')[0];
          return value(text, (length) => parseLength(length, { whole, fontSize: style.fontSize }), null);
        };
        const [x, y, dx, dy] = [first('x', view.width), first('y', view.height), first('dx', view.width), first('dy', view.height)];
        // A small sideways shift only spaces the letters of a line.
        if (!pieces.length || x !== null || y !== null || dy) {
          place.x = (x ?? place.x) + (dx ?? 0);
          place.y = (y ?? place.y) + (dy ?? 0);
          // How many lines it goes down, if it does nothing else.
          const [, gap = null] = (pieces.length && y === null && dx === null && place.x === pieces[0].x && attributes.get('dy')?.match(/^\s*(\d*\.?\d+)em\s*$/)) || [];
          pieces.push({ ...place, content: '', style, keeps, gap: gap && Number(gap) });
        }
        for (const child of part.children) {
          if (typeof child === 'string') {
            const piece = pieces.at(-1);
            // The first letters decide how the whole piece looks.
            if (!piece.content.trim() && child.trim()) piece.style = shows ? style : { ...style, visible: false };
            piece.content += child;
          } else if (child.name === 'tspan' && isSvg(child)) {
            checkAttributes(child);
            const own = ownProperties(child);
            visit(child, readStyle(own, style, view), keeps, shows && isShown(own));
          } else leaveOut(child);
        }
      };
      visit(node, outerStyle, common.keepsSpace, true);

      const lines = pieces.map((piece) => {
        const line = piece.content.replace(/[\t\n]/g, ' ');
        return { ...piece, content: piece.keeps ? line : line.replace(/ +/g, ' ').trim() };
      });
      return joinLines(lines.filter(({ content }) => content.trim())).flatMap(({ x, y, content: shown, style, lineHeight = 1.2 }) => {
        if (!isUsable(x) || !isUsable(y)) {
          skip(INVALID);
          return [];
        }
        const { fontFamily, fontSize, fontWeight, fontStyle, anchor, letterSpacing } = style;
        return [
          withMatrix(
            add('text', {
              x, y, content: shown, fontFamily, fontSize, fontWeight, fontStyle, anchor, letterSpacing, lineHeight,
              ...lookOf(style),
              name: common.name,
              opacity: common.opacity,
              visible: common.isShown && style.visible,
            }),
            common.matrix,
          ),
        ];
      });
    }

    // Lines that look the same, the same distance apart, become one text with
    // several lines. Others stay as they are.
    function joinLines(lines) {
      if (lines.length < 2) return lines;
      const [first, ...rest] = lines;
      const look = JSON.stringify(first.style);
      if (rest.some(({ gap, keeps, style }) => gap === null || keeps !== first.keeps || JSON.stringify(style) !== look)) return lines;
      const round = (number) => Math.round(number * 1000) / 1000;
      const least = Math.min(...rest.map(({ gap }) => gap));
      if (least > 100) return lines;
      // Some may have empty lines between them.
      for (let empty = 1; empty <= 20; empty++) {
        const lineHeight = round(least / empty);
        const counts = rest.map(({ gap }) => (lineHeight ? Math.round(gap / lineHeight) : 1));
        if (counts.some((count, i) => count > 1000 || round(count * lineHeight) !== round(rest[i].gap))) continue;
        return [{ ...first, lineHeight, content: first.content + rest.map(({ content }, i) => '\n'.repeat(counts[i]) + content).join('') }];
      }
      return lines;
    }

    // What an <svg> or its viewBox measures, for percentages.
    const viewOf = (width, height) => ({ width, height, diagonal: Math.hypot(width, height) / Math.SQRT2 });

    function parseViewBox(text) {
      const { numbers, valid } = parseNumbers(text.trim());
      return valid && numbers.length === 4 && numbers[2] > 0 && numbers[3] > 0 ? numbers : null;
    }

    // An <svg> inside another one: a group that fits its viewBox into its place.
    function nestedMatrix(node, view) {
      const get = (key, whole, fallback) => value(node.attributes.get(key), (text) => parseLength(text, { whole }), fallback);
      const [x, y] = [get('x', view.width, 0), get('y', view.height, 0)];
      const [width, height] = [get('width', view.width, view.width), get('height', view.height, view.height)];
      const viewBox = value(node.attributes.get('viewBox'), parseViewBox, null);
      if (!viewBox) return { matrix: [1, 0, 0, 1, x, y], view: viewOf(width, height) };
      const [left, top, w, h] = viewBox;
      const scale = Math.max(0, Math.min(width / w, height / h));
      const matrix = [scale, 0, 0, scale, x + (width - w * scale) / 2 - left * scale, y + (height - h * scale) / 2 - top * scale];
      return { matrix, view: viewOf(w, h) };
    }

    function leaveOut(node) {
      const { name, namespace } = node;
      if (name === 'style' && isSvg(node)) return; // Read by findSheets().
      if (Object.hasOwn(KINDS, name)) skip(KINDS[name]);
      // What editors keep for themselves draws nothing, so nobody misses it.
      else if ((namespace === SVG || namespace === '') && name !== 'metadata') skip(OTHER);
    }

    // What a browser shows of a <switch>: the first part that needs no extension.
    // Illustrator puts its own data before the artwork. Parts for a language are
    // only for when there is no other.
    function choiceOf(node) {
      const usable = elementsOf(node).filter((child) => isSvg(child) && !child.attributes.has('requiredExtensions') && !['title', 'desc'].includes(child.name));
      return usable.find((child) => !child.attributes.has('systemLanguage')) ?? usable[0];
    }

    function readChildren(node, style, view, keepsSpace) {
      return elementsOf(node).flatMap((child) => readElement(child, style, view, keepsSpace));
    }

    function readElement(node, inherited, view, outerKeepsSpace) {
      const { name, attributes } = node;
      if (!isSvg(node)) {
        leaveOut(node);
        return [];
      }
      if (name === 'title' || name === 'desc' || Object.hasOwn(GRADIENTS, name)) return [];
      if (name === 'defs') {
        // Only the gradients in it are used, but tell what else is dropped.
        for (const child of elementsOf(node)) if (!SHAPES.has(child.name) && !['g', 'text', 'title', 'desc', ...Object.keys(GRADIENTS)].includes(child.name)) leaveOut(child);
        return [];
      }
      const isGroup = name === 'g' || name === 'svg' || name === 'switch';
      if (!isGroup && name !== 'text' && !SHAPES.has(name)) {
        leaveOut(node);
        return [];
      }

      checkAttributes(node);
      const own = ownProperties(node);
      const style = readStyle(own, inherited, view);
      const space = attributes.get('xml:space');
      const keepsSpace = space ? space === 'preserve' : outerKeepsSpace;
      const common = {
        name: nameOf(node),
        opacity: styleValue(own.get('opacity'), parseShare, 1),
        isShown: isShown(own),
        matrix: value(attributes.get('transform'), parseTransform, SvgGeom.IDENTITY),
        keepsSpace,
      };
      if (isGroup) {
        let inner = view;
        if (name === 'svg') {
          const nested = nestedMatrix(node, view);
          inner = nested.view;
          common.matrix = SvgGeom.multiply(common.matrix, nested.matrix);
        }
        const chosen = name === 'switch' ? { children: [choiceOf(node)].filter(Boolean) } : node;
        const children = readChildren(chosen, style, inner, keepsSpace);
        // A switch is only worth a group for what it does itself.
        if (!children.length || (name === 'switch' && !attributes.has('transform') && common.opacity === 1 && common.isShown)) return children;
        return [withMatrix(add('group', { name: common.name, opacity: common.opacity, visible: common.isShown, children }), common.matrix)];
      }
      if (name === 'text') return readText(node, style, view, common);
      for (const child of elementsOf(node)) if (child.name !== 'title' && child.name !== 'desc') leaveOut(child);
      const geometry = geometryOf(node, style, view);
      if (!geometry) return [];
      const properties = { ...geometry, ...lookOf(style), name: common.name, opacity: common.opacity, visible: common.isShown && style.visible };
      return [withMatrix(add(name, properties), common.matrix)];
    }

    // ===== The document =====

    function readPage() {
      const { attributes } = root;
      const size = (key) =>
        value(
          attributes.get(key),
          (text) => {
            if (/^\s*(auto|[\d.]+%)\s*$/i.test(text)) return undefined;
            const length = parseLength(text);
            return length > 0 ? length : null;
          },
          undefined,
        );
      let [width, height] = [size('width'), size('height')];
      const box = value(attributes.get('viewBox'), parseViewBox, null);
      if (box) {
        // A missing side follows from the shape of the viewBox.
        const ratio = box[2] / box[3];
        const [w, h] = [width ?? (height ? height * ratio : box[2]), height ?? (width ? width / ratio : box[3])];
        [width, height] = isUsable(w) && isUsable(h) && w > 0 && h > 0 ? [w, h] : [box[2], box[3]];
      }
      width ??= 300; // As in browsers.
      height ??= 150;
      const [x, y, w, h] = box ?? [0, 0, width, height];
      return { width, height, viewBox: { x, y, width: w, height: h } };
    }

    if (root.name !== 'svg' || !isSvg(root)) return { error: 'This is not an SVG file' };
    checkAttributes(root);
    for (const name of instructions) if (name.toLowerCase() === 'xml-stylesheet') skip(KINDS.style);
    findSheets(root);
    findGradients(root);
    const doc = SvgDoc.create(readPage());
    const view = viewOf(doc.viewBox.width, doc.viewBox.height);
    const style = readStyle(ownProperties(root), INITIAL_STYLE, view);
    doc.children = readChildren(root, style, view, root.attributes.get('xml:space') === 'preserve');
    // In the order of the file, whichever is used first.
    doc.gradients = [...gradientNodes.keys()].map((id) => gradients.get(id)).filter(Boolean);
    doc.nextId = nextId;

    const counts = [...skipped].sort(([a], [b]) => (a < b ? -1 : 1));
    return {
      doc: SvgDoc.checkSize(doc),
      skipped: Object.fromEntries(counts.map(([one, [count]]) => [one, count])),
      summary: counts.length ? `Skipped: ${counts.map(([one, [count, many]]) => `${count} ${count === 1 ? one : many}`).join(', ')}` : '',
    };
  }

  function read(text) {
    const failed = (error, line = null) => ({ doc: null, skipped: {}, summary: '', error, line });
    if (typeof text !== 'string') return failed('This is not an SVG file');
    if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) return failed('The file is larger than 5 MB');
    try {
      const result = readRoot(Xml.parse(text, { maxDepth: SvgDoc.LIMITS.depth, maxElements: SvgDoc.LIMITS.elements, maxBytes: MAX_BYTES }));
      return result.error ? failed(result.error) : { ...result, error: null };
    } catch (error) {
      if (error instanceof Xml.XmlError || error instanceof SvgDoc.DocError) return failed(error.message, error.line);
      throw error;
    }
  }

  return { MAX_BYTES, read, parseTransform };
})();
