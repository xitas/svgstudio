'use strict';

// Moves the ends of a linear gradient, or the center and the edge of a radial
// one, on the shape. Everything else is like selecting. See Preview for what a
// tool is.
const GradientTool = (() => {
  const { multiply, invert, apply, matrixOf } = SvgGeom;

  // paint() is 'fill' or 'stroke'.
  function create(view, editor, select, { paint, onLeave }) {
    // The gradient with the box of the shape and the matrix to the drawing.
    function now() {
      const { element } = editor;
      const gradient = Gradients.lookUp(element[paint()], editor.doc.gradients);
      const box = SvgGeom.localBounds(element, { hidden: true, ...view.measured });
      return gradient?.stops && box ? { gradient, box, matrix: multiply(editor.parentMatrix(), matrixOf(element)) } : null;
    }

    function placesOf({ gradient, box, matrix }) {
      const m = multiply(view.matrix(), matrix);
      return Object.entries(Gradients.handles(gradient, box)).map(([name, at]) => ({ name, at: apply(m, ...at) }));
    }

    function handleAt(point) {
      const found = now();
      if (!found) return null;
      const [x, y] = view.toOverlay(point);
      const distance = ({ at }) => Math.hypot(at[0] - x, at[1] - y);
      const [best] = placesOf(found).sort((a, b) => distance(a) - distance(b));
      return distance(best) <= view.reach(point) + 2 ? { ...found, ...best } : null;
    }

    function dragging(point, { gradient, box, matrix, name, at }) {
      const drag = editor.dragPaint(paint());
      const inverse = invert(multiply(view.matrix(), matrix));
      if (!drag || !inverse) return null;
      const [x, y] = view.toOverlay(point);
      return {
        move(moved) {
          const [toX, toY] = view.toOverlay(moved);
          drag.to(Gradients.moveHandle(gradient, box, name, ...apply(inverse, at[0] + toX - x, at[1] + toY - y)));
        },
        end: drag.end,
        cancel: drag.cancel,
      };
    }

    return {
      nodes() {
        const shown = select.nodes(false);
        const found = now();
        if (!found) return shown;
        const [first, second] = placesOf(found);
        const [[x1, y1], [x2, y2]] = [first.at, second.at];
        shown.push(...SelectTool.lineNodes('line', { x1, y1, x2, y2 }));
        for (const { name, at } of [second, first]) shown.push(SelectTool.handleNode(name, at, { isRound: true }));
        return shown;
      },
      press(point) {
        const handle = handleAt(point);
        if (handle) return { begin: () => dragging(point, handle) };
        const gesture = select.press(point, false);
        return {
          ...gesture,
          // A click on the shape brings back the handles that resize it.
          tap() {
            gesture.tap();
            onLeave();
          },
        };
      },
      cursor: (point) => (handleAt(point) ? 'move' : ''),
      key(event, isOnStage) {
        if (event.key !== 'Escape' || !isOnStage) return select.key(event, isOnStage);
        onLeave();
        return true;
      },
      leave: select.leave,
    };
  }

  return { create };
})();
