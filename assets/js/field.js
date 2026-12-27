'use strict';

// One field of a form with its label and its problem. It checks what is typed
// with ShapeForm, tells only values that can be used, and otherwise says why.
const Field = (() => {
  const { FIELDS } = ShapeForm;
  const { make } = Dom;

  const CHOICES = {
    linecap: { butt: 'Flat', round: 'Round', square: 'Square' },
    linejoin: { miter: 'Sharp', round: 'Round', bevel: 'Cut off' },
    fontWeight: { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 900: 'Black' },
    anchor: { start: 'Start', middle: 'Middle', end: 'End' },
  };
  // Families that are on nearly every device, or for which each has its own.
  const FONTS = {
    'Sans serif': 'sans-serif', Serif: 'serif', Monospace: 'monospace', 'Of the system': 'system-ui, sans-serif',
    Arial: 'Arial, Helvetica, sans-serif', Verdana: 'Verdana, Geneva, sans-serif', Tahoma: 'Tahoma, Geneva, sans-serif',
    'Trebuchet MS': '"Trebuchet MS", Helvetica, sans-serif', Georgia: 'Georgia, serif', 'Times New Roman': '"Times New Roman", Times, serif',
    'Courier New': '"Courier New", Courier, monospace',
  };
  const OTHER = 'other';
  const WIDE = new Set(['content', 'fontFamily']);
  const SHORT = { fillOpacity: 'Opacity %', strokeOpacity: 'Opacity %' }; // Next to the color.
  const HINTS = { dasharray: 'e.g. 6 4' };
  const KINDS = { color: 'Color', gradient: 'Gradient', none: 'None' };

  let made = 0; // Makes ids.

  // Radio buttons that look like one control. onChoose(value) hears of a click.
  function segmented(label, choices, onChoose) {
    const name = `choice-${++made}`;
    const radios = Object.entries(choices).map(([value, text]) => {
      const radio = make('input', { type: 'radio', name, value });
      radio.addEventListener('change', () => onChoose(value));
      return [radio, make('label', {}, radio, make('span', {}, text))];
    });
    return {
      node: make('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label }, ...radios.map(([, node]) => node)),
      show(value) {
        for (const [radio] of radios) radio.checked = radio.value === value;
      },
    };
  }

  // A text, a number, a choice or the text of a color. onInput(value, opacity)
  // gets every valid value, onEnd() is called when the person is done with it.
  function plain(key, { onInput, onEnd }) {
    const { label, kind = 'number', min } = FIELDS[key];
    const id = `field-${++made}`;
    const problem = make('p', { class: 'field-problem', id: `${id}-problem`, hidden: true });
    const choices = CHOICES[key];
    let shown; // The value that the field shows.

    const common = { id, 'aria-describedby': problem.id, 'data-field': key };
    const quiet = { spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' };
    let input;
    if (choices) input = make('select', common, ...Object.entries(choices).map(([value, text]) => make('option', { value }, text)));
    else if (key === 'content') input = make('textarea', { ...common, ...quiet, rows: '2' });
    else {
      // Phones show digits only, which have no minus sign on some.
      const inputmode = kind === 'number' && min >= 0 ? 'decimal' : false;
      input = make('input', { ...common, ...quiet, type: 'text', inputmode, placeholder: HINTS[key] ?? false });
    }

    function setProblem(text) {
      problem.textContent = text;
      problem.hidden = !text;
      input.setAttribute('aria-invalid', String(Boolean(text)));
    }

    // #ff88 is a color with some transparency, but also the start of #ff8800. So
    // it only gets its transparency when the person is done.
    const isUnfinished = () => kind === 'paint' && /^#[\da-f]{4}$/i.test(input.value.trim());

    function take({ isDone = false } = {}) {
      const { value, opacity, problem: found = '' } = ShapeForm.parse(key, input.value);
      setProblem(found);
      if (found) return;
      shown = value;
      onInput(value, isDone || !isUnfinished() ? opacity : undefined);
    }

    input.addEventListener(choices ? 'change' : 'input', () => take());
    input.addEventListener('change', () => {
      if (isUnfinished()) take({ isDone: true });
      onEnd();
    });
    if (kind === 'number' && !choices) {
      input.addEventListener('keydown', (event) => {
        const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        const number = Number(input.value);
        if (!direction || !input.value.trim() || Number.isNaN(number)) return;
        event.preventDefault();
        const { max } = FIELDS[key];
        // A line height of 10 more would be a lot.
        const by = max <= 10 ? 0.1 : 1;
        const next = Math.min(max, Math.max(min, number + direction * by * (event.shiftKey ? 10 : 1)));
        input.value = String(Moves.tidy(next));
        take();
      });
    }

    function show(value) {
      shown = value;
      const text = ShapeForm.format(key, value);
      // A weight from a file can be any number.
      if (choices && !choices[text] && ![...input.options].some((option) => option.value === text)) input.append(make('option', { value: text }, text));
      input.value = text;
      setProblem('');
    }
    // Leaving a field shows its value again, without what couldn't be used.
    input.addEventListener('blur', () => show(shown));

    const labelNode = make('label', { for: id }, SHORT[key] ?? label);
    if (SHORT[key]) input.setAttribute('aria-label', label);
    return {
      node: make('div', { class: WIDE.has(key) ? 'field field-wide' : 'field' }, labelNode, input, problem),
      input,
      labelNode,
      problem,
      show,
      take(text) {
        input.value = text;
        take();
      },
      get hasProblem() {
        return !problem.hidden;
      },
    };
  }

  // A list of fonts, with a field for the name of any other.
  function font(key, { onInput, onEnd }) {
    const other = plain(key, { onInput, onEnd });
    const known = Object.entries(FONTS).map(([name, stack]) => [name, ShapeForm.parse(key, stack).value]);
    const id = `field-${++made}`;
    const select = make('select', { id, 'data-field': key }, ...known.map(([name, value]) => make('option', { value }, name)), make('option', { value: OTHER }, 'Other…'));
    other.input.setAttribute('aria-label', 'Name of the font');
    other.input.dataset.field = `${key}Other`;
    const showOther = (isShown) => {
      other.input.hidden = !isShown;
      if (!isShown) other.problem.hidden = true;
    };
    select.addEventListener('change', () => {
      showOther(select.value === OTHER);
      if (select.value === OTHER) {
        other.input.focus();
        other.input.select();
        return;
      }
      other.show(select.value);
      onInput(select.value);
      onEnd();
    });
    return {
      node: make('div', { class: 'field field-wide' }, make('label', { for: id }, FIELDS[key].label), select, other.input, other.problem),
      input: select,
      show(value) {
        const isKnown = known.some(([, one]) => one === value);
        select.value = isKnown ? value : OTHER;
        other.show(value);
        showOther(!isKnown);
      },
      get hasProblem() {
        return other.hasProblem;
      },
    };
  }

  // A color with a picker, a gradient, or none. `paints` lists what there is to
  // choose from. getBox() is the box of the shape, and onHandles(isOn) shows the
  // gradient's handles on it, where there is a shape.
  function paint(key, { onInput, onEnd, paints = Object.keys(KINDS), label = FIELDS[key].label, getBox, onHandles }) {
    let kind = 'color';
    let lastColor = '#000000'; // To go back to.
    let lastGradient = null;
    let gradients = null;

    const text = plain(key, { onInput: take, onEnd });
    text.labelNode.textContent = SHORT[key] ?? label;
    const picker = make('input', { type: 'color', 'aria-label': `Choose the ${label.toLowerCase().replace(/ color$/, '')} color`, 'data-field': `${key}Picker` });
    picker.addEventListener('input', () => text.take(picker.value));
    picker.addEventListener('change', () => onEnd());
    const kinds = segmented(`Kind of ${label.toLowerCase()}`, Object.fromEntries(paints.map((one) => [one, KINDS[one]])), choose);
    const row = make('div', { class: 'paint-row' }, picker, text.input);
    const head = make('div', { class: 'paint-head' }, text.labelNode, ...(paints.length > 1 ? [kinds.node] : []));
    const node = make('div', { class: 'field paint' }, head, row, text.problem);

    function display(value) {
      kind = value.stops ? 'gradient' : value === 'none' ? 'none' : 'color';
      if (kind === 'color') lastColor = value;
      if (kind === 'gradient') {
        lastGradient = value;
        lastColor = value.stops[0].color;
        if (!gradients) {
          gradients = GradientEditor.create({ label, onInput: take, onEnd, getBox, onHandles });
          node.append(gradients.node);
        }
        gradients.show(value);
      }
      if (gradients) gradients.node.hidden = kind !== 'gradient';
      picker.value = lastColor;
      row.hidden = kind !== 'color';
      kinds.show(kind);
      node.classList.toggle('paint-none', kind === 'none');
    }

    function take(value, opacity) {
      const isHidden = value === 'none' && document.activeElement === text.input;
      display(value);
      if (isHidden) kinds.node.querySelector(':checked').focus();
      onInput(value, opacity);
    }

    function choose(chosen) {
      if (chosen === 'gradient') {
        take(lastGradient ?? Gradients.fromColor(lastColor));
        onHandles?.(true);
      } else {
        if (chosen === 'color') text.show(lastColor);
        take(chosen === 'color' ? lastColor : 'none');
      }
      onEnd();
    }

    return {
      node,
      input: text.input,
      show(value) {
        display(value);
        text.show(kind === 'color' ? value : lastColor);
      },
      showHandles: (isOn) => gradients?.showHandles(isOn),
      get hasProblem() {
        return kind === 'color' && text.hasProblem;
      },
    };
  }

  function create(key, handlers) {
    if (key === 'fontFamily') return font(key, handlers);
    return FIELDS[key].kind === 'paint' ? paint(key, handlers) : plain(key, handlers);
  }

  return { create, segmented };
})();
