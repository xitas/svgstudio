'use strict';

// The drawing on its page. It is built from the tags that SvgWrite makes, one
// node after the other, so it looks like the file. The view and its zoom are
// here; what the pointer and the keyboard do is up to the tool in use:
//
//   select    selecting, moving, resizing and turning shapes
//   pen       drawing a new path
//   points    changing the points of a path
//   gradient  moving the ends of a gradient, and the rest like select
//
// A tool has nodes() for the overlay, press(point) for a pointer that goes down,
// key(event, isOnStage), which returns whether it used the key, and cursor(point).
// A press gives { begin, tap, double, cancel }, all optional. begin() is called
// when the pointer starts to move and returns { move(point), end(), cancel() }.
const Preview = (() => {
  const DRAG_START = 4; // Pixels before a press becomes a drag.
  const DOUBLE_MS = 400;
  const SNAP = 6; // Pixels.
  const LEAST_GRID = 6; // Pixels between the lines that are shown.
  const TOLERANCE = { mouse: 3, pen: 5, touch: 10 };
  const REACH = { mouse: 8, pen: 12, touch: 22 }; // Around a handle.

  // options() returns those for SvgWrite, and grid() { isOn, size }. onZoom(zoom,
  // choice) hears about every change, where the choice is 'fit', '1', '2' or null.
  // onMode() hears when the tool, or what it says about itself, changes.
  function create(stage, editor, { options, grid, onZoom, onMode, onPath, onLeavePen, onProblem }) {
    const drawing = Dom.svg('svg', { class: 'drawing', 'aria-hidden': 'true', focusable: 'false' });
    const overlay = Dom.svg('svg', { class: 'overlay', 'aria-hidden': 'true', focusable: 'false' });
    const gridLines = Dom.make('div', { class: 'grid-lines', hidden: true });
    const sheet = Dom.make('div', { class: 'sheet' }, drawing, gridLines, overlay);
    const label = Dom.make('div', { class: 'drag-label mono', 'aria-hidden': 'true', hidden: true });
    stage.append(sheet);
    stage.after(label);

    const nodes = new WeakMap(); // By tag. The tags of unchanged shapes stay the same.
    const texts = new Map(); // The nodes of texts by id, to measure them.
    let zoom = 1;
    let choice = 'fit';
    let guides = [];

    // ===== Drawing =====

    function nodeOf(tag) {
      const { name, pairs, inner, id } = tag;
      let node = nodes.get(tag);
      if (!node) {
        node = Dom.svg(name, Object.fromEntries(pairs));
        if (typeof inner === 'string') node.append(inner);
        nodes.set(tag, node);
      }
      // Always, as another version of a group may have taken its nodes.
      if (typeof inner !== 'string') Dom.sync(node, inner.map(nodeOf));
      if (name === 'text') texts.set(id, node);
      return node;
    }

    // The box of a text as the browser draws it. Null leaves it to an estimate.
    function measureText({ id }) {
      const node = texts.get(id);
      if (!node?.isConnected) return null;
      const { x, y, width, height } = node.getBBox();
      return { x, y, width, height };
    }

    const matrix = () => Moves.viewMatrix(editor.doc, zoom);

    function render() {
      const { pairs, inner } = SvgWrite.toTree(editor.doc, options());
      drawing.setAttribute('viewBox', Object.fromEntries(pairs).viewBox);
      Dom.sync(drawing, inner.map(nodeOf));
      layOut();
    }

    function layOut() {
      if (choice === 'fit') zoom = fitted();
      const { width, height } = editor.doc;
      for (const node of [drawing, overlay]) {
        node.setAttribute('width', width * zoom);
        node.setAttribute('height', height * zoom);
      }
      sheet.style.width = `${width * zoom}px`;
      sheet.style.height = `${height * zoom}px`;
      renderGrid();
      renderOverlay();
      onZoom(zoom, choice);
    }

    // Shows every fifth line, or fewer, where they would be too close.
    function renderGrid() {
      const { isOn, size } = grid();
      gridLines.hidden = !isOn;
      if (!isOn) return;
      const [scale, , , , x, y] = matrix();
      let spacing = size * scale;
      while (spacing < LEAST_GRID) spacing *= 5;
      gridLines.style.backgroundSize = `${spacing}px ${spacing}px`;
      gridLines.style.backgroundPosition = `${x % spacing}px ${y % spacing}px`;
    }

    // ===== What the tools share =====

    const view = {
      stage,
      matrix,
      measured: { measureText },
      announce: Dom.announce,
      toOverlay({ x, y }) {
        const { left, top } = sheet.getBoundingClientRect();
        return [x - left, y - top];
      },
      toDrawing: (point) => SvgGeom.apply(SvgGeom.invert(matrix()), ...view.toOverlay(point)),
      tolerance: ({ type }) => (TOLERANCE[type] ?? TOLERANCE.mouse) / matrix()[0],
      reach: ({ type }) => REACH[type] ?? REACH.mouse,
      canScroll: () => stage.scrollWidth > stage.clientWidth || stage.scrollHeight > stage.clientHeight,
      // The ids that lead to the shape at a point, or null.
      pathAt: (point) => SvgGeom.pick(editor.doc.children, ...view.toDrawing(point), { tolerance: view.tolerance(point), measureText }),
      update: renderOverlay,
      changed: () => onMode(),

      // Snaps boxes in the drawing to the page and to the other shapes here,
      // which are found once. Returns a function for Arrange.snap() that shows
      // the guides and returns how far to move.
      snapper(except = editor.ids) {
        const left = new Set(except);
        const boxes = editor.siblings.filter(({ id, visible }) => visible && !left.has(id)).map((one) => editor.boxOf([one]));
        const lines = Arrange.linesOf([...boxes.filter(Boolean), editor.doc.viewBox]);
        return (box, more = {}) => {
          const { isOn, size } = grid();
          const found = Arrange.snap(box, { lines, tolerance: SNAP / matrix()[0], grid: isOn ? size : 0, ...more });
          ({ guides } = found);
          return [found.dx, found.dy];
        };
      },
      clearGuides() {
        guides = [];
      },
      // Says something next to the pointer, or above a finger.
      showLabel(text, { x, y, type }) {
        label.textContent = text;
        label.hidden = false;
        const [dx, dy] = type === 'touch' ? [-label.offsetWidth / 2, -72] : [18, 18];
        label.style.left = `${Math.max(4, Math.min(window.innerWidth - label.offsetWidth - 4, x + dx))}px`;
        label.style.top = `${Math.max(4, Math.min(window.innerHeight - label.offsetHeight - 4, y + dy))}px`;
      },
    };

    // ===== The tools =====

    const select = SelectTool.create(view, editor, { onProblem, onPoints: () => setMode('points') });
    const tools = {
      select,
      pen: PathTool.pen(view, editor, { onPath, onLeave: onLeavePen, onProblem }),
      points: PathTool.points(view, editor, { onLeave: () => setMode('select') }),
      gradient: GradientTool.create(view, editor, select, { paint: () => paint, onLeave: () => setMode('select') }),
    };
    let mode = 'select';
    let paint = null; // 'fill' or 'stroke' of the gradient tool.
    let target = null; // The id of the shape for the points or the gradient.

    // Which tool the drawing and the selection allow.
    function checkMode() {
      const { element } = editor;
      const isRight =
        mode === 'points' ? element?.id === target && element.type === 'path' && !element.locked
        : mode === 'gradient' ? element?.id === target && Boolean(element[paint]?.gradient) && !element.locked
        : true;
      if (!isRight) setMode('select');
    }

    function setMode(next, key = null) {
      if (next === mode && key === paint) return;
      cancelPress();
      const before = tools[mode];
      [mode, paint, target] = [next, key, editor.element?.id ?? null];
      before.leave?.();
      tools[mode].enter?.();
      stage.style.cursor = '';
      renderOverlay();
      onMode();
    }

    function renderOverlay() {
      checkMode();
      overlay.replaceChildren(...guides.flatMap(guideNodes), ...tools[mode].nodes());
    }

    function guideNodes({ axis, at, from, to }) {
      const ends = axis === 'x' ? [[at, from], [at, to]] : [[from, at], [to, at]];
      const [[x1, y1], [x2, y2]] = ends.map((end) => SvgGeom.apply(matrix(), ...end));
      return ['outline-edge', 'outline guide'].map((name) => Dom.svg('line', { x1, y1, x2, y2, class: name }));
    }

    // ===== Zoom =====

    function fitted() {
      const { paddingLeft, paddingTop } = getComputedStyle(stage);
      const [width, height] = [stage.clientWidth - 2 * parseFloat(paddingLeft), stage.clientHeight - 2 * parseFloat(paddingTop)];
      return Moves.fitZoom(editor.doc, Math.max(1, width), Math.max(1, height));
    }

    // Zooms and keeps what is at a point of the screen where it is.
    function zoomAt(next, clientX, clientY, chosen = null) {
      const before = sheet.getBoundingClientRect();
      const share = [(clientX - before.left) / before.width, (clientY - before.top) / before.height];
      choice = chosen;
      zoom = next;
      layOut();
      const after = sheet.getBoundingClientRect();
      stage.scrollLeft += after.left + share[0] * after.width - clientX;
      stage.scrollTop += after.top + share[1] * after.height - clientY;
    }

    function choose(chosen) {
      const { left, top, width, height } = stage.getBoundingClientRect();
      zoomAt(chosen === 'fit' ? zoom : Number(chosen), left + width / 2, top + height / 2, chosen);
    }

    stage.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        zoomAt(Moves.wheelZoom(zoom, event.deltaY, event.deltaMode), event.clientX, event.clientY);
      },
      { passive: false },
    );
    new ResizeObserver(() => choice === 'fit' && layOut()).observe(stage);
    document.fonts?.addEventListener?.('loadingdone', renderOverlay);

    // ===== Pointers: one is for the tool, two zoom =====

    const pointers = new Map(); // Where each is now.
    let press = null; // { id, start, last, gesture, drag, isMoving }
    let pinch = null; // { x, y, distance, zoom }
    let lastTap = null; // { x, y, time }

    const pointOf = ({ clientX: x, clientY: y, pointerType, shiftKey, altKey, ctrlKey }) => ({ x, y, type: pointerType || 'mouse', shiftKey, altKey, ctrlKey });

    const middle = () => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };

    function endPress() {
      press = null;
      guides = [];
      label.hidden = true;
      stage.classList.remove('is-dragging');
    }

    // Returns whether there was something to cancel.
    function cancelPress() {
      if (!press) return false;
      const { drag, gesture } = press;
      endPress();
      if (drag) drag.cancel();
      else gesture.cancel?.();
      renderOverlay();
      return true;
    }

    function isOnScrollbar({ clientX, clientY }) {
      const { left, top } = stage.getBoundingClientRect();
      return clientX - left - stage.clientLeft >= stage.clientWidth || clientY - top - stage.clientTop >= stage.clientHeight;
    }

    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || isOnScrollbar(event)) return;
      const start = pointOf(event);
      pointers.set(event.pointerId, start);
      stage.setPointerCapture(event.pointerId);
      if (pointers.size === 2) {
        cancelPress();
        pinch = { ...middle(), zoom };
      } else if (pointers.size === 1) {
        press = { id: event.pointerId, start, last: start, gesture: {}, drag: null, isMoving: false };
        press.gesture = tools[mode].press(start) ?? {};
      }
    });

    stage.addEventListener('pointermove', (event) => {
      const at = pointOf(event);
      if (!pointers.has(event.pointerId)) {
        if (at.type === 'mouse' && !pointers.size) stage.style.cursor = tools[mode].cursor?.(at) ?? '';
        return;
      }
      pointers.set(event.pointerId, at);
      if (pinch && pointers.size === 2) {
        const { x, y, distance } = middle();
        stage.scrollLeft -= x - pinch.x;
        stage.scrollTop -= y - pinch.y;
        [pinch.x, pinch.y] = [x, y];
        zoomAt(Moves.clampZoom((pinch.zoom * distance) / pinch.distance), x, y);
        return;
      }
      if (press?.id !== event.pointerId) return;
      const { start, last } = press;
      if (!press.isMoving) {
        if (Math.hypot(at.x - start.x, at.y - start.y) < DRAG_START) return;
        press.isMoving = true;
        press.drag = press.gesture.begin?.() ?? null;
      }
      press.last = at;
      if (press.drag) follow();
      else if (at.type !== 'mouse') {
        stage.scrollLeft -= at.x - last.x;
        stage.scrollTop -= at.y - last.y;
      }
    });

    function follow() {
      guides = [];
      press.drag.move(press.last);
      renderOverlay();
    }

    function release(event) {
      if (!pointers.delete(event.pointerId)) return;
      if (pinch) {
        // The finger that is left does nothing until it is lifted as well.
        if (!pointers.size) pinch = null;
        return;
      }
      if (press?.id !== event.pointerId) return;
      if (event.type !== 'pointerup') {
        cancelPress();
        return;
      }
      const { drag, isMoving, gesture, start } = press;
      endPress();
      if (drag) drag.end();
      else if (!isMoving) {
        const isDouble = lastTap !== null && event.timeStamp - lastTap.time < DOUBLE_MS && Math.hypot(start.x - lastTap.x, start.y - lastTap.y) < REACH.touch;
        lastTap = isDouble ? null : { x: start.x, y: start.y, time: event.timeStamp };
        if (isDouble && gesture.double) gesture.double(start);
        else gesture.tap?.(start);
      }
      renderOverlay();
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, release);

    // The keys that change a drag count at once, also while the pointer rests.
    for (const type of ['keydown', 'keyup']) {
      window.addEventListener(type, (event) => {
        if (!press?.drag || !['Shift', 'Alt', 'Control'].includes(event.key)) return;
        event.preventDefault(); // Alt alone would open the menu of the browser.
        const { shiftKey, altKey, ctrlKey } = event;
        Object.assign(press.last, { shiftKey, altKey, ctrlKey });
        follow();
      });
    }

    // ===== Keyboard =====

    // Also called for keys when nothing has the focus. Returns whether the key
    // was used.
    function key(event, isOnStage = false) {
      let isUsed = true;
      if (press?.drag) {
        if (event.key === 'Escape') cancelPress();
        else isUsed = /^(Arrow|Tab|Delete|Backspace|Enter)/.test(event.key);
      } else isUsed = tools[mode].key(event, isOnStage);
      if (isUsed) event.preventDefault();
      return isUsed;
    }
    stage.addEventListener('focusout', () => select.stay());
    stage.addEventListener('pointerdown', () => select.stay());
    stage.addEventListener('keydown', (event) => key(event, true));

    // Scrolls the selected shape into view when zoomed in.
    function reveal() {
      const box = overlay.querySelector('.outline')?.getBoundingClientRect();
      if (!box || press) return;
      const at = stage.getBoundingClientRect();
      if (box.right < at.left || box.left > at.right) stage.scrollLeft += (box.left + box.right - at.left - at.right) / 2;
      if (box.bottom < at.top || box.top > at.bottom) stage.scrollTop += (box.top + box.bottom - at.top - at.bottom) / 2;
    }

    return {
      render,
      renderOverlay,
      renderGrid,
      choose,
      key,
      reveal,
      measureText,
      setMode,
      cancel: cancelPress,
      get mode() {
        return mode;
      },
      get paint() {
        return paint;
      },
      pen: tools.pen,
      points: tools.points,
    };
  }

  return { create };
})();
