'use strict';

// The drawing on its page, with the outline of the selected shape. It is built
// from the tags that SvgWrite makes, one node after the other, so it looks like
// the file. The pointer and the keyboard select and move shapes here.
const Preview = (() => {
  const DRAG_START = 4; // Pixels before a press becomes a drag.
  const CORNER = 7;
  const TOLERANCE = { mouse: 3, pen: 5, touch: 10 };

  // options() returns those for SvgWrite. onZoom(zoom, choice) hears about
  // every change, where the choice is 'fit', '1', '2' or null.
  function create(stage, editor, { options, onZoom, onProblem }) {
    const drawing = Dom.svg('svg', { class: 'drawing', 'aria-hidden': 'true', focusable: 'false' });
    const overlay = Dom.svg('svg', { class: 'overlay', 'aria-hidden': 'true', focusable: 'false' });
    const sheet = Dom.make('div', { class: 'sheet' }, drawing, overlay);
    stage.append(sheet);

    const nodes = new WeakMap(); // By tag. The tags of unchanged shapes stay the same.
    const texts = new Map(); // The nodes of texts by id, to measure them.
    let zoom = 1;
    let choice = 'fit';
    let isLeaving = false; // Escape was pressed, so Tab leaves the preview.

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

    const measured = { measureText };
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
      renderOutline();
      onZoom(zoom, choice);
    }

    function renderOutline() {
      const { element } = editor;
      const box = element && SvgGeom.localBounds(element, { hidden: true, ...measured });
      if (!box) {
        overlay.replaceChildren();
        return;
      }
      const m = SvgGeom.multiply(matrix(), SvgGeom.matrixOf(element));
      const { x, y, width, height } = box;
      const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([px, py]) => SvgGeom.apply(m, px, py));
      const points = corners.map((point) => point.join(',')).join(' ');
      const isDashed = !element.visible || element.locked;
      overlay.replaceChildren(
        Dom.svg('polygon', { points, class: 'outline-edge' }),
        Dom.svg('polygon', { points, class: isDashed ? 'outline outline-dashed' : 'outline' }),
        ...corners.map(([px, py]) => Dom.svg('rect', { x: px - CORNER / 2, y: py - CORNER / 2, width: CORNER, height: CORNER, class: 'corner' })),
      );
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
    document.fonts?.addEventListener?.('loadingdone', renderOutline);

    // ===== Pointers: one selects and drags, two zoom =====

    const pointers = new Map(); // Where each is now.
    let press = null; // { x, y, last, isOnSelected, drag, isMoving, scale }
    let pinch = null; // { distance, zoom }

    function shapeAt({ clientX, clientY, pointerType }) {
      const { left, top } = sheet.getBoundingClientRect();
      const inverse = SvgGeom.invert(matrix());
      const [x, y] = SvgGeom.apply(inverse, clientX - left, clientY - top);
      const tolerance = (TOLERANCE[pointerType] ?? TOLERANCE.mouse) * inverse[0];
      const { element } = editor;
      const isOnSelected = Boolean(element?.visible && !element.locked && SvgGeom.hit(element, x, y, { tolerance, ...measured }));
      return { top: SvgGeom.pick(editor.doc.children, x, y, { tolerance, ...measured })?.[0] ?? null, isOnSelected };
    }

    const middle = () => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };

    function cancelPress() {
      press?.drag?.cancel();
      press = null;
      stage.classList.remove('is-dragging');
    }

    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || isOnScrollbar(event)) return;
      const at = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, at);
      stage.setPointerCapture(event.pointerId);
      isLeaving = false;
      if (pointers.size === 2) {
        cancelPress();
        const { x, y, distance } = middle();
        pinch = { x, y, distance, zoom };
      } else if (pointers.size === 1) {
        const { top, isOnSelected } = shapeAt(event);
        // A mouse can press and drag at once. A finger scrolls until the shape
        // is selected.
        const isMouse = event.pointerType === 'mouse';
        if (isMouse && !isOnSelected) editor.select(top);
        press = { ...at, id: event.pointerId, last: at, top, canDrag: isOnSelected || (isMouse && top !== null), isMoving: false, drag: null };
      }
    });

    function isOnScrollbar({ clientX, clientY }) {
      const { left, top } = stage.getBoundingClientRect();
      return clientX - left - stage.clientLeft >= stage.clientWidth || clientY - top - stage.clientTop >= stage.clientHeight;
    }

    stage.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      const at = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, at);
      if (pinch && pointers.size === 2) {
        const { x, y, distance } = middle();
        stage.scrollLeft -= x - pinch.x;
        stage.scrollTop -= y - pinch.y;
        [pinch.x, pinch.y] = [x, y];
        zoomAt(Moves.clampZoom((pinch.zoom * distance) / pinch.distance), x, y);
        return;
      }
      if (!press || press.id !== event.pointerId) return;
      if (!press.isMoving) {
        if (Math.hypot(at.x - press.x, at.y - press.y) < DRAG_START) return;
        press.isMoving = true;
        if (press.canDrag) press.drag = editor.drag();
        if (press.drag) stage.classList.add('is-dragging');
      }
      if (press.drag) press.drag.to(...Moves.dragDistance(at.x - press.x, at.y - press.y, matrix()[0], event.shiftKey));
      else if (event.pointerType !== 'mouse') {
        stage.scrollLeft -= at.x - press.last.x;
        stage.scrollTop -= at.y - press.last.y;
      }
      press.last = at;
    });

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
      press.drag?.end();
      const { isMoving, top } = press;
      press = null;
      stage.classList.remove('is-dragging');
      if (!isMoving) editor.select(top);
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, release);

    // ===== Keyboard =====

    const reachable = () => editor.doc.children.filter(({ visible, locked }) => visible && !locked).map(({ id }) => id);

    stage.addEventListener('focusout', () => (isLeaving = false));
    stage.addEventListener('keydown', (event) => {
      const { key, shiftKey } = event;
      if (key === 'Escape') {
        if (press?.drag) cancelPress();
        else {
          editor.select(null);
          isLeaving = true;
        }
        return;
      }
      if (key === 'Tab' && !isLeaving && !event.ctrlKey && !event.altKey) {
        const ids = reachable();
        const now = ids.indexOf(editor.selected);
        const next = now < 0 ? (shiftKey ? -1 : 0) : now + (shiftKey ? -1 : 1);
        if (!ids[next]) return; // At the end, Tab goes on in the page.
        event.preventDefault();
        editor.select(ids[next]);
      }
    });

    // Called for arrow keys, also when nothing has the focus.
    function nudge(event) {
      const by = Moves.nudge(event.key, event.shiftKey);
      if (!by || !editor.element || event.ctrlKey || event.metaKey || event.altKey) return false;
      event.preventDefault();
      if (press?.drag) return true;
      if (editor.element.locked) onProblem('Unlock it first');
      else editor.nudge(...by);
      return true;
    }

    // Scrolls the selected shape into view when zoomed in.
    function reveal() {
      const corner = overlay.querySelector('.outline');
      if (!corner || press) return;
      const [box, view] = [corner.getBoundingClientRect(), stage.getBoundingClientRect()];
      if (box.right < view.left || box.left > view.right) stage.scrollLeft += (box.left + box.right - view.left - view.right) / 2;
      if (box.bottom < view.top || box.top > view.bottom) stage.scrollTop += (box.top + box.bottom - view.top - view.bottom) / 2;
    }

    return { render, renderOutline, choose, nudge, reveal, measureText };
  }

  return { create };
})();
