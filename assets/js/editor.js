'use strict';

// The state of the editor: the drawing with its undo steps, its name and the
// selected element. Pure, apart from calling `onChange`.
//
// Only elements at the top level can be selected, so a group counts as one
// shape. Everything a person does goes through here, which refuses to change
// locked elements.
const Editor = (() => {
  const { DocError } = SvgDoc;
  const UNTITLED = 'Untitled';
  const ANOTHER_BY = 10;

  const newPage = () => SvgDoc.create({ width: 480, height: 360 });

  // What SvgDoc.update takes, from a changed copy of an element.
  function propertiesOf({ id, type, children, ...properties }) {
    return properties;
  }

  // onChange(what) gets { doc, selection, name }, each true when it changed.
  function create({ doc = newPage(), name = UNTITLED, onChange = () => {} } = {}) {
    let history = SvgDoc.startHistory(doc);
    let selected = null;
    let steps = 0;
    const names = new WeakMap(); // Of drawings that took each other's place.

    const element = () => history.doc.children.find(({ id }) => id === selected) ?? null;

    function show(next, id, given = name) {
      const before = { doc: history.doc, id: selected, name };
      history = next;
      selected = id;
      if (!element()) selected = null;
      name = given;
      const what = { doc: before.doc !== history.doc, selection: before.id !== selected, name: before.name !== name };
      if (what.doc || what.selection || what.name) onChange(what);
    }

    // Runs a command of SvgDoc, given as a function of the document, as one undo
    // step, or as part of the last step when `merge` is the same. Returns why
    // it can't be done, or an empty text.
    function run(command, { merge = null, isSelecting = true } = {}) {
      try {
        const { doc: next, ids } = command(history.doc);
        show(SvgDoc.commit(history, next, { merge }), isSelecting && ids.length ? ids[0] : selected);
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

    function select(id) {
      endStep();
      show(history, id);
    }

    function travel(direction) {
      endStep();
      const next = direction(history);
      show(next, selected, names.get(next.doc) ?? name);
    }

    // ===== Changing shapes =====

    function add(type, values) {
      return run((current) => {
        const made = ShapeForm.create(type, values, current);
        return SvgDoc.add(current, { ...made, name: ShapeForm.freeName(current.children, ShapeForm.LABELS[type]) });
      });
    }

    // Adds a shape like the selected one, 10 pixels further and on top.
    function addAnother() {
      const like = element();
      if (!like) return '';
      endStep();
      return run((current) => {
        const by = ANOTHER_BY / Moves.viewMatrix(current, 1)[0];
        const name = ShapeForm.freeName(current.children, ShapeForm.labelOf({ ...like, name: '' }));
        return SvgDoc.add(current, { ...Moves.moved(like, by, by, current.gradients), name, locked: false, visible: true });
      });
    }

    // Changes the selected shape by a field of the panel. Changes of the same
    // field in a row, such as typing, are one step until endStep().
    function change(key, value, opacity = 1) {
      const target = element();
      if (!target || target.locked) return '';
      return run(
        (current) => {
          const properties = ShapeForm.change(target, key, value, current.gradients);
          if ((key === 'fill' || key === 'stroke') && opacity < 1) properties[`${key}Opacity`] = opacity;
          return SvgDoc.update(current, [target.id], properties);
        },
        { merge: `${target.id} ${key}` },
      );
    }

    function moveBy(dx, dy, merge) {
      const target = element();
      if (!target || target.locked) return;
      run((current) => SvgDoc.update(current, [target.id], propertiesOf(Moves.moved(target, dx, dy, current.gradients))), { merge });
    }

    const nudge = (dx, dy) => moveBy(dx, dy, `${selected} nudge`);

    // Moves the selected shape while dragging: to(dx, dy) counts from the start.
    // Returns null when it can't be moved.
    function drag() {
      const start = element();
      if (!start || start.locked) return null;
      endStep();
      const { doc: startDoc } = history;
      const merge = `drag ${++steps}`;
      const to = (dx, dy) => {
        const properties = propertiesOf(Moves.moved(start, dx, dy, startDoc.gradients));
        run(() => (dx || dy ? SvgDoc.update(startDoc, [start.id], properties) : { doc: startDoc, ids: [] }), { merge });
      };
      return {
        to,
        end: endStep,
        cancel() {
          if (history.merge === merge) to(0, 0);
          endStep();
        },
      };
    }

    function duplicate(id) {
      return run((current) => {
        const { viewBox } = current;
        const by = Math.max(1, Math.round(Math.min(viewBox.width, viewBox.height) / 36));
        const { doc: copied, ids } = SvgDoc.duplicate(current, [id]);
        return SvgDoc.update(copied, ids, (copy) => ({
          ...propertiesOf(Moves.moved(copy, by, by, current.gradients)),
          name: ShapeForm.freeName(current.children, ShapeForm.labelOf(copy)),
          locked: false,
          visible: true,
        }));
      });
    }

    // The actions of a shape's menu. Returns why one can't be done, or an empty
    // text.
    function act(action, id) {
      const target = history.doc.children.find((one) => one.id === id);
      if (!target) return '';
      if (target.locked && action === 'delete') return 'Unlock it first';
      endStep();
      const keep = { isSelecting: false };
      switch (action) {
        case 'forward':
        case 'back':
        case 'front':
        case 'bottom':
          return run((current) => SvgDoc.reorder(current, [id], action), keep);
        case 'duplicate':
          return duplicate(id);
        case 'hide':
          return run((current) => SvgDoc.update(current, [id], { visible: !target.visible }), keep);
        case 'lock':
          return run((current) => SvgDoc.update(current, [id], { locked: !target.locked }), keep);
        case 'delete':
          return run((current) => SvgDoc.remove(current, [id]), keep);
        default:
          throw new RangeError(`Unknown action: ${action}`);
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

    // Undo brings the old drawing back, with its name.
    function replace(next, given = UNTITLED) {
      endStep();
      names.set(history.doc, name);
      names.set(next, given);
      show(SvgDoc.commit(history, next), null, given);
    }

    return {
      get doc() {
        return history.doc;
      },
      get name() {
        return name;
      },
      get selected() {
        return selected;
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
      rename(text) {
        const given = text.trim().slice(0, 100) || UNTITLED;
        if (names.has(history.doc)) names.set(history.doc, given);
        show(history, selected, given);
      },
      undo: () => travel(SvgDoc.undo),
      redo: () => travel(SvgDoc.redo),
      endStep,
      select,
      add,
      addAnother,
      change,
      nudge,
      drag,
      act,
      renameShape,
      moveTo,
      setPage,
      replace,
    };
  }

  return { UNTITLED, newPage, create };
})();
