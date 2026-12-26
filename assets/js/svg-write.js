'use strict';

// Writes a document as a clean SVG file, or as a project file that keeps
// everything. Pure: the same document always gives the same text.
const SvgWrite = (() => {
  const PROJECT_VERSION = 2; // 1 had texts of one line.
  const MAX_PROJECT_LENGTH = 20 * 1024 * 1024;
  const SHARE_DECIMALS = 3; // Of opacities and gradient offsets, from 0 to 1.
  const LINE_DECIMALS = 3; // Of line heights.
  const EXTRA_DECIMALS = 3; // More for angles and factors, which act over a distance.

  // ===== Numbers and text =====

  // First drops the noise of floating point, so that 0.015 and 0.01499999999
  // round to the same.
  function round(value, decimals) {
    const factor = 10 ** decimals;
    return Math.round(Number((value * factor).toFixed(4))) / factor + 0;
  }

  // For sizes that must not become 0.
  function roundSize(value, decimals) {
    let rounded = round(value, decimals);
    for (let more = decimals + 1; rounded === 0 && more <= 12; more++) rounded = round(value, more);
    return rounded || value;
  }

  // Characters that XML can't hold.
  const FORBIDDEN = /[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/gu;
  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const escape = (text) => text.replace(/[&<>"]/g, (char) => ESCAPES[char]);

  // Without what SVG can't show. Only line feeds are left to break lines.
  const cleanText = (text) => text.replace(FORBIDDEN, '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ');

  const shortColor = (color) => color.replace(/^#(.)\1(.)\2(.)\3$/, '#$1$2$3');

  // Whether an element can't show anything, so that it is not worth a tag.
  const isEmpty = ({ type, content, points }) => (type === 'text' ? !cleanText(content).trim() : points?.length === 0);

  // ===== Transforms =====

  function writeTransform(element, decimals) {
    const fine = decimals + EXTRA_DECIMALS;
    const m = SvgGeom.matrixOf(element);
    const [e, f] = [round(m[4], decimals), round(m[5], decimals)];

    const linear = m.slice(0, 4).map((value) => round(value, fine));
    let parts = SvgGeom.decompose(m) ?? SvgGeom.decompose(linear);
    if (!parts) return `matrix(${[...linear, e, f].join(' ')})`;
    // Rounding can change how the matrix is split, so split it once more, until
    // reading the result gives the same parts.
    for (let i = 0; i < 4; i++) {
      const { rotate, scaleX, scaleY } = parts;
      const rounded = { rotate: round(rotate, fine), scaleX: round(scaleX, fine), scaleY: round(scaleY, fine) };
      parts = SvgGeom.decompose(SvgGeom.toMatrix({ x: 0, y: 0, ...rounded }, [0, 0]));
      if (Object.keys(rounded).every((key) => round(parts[key], fine) === rounded[key])) {
        parts = rounded;
        break;
      }
    }

    const { rotate, scaleX, scaleY } = parts;
    const isScaled = scaleX !== 1 || scaleY !== 1;
    if (rotate !== 0 && !isScaled && element.type !== 'group') {
      // "Around the center" is easier to read, if it says the same.
      const [px, py] = SvgGeom.pivot(element).map((value) => round(value, decimals));
      const around = SvgGeom.toMatrix({ x: 0, y: 0, rotate, scaleX, scaleY }, [px, py]);
      if (round(around[4], decimals) === e && round(around[5], decimals) === f) {
        return px || py ? `rotate(${rotate} ${px} ${py})` : `rotate(${rotate})`;
      }
    }
    const steps = [];
    if (e || f) steps.push(f ? `translate(${e} ${f})` : `translate(${e})`);
    if (rotate) steps.push(`rotate(${rotate})`);
    if (isScaled) steps.push(scaleX === scaleY ? `scale(${scaleX})` : `scale(${scaleX} ${scaleY})`);
    return steps.join(' ');
  }

  // ===== SVG =====

  const GEOMETRY = {
    rect: ['x', 'y', 'width', 'height'],
    circle: ['cx', 'cy', 'r'],
    ellipse: ['cx', 'cy', 'rx', 'ry'],
    line: ['x1', 'y1', 'x2', 'y2'],
    text: ['x', 'y'],
  };
  const FILLS_ONLY = new Set(['rect', 'circle', 'ellipse', 'text']); // Without a choice of fill rule.

  // Tags by the element or gradient they were made from, which never change. They
  // are good for as long as `key` stays the same.
  let cache = { key: null, tags: new WeakMap() };

  // The file as a tree of tags: { id, name, pairs, inner }, with the id of the
  // element in the document, the attributes as [name, value], and either text or
  // more tags inside. Asking again after a change gives the same objects for
  // what stayed the same. Options: `decimals` from 0 to 3, `pretty` for path
  // data with spaces, and `hidden` for hidden elements as well, which are left out
  // otherwise, as are groups with nothing in them.
  function toTree(doc, { decimals = 2, pretty = true, hidden = false } = {}) {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 3) throw new RangeError('decimals must be 0, 1, 2 or 3');
    const fine = decimals + EXTRA_DECIMALS;
    const number = (value) => round(value, decimals);
    const gradientIds = new Map(); // From the document's to those in the file.

    // Attributes that have the value SVG assumes anyway are left out.
    const tag = (name, pairs, inner = [], id = null) => ({
      id,
      name,
      pairs: pairs.filter(([, value, usual]) => value !== usual).map(([key, value]) => [key, String(value)]),
      inner,
    });
    const paint = (value) => (value.gradient ? `url(#${gradientIds.get(value.gradient)})` : shortColor(value));

    function pathData(commands) {
      const words = commands.map(([letter, ...numbers]) => {
        const rounded = numbers.map((value, i) => (letter === 'A' && i === 2 ? round(value, fine) : number(value)));
        // A minus sign separates numbers as well as a space does.
        return letter + (pretty ? rounded.join(' ') : rounded.join(' ').replaceAll(' -', '-'));
      });
      return words.join(pretty ? ' ' : '');
    }

    // The element as it will be read back, for its center.
    function rounded(element) {
      const next = { ...element };
      for (const [key, value] of Object.entries(element)) if (key !== 'opacity' && typeof value === 'number') next[key] = number(value);
      if (element.points) next.points = element.points.map((point) => point.map(number));
      if (element.d) next.d = element.d.map(([letter, ...n]) => [letter, ...n.map((value, i) => (letter === 'A' && i === 2 ? round(value, fine) : number(value)))]);
      return next;
    }

    function transformOf(element) {
      // The matrix is that of the exact shape, and only the center is rounded.
      const matrix = [...SvgGeom.matrixOf(element)];
      return writeTransform({ ...(element.type === 'group' ? element : rounded(element)), transform: { matrix } }, decimals);
    }

    function geometry(element) {
      const { type } = element;
      const pairs = (GEOMETRY[type] ?? []).map((name) => [name, number(element[name]), 0]);
      if (type === 'rect') {
        const [rx, ry] = [number(element.rx), number(element.ry)];
        if (rx === ry) pairs.push(['rx', rx, 0]);
        else pairs.push(['rx', rx], ['ry', ry]); // One alone would count for both.
      }
      if (type === 'path') pairs.push(['d', pathData(element.d)]);
      if (element.points) pairs.push(['points', element.points.map((point) => point.map(number).join(pretty ? ',' : ' ')).join(' ')]);
      return pairs;
    }

    function look(element) {
      const { type, fill, stroke } = element;
      const pairs = [];
      if (type !== 'line') {
        pairs.push(['fill', paint(fill), '#000']);
        if (fill !== 'none') {
          pairs.push(['fill-opacity', round(element.fillOpacity, SHARE_DECIMALS), 1]);
          if (!FILLS_ONLY.has(type)) pairs.push(['fill-rule', element.fillRule, 'nonzero']);
        }
      }
      if (stroke !== 'none') {
        const dashes = element.dasharray.map(number);
        pairs.push(
          ['stroke', paint(stroke)],
          ['stroke-width', number(element.strokeWidth), 1],
          ['stroke-opacity', round(element.strokeOpacity, SHARE_DECIMALS), 1],
          ['stroke-dasharray', dashes.some(Boolean) ? dashes.join(' ') : '', ''],
          ['stroke-linecap', element.linecap, 'butt'],
          ['stroke-linejoin', element.linejoin, 'miter'],
          ['stroke-miterlimit', Math.max(1, number(element.miterlimit)), 4],
        );
      }
      return pairs;
    }

    const isLeftOut = (element) => (!element.visible && !hidden) || isEmpty(element);
    const common = (element) => [
      ['display', element.visible ? '' : 'none', ''],
      ['opacity', round(element.opacity, SHARE_DECIMALS), 1],
      ['transform', transformOf(element), ''],
    ];

    function remember(source, make) {
      if (!cache.tags.has(source)) cache.tags.set(source, make(source));
      return cache.tags.get(source);
    }

    const writeElement = (element) => remember(element, makeElement);

    function makeElement(element) {
      if (isLeftOut(element)) return [];
      if (element.type === 'group') {
        const inner = element.children.flatMap(writeElement);
        return inner.length ? [tag('g', common(element), inner, element.id)] : [];
      }
      if (element.type !== 'text') return [tag(element.type, [...geometry(element), ...look(element), ...common(element)], [], element.id)];
      return [writeText(element)];
    }

    function writeText(given) {
      const lineHeight = round(given.lineHeight, LINE_DECIMALS);
      const lines = cleanText(given.content).split('\n');
      const first = lines.findIndex((line) => line.trim());
      let element = given;
      if (first > 0) {
        // Empty lines on top only move the text down.
        const y = given.y + first * lineHeight * given.fontSize;
        element = { ...given, y, transform: SvgGeom.fromMatrix(SvgGeom.matrixOf(given), [given.x, y]) };
      }
      const shown = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim());
      let content = shown[0].line;
      if (shown.length > 1) {
        content = shown.map(({ line, index }, i) => {
          // Each says how far it is below the last one with letters.
          const by = i && round((index - shown[i - 1].index) * lineHeight, LINE_DECIMALS);
          return tag('tspan', i ? [['x', number(element.x)], ['dy', `${by}em`]] : [], line);
        });
      }
      return tag(
        'text',
        [
          ...geometry(element),
          ['font-family', element.fontFamily],
          ['font-size', number(element.fontSize)],
          ['font-weight', Math.round(element.fontWeight), 400],
          ['font-style', element.fontStyle, 'normal'],
          ['text-anchor', element.anchor, 'start'],
          ['letter-spacing', number(element.letterSpacing), 0],
          ['xml:space', shown.some(({ line }) => /^ | $| {2}/.test(line)) ? 'preserve' : '', ''],
          ...look(element),
          ...common(element),
        ],
        content,
        element.id,
      );
    }

    function writeGradient(gradient) {
      const { type, stops } = gradient;
      const inBox = gradient.units === 'objectBoundingBox';
      const place = (value) => round(value, inBox ? fine : decimals);
      const coordinates = (usual) => Object.entries(usual).map(([name, value]) => [name, place(gradient[name]), inBox ? value : undefined]);
      const pairs = type === 'linear' ? coordinates({ x1: 0, y1: 0, x2: 1, y2: 0 }) : coordinates({ cx: 0.5, cy: 0.5, r: 0.5 });
      if (type === 'radial') pairs.push(['fx', place(gradient.fx), place(gradient.cx)], ['fy', place(gradient.fy), place(gradient.cy)]);
      const matrix = gradient.transform.map((value) => round(value, fine)).join(' ');
      return tag(
        `${type}Gradient`,
        [
          ['id', gradientIds.get(gradient.id)],
          ...pairs,
          ['gradientUnits', gradient.units, 'objectBoundingBox'],
          ['spreadMethod', gradient.spread, 'pad'],
          ['gradientTransform', `matrix(${matrix})`, 'matrix(1 0 0 1 0 0)'],
        ],
        stops.map((stop) =>
          tag('stop', [
            ['offset', round(stop.offset, SHARE_DECIMALS)],
            ['stop-color', shortColor(stop.color), '#000'],
            ['stop-opacity', round(stop.opacity, SHARE_DECIMALS), 1],
          ]),
        ),
      );
    }

    // Finds the gradients that are needed.
    const used = new Set();
    const collect = (element) => {
      if (isLeftOut(element)) return;
      if (element.type === 'group') element.children.forEach(collect);
      else {
        if (element.type !== 'line') used.add(element.fill.gradient);
        used.add(element.stroke.gradient);
      }
    };
    doc.children.forEach(collect);
    const gradients = doc.gradients.filter(({ id }) => used.has(id));
    gradients.forEach(({ id }, index) => gradientIds.set(id, `g${index + 1}`));
    const key = JSON.stringify([decimals, pretty, hidden, [...gradientIds]]);
    if (cache.key !== key) cache = { key, tags: new WeakMap() };

    const { x, y } = doc.viewBox;
    const [width, height] = [roundSize(doc.viewBox.width, decimals), roundSize(doc.viewBox.height, decimals)];
    const inner = [];
    if (gradients.length) inner.push(tag('defs', [], gradients.map((gradient) => remember(gradient, writeGradient))));
    if (doc.background !== 'none') {
      inner.push(tag('rect', [['x', number(x), 0], ['y', number(y), 0], ['width', number(width), 0], ['height', number(height), 0], ['fill', shortColor(doc.background), '#000']]));
    }
    inner.push(...doc.children.flatMap(writeElement));
    return tag(
      'svg',
      [
        ['xmlns', 'http://www.w3.org/2000/svg'],
        ['width', roundSize(doc.width, decimals)],
        ['height', roundSize(doc.height, decimals)],
        ['viewBox', [number(x), number(y), width, height].join(' ')],
      ],
      inner,
    );
  }

  // The file in parts: { text, ids }, a line each when pretty. The ids are those
  // of the elements the part belongs to, the outermost first.
  function toParts(doc, { decimals = 2, pretty = true, hidden = false } = {}) {
    const parts = [];
    const startOf = ({ name, pairs }) => `<${name}${pairs.map(([key, value]) => ` ${key}="${escape(value)}"`).join('')}`;
    // On one line, as space between the lines of a text would be shown.
    const inline = (one) => `${startOf(one)}>${typeof one.inner === 'string' ? escape(one.inner) : one.inner.map(inline).join('')}</${one.name}>`;
    const print = (one, indent, owners) => {
      const { id, name, inner } = one;
      const own = id ? [...owners, id] : owners;
      const add = (text) => parts.push({ text: indent + text, ids: own });
      const start = startOf(one);
      if (typeof inner === 'string' || name === 'text') add(inline(one));
      else if (!inner.length) add(`${start}/>`);
      else {
        add(`${start}>`);
        for (const child of inner) print(child, pretty ? `${indent}  ` : '', own);
        add(`</${name}>`);
      }
    };
    print(toTree(doc, { decimals, pretty, hidden }), '', []);
    return parts;
  }

  const joinParts = (parts, { pretty = true } = {}) => parts.map(({ text }) => (pretty ? `${text}\n` : text)).join('');

  const toSvg = (doc, options) => joinParts(toParts(doc, options), options);

  // ===== Project files =====

  const projectOf = (doc) => ({ app: 'SVGStudio', version: PROJECT_VERSION, document: doc });
  // The file has the extension .svgstudio, as a file with saved drawings does. Its
  // type tells them apart.
  const toProject = (doc) => `${JSON.stringify({ type: 'project', ...projectOf(doc) })}\n`;

  const fail = (message) => {
    throw new SvgDoc.DocError(message);
  };

  // Both return the document, or throw a DocError that says what is wrong.
  function fromProject(text) {
    if (typeof text !== 'string' || text.length > MAX_PROJECT_LENGTH) fail('The project file is too large');
    let project;
    try {
      project = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch {
      fail('This is not a project file');
    }
    // Files had no type at first.
    if (project !== null && typeof project === 'object' && Object.hasOwn(project, 'type')) {
      const { type, ...rest } = project;
      if (type !== 'project') fail('This is not a project file');
      return readProject(rest);
    }
    return readProject(project);
  }

  // Texts had one line and no spacing of their own in version 1.
  function upgradeTexts(elements) {
    if (!Array.isArray(elements)) return elements;
    return elements.map((element) => {
      if (element?.type === 'group') return { ...element, children: upgradeTexts(element.children) };
      if (element?.type !== 'text' || typeof element.content !== 'string') return element;
      return { letterSpacing: 0, lineHeight: 1.2, ...element, content: element.content.replace(/[\n\r]/g, ' ') };
    });
  }

  function readProject(project) {
    if (project?.app !== 'SVGStudio' || !Number.isInteger(project.version)) fail('This is not a project file');
    if (project.version > PROJECT_VERSION) fail('This project was made with a newer version of SVGStudio');
    if (project.version < 1 || Object.keys(project).length !== 3) fail('The project file is damaged');
    const { document } = project;
    if (project.version > 1) return SvgDoc.validate(document);
    let deepest = 0; // Damaged files can be deep enough to run out of memory.
    for (let list = [document?.children]; list.length && deepest <= SvgDoc.LIMITS.depth; deepest++) {
      list = list.flatMap((children) => (Array.isArray(children) ? children.filter((one) => one?.type === 'group').map((one) => one.children) : []));
    }
    if (deepest > SvgDoc.LIMITS.depth) fail('The project file is damaged');
    return SvgDoc.validate({ ...document, children: upgradeTexts(document?.children) });
  }

  return { PROJECT_VERSION, toTree, toParts, joinParts, toSvg, projectOf, toProject, readProject, fromProject };
})();
