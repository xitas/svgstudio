'use strict';

// Drawing paths point by point, and changing the points of a path. See Preview
// for what a tool is.
const PathTool = (() => {
  const { multiply, invert, apply, matrixOf } = SvgGeom;
  const MOST_POINTS = 1500; // On the screen at once.

  const isFree = ({ altKey, ctrlKey }) => altKey || ctrlKey;
  const isNear = ([x, y], [px, py], reach) => Math.hypot(x - px, y - py) <= reach;

  // Points through a matrix, for the overlay.
  function through(m, parts) {
    const map = (point) => point && apply(m, ...point);
    return parts.map(({ closed, nodes }) => ({
      closed,
      nodes: nodes.map((one) => {
        const [x, y] = apply(m, one.x, one.y);
        return { x, y, in: map(one.in), out: map(one.out) };
      }),
    }));
  }
  const dataOf = (parts) => PathEdit.write(parts).map((command) => command.join(' ')).join('');

  // A point, with its handles when it is the one in use.
  function pointNodes(one, name, { isChosen = false } = {}) {
    const isRound = Boolean(one.in || one.out);
    const nodes = [];
    if (isChosen) {
      for (const side of ['in', 'out']) {
        if (!one[side]) continue;
        const [x2, y2] = one[side];
        nodes.push(...SelectTool.lineNodes('line', { x1: one.x, y1: one.y, x2, y2 }), SelectTool.handleNode(side, one[side], { isRound: true }));
      }
    }
    nodes.push(SelectTool.handleNode(name, [one.x, one.y], { isRound, className: isChosen ? 'handle handle-chosen' : 'handle' }));
    return nodes;
  }

  // Where a point of the screen is in the drawing, snapped unless a key says no.
  function placeOf(view, point, snap, [byX, byY] = [0, 0]) {
    let [x, y] = view.toDrawing(point);
    [x, y] = [x + byX, y + byY];
    if (isFree(point)) return [Moves.tidy(x), Moves.tidy(y)];
    const [dx, dy] = snap({ x, y, width: 0, height: 0 }, { step: Moves.stepFor(view.matrix()[0]) });
    return [Moves.tidy(x + dx), Moves.tidy(y + dy)];
  }

  // ===== The pen =====

  // onPath(data, isSelecting) adds the path, and returns why it can't.
  function pen(view, editor, { onPath, onLeave, onProblem }) {
    const EMPTY = [{ closed: false, nodes: [] }];
    let draft = EMPTY; // In the coordinates of the drawing.
    let pointer = null; // Where the mouse is, for the line to it.
    const nodesOf = () => draft[0].nodes;

    function setDraft(next) {
      const isOther = next[0].nodes.length !== nodesOf().length;
      draft = next;
      view.update();
      if (isOther) view.changed();
    }

    function finish({ isSelecting = true } = {}) {
      const done = draft;
      const { nodes } = done[0];
      if (nodes.length < 2) {
        setDraft(EMPTY);
        return;
      }
      draft = EMPTY; // First, as adding the path changes what is selected.
      pointer = null;
      const problem = onPath(PathEdit.write(done), isSelecting);
      if (problem) {
        draft = done;
        onProblem(problem);
      }
      view.update();
      view.changed();
    }

    function undo() {
      if (!nodesOf().length) return false;
      setDraft([{ closed: false, nodes: nodesOf().slice(0, -1) }]);
      return true;
    }

    // Snaps to all shapes, which are measured again only after a change.
    let known = { doc: null, context: null, snap: null };
    function snap(...given) {
      const { doc, context } = editor;
      if (known.doc !== doc || known.context !== context) known = { doc, context, snap: view.snapper([]) };
      return known.snap(...given);
    }

    function press(point) {
      const nodes = nodesOf();
      const at = view.toOverlay(point);
      const reach = view.reach(point);
      const isAt = (one) => isNear(at, apply(view.matrix(), one.x, one.y), reach);
      const before = draft;
      const curve = (index) => ({
        begin: () => ({
          move(moved) {
            const [x, y] = placeOf(view, moved, snap);
            const turned = PathEdit.moveHandle(draft, [0, index], 'out', x, y, { isEven: true });
            // Closing the path leaves the side after the first point as it is.
            draft = !draft[0].closed ? turned : [{ ...turned[0], nodes: turned[0].nodes.map((one, i) => (i ? one : { ...one, out: nodes[0].out })) }];
          },
          end: () => (draft[0].closed ? finish() : view.changed()),
          cancel: () => setDraft(before),
        }),
        tap: () => draft[0].closed && finish(),
        cancel: () => setDraft(before),
      });
      if (nodes.length > 1 && isAt(nodes[0])) {
        setDraft([{ closed: true, nodes }]);
        return curve(0);
      }
      // A double click ends the path where it is.
      if (nodes.length > 1 && isAt(nodes.at(-1))) return { tap: finish };
      if (nodes.length && isAt(nodes.at(-1))) return {};
      const [x, y] = placeOf(view, point, snap);
      view.clearGuides();
      pointer = null;
      setDraft([{ closed: false, nodes: [...nodes, PathEdit.node(x, y)] }]);
      return curve(nodes.length);
    }

    function nodes() {
      const parts = through(view.matrix(), draft);
      const [{ closed, nodes: points }] = parts;
      if (!points.length) return [];
      const shown = SelectTool.lineNodes('path', { d: dataOf(parts) });
      const last = points.at(-1);
      if (pointer && !closed) {
        const next = through(view.matrix(), [{ closed: false, nodes: [nodesOf().at(-1), PathEdit.node(...pointer)] }]);
        shown.push(...SelectTool.lineNodes('path', { d: dataOf(next) }, 'outline outline-dashed'));
      }
      points.forEach((one, i) => shown.push(...pointNodes(one, i ? 'point' : 'first', { isChosen: one === last })));
      return shown;
    }

    // Also draws the line to the mouse, which moves without a press here.
    function cursor(point) {
      if (nodesOf().length) {
        view.clearGuides();
        pointer = placeOf(view, point, snap);
        view.update();
        view.clearGuides();
      }
      return 'crosshair';
    }

    function key({ key: name, ctrlKey, metaKey, altKey }) {
      if (ctrlKey || metaKey || altKey) return false;
      if (name === 'Enter') finish();
      else if (name === 'Backspace' || name === 'Delete') undo();
      else if (name === 'Escape') {
        if (!undo()) onLeave();
      } else return name.startsWith('Arrow');
      return true;
    }

    return {
      nodes,
      press,
      cursor,
      key,
      finish,
      undo,
      // Another tool or shape was chosen. What is drawn is kept.
      leave() {
        pointer = null;
        if (nodesOf().length) finish({ isSelecting: false });
      },
      drop() {
        draft = EMPTY;
      },
      get count() {
        return nodesOf().length;
      },
    };
  }

  // ===== The points of a path =====

  function points(view, editor, { onLeave }) {
    let place = null; // The point in use, as [part, node].
    let last = { d: null, parts: [] };

    // The points of the selected path, in its own coordinates.
    function read() {
      const { element } = editor;
      if (last.d !== element?.d) last = { d: element?.d, parts: element?.d ? PathEdit.read(element.d) : [] };
      if (place && !PathEdit.nodeAt(last.parts, place)) place = null;
      return last.parts;
    }
    const matrix = () => multiply(view.matrix(), multiply(editor.parentMatrix(), matrixOf(editor.element)));

    function choose(next) {
      place = next;
      const parts = read();
      if (place) {
        const [p, n] = place;
        const before = parts.slice(0, p).reduce((sum, { nodes }) => sum + nodes.length, 0);
        view.announce(`Point ${before + n + 1} of ${parts.reduce((sum, { nodes }) => sum + nodes.length, 0)}`);
      }
      view.update();
      view.changed();
    }

    // What is at a point of the screen: { side } of the point in use, { place },
    // or { spot } on the outline.
    function find(point) {
      const m = matrix();
      const parts = read();
      const [x, y] = view.toOverlay(point);
      const reach = view.reach(point);
      const chosen = place && PathEdit.nodeAt(parts, place);
      let best = null;
      const consider = (found, at) => {
        const distance = Math.hypot(at[0] - x, at[1] - y);
        if (distance <= reach && (!best || distance < best.distance)) best = { ...found, at, distance };
      };
      for (const side of ['in', 'out']) if (chosen?.[side]) consider({ side }, apply(m, ...chosen[side]));
      parts.forEach(({ nodes }, p) => nodes.forEach((one, n) => consider({ place: [p, n] }, apply(m, one.x, one.y))));
      if (best) return best;
      const spot = PathEdit.nearest(through(m, parts), x, y);
      return spot && spot.distance <= Math.max(5, reach / 2) ? { spot } : null;
    }

    function follow(point, start, moved, at) {
      const drag = editor.dragPath();
      const inverse = invert(multiply(editor.parentMatrix(), matrixOf(editor.element)));
      if (!drag || !inverse) return null;
      const snap = view.snapper();
      const grabbed = view.toDrawing(point);
      const from = apply(invert(view.matrix()), ...at);
      const offset = [from[0] - grabbed[0], from[1] - grabbed[1]];
      return {
        move(next) {
          drag.to(moved(start, ...apply(inverse, ...placeOf(view, next, snap, offset))));
        },
        end: drag.end,
        cancel: drag.cancel,
      };
    }

    function press(point) {
      const parts = read();
      const found = find(point);
      if (found?.side) {
        const { side, at } = found;
        return { begin: () => follow(point, parts, (start, x, y) => PathEdit.moveHandle(start, place, side, x, y), at) };
      }
      if (found?.place) {
        const wanted = found.place;
        choose(wanted);
        return {
          begin: () => follow(point, parts, (start, x, y) => PathEdit.movePoint(start, wanted, x, y), found.at),
          double: () => act('smooth'),
        };
      }
      if (found?.spot) {
        const add = () => {
          const added = PathEdit.addPoint(parts, found.spot);
          editor.setPath(added.parts);
          choose(added.place);
        };
        return point.altKey ? { tap: add } : { tap: () => choose(null), double: add };
      }
      return {
        tap() {
          const path = view.pathAt(point);
          const id = path && editor.reachable(path);
          if (id && id !== editor.element.id) editor.select(id);
          else choose(null);
        },
      };
    }

    function act(action) {
      if (!place) return;
      const parts = read();
      const next = action === 'smooth' ? PathEdit.toggleSmooth(parts, place) : PathEdit.removePoint(parts, place);
      const chosen = place;
      if (action === 'remove') place = null;
      editor.setPath(next);
      if (action === 'smooth') view.announce(isSmooth() ? 'Smooth point' : 'Corner point');
      else if (editor.element?.type === 'path') choose(PathEdit.nodeAt(read(), chosen) ? chosen : null);
    }
    const isSmooth = () => Boolean(place && PathEdit.nodeAt(read(), place) && PathEdit.isSmooth(PathEdit.nodeAt(read(), place)));

    function nodes() {
      const parts = through(matrix(), read());
      if (!parts.length) return [];
      const shown = SelectTool.lineNodes('path', { d: dataOf(parts) });
      const { clientWidth, clientHeight } = view.stage;
      const [left, top] = view.toOverlay(view.stage.getBoundingClientRect());
      const isSeen = ({ x, y }) => x > left - 9 && y > top - 9 && x < left + clientWidth + 9 && y < top + clientHeight + 9;
      let room = MOST_POINTS;
      parts.forEach((part, p) =>
        part.nodes.forEach((one, n) => {
          const isChosen = place?.[0] === p && place[1] === n;
          if (isChosen || !isSeen(one) || room-- <= 0) return;
          shown.push(...pointNodes(one, 'point'));
        }),
      );
      const chosen = place && PathEdit.nodeAt(parts, place);
      if (chosen) shown.push(...pointNodes(chosen, 'point', { isChosen: true }));
      return shown;
    }

    function cursor(point) {
      const found = find(point);
      if (!found) return '';
      return found.spot ? (point.altKey ? 'copy' : '') : 'move';
    }

    function step(by) {
      const all = read().flatMap(({ nodes }, p) => nodes.map((_, n) => [p, n]));
      const now = place ? all.findIndex(([p, n]) => p === place[0] && n === place[1]) : by > 0 ? -1 : all.length;
      if (!all[now + by]) return false;
      choose(all[now + by]);
      return true;
    }

    function key(event, isOnStage) {
      const { key: name, shiftKey } = event;
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      const by = Moves.nudge(name, shiftKey);
      if (by) {
        if (!place) return false;
        const { element } = editor;
        const m = multiply(editor.parentMatrix(), matrixOf(element));
        const one = PathEdit.nodeAt(read(), place);
        const [x, y] = apply(m, one.x, one.y);
        const inverse = invert(m);
        if (inverse) editor.setPath(PathEdit.movePoint(read(), place, ...apply(inverse, x + by[0], y + by[1])), { merge: `${element.id} point ${place}` });
        return true;
      }
      if (name === 'Delete' || name === 'Backspace') {
        if (place) act('remove');
        else view.announce('Choose a point first');
        return true;
      }
      if (name === 'Escape' || (name === 'Enter' && isOnStage)) {
        onLeave();
        return true;
      }
      return name === 'Tab' && isOnStage && step(shiftKey ? -1 : 1);
    }

    return {
      nodes,
      press,
      cursor,
      key,
      act,
      enter: () => (place = null),
      leave: () => (place = null),
      get isChosen() {
        return place !== null;
      },
      get isSmooth() {
        return isSmooth();
      },
    };
  }

  return { pen, points };
})();
