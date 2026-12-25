'use strict';

// Writes a document as a clean SVG file, or as a project file that keeps
// everything. Pure: the same document always gives the same text.
const SvgWrite = (() => {
  const PROJECT_VERSION = 1;
  const MAX_PROJECT_LENGTH = 20 * 1024 * 1024;
  const SHARE_DECIMALS = 3; // Of opacities and gradient offsets, from 0 to 1.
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

  // One line, as SVG shows it.
  const cleanText = (text) => text.replace(FORBIDDEN, '').replace(/[\t\n\r]/g, ' ');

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

  // Options: `decimals` from 0 to 3, `pretty` for indented lines. Hidden
  // elements, and groups with nothing to see, are left out.
  function toSvg(doc, { decimals = 2, pretty = true } = {}) {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 3) throw new RangeError('decimals must be 0, 1, 2 or 3');
    const fine = decimals + EXTRA_DECIMALS;
    const number = (value) => round(value, decimals);
    const gradientIds = new Map(); // From the document's to those in the file.

    // Attributes that have the value SVG assumes anyway are left out.
    const attributes = (pairs) => pairs.filter(([, value, usual]) => value !== usual).map(([name, value]) => ` ${name}="${escape(String(value))}"`).join('');
    const tag = (name, pairs, inner = []) => ({ name, attributes: attributes(pairs), inner });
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

    const common = (element) => [
      ['opacity', round(element.opacity, SHARE_DECIMALS), 1],
      ['transform', transformOf(element), ''],
    ];

    function writeElement(element) {
      if (!element.visible || isEmpty(element)) return [];
      if (element.type === 'group') {
        const inner = element.children.flatMap(writeElement);
        return inner.length ? [tag('g', common(element), inner)] : [];
      }
      if (element.type !== 'text') return [tag(element.type, [...geometry(element), ...look(element), ...common(element)])];
      const content = cleanText(element.content);
      return [
        tag(
          'text',
          [
            ...geometry(element),
            ['font-family', element.fontFamily],
            ['font-size', number(element.fontSize)],
            ['font-weight', Math.round(element.fontWeight), 400],
            ['font-style', element.fontStyle, 'normal'],
            ['text-anchor', element.anchor, 'start'],
            ['xml:space', /^ | $| {2}/.test(content) ? 'preserve' : '', ''],
            ...look(element),
            ...common(element),
          ],
          escape(content),
        ),
      ];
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

    // Finds the gradients that can be seen.
    const used = new Set();
    const collect = (element) => {
      if (!element.visible || isEmpty(element)) return;
      if (element.type === 'group') element.children.forEach(collect);
      else {
        if (element.type !== 'line') used.add(element.fill.gradient);
        used.add(element.stroke.gradient);
      }
    };
    doc.children.forEach(collect);
    const gradients = doc.gradients.filter(({ id }) => used.has(id));
    gradients.forEach(({ id }, index) => gradientIds.set(id, `g${index + 1}`));

    const { x, y } = doc.viewBox;
    const [width, height] = [roundSize(doc.viewBox.width, decimals), roundSize(doc.viewBox.height, decimals)];
    const inner = [];
    if (gradients.length) inner.push(tag('defs', [], gradients.map(writeGradient)));
    if (doc.background !== 'none') {
      inner.push(tag('rect', [['x', number(x), 0], ['y', number(y), 0], ['width', number(width), 0], ['height', number(height), 0], ['fill', shortColor(doc.background), '#000']]));
    }
    inner.push(...doc.children.flatMap(writeElement));
    const root = tag(
      'svg',
      [
        ['xmlns', 'http://www.w3.org/2000/svg'],
        ['width', roundSize(doc.width, decimals)],
        ['height', roundSize(doc.height, decimals)],
        ['viewBox', [number(x), number(y), width, height].join(' ')],
      ],
      inner,
    );

    const lines = [];
    const print = ({ name, attributes: text, inner: content }, indent) => {
      if (typeof content === 'string') lines.push(`${indent}<${name}${text}>${content}</${name}>`);
      else if (!content.length) lines.push(`${indent}<${name}${text}/>`);
      else {
        lines.push(`${indent}<${name}${text}>`);
        for (const child of content) print(child, pretty ? `${indent}  ` : '');
        lines.push(`${indent}</${name}>`);
      }
    };
    print(root, '');
    return pretty ? `${lines.join('\n')}\n` : lines.join('');
  }

  // ===== Project files =====

  const toProject = (doc) => `${JSON.stringify({ app: 'SVGStudio', version: PROJECT_VERSION, document: doc })}\n`;

  // Returns the document, or throws a DocError that says what is wrong.
  function fromProject(text) {
    const fail = (message) => {
      throw new SvgDoc.DocError(message);
    };
    if (typeof text !== 'string' || text.length > MAX_PROJECT_LENGTH) fail('The project file is too large');
    let project;
    try {
      project = JSON.parse(text);
    } catch {
      fail('This is not a project file');
    }
    if (project?.app !== 'SVGStudio' || !Number.isInteger(project.version)) fail('This is not a project file');
    if (project.version > PROJECT_VERSION) fail('This project was made with a newer version of SVGStudio');
    if (project.version < 1 || Object.keys(project).length !== 3) fail('The project file is damaged');
    return SvgDoc.validate(project.document);
  }

  return { toSvg, toProject, fromProject };
})();
