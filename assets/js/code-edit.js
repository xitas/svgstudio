'use strict';

// The code of a drawing for editing, and back. Code can't say everything that a
// drawing has: shapes have names and locks, and numbers with more decimals. So
// what is read is compared with the drawing before, and shapes whose code is the
// same stay as they were. No DOM.
const CodeEdit = (() => {
  const optionsFor = ({ decimals }) => ({ decimals, pretty: true, hidden: true });

  // Unlike the code for a file, it has the hidden shapes too.
  const write = (doc, options) => SvgWrite.toSvg(doc, optionsFor(options));

  // The tags of elements by their ids.
  function tagsOf(tree) {
    const tags = new Map();
    const visit = (tag) => {
      if (tag.id) tags.set(tag.id, tag);
      if (typeof tag.inner !== 'string') tag.inner.forEach(visit);
    };
    visit(tree);
    return tags;
  }

  const own = ({ name, pairs }) => JSON.stringify([name, pairs]);
  const whole = (tag) => JSON.stringify(tag, (key, value) => (key === 'id' ? undefined : value));

  // Puts what only the drawing knows into the elements that were read. Those with
  // the same code belong together, and the rest by their type and order.
  function align(read, before, tags) {
    const left = new Map(before.filter(({ id }) => tags.before.has(id)).map((element) => [element.id, element]));
    const byCode = new Map();
    for (const { id } of left.values()) {
      const code = whole(tags.before.get(id));
      byCode.set(code, [...(byCode.get(code) ?? []), id]);
    }
    const pairs = read.map((element) => {
      const tag = tags.read.get(element.id);
      const id = tag && byCode.get(whole(tag))?.shift();
      const old = id && left.get(id);
      left.delete(id);
      return old ?? null;
    });
    return read.map((element, i) => {
      const isSame = pairs[i] !== null;
      const old = pairs[i] ?? [...left.values()].find(({ type }) => type === element.type);
      if (!old) return element;
      left.delete(old.id);
      const kept = { name: element.name || old.name, locked: old.locked };
      if (element.type === 'group') {
        const children = align(element.children, old.children, tags);
        const tag = tags.read.get(element.id);
        const isOwnSame = tag && own(tag) === own(tags.before.get(old.id));
        return { ...(isOwnSame ? old : element), ...kept, id: element.id, children };
      }
      if (!isSame) return { ...element, ...kept };
      // Gradients have new ids. One that the code doesn't show, as the fill of a line
      // draws nothing, is gone.
      const paint = (key) => (element[key].gradient || old[key].gradient ? element[key] : old[key]);
      return { ...old, ...kept, id: element.id, fill: paint('fill'), stroke: paint('stroke') };
    });
  }

  // The color of the page is written as a rectangle under everything.
  function takeBackground(doc, before, decimals) {
    const [first] = doc.children;
    if (before.background === 'none' || first?.type !== 'rect' || first.name || typeof first.fill !== 'string') return doc;
    const near = (a, b) => Math.abs(a - b) <= 10 ** -decimals;
    const isPage =
      ['x', 'y', 'width', 'height'].every((key) => near(first[key], doc.viewBox[key])) &&
      first.fill !== 'none' && first.stroke === 'none' && first.opacity === 1 && first.fillOpacity === 1 && first.visible && !first.rx && !first.ry &&
      SvgGeom.matrixOf(first).every((value, i) => value === SvgGeom.IDENTITY[i]);
    return isPage ? { ...doc, background: first.fill, children: doc.children.slice(1) } : doc;
  }

  const outline = (children) => children.map(({ name, locked, children: inner = [] }) => [name, locked, outline(inner)]);

  // Reads code that was changed, for the drawing `before`. Returns { doc, summary,
  // error, line } like SvgRead. The drawing is the same object when the code
  // says nothing new.
  function read(text, before, options) {
    const { doc: found, summary, error, line = null } = SvgRead.read(text);
    if (error) return { doc: null, summary: '', error, line };
    const settings = optionsFor(options);
    let doc = takeBackground(found, before, settings.decimals);
    const trees = { before: SvgWrite.toTree(before, settings), read: SvgWrite.toTree(doc, settings) };
    if (own(trees.before) === own(trees.read)) {
      const { width, height, viewBox } = before;
      doc = { ...doc, width, height, viewBox };
    }
    doc = { ...doc, children: align(doc.children, before.children, { before: tagsOf(trees.before), read: tagsOf(trees.read) }) };
    const isSame = SvgWrite.toSvg(doc, settings) === SvgWrite.toSvg(before, settings) && JSON.stringify(outline(doc.children)) === JSON.stringify(outline(before.children));
    return { doc: isSame ? before : doc, summary, error: null, line: null };
  }

  return { write, read };
})();
