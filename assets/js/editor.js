'use strict';

// The state of the editor: the drawing with its undo steps, its name and the
// selection. Pure, apart from calling `onChange`.
//
// The selected elements are siblings: at the top level, or in the group that is
// being worked in, the `context`. Everything a person does goes through here,
// which refuses to change locked elements. Distances and matrices that come in
// are those of the drawing, also inside groups that are turned or scaled.
const Editor = (() => {
  const { DocError } = SvgDoc;
  const { multiply, invert, matrixOf } = SvgGeom;
  const UNTITLED = 'Untitled';
  const ANOTHER_BY = 10;

  const newPage = () => SvgDoc.create({ width: 480, height: 360 });

  // onChange(what) gets { doc, selection, name }, each true when it changed.
  function create({ doc = newPage(), name = UNTITLED, origin = null, onChange = () => {} } = {}) {
    let history = SvgDoc.startHistory(doc);
    let ids = [];
    let context = null; // The id of a group.
    let steps = 0;
    // The name, and where the drawing was opened from, which only the page needs.
    let work = { name, origin };
    let measureText = null;
    const works = new WeakMap(); // Of drawings that took each other's place.

    // ===== The selection =====

    const siblings = () => (context === null ? history.doc.children : SvgDoc.find(history.doc, context).children);
    const parentOf = (id) => SvgDoc.pathTo(history.doc, id).at(-2)?.id ?? null;

    function elements() {
      if (!ids.length) return [];
      const wanted = new Set(ids);
      return siblings().filter(({ id }) => wanted.has(id));
    }
    const element = () => (ids.length === 1 ? (elements()[0] ?? null) : null);
    const movable = () => elements().filter(({ locked }) => !locked);

    // From the coordinates of the selected elements to those of the drawing.
    function parentMatrix() {
      if (context === null) return SvgGeom.IDENTITY;
      return SvgDoc.pathTo(history.doc, context).reduce((matrix, group) => multiply(matrix, matrixOf(group)), SvgGeom.IDENTITY);
    }

    function boundsOf(one, matrix = parentMatrix()) {
      return SvgGeom.bounds(one, { parentMatrix: matrix, hidden: true, measureText });
    }

    // The box around elements in the drawing, or null.
    function boxOf(list = elements()) {
      const matrix = parentMatrix();
      return Arrange.union(list.map((one) => boundsOf(one, matrix)));
    }

    function show(next, chosen, { inside = context, of = work } = {}) {
      const before = { doc: history.doc, ids, context, work };
      history = next;
      context = inside !== null && SvgDoc.find(history.doc, inside)?.type === 'group' ? inside : null;
      const there = new Set(siblings().map(({ id }) => id));
      ids = chosen.filter((id) => there.has(id));
      work = of;
      const what = {
        doc: before.doc !== history.doc,
        selection: before.context !== context || before.ids.length !== ids.length || before.ids.some((id, i) => id !== ids[i]),
        name: before.work.name !== work.name,
      };
      if (what.doc || what.selection || what.name) onChange(what);
    }

    // Selects elements by an id, a list of them, or null for none. Those in
    // another group than the first one are left out.
    function select(wanted) {
      endStep();
      const list = [wanted ?? []].flat();
      const inside = list.length ? parentOf(list[0]) : context;
      show(history, list, { inside });
    }

    // Adds an element to the selection, or takes it out.
    function toggle(id) {
      if (!ids.length || parentOf(id) !== context) select(id);
      else select(ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);
    }

    // Works inside a group, or outside of it with null.
    function enter(group) {
      endStep();
      show(history, [], { inside: group });
    }

    // Goes out of the group, which is selected then.
    function leave() {
      if (context !== null) select(context);
    }

    // From the ids that lead to a shape: the one of them to select here. Outside
    // of the group, that is the outermost.
    function reachable(path) {
      return path[path.indexOf(context) + 1] ?? null;
    }

    // ===== Changing =====

    // Runs a command of SvgDoc, given as a function of the document, as one undo
    // step, or as part of the last step when `merge` is the same. Returns why
    // it can't be done, or an empty text.
    function run(command, { merge = null, isSelecting = true } = {}) {
      try {
        const { doc: next, ids: made } = command(history.doc);
        show(SvgDoc.commit(history, SvgDoc.cleanGradients(next), { merge }), isSelecting && made.length ? made : ids);
        return '';
      } catch (error) {
        if (!(error instanceof DocError)) throw error;
        return error.message;
      }
    }

    // The next change is a new step. One that ended where it began is dropped.
    function endStep() {
      const { past, doc: current } = history;
      if (history.merge !== null && past.at(-1) === current) history = { ...history, past: past.slice(0, -1) };
      history = SvgDoc.endMerge(history);
    }

    function travel(direction) {
      endStep();
      const next = direction(history);
      show(next, ids, { of: works.get(next.doc) ?? work });
    }

    // A matrix of the drawing as one inside the group.
    function inContext(matrix) {
      const outer = parentMatrix();
      const inverse = invert(outer);
      return inverse ? multiply(inverse, multiply(matrix, outer)) : SvgGeom.IDENTITY;
    }

    // ===== Adding =====

    function addElement(current, made) {
      const inverse = invert(parentMatrix());
      const placed = context === null || !inverse ? made : Resize.transformed(made, inverse);
      return SvgDoc.add(current, placed, { parent: context });
    }

    // Adds a shape with values from the panel, in which a paint can be a whole
    // gradient.
    function add(type, values, { isSelecting = true } = {}) {
      endStep();
      return run((current) => {
        const plain = ShapeForm.create(type, { ...values, fill: 'none', stroke: 'none' }, current);
        const box = SvgGeom.localBounds(plain, { hidden: true });
        const { doc: next, properties } = Gradients.resolve(current, values, box);
        const made = ShapeForm.create(type, properties, next);
        return addElement(next, { ...made, name: ShapeForm.freeName(siblings(), ShapeForm.LABELS[type]) });
      }, { isSelecting });
    }

    // Adds a shape like the selected one, 10 pixels further and on top.
    function addAnother() {
      const like = element();
      if (!like) return '';
      endStep();
      return run((current) => {
        const by = ANOTHER_BY / Moves.viewMatrix(current, 1)[0];
        const named = ShapeForm.freeName(siblings(), ShapeForm.labelOf({ ...like, name: '' }));
        const made = Resize.transformed(like, inContext(Resize.translation(by, by)), current.gradients);
        return SvgDoc.add(current, { ...made, name: named, locked: false, visible: true }, { parent: context });
      });
    }

    // ===== Changing shapes =====

    function withGradient(current, target, key, gradient) {
      const box = SvgGeom.localBounds(target, { hidden: true, measureText });
      const { doc: next, id } = Gradients.replace(current, target, key, Gradients.fitted(gradient, box));
      return SvgDoc.update(next, [target.id], { [key]: { gradient: id } });
    }

    // Changes the selected shape by a field of the panel. Changes of the same
    // field in a row, such as typing, are one step until endStep(). A paint can
    // be a whole gradient.
    function change(key, value, opacity = 1) {
      const target = element();
      if (!target || target.locked) return '';
      return run(
        (current) => {
          if (value?.stops) return withGradient(current, target, key, value);
          const properties = ShapeForm.change(target, key, value, current.gradients);
          if ((key === 'fill' || key === 'stroke') && opacity < 1) properties[`${key}Opacity`] = opacity;
          return SvgDoc.update(current, [target.id], properties);
        },
        { merge: `${target.id} ${key}` },
      );
    }

    // Puts the points of a path, from PathEdit. Without any left, it is removed.
    function setPath(parts, { merge = null } = {}) {
      const target = element();
      if (!target || target.locked) return '';
      if (!parts.length) return act('delete');
      return run((current) => SvgDoc.put(current, [Resize.withGeometry(target, { d: PathEdit.write(parts) })]), { merge });
    }

    const put = (start, list, matrix) => {
      const inner = inContext(matrix);
      return SvgDoc.put(start, list.map((one) => Resize.transformed(one, inner, start.gradients)));
    };

    // Applies a matrix to what is selected.
    function transform(matrix, options) {
      const list = movable();
      return list.length ? run((current) => put(current, list, matrix), { isSelecting: false, ...options }) : '';
    }

    const nudge = (dx, dy) => transform(Resize.translation(dx, dy), { merge: `${ids} nudge` });

    // Changes that follow a pointer and are one step: to(value) starts from the
    // drawing as it was each time, for which `change` returns null.
    function follow(change) {
      endStep();
      const { doc: start } = history;
      const merge = `drag ${++steps}`;
      const same = () => ({ doc: start, ids: [] });
      return {
        to: (value) => run(() => change(start, value) ?? same(), { merge, isSelecting: false }),
        end: endStep,
        cancel() {
          if (history.merge === merge) run(same, { merge, isSelecting: false });
          endStep();
        },
      };
    }

    // These return null when nothing can be changed. The value is a matrix, the
    // parts of a path from PathEdit, or a gradient for the paint `key`.
    function drag() {
      const list = movable();
      return list.length ? follow((start, matrix) => (matrix.some((value, i) => value !== SvgGeom.IDENTITY[i]) ? put(start, list, matrix) : null)) : null;
    }

    function dragPath() {
      const [target] = movable();
      return target ? follow((start, parts) => SvgDoc.put(start, [Resize.withGeometry(target, { d: PathEdit.write(parts) })])) : null;
    }

    function dragPaint(key) {
      const [target] = movable();
      return target ? follow((start, gradient) => withGradient(start, target, key, gradient)) : null;
    }

    // ===== Arranging =====

    // Moves each selected element by its own distance.
    function moveEach(list, moves) {
      endStep();
      return run((current) => {
        const moved = list.map((one, i) => Resize.transformed(one, inContext(Resize.translation(...moves[i])), current.gradients));
        return SvgDoc.put(current, moved.filter((one, i) => moves[i].some((by) => Math.abs(by) > 1e-9)));
      }, { isSelecting: false });
    }

    // What can be measured of the selection, with its boxes in the drawing.
    function measured() {
      const matrix = parentMatrix();
      const all = movable().map((one) => [one, boundsOf(one, matrix)]).filter(([, box]) => box);
      return [all.map(([one]) => one), all.map(([, box]) => box)];
    }

    // To the box of the selection, or to the canvas when it is one shape.
    function align(side) {
      const [list, boxes] = measured();
      if (!list.length) return '';
      return moveEach(list, Arrange.align(boxes, side, list.length > 1 ? Arrange.union(boxes) : history.doc.viewBox));
    }

    function distribute(axis) {
      const [list, boxes] = measured();
      return list.length > 2 ? moveEach(list, Arrange.distribute(boxes, axis)) : '';
    }

    function flip(isHorizontal) {
      const box = boxOf(movable());
      endStep();
      return box ? transform(Resize.flipMatrix(box, isHorizontal)) : '';
    }

    function group() {
      if (!ids.length) return '';
      endStep();
      return run((current) => {
        const made = SvgDoc.group(current, ids);
        return SvgDoc.update(made.doc, made.ids, { name: ShapeForm.freeName(siblings(), ShapeForm.LABELS.group) });
      });
    }

    function ungroup() {
      const groups = movable().filter(({ type }) => type === 'group');
      if (!groups.length) return '';
      endStep();
      return run((current) => {
        const freed = SvgDoc.ungroup(current, groups.map(({ id }) => id));
        // Puts what the group moved into the numbers of the shapes.
        return SvgDoc.put(freed.doc, freed.ids.map((id) => Moves.moved(SvgDoc.find(freed.doc, id), 0, 0, current.gradients)));
      });
    }

    // ===== The actions of a shape's menu =====

    function duplicate(targets) {
      return run((current) => {
        const { viewBox } = current;
        const by = Math.max(1, Math.round(Math.min(viewBox.width, viewBox.height) / 36));
        const { doc: copied, ids: made } = SvgDoc.duplicate(current, targets);
        const taken = [...siblings()];
        const matrix = inContext(Resize.translation(by, by));
        const copies = made.map((id) => {
          const copy = Resize.transformed(SvgDoc.find(copied, id), matrix, current.gradients);
          const named = { ...copy, name: ShapeForm.freeName(taken, ShapeForm.labelOf(copy)), locked: false, visible: true };
          taken.push(named);
          return named;
        });
        return SvgDoc.put(copied, copies);
      });
    }

    // A group that loses its last shape goes as well.
    function remove(targets) {
      return run((current) => {
        let { doc: next } = SvgDoc.remove(current, targets);
        const outer = SvgDoc.pathTo(current, targets[0]).slice(0, -1).toReversed();
        for (const { id } of outer) {
          if (SvgDoc.find(next, id).children.length) break;
          ({ doc: next } = SvgDoc.remove(next, [id]));
        }
        return { doc: next, ids: [] };
      });
    }

    // Does it with the element, or with the whole selection when that has it or
    // no id is given. Returns why it can't be done, or an empty text.
    function act(action, id = null) {
      if (id !== null && !ids.includes(id)) select(id);
      const targets = elements();
      if (!targets.length) return '';
      endStep();
      const all = targets.map((one) => one.id);
      const keep = { isSelecting: false };
      switch (action) {
        case 'forward':
        case 'back':
        case 'front':
        case 'bottom':
          return run((current) => SvgDoc.reorder(current, all, action), keep);
        case 'duplicate':
          return duplicate(all);
        case 'hide':
          return run((current) => SvgDoc.update(current, all, { visible: !targets[0].visible }), keep);
        case 'lock':
          return run((current) => SvgDoc.update(current, all, { locked: !targets[0].locked }), keep);
        case 'delete':
          if (targets.some(({ locked }) => locked)) return 'Unlock it first';
          return remove(all);
        case 'group':
          return group();
        case 'ungroup':
          return ungroup();
        case 'flip-x':
        case 'flip-y':
          return flip(action === 'flip-x');
        case 'distribute-x':
        case 'distribute-y':
          return distribute(action.at(-1));
        default:
          if (!(action.replace('align-', '') in Arrange.SIDES)) throw new RangeError(`Unknown action: ${action}`);
          return align(action.replace('align-', ''));
      }
    }

    function renameShape(id, text) {
      endStep();
      return run((current) => SvgDoc.update(current, [id], { name: text.trim().slice(0, 100) }), { isSelecting: false });
    }

    function moveTo(id, index) {
      endStep();
      return run((current) => SvgDoc.moveTo(current, id, index), { isSelecting: false });
    }

    // ===== The page and the whole drawing =====

    // A new size shows more or less of the drawing, which keeps its scale.
    function setPage(key, value) {
      return run(
        (current) => {
          if (key === 'background') return SvgDoc.setPage(current, { background: value });
          const { viewBox } = current;
          return SvgDoc.setPage(current, { [key]: value, viewBox: { ...viewBox, [key]: (viewBox[key] * value) / current[key] } });
        },
        { merge: `page ${key}` },
      );
    }

    // Undo brings the old drawing back, with its name and origin.
    function replace(next, given = UNTITLED, from = null) {
      endStep();
      const of = { name: given, origin: from };
      works.set(history.doc, work);
      works.set(next, of);
      show(SvgDoc.commit(history, next), [], { inside: null, of });
    }

    // Puts another version of the same drawing, such as one from its code.
    function update(next) {
      endStep();
      show(SvgDoc.commit(history, next), [], { inside: null });
    }

    return {
      get doc() {
        return history.doc;
      },
      get name() {
        return work.name;
      },
      get origin() {
        return work.origin;
      },
      set origin(from) {
        work.origin = from;
      },
      get ids() {
        return ids;
      },
      get context() {
        return context;
      },
      get siblings() {
        return siblings();
      },
      get elements() {
        return elements();
      },
      get element() {
        return element();
      },
      get canUndo() {
        return history.past.length > 0;
      },
      get canRedo() {
        return history.future.length > 0;
      },
      // Measures texts as the page shows them, which else are estimated.
      measureWith(measure) {
        measureText = measure;
      },
      rename(text) {
        const given = text.trim().slice(0, 100) || UNTITLED;
        if (given === work.name) return;
        work.name = given;
        onChange({ doc: false, selection: false, name: true });
      },
      undo: () => travel(SvgDoc.undo),
      redo: () => travel(SvgDoc.redo),
      endStep,
      parentMatrix,
      boxOf,
      select,
      toggle,
      enter,
      leave,
      reachable,
      add,
      addAnother,
      change,
      setPath,
      nudge,
      drag,
      dragPath,
      dragPaint,
      act,
      renameShape,
      moveTo,
      setPage,
      replace,
      update,
    };
  }

  return { UNTITLED, newPage, create };
})();
