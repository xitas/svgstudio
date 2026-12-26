'use strict';

// The left column: the fields of a new shape, or of the selected one, which
// they change while typing. For several shapes, what lines them up.
const ShapePanel = (() => {
  const { LABELS } = ShapeForm;
  const { make, button } = Dom;
  const TYPES = [...ShapeForm.TYPES, 'path'];
  const MORE = ['dasharray', 'linecap', 'linejoin'];

  // What the page tells the panel to do goes through `hooks`:
  //   onExample(), onAct(action, id)
  //   onType()            another kind of new shape was chosen
  //   onFinish()          the path that is being drawn is done
  //   onPoints(isOn)      the points of a path are shown or not
  //   onPoint(action)     'smooth' or 'remove' for the point in use
  //   onHandles(key, isOn) the handles of a gradient are shown or not
  function create(panel, editor, hooks) {
    let signature = null; // Of the fields that are there.
    let fields = new Map();
    let isTakingInput = false; // The change comes from a field, which keeps its text.
    let type = 'rect';
    let isMoreOpen = false;
    let isArrangeOpen = false;
    let isNew = false; // The fields are others than when last seen.
    let tool = { mode: 'select' }; // See showTool().
    let pathTools = null;
    const typed = {}; // What was typed for new shapes: by type, and the look for all.
    const look = {};

    const valuesFor = (one) => {
      const defaults = ShapeForm.defaults(one, editor.doc);
      const shared = { ...look };
      if (one === 'line' && shared.stroke === 'none') delete shared.stroke;
      return { ...defaults, ...shared, ...typed[one] };
    };

    const title = make('h2', { id: 'shape-title' });
    const body = make('div', { class: 'panel-body' });
    const foot = make('div', { class: 'column-foot' });
    const arrange = ArrangeBar.create(editor, { onAct: hooks.onAct });
    panel.append(make('div', { class: 'column-head' }, title), body, foot);

    // The button that a person needs next. A path has none before it is drawn.
    const mainButton = () => foot.querySelector('.primary:enabled') ?? panel.querySelector('[name="shape-type"]:checked');

    function build(names, handlers) {
      const add = (key) => {
        const field = Field.create(key, handlers(key));
        fields.set(key, field);
        return field.node;
      };
      const parts = [make('div', { class: 'fields' }, ...names.fields.map(add))];
      if (names.look.includes('fill')) {
        parts.push(make('div', { class: 'fields fields-paint', role: 'group', 'aria-label': 'Fill' }, add('fill'), add('fillOpacity')));
      }
      if (names.look.includes('stroke')) {
        const more = make('details', { class: 'more-fields' }, make('summary', {}, 'More'), make('div', { class: 'fields' }, ...MORE.map(add)));
        more.open = isMoreOpen;
        more.addEventListener('toggle', () => (isMoreOpen = more.open));
        const row = make('div', { class: 'fields fields-paint' }, add('stroke'), add('strokeOpacity'), add('strokeWidth'));
        parts.push(make('div', { class: 'stroke-fields', role: 'group', 'aria-label': 'Stroke' }, row, more));
      }
      return parts;
    }

    function showValues(values) {
      for (const [key, field] of fields) field.show(values[key]);
    }

    // ===== Adding =====

    // Why a shape can't be added, which is also shown, or an empty text.
    function addShape(one, values, options) {
      const problem = panel.querySelector('#add-problem');
      const text = ShapeForm.problemWith(one, values) || editor.add(one, values, options);
      if (problem) {
        problem.textContent = text;
        problem.hidden = !text;
      }
      return text;
    }

    function buildAdd() {
      title.textContent = 'Add a shape';
      const names = ShapeForm.addFields(type);
      const types = make(
        'div',
        { class: 'segmented shape-types', role: 'radiogroup', 'aria-label': 'Kind of shape' },
        ...TYPES.map((one) => {
          const radio = make('input', { type: 'radio', name: 'shape-type', value: one, checked: one === type });
          radio.addEventListener('change', () => {
            type = one;
            render();
            panel.querySelector('[name="shape-type"]:checked').focus();
            hooks.onType();
          });
          return make('label', {}, radio, make('span', {}, LABELS[one]));
        }),
      );
      const parts = build(names, (key) => ({
        onInput(value, opacity = 1) {
          const isLook = names.look.includes(key);
          (isLook ? look : (typed[type] ??= {}))[key] = value;
          if (key in { fill: 1, stroke: 1 } && opacity < 1) {
            look[`${key}Opacity`] = opacity;
            fields.get(`${key}Opacity`).show(opacity);
          }
        },
        onEnd() {},
        getBox: () => ({ x: 0, y: 0, width: 1, height: 1 }),
      }));
      const problem = make('p', { class: 'field-problem', id: 'add-problem', role: 'alert', hidden: true });
      const isPath = type === 'path';
      const addButton = button(isPath ? 'Finish path' : `Add ${LABELS[type].toLowerCase()}`, { class: 'button primary', id: 'add-shape' });
      const submit = () => {
        const wrong = [...fields.values()].find((field) => field.hasProblem);
        problem.textContent = '';
        if (wrong) {
          wrong.input.focus();
          return;
        }
        if (isPath) hooks.onFinish();
        else addShape(type, valuesFor(type));
        if (editor.ids.length) panel.querySelector('#done').focus();
      };
      addButton.addEventListener('click', submit);
      for (const { input } of fields.values()) {
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && input.localName === 'input') submit();
        });
      }
      const hint = make('p', { class: 'note hint' }, 'Click in the drawing to add points, or drag to make a curve. Click the first point to close the path.');
      body.replaceChildren(types, ...(isPath ? [hint] : []), ...parts);
      const example = make('div', { class: 'example', id: 'example' }, button('Try an example', { class: 'button ghost', id: 'try-example' }));
      example.firstChild.addEventListener('click', hooks.onExample);
      body.append(example);
      foot.replaceChildren(problem, addButton);
    }

    // ===== Editing =====

    function buildFoot(element, kind) {
      const action = (text, name, attributes) => {
        const node = button(text, attributes);
        node.addEventListener('click', () => hooks.onAct(name));
        return node;
      };
      const done = button('Done', { class: 'button primary', id: 'done' });
      done.addEventListener('click', () => {
        editor.select(null);
        mainButton().focus();
      });
      // Groups and uneven shapes come from files, so there is nothing to add
      // them with.
      const another = TYPES.includes(kind) ? [button('Add another', { class: 'button small', id: 'add-another' })] : [];
      another[0]?.addEventListener('click', () => {
        const problem = editor.addAnother();
        if (problem) Dom.announce(problem);
      });
      const isLocked = editor.elements.some(({ locked }) => locked);
      foot.replaceChildren(action('Duplicate', 'duplicate', { id: 'duplicate' }), action('Delete', 'delete', { id: 'delete', disabled: isLocked }), ...another, done);
    }

    function lockedNote(text) {
      const unlock = button('Unlock', { class: 'button small' });
      unlock.addEventListener('click', () => hooks.onAct('lock'));
      return make('div', { class: 'locked-note' }, make('span', {}, text), unlock);
    }

    function buildPathTools() {
      const edit = button('Edit points', { class: 'button', id: 'edit-points', 'aria-pressed': 'false' });
      const smooth = button('Make smooth', { class: 'button small' });
      const remove = button('Delete point', { class: 'button small' });
      edit.addEventListener('click', () => hooks.onPoints(tool.mode !== 'points'));
      smooth.addEventListener('click', () => hooks.onPoint('smooth'));
      remove.addEventListener('click', () => hooks.onPoint('remove'));
      const hint = make('p', { class: 'note hint' }, 'Drag the points. Double-click a point to make it smooth or a corner, or the outline to add one.');
      const more = make('div', { class: 'point-tools' }, hint, smooth, remove);
      pathTools = { edit, smooth, remove, more };
      return make('div', { class: 'path-tools' }, edit, more);
    }

    function buildEdit(element, about) {
      const handlers = (key) => ({
        onInput(value, opacity) {
          isTakingInput = true;
          try {
            const problem = editor.change(key, value, opacity);
            if (problem) Dom.announce(problem);
          } finally {
            isTakingInput = false;
          }
        },
        onEnd: () => editor.endStep(),
        getBox: () => (editor.element && SvgGeom.localBounds(editor.element, { hidden: true, measureText: hooks.measureText })) ?? { x: 0, y: 0, width: 1, height: 1 },
        onHandles: (isOn) => hooks.onHandles(key, isOn),
      });
      const parts = build(about, handlers);
      if (element.type === 'path') parts.unshift(buildPathTools());
      const place = make('details', { class: 'more-fields arrange-one' }, make('summary', {}, 'Arrange'), arrange.node);
      place.open = isArrangeOpen;
      place.addEventListener('toggle', () => (isArrangeOpen = place.open));
      const group = make('fieldset', { disabled: element.locked, 'aria-label': 'Fields' }, ...parts, place);
      body.replaceChildren(...(element.locked ? [lockedNote('This shape is locked.')] : []), group);
      buildFoot(element, about.kind === 'other' || about.kind === 'slanted' ? element.type : about.kind);
    }

    function buildSeveral() {
      const locked = editor.elements.filter((one) => one.locked).length;
      body.replaceChildren(
        ...(locked ? [lockedNote(locked === 1 ? 'One of them is locked.' : `${locked} of them are locked.`)] : []),
        make('h3', { class: 'panel-title' }, 'Arrange'),
        arrange.node,
        make('p', { class: 'note hint' }, 'They line up with each other. Group them to change them as one.'),
      );
      buildFoot(null, null);
    }

    function render() {
      const { element, elements, doc } = editor;
      const about = element && ShapeForm.read(element);
      const next = element
        ? JSON.stringify([element.id, about.fields, about.look, element.locked])
        : elements.length ? `several ${elements.map(({ locked }) => Number(locked)).join('')}` : `add ${type}`;
      const values = () => {
        if (elements.length > 1) return {};
        if (!element) return valuesFor(type);
        const { fill, stroke } = about.values;
        return { ...about.values, fill: Gradients.lookUp(fill, doc.gradients), stroke: Gradients.lookUp(stroke, doc.gradients) };
      };
      if (next !== signature) {
        const hadFocus = body.contains(document.activeElement);
        const wasAt = hadFocus && document.activeElement.dataset.field;
        const wasArranging = hadFocus && document.activeElement.dataset.arrange;
        const pressed = foot.contains(document.activeElement) && document.activeElement.id;
        signature = next;
        fields = new Map();
        pathTools = null;
        if (element) buildEdit(element, about);
        else if (elements.length) buildSeveral();
        else buildAdd();
        isTakingInput = false;
        showValues(values());
        if (hadFocus && fields.has(wasAt)) fields.get(wasAt).input.focus();
        if (wasArranging) arrange.node.querySelector(`[data-arrange="${wasArranging}"]`).focus();
        // The same button of the next shape, or the main one.
        if (pressed) (foot.querySelector(`#${pressed}`) ?? mainButton()).focus();
        isNew = true;
        startAtTop();
      } else if (!isTakingInput) showValues(values());
      else {
        const active = document.activeElement.dataset.field?.replace(/(Picker|Other)$/, '');
        const now = values();
        for (const [key, field] of fields) if (key !== active) field.show(now[key]);
      }
      arrange.render();
      if (element) title.textContent = ShapeForm.labelOf(element);
      else if (elements.length) title.textContent = `${elements.length} shapes`;
      else panel.querySelector('#example').hidden = doc.children.length > 0;
      showTool(tool);
    }

    // What the preview is used for: { mode, paint, count } with the number of
    // points of a new path, and { isChosen, isSmooth } about the point in use.
    function showTool(next) {
      tool = next;
      const { mode, paint, count = 0, isChosen = false, isSmooth = false } = tool;
      const add = foot.querySelector('#add-shape');
      if (add) add.disabled = type === 'path' && count < 2;
      if (pathTools) {
        const { edit, smooth, remove, more } = pathTools;
        const isOn = mode === 'points';
        edit.setAttribute('aria-pressed', String(isOn));
        more.hidden = !isOn;
        smooth.disabled = remove.disabled = !isChosen;
        smooth.textContent = isSmooth ? 'Make corner' : 'Make smooth';
      }
      for (const key of ['fill', 'stroke']) fields.get(key)?.showHandles(mode === 'gradient' && paint === key);
    }

    // A panel in a tab that is not shown can't be scrolled yet.
    function startAtTop() {
      if (!isNew || !body.offsetParent) return;
      body.scrollTop = 0;
      isNew = false;
    }

    return {
      render,
      showTool,
      startAtTop,
      get isDrawing() {
        return type === 'path' && !editor.ids.length;
      },
      isInField: (key, node) => fields.get(key)?.node.contains(node) ?? false,
      // The path that was drawn, with the look of the fields.
      addPath: (d, isSelecting) => addShape('path', { ...valuesFor('path'), d }, { isSelecting }),
      stopDrawing() {
        type = 'rect';
        render();
        hooks.onType();
      },
    };
  }

  return { create };
})();
