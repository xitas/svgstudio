'use strict';

// The code of the drawing, a line for each element, with those of the selected
// shape highlighted. A click on a line selects its shape. When editing, the code
// is a text, which changes the drawing after a short pause. It is read like any
// file, and never becomes part of the page itself.
const CodePanel = (() => {
  const { $, make } = Dom;
  const BEHIND = 'The drawing has changed since; applying the code undoes that.';
  const LONGEST = 2000; // A line of a megabyte would make the page slow.

  const PAUSE_MS = 700;
  const MOST_EDITED = 1_000_000; // Characters. More make typing slow.

  const shorten = (text) => (text.length <= LONGEST ? text : `${text.slice(0, LONGEST)}… (${Dom.sizeText(text.length - LONGEST)} more)`);

  // options() returns those for SvgWrite. onEdit() is called when editing starts or
  // ends.
  function create(editor, { options, onEdit }) {
    const code = $('code');
    const lines = []; // { node, text, path, isOn }
    let selected = null;
    let frame = 0;
    let isShown = false;

    const text = () => SvgWrite.toSvg(editor.doc, options());

    function renderNow() {
      frame = 0;
      if (isEditing) {
        showDrawing();
        return;
      }
      const { pretty } = options();
      const parts = SvgWrite.toParts(editor.doc, options());
      code.classList.toggle('code-minified', !pretty);
      const chosen = new Set(editor.ids);
      const nodes = parts.map(({ text: part, ids }, index) => {
        const line = (lines[index] ??= { node: make('span', { class: 'code-line' }), text: null, path: '', isOn: false });
        if (line.text !== part) line.node.textContent = shorten(part);
        const path = ids.join(' '); // The ids that lead to the shape.
        if (line.path !== path) {
          if (path) line.node.dataset.path = path;
          else delete line.node.dataset.path;
        }
        const isOn = ids.some((id) => chosen.has(id));
        if (line.isOn !== isOn) line.node.classList.toggle('code-selected', isOn);
        Object.assign(line, { text: part, path, isOn });
        return line.node;
      });
      lines.length = parts.length;
      Dom.sync(code, nodes);
      $('code-size').textContent = Dom.sizeText(Dom.bytesOf(SvgWrite.joinParts(parts, options())));
      const now = editor.ids.join(' ');
      if (selected !== now) {
        selected = now;
        reveal();
      }
    }

    function reveal() {
      const line = lines.find(({ isOn }) => isOn);
      if (!line) return;
      const [box, view] = [line.node.getBoundingClientRect(), code.getBoundingClientRect()];
      if (box.top < view.top || box.bottom > view.bottom) code.scrollTop += box.top - view.top - Math.max(0, (view.height - box.height) / 2);
    }

    // At most once in a frame, as a drag changes the drawing more often.
    function render() {
      if (isShown) frame ||= requestAnimationFrame(renderNow);
    }

    function show(isOn) {
      if (isOn && !isShown) selected = null; // To scroll to it again.
      isShown = isOn;
      render();
    }

    // ===== Editing =====

    const field = $('code-text');
    const mark = $('code-mark');
    let isEditing = false;
    let applied = ''; // The text that the drawing was last made from, or that was made from it.
    let known = null; // The drawing that goes with it.
    let timer = null;
    let badLine = null;

    const isPending = () => isEditing && field.value !== applied;

    function say(text, { line = null, isWrong = false } = {}) {
      $('code-status').textContent = text;
      $('code-status').classList.toggle('is-wrong', isWrong);
      field.setAttribute('aria-invalid', String(isWrong));
      badLine = line;
      placeMark();
      $('code-apply').disabled = !isPending();
      $('code-discard').hidden = !isPending();
    }

    function placeMark() {
      mark.hidden = badLine === null;
      if (badLine === null) return;
      const { lineHeight, paddingTop } = getComputedStyle(field);
      mark.style.height = lineHeight;
      mark.style.top = `${parseFloat(paddingTop) + (badLine - 1) * parseFloat(lineHeight) - field.scrollTop}px`;
    }

    // Puts the code of the drawing into the text.
    function fill() {
      clearTimeout(timer);
      known = editor.doc;
      applied = CodeEdit.write(known, options());
      field.value = applied;
      applied = field.value;
      $('code-size').textContent = Dom.sizeText(Dom.bytesOf(applied));
      say('The drawing follows when you pause.');
    }

    // The drawing was changed, maybe elsewhere. Code that waits or has a mistake
    // is not thrown away for that.
    function showDrawing() {
      if (editor.doc === known) return;
      if (!isPending()) fill();
      else if (!$('code-status').textContent.endsWith(BEHIND)) say(`${$('code-status').textContent} ${BEHIND}`, { line: badLine, isWrong: badLine !== null });
    }

    // Makes the drawing from the text. Returns whether it could.
    function apply() {
      clearTimeout(timer);
      if (!isPending()) return true;
      const text = field.value;
      const { doc, summary, error, line } = CodeEdit.read(text, editor.doc, options());
      if (error) {
        say(error, { line, isWrong: true });
        return false;
      }
      applied = text;
      known = doc;
      if (doc !== editor.doc) editor.update(doc);
      $('code-size').textContent = Dom.sizeText(Dom.bytesOf(text));
      say(summary || 'Applied.');
      return true;
    }

    function showLine() {
      if (badLine === null) return;
      const start = field.value.split('\n').slice(0, badLine - 1).join('\n').length + (badLine > 1 ? 1 : 0);
      field.focus();
      field.setSelectionRange(start, start);
      field.scrollTop = (badLine - 3) * parseFloat(getComputedStyle(field).lineHeight);
      placeMark();
    }

    function edit(isOn) {
      if (isOn === isEditing) return;
      if (isOn && CodeEdit.write(editor.doc, options()).length > MOST_EDITED) {
        Dom.flash($('code-edit'), 'Too long to edit');
        return;
      }
      apply();
      clearTimeout(timer);
      isEditing = isOn;
      $('code-edit').setAttribute('aria-pressed', String(isOn));
      $('code-editor').hidden = !isOn;
      code.hidden = $('code-settings').hidden = isOn;
      selected = null;
      onEdit();
      if (isOn) {
        fill();
        field.scrollTop = field.scrollLeft = 0;
        field.setSelectionRange(0, 0);
        field.focus();
      } else render();
    }

    field.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(apply, PAUSE_MS);
      $('code-apply').disabled = !isPending();
      $('code-discard').hidden = !isPending();
      if (badLine !== null) placeMark();
    });
    // Going to Discard is no reason to use the text that it throws away.
    field.addEventListener('blur', ({ relatedTarget }) => relatedTarget !== $('code-discard') && apply());
    field.addEventListener('scroll', placeMark);
    $('code-edit').addEventListener('click', () => edit(!isEditing));
    $('code-apply').addEventListener('click', () => {
      if (!apply()) showLine();
      else field.focus();
    });
    $('code-discard').addEventListener('pointerdown', (event) => event.preventDefault()); // Some browsers don't focus it.
    $('code-discard').addEventListener('click', () => {
      fill();
      field.focus();
    });

    code.addEventListener('click', (event) => {
      const line = event.target.closest('.code-line');
      // Not after marking a part of the text.
      if (!line || !window.getSelection().isCollapsed) return;
      const path = line.dataset.path?.split(' ') ?? [];
      editor.select(editor.reachable(path) ?? path.at(-1) ?? null);
    });
    $('copy-code').addEventListener('click', async ({ currentTarget }) => {
      Dom.flash(currentTarget, (await Dom.copy(text())) ? 'Copied' : 'Copying failed');
    });

    return { render, show, text, apply, isEditing: () => isEditing };
  }

  return { create };
})();
