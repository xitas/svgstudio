'use strict';

// The drawing behind "Try an example": a badge with a star and a ribbon.
const Example = (() => {
  function create() {
    const page = Editor.newPage();
    const shape = (type, name, values) => ({ ...ShapeForm.create(type, { ...ShapeForm.defaults(type, page), ...values }, page), name });
    const at = (element, dx, dy) => Moves.moved(element, dx, dy);
    return SvgDoc.add(page, [
      shape('circle', 'Badge', { r: 150, fill: '#24476b' }),
      shape('circle', 'Ring', { r: 134, fill: 'none', stroke: '#f2c14e', strokeWidth: 4, dasharray: [0, 12], linecap: 'round' }),
      at(shape('star', 'Star', { r: 62, inner: 45, fill: '#f2c14e' }), 0, -40),
      at(shape('rect', 'Ribbon', { width: 340, height: 56, radius: 8, fill: '#c8443c' }), 0, 58),
      at(shape('text', 'Title', { content: 'SVG STUDIO', fontSize: 32, fontWeight: 700, fill: '#ffffff' }), 0, 58),
    ]).doc;
  }

  return { NAME: 'Badge', create };
})();
