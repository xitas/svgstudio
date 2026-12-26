'use strict';

// Selecting shapes in the preview, and moving, resizing and turning them. See
// Preview for what a tool is.
const SelectTool = (() => {
  const { multiply, invert, apply, matrixOf } = SvgGeom;
  const SIDE_ROOM = 32; // A side needs this many pixels for a handle in its middle.
  const STEM = 22; // From a side to the handle that turns.
  const MOST_OUTLINES = 200;
  const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

  const isCoarse = window.matchMedia('(pointer: coarse)');
  const isLevel = ([a, b, c, d]) => Math.abs(b) + Math.abs(c) < 1e-9 * (Math.abs(a) + Math.abs(d));
  const lengthOf = (x, y) => Math.hypot(x, y);
  const short = (value) => String(Math.round(value * 100) / 100);

  // A square or round handle on the overlay.
  function handleNode(name, [x, y], { isRound = false, className = 'handle' } = {}) {
    const size = isCoarse.matches ? 13 : 9;
    const attributes = { class: className, 'data-handle': name };
    if (isRound) return Dom.svg('circle', { ...attributes, cx: x, cy: y, r: size / 2 + 0.5 });
    return Dom.svg('rect', { ...attributes, x: x - size / 2, y: y - size / 2, width: size, height: size });
  }

  // A line that can be seen on any color.
  const lineNodes = (name, attributes, className = 'outline') => ['outline-edge', className].map((one) => Dom.svg(name, { ...attributes, class: one }));

  function create(view, editor, { onProblem, onPoints }) {
    let marquee = null; // { x, y, width, height } in the overlay.
    let isLeaving = false; // Escape was pressed, so Tab leaves the preview.

    // ===== The box with the handles =====

    // The box of the selection, with the matrix from its coordinates to those of
    // the drawing: a turned shape has a turned box. Null for nothing.
    function frame() {
      const { element, elements } = editor;
      if (element) {
        const box = SvgGeom.localBounds(element, { hidden: true, ...view.measured });
        return box && { box, matrix: multiply(editor.parentMatrix(), matrixOf(element)), element, isOpen: !element.locked };
      }
      const free = elements.filter(({ locked }) => !locked);
      const box = editor.boxOf(free.length ? free : elements);
      return box && { box, matrix: SvgGeom.IDENTITY, element: null, isOpen: free.length > 0 };
    }

    const cornersOf = (box, matrix) => [[0, 0], [1, 0], [1, 1], [0, 1]].map((place) => apply(matrix, ...Resize.placeOn(box, place)));

    // The handles as { name, x, y }. Those that would do nothing, or stand too
    // close, are left out.
    function handlesOf({ box, matrix }) {
      const m = multiply(view.matrix(), matrix);
      const on = (place) => apply(m, ...Resize.placeOn(box, place));
      const [nw, ne, , sw] = cornersOf(box, m);
      const [width, height] = [lengthOf(ne[0] - nw[0], ne[1] - nw[1]), lengthOf(sw[0] - nw[0], sw[1] - nw[1])];
      const isFlat = [width < 1e-6, height < 1e-6];
      const list = Object.entries(Resize.HANDLES)
        .filter(([, [hx, hy]]) => {
          if (isFlat[0]) return !isFlat[1] && hx === 0.5;
          if (isFlat[1]) return hy === 0.5;
          return (hx !== 0.5 || width >= SIDE_ROOM) && (hy !== 0.5 || height >= SIDE_ROOM);
        })
        .map(([name, place]) => ({ name, x: on(place)[0], y: on(place)[1] }));
      const turning = turnHandle(on, isFlat);
      return { list: [...list, { name: 'rotate', ...turning }], turning, width, height };
    }

    // Outside of the first side where the stage has room for it, or else inside
    // of the top.
    function turnHandle(on, [isNarrow, isLow]) {
      const [cx, cy] = on([0.5, 0.5]);
      const [left, top] = view.toOverlay({ x: 0, y: 0 });
      const bounds = view.stage.getBoundingClientRect();
      let first = null;
      for (const place of [[0.5, 0], [0.5, 1], [1, 0.5], [0, 0.5]]) {
        const [fromX, fromY] = on(place);
        // A flat box has no middle to go away from.
        let [dx, dy] = [fromX - cx, fromY - cy];
        if (lengthOf(dx, dy) < 1e-6) {
          const [ax, ay] = on(isLow ? [0, 0.5] : [0.5, 0]);
          [dx, dy] = isNarrow && isLow ? [0, -1] : [cy - ay, ax - cx];
        }
        const by = STEM / (lengthOf(dx, dy) || 1);
        const found = { fromX, fromY, x: fromX + dx * by, y: fromY + dy * by };
        first ??= { ...found, x: fromX - dx * by, y: fromY - dy * by };
        const [x, y] = [found.x - left, found.y - top];
        if (x > bounds.left + 5 && x < bounds.left + view.stage.clientWidth - 5 && y > bounds.top + 5 && y < bounds.top + view.stage.clientHeight - 5) return found;
      }
      return first;
    }

    // The handle at a point. On a small shape they leave room to grab the shape.
    function handleAt(point, now = frame()) {
      if (!now?.isOpen) return null;
      const [x, y] = view.toOverlay(point);
      const { list, width, height } = handlesOf(now);
      const inverse = invert(multiply(view.matrix(), now.matrix));
      const [px, py] = inverse ? apply(inverse, x, y) : [NaN, NaN];
      const { box } = now;
      const isInside = px > box.x && px < box.x + box.width && py > box.y && py < box.y + box.height;
      const reach = isInside ? Math.min(view.reach(point), Math.max(6, Math.min(width, height) / 3)) : view.reach(point);
      let best = null;
      for (const handle of list) {
        const distance = lengthOf(handle.x - x, handle.y - y);
        if (distance <= reach && (!best || distance < best.distance)) best = { ...handle, distance };
      }
      return best;
    }

    function outlineNodes(box, matrix, className) {
      const points = cornersOf(box, multiply(view.matrix(), matrix)).map((point) => point.join(',')).join(' ');
      return lineNodes('polygon', { points }, className);
    }

    // `hasHandles` is false when another tool shows its own.
    function nodes(hasHandles = true) {
      const now = frame();
      const parts = [];
      if (now) {
        const { box, matrix, element, isOpen } = now;
        if (!element) {
          for (const one of editor.elements.slice(0, MOST_OUTLINES)) {
            const own = SvgGeom.localBounds(one, { hidden: true, ...view.measured });
            if (own) parts.push(...outlineNodes(own, multiply(editor.parentMatrix(), matrixOf(one)), 'outline outline-part'));
          }
        }
        parts.push(...outlineNodes(box, matrix, isOpen && element?.visible !== false ? 'outline' : 'outline outline-dashed'));
        if (isOpen && hasHandles) {
          const { list, turning } = handlesOf(now);
          const { fromX: x1, fromY: y1, x: x2, y: y2 } = turning;
          parts.push(...lineNodes('line', { x1, y1, x2, y2 }), ...list.map(({ name, x, y }) => handleNode(name, [x, y], { isRound: name === 'rotate' })));
        }
      }
      if (marquee) parts.push(...lineNodes('rect', marquee, 'outline outline-dashed'));
      return parts;
    }

    // ===== Dragging =====

    const isFree = ({ altKey, ctrlKey }) => altKey || ctrlKey;
    const announceSize = () => {
      const box = editor.boxOf();
      if (box) view.announce(`${short(box.width)} by ${short(box.height)}`);
    };

    function moving(start) {
      const box = editor.boxOf(editor.elements.filter(({ locked }) => !locked));
      const drag = editor.drag();
      if (!drag) return null;
      const snap = view.snapper();
      view.stage.classList.add('is-dragging');
      return {
        move(point) {
          let [dx, dy] = Moves.dragDistance(point.x - start.x, point.y - start.y, view.matrix()[0], point.shiftKey);
          if (box && !isFree(point)) {
            const isAcross = Math.abs(point.x - start.x) >= Math.abs(point.y - start.y);
            const axes = point.shiftKey ? [isAcross ? 'x' : 'y'] : ['x', 'y'];
            const [byX, byY] = snap({ ...box, x: box.x + dx, y: box.y + dy }, { axes });
            [dx, dy] = [Moves.tidy(dx + byX), Moves.tidy(dy + byY)];
          }
          drag.to(Resize.translation(dx, dy));
        },
        end: drag.end,
        cancel: drag.cancel,
      };
    }

    function resizing(start, name) {
      const { box, matrix } = frame();
      const drag = editor.drag();
      const inverse = invert(matrix);
      if (!drag || !inverse) return null;
      const snap = view.snapper();
      const [hx, hy] = Resize.HANDLES[name];
      const handle = apply(matrix, ...Resize.placeOn(box, [hx, hy]));
      const grabbed = view.toDrawing(start);
      const [unitX, unitY] = [lengthOf(matrix[0], matrix[1]), lengthOf(matrix[2], matrix[3])];
      const isStraight = isLevel(matrix);
      const moves = [hx !== 0.5 && box.width > 0, hy !== 0.5 && box.height > 0];

      // Where the handle goes, in the coordinates of the box.
      function goal(point, settings) {
        const at = view.toDrawing(point);
        let [x, y] = [handle[0] + at[0] - grabbed[0], handle[1] + at[1] - grabbed[1]];
        const inBox = () => apply(inverse, x, y);
        if (point.ctrlKey) return inBox();
        const step = Moves.stepFor(view.matrix()[0]);
        const [ax, ay] = Resize.placeOn(box, settings.isCentered ? [0.5, 0.5] : [1 - hx, 1 - hy]);
        if (!isStraight) {
          // Without sides to line up, its size goes to whole steps.
          const [px, py] = inBox();
          const whole = (value, from, unit) => from + (Math.round(((value - from) * unit) / step) * step) / unit;
          return [whole(px, ax, unitX), whole(py, ay, unitY)];
        }
        if (settings.isProportional && moves[0] && moves[1]) {
          // The corner stays on its diagonal, so only one side can snap.
          const corner = Resize.placeOn(box, [hx, hy]);
          const now = apply(Resize.resizeMatrix(box, name, inBox(), settings), ...corner);
          const [cx, cy] = apply(matrix, ...now);
          const [byX] = snap({ x: cx, y: cy, width: 0, height: 0 }, { axes: ['x'], step });
          const by = (now[0] + byX / matrix[0] - ax) / (corner[0] - ax);
          const sign = Math.sign((now[1] - ay) / (corner[1] - ay)) * Math.sign(by) || 1;
          return [ax + (corner[0] - ax) * by, ay + (corner[1] - ay) * by * sign];
        }
        const axes = ['x', 'y'].filter((_, i) => moves[i]);
        const [byX, byY] = snap({ x, y, width: 0, height: 0 }, { axes, step });
        [x, y] = [x + byX, y + byY];
        return inBox();
      }

      return {
        move(point) {
          const settings = { isProportional: point.shiftKey, isCentered: point.altKey, smallest: 1 / Math.max(unitX, unitY, view.matrix()[0]) };
          const change = Resize.resizeMatrix(box, name, goal(point, settings), settings);
          drag.to(multiply(matrix, multiply(change, inverse)));
          const [width, height] = [box.width * Math.abs(change[0]) * unitX, box.height * Math.abs(change[3]) * unitY];
          view.showLabel(`${short(width)} × ${short(height)}`, point);
        },
        end() {
          drag.end();
          announceSize();
        },
        cancel: drag.cancel,
      };
    }

    function turning(start) {
      const { box, matrix, element } = frame();
      const drag = editor.drag();
      if (!drag) return null;
      const center = apply(matrix, ...Resize.placeOn(box, [0.5, 0.5]));
      const from = view.toDrawing(start);
      const own = element && !element.transform.matrix ? element.transform.rotate : 0;
      const outer = SvgGeom.decompose(editor.parentMatrix());
      const first = own + (outer?.rotate ?? 0);
      let angle = first;
      return {
        move(point) {
          const by = Resize.turnBy(center, from, view.toDrawing(point), first, point.shiftKey);
          angle = Moves.tidy(((((first + by + 180) % 360) + 360) % 360) - 180);
          drag.to(Resize.turnMatrix(center, by));
          view.showLabel(`${short(angle)}°`, point);
        },
        end() {
          drag.end();
          view.announce(`Turned to ${short(angle)} degrees`);
        },
        cancel: drag.cancel,
      };
    }

    // Selects the shapes that are inside a box completely.
    function selecting(start) {
      const [x0, y0] = view.toOverlay(start);
      const before = start.shiftKey ? editor.ids : [];
      return {
        move(point) {
          const [x, y] = view.toOverlay(point);
          marquee = { x: Math.min(x, x0), y: Math.min(y, y0), width: Math.abs(x - x0), height: Math.abs(y - y0) };
        },
        end() {
          const inverse = invert(view.matrix());
          const [x, y] = apply(inverse, marquee.x, marquee.y);
          const box = { x, y, width: marquee.width * inverse[0], height: marquee.height * inverse[3] };
          marquee = null;
          const found = SvgGeom.inside(editor.siblings, box, { parentMatrix: editor.parentMatrix(), ...view.measured });
          editor.select([...new Set([...before, ...found])]);
        },
        cancel: () => (marquee = null),
      };
    }

    // ===== Presses =====

    function isOnSelection(point) {
      const outer = editor.parentMatrix();
      const inverse = invert(outer);
      if (!inverse) return false;
      const [x, y] = apply(inverse, ...view.toDrawing(point));
      const tolerance = view.tolerance(point) * Math.sqrt(Math.abs(inverse[0] * inverse[3] - inverse[1] * inverse[2]));
      return editor.elements.some((one) => one.visible && !one.locked && SvgGeom.hit(one, x, y, { tolerance, ...view.measured }));
    }

    // Goes into a group, to the shape at the point, or to the points of a path.
    function open(point) {
      const { element } = editor;
      const path = view.pathAt(point);
      if (!path) {
        editor.leave();
        return;
      }
      if (!element || !path.includes(element.id)) return;
      if (element.type === 'group') editor.select(path[path.indexOf(element.id) + 1]);
      else if (element.type === 'path') onPoints();
    }

    function press(point, hasHandles = true) {
      isLeaving = false;
      const isMouse = point.type === 'mouse';
      const handle = hasHandles ? handleAt(point) : null;
      const path = view.pathAt(point);
      const id = path && editor.reachable(path);
      const isOn = isOnSelection(point);
      const tap = () => {
        if (!point.shiftKey) editor.select(id);
        else if (id) editor.toggle(id);
      };
      if (handle) return { begin: () => (handle.name === 'rotate' ? turning(point) : resizing(point, handle.name)), tap, double: open };

      // A mouse can press and drag at once. A finger scrolls until the shape is
      // selected.
      if (isMouse && !isOn && !point.shiftKey) editor.select(id);
      const begin = () => {
        if (isMouse && point.shiftKey && id && !isOn) editor.toggle(id);
        return id || isOn ? moving(point) : selecting(point);
      };
      return { begin: isMouse || isOn || (!id && !view.canScroll()) ? begin : undefined, tap, double: open };
    }

    function cursor(point) {
      const now = frame();
      const handle = handleAt(point, now);
      if (!handle) return '';
      if (handle.name === 'rotate') return 'grab';
      const [cx, cy] = apply(multiply(view.matrix(), now.matrix), ...Resize.placeOn(now.box, [0.5, 0.5]));
      const angle = Math.atan2(handle.y - cy, handle.x - cx);
      const [hx, hy] = Resize.HANDLES[handle.name];
      // Corners of a wide box would else look like its sides.
      const turn = hx === 0.5 || hy === 0.5 ? angle : (Math.sign(handle.y - cy) * Math.sign(handle.x - cx) * Math.PI) / 4;
      return CURSORS[(Math.round(turn / (Math.PI / 4)) + 8) % 4];
    }

    // ===== Keyboard =====

    const choices = () => editor.siblings.filter(({ visible, locked }) => visible && !locked).map(({ id }) => id);

    function key(event, isOnStage) {
      const { key: name, shiftKey } = event;
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      const by = Moves.nudge(name, shiftKey);
      if (by) {
        const { elements } = editor;
        if (!elements.length) return false;
        if (elements.every(({ locked }) => locked)) onProblem('Unlock it first');
        else editor.nudge(...by);
        return true;
      }
      if (!isOnStage) return false;
      if (name === 'Escape') {
        if (editor.context !== null) editor.leave();
        else {
          editor.select(null);
          isLeaving = true;
        }
        return true;
      }
      if (name === 'Enter') {
        const { element } = editor;
        if (element?.type === 'group') editor.select(element.children[0].id);
        else if (element?.type === 'path' && !element.locked) onPoints();
        return true;
      }
      if (name !== 'Tab' || isLeaving) return false;
      const ids = choices();
      const now = ids.indexOf(editor.ids.at(shiftKey ? 0 : -1));
      const next = now < 0 ? (shiftKey ? ids.length - 1 : 0) : now + (shiftKey ? -1 : 1);
      if (!ids[next]) return false; // At the end, Tab goes on in the page.
      editor.select(ids[next]);
      return true;
    }

    return {
      nodes,
      press,
      cursor,
      key,
      frame,
      leave: () => (marquee = null),
      stay: () => (isLeaving = false),
    };
  }

  return { create, handleNode, lineNodes };
})();
