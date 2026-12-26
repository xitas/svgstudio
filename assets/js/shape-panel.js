'use strict';

// The left column: the fields of a new shape, or of the selected one, which
// they change while typing.
const ShapePanel = (() => {
  const { FIELDS, LABELS } = ShapeForm;
  const { make, button } = Dom;

  const CHOICES = {
    linecap: { butt: 'Flat', round: 'Round', square: 'Square' },
    linejoin: { miter: 'Sharp', round: 'Round', bevel: 'Cut off' },
    fontWeight: { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 900: 'Black' },
  };
  const MORE = ['dasharray', 'linecap', 'linejoin'];
  const WIDE = new Set(['content', 'fontFamily']);
  const SHORT = { fillOpacity: 'Opacity %', strokeOpacity: 'Opacity %' }; // Next to the color.
  const HINTS = { dasharray: 'e.g. 6 4' };

  let made = 0; // Makes ids.

  // One field with its label and its problem. onInput(value, opacity) gets every
  // valid value, onEnd() is called when the person is done with it.
  function createField(key, { onInput, onEnd }) {
    const { label, kind = 'number', min } = FIELDS[key];
    const id = `field-${++made}`;
    const problem = make('p', { class: 'field-problem', id: `${id}-problem`, hidden: true });
    const choices = CHOICES[key];
    const isPaint = kind === 'paint';
    let shown; // The value that the field shows.
    let last = '#000000'; // The color to go back to after None.

    const common = { id, 'aria-describedby': problem.id, 'data-field': key };
    let input;
    if (choices) input = make('select', common, ...Object.entries(choices).map(([value, text]) => make('option', { value }, text)));
    else {
      input = make('input', {
        ...common,
        type: 'text',
        // Phones show digits only, which have no minus sign on some.
        inputmode: kind === 'number' && min >= 0 ? 'decimal' : false,
        placeholder: HINTS[key] ?? false,
        spellcheck: 'false',
        autocomplete: 'off',
        autocapitalize: 'off',
      });
    }

    function setProblem(text) {
      problem.textContent = text;
      problem.hidden = !text;
      input.setAttribute('aria-invalid', String(Boolean(text)));
    }

    // Returns whether what is typed can be used.
    function take() {
      const { value, opacity, problem: found = '' } = ShapeForm.parse(key, input.value);
      setProblem(found);
      if (found) return false;
      shown = value;
      if (isPaint) showPaint(value);
      onInput(value, opacity);
      return true;
    }

    input.addEventListener(choices ? 'change' : 'input', take);
    input.addEventListener('change', () => onEnd());
    if (kind === 'number' && !choices) {
      input.addEventListener('keydown', (event) => {
        const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        const number = Number(input.value);
        if (!direction || !input.value.trim() || Number.isNaN(number)) return;
        event.preventDefault();
        const { max } = FIELDS[key];
        const next = Math.min(max, Math.max(min, number + direction * (event.shiftKey ? 10 : 1)));
        input.value = String(Moves.tidy(next));
        take();
      });
    }

    // A color has a picker and a check box for None as well.
    let picker;
    let none;
    function showPaint(value) {
      const isColor = typeof value === 'string' && value !== 'none';
      if (isColor) last = value;
      picker.value = last;
      none.checked = value === 'none';
      picker.closest('.paint').classList.toggle('paint-none', value === 'none');
      input.placeholder = value.gradient ? 'Gradient' : 'None';
    }
    const use = (value) => {
      input.value = value;
      take();
    };
    let node;
    if (isPaint) {
      picker = make('input', { type: 'color', 'aria-label': `${label} color`, 'data-field': `${key}Picker` });
      none = make('input', { type: 'checkbox', 'data-field': `${key}None` });
      picker.addEventListener('input', () => use(picker.value));
      picker.addEventListener('change', () => onEnd());
      none.addEventListener('change', () => {
        use(none.checked ? 'none' : last);
        if (none.checked) input.value = '';
        onEnd();
      });
      node = make(
        'div',
        { class: 'field paint' },
        make('div', { class: 'paint-head' }, make('label', { for: id }, label), make('label', { class: 'check' }, none, 'None')),
        make('div', { class: 'paint-row' }, picker, input),
        problem,
      );
    } else {
      node = make('div', { class: WIDE.has(key) ? 'field field-wide' : 'field' }, make('label', { for: id }, SHORT[key] ?? label), input, problem);
      if (SHORT[key]) input.setAttribute('aria-label', label);
    }

    function show(value) {
      shown = value;
      const text = isPaint && (value === 'none' || value.gradient) ? '' : ShapeForm.format(key, value);
      if (choices && !choices[text]) {
        // A weight from a file can be any number.
        if (![...input.options].some((option) => option.value === text)) input.append(make('option', { value: text }, text));
      }
      input.value = text;
      if (isPaint) showPaint(value);
      setProblem('');
    }

    // Leaving a field shows its value again, without what couldn't be used.
    input.addEventListener('blur', () => show(shown));
    return {
      node,
      input,
      show,
      get value() {
        return shown;
      },
      get hasProblem() {
        return !problem.hidden;
      },
    };
  }

  function create(panel, editor, { onExample, onAct }) {
    let signature = null; // Of the fields that are there.
    let fields = new Map();
    let isTakingInput = false; // The change comes from a field, which keeps its text.
    let type = 'rect';
    let isMoreOpen = false;
    let isNew = false; // The fields are others than when last seen.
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
    panel.append(make('div', { class: 'column-head' }, title), body, foot);

    function build(names, handlers) {
      const add = (key) => {
        const field = createField(key, handlers(key));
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

    function buildAdd() {
      title.textContent = 'Add a shape';
      const names = ShapeForm.addFields(type);
      const types = make(
        'div',
        { class: 'segmented shape-types', role: 'radiogroup', 'aria-label': 'Kind of shape' },
        ...ShapeForm.TYPES.map((one) => {
          const radio = make('input', { type: 'radio', name: 'shape-type', value: one, checked: one === type });
          radio.addEventListener('change', () => {
            type = one;
            render();
            panel.querySelector('[name="shape-type"]:checked').focus();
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
      }));
      const problem = make('p', { class: 'field-problem', id: 'add-problem', role: 'alert', hidden: true });
      const addButton = button(`Add ${LABELS[type].toLowerCase()}`, { class: 'button primary', id: 'add-shape' });
      const submit = () => {
        const wrong = [...fields.values()].find((field) => field.hasProblem);
        problem.textContent = '';
        if (wrong) {
          wrong.input.focus();
          return;
        }
        const values = valuesFor(type);
        problem.textContent = ShapeForm.problemWith(type, values) || editor.add(type, values);
        problem.hidden = !problem.textContent;
        if (problem.hidden) panel.querySelector('#done').focus();
      };
      addButton.addEventListener('click', submit);
      for (const { input } of fields.values()) {
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && input.localName === 'input') submit();
        });
      }
      body.replaceChildren(types, ...parts);
      const example = make('div', { class: 'example', id: 'example' }, button('Try an example', { class: 'button ghost', id: 'try-example' }));
      example.firstChild.addEventListener('click', onExample);
      body.append(example);
      foot.replaceChildren(problem, addButton);
    }

    // ===== Editing =====

    function buildEdit(element, names, kind) {
      const parts = build(names, (key) => ({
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
      }));
      const { id } = element;
      const group = make('fieldset', { disabled: element.locked, 'aria-label': 'Fields' }, ...parts);
      body.replaceChildren(group);
      if (element.locked) {
        const unlock = button('Unlock', { class: 'button small' });
        unlock.addEventListener('click', () => onAct('lock', id));
        body.prepend(make('div', { class: 'locked-note' }, make('span', {}, 'This shape is locked.'), unlock));
      }
      const action = (text, name, attributes) => {
        const node = button(text, attributes);
        node.addEventListener('click', () => onAct(name, id));
        return node;
      };
      const done = button('Done', { class: 'button primary', id: 'done' });
      done.addEventListener('click', () => {
        editor.select(null);
        panel.querySelector('#add-shape').focus();
      });
      // Paths and groups come from files, so there is nothing to add them with.
      const another = ShapeForm.TYPES.includes(kind) ? [button('Add another', { class: 'button small', id: 'add-another' })] : [];
      another[0]?.addEventListener('click', () => {
        const problem = editor.addAnother();
        if (problem) Dom.announce(problem);
      });
      foot.replaceChildren(
        action('Duplicate', 'duplicate', { id: 'duplicate' }),
        action('Delete', 'delete', { id: 'delete', disabled: element.locked }),
        ...another,
        done,
      );
    }

    function render() {
      const { element } = editor;
      const about = element && ShapeForm.read(element);
      const next = element ? JSON.stringify([element.id, about.fields, about.look, element.locked]) : `add ${type}`;
      if (next !== signature) {
        const hadFocus = body.contains(document.activeElement);
        const wasAt = hadFocus && document.activeElement.dataset.field;
        const pressed = foot.contains(document.activeElement) && document.activeElement.id;
        signature = next;
        fields = new Map();
        if (element) buildEdit(element, about, about.kind);
        else buildAdd();
        isTakingInput = false;
        showValues(element ? about.values : valuesFor(type));
        if (hadFocus && fields.has(wasAt)) fields.get(wasAt).input.focus();
        // The same button of the next shape, or the main one.
        if (pressed) (foot.querySelector(`#${pressed}`) ?? foot.querySelector('.primary')).focus();
        isNew = true;
        startAtTop();
      } else if (!isTakingInput) showValues(element ? about.values : valuesFor(type));
      else {
        const active = document.activeElement.dataset.field?.replace(/(Picker|None)$/, '');
        for (const [key, field] of fields) if (key !== active) field.show(about.values[key]);
      }
      if (element) title.textContent = ShapeForm.labelOf(element);
      else panel.querySelector('#example').hidden = editor.doc.children.length > 0;
    }

    // A panel in a tab that is not shown can't be scrolled yet.
    function startAtTop() {
      if (!isNew || !body.offsetParent) return;
      body.scrollTop = 0;
      isNew = false;
    }

    return { render, startAtTop };
  }

  return { create, createField };
})();
