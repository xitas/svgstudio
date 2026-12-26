'use strict';

// The code of the drawing, a line for each element, with those of the selected
// shape highlighted. A click on a line selects its shape.
const CodePanel = (() => {
  const { $, make } = Dom;
  const LONGEST = 2000; // A line of a megabyte would make the page slow.

  function sizeText(bytes) {
    if (bytes < 1000) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
    return bytes < 1e6 ? `${(bytes / 1000).toFixed(1)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
  }

  const shorten = (text) => (text.length <= LONGEST ? text : `${text.slice(0, LONGEST)}… (${sizeText(text.length - LONGEST)} more)`);

  // options() returns those for SvgWrite.
  function create(editor, { options }) {
    const code = $('code');
    const lines = []; // { node, text, id }
    let selected = null;
    let frame = 0;
    let isShown = false;

    const text = () => SvgWrite.toSvg(editor.doc, options());

    function renderNow() {
      frame = 0;
      const { pretty } = options();
      const parts = SvgWrite.toParts(editor.doc, options());
      code.classList.toggle('code-minified', !pretty);
      const nodes = parts.map(({ text: part, ids }, index) => {
        const id = ids[0] ?? null;
        const line = (lines[index] ??= { node: make('span', { class: 'code-line' }), text: null, id: null, isOn: false });
        if (line.text !== part) line.node.textContent = shorten(part);
        if (line.id !== id) {
          if (id) line.node.dataset.id = id;
          else delete line.node.dataset.id;
        }
        const isOn = id !== null && id === editor.selected;
        if (line.isOn !== isOn) line.node.classList.toggle('code-selected', isOn);
        Object.assign(line, { text: part, id, isOn });
        return line.node;
      });
      lines.length = parts.length;
      Dom.sync(code, nodes);
      $('code-size').textContent = sizeText(new TextEncoder().encode(SvgWrite.joinParts(parts, options())).length);
      if (selected !== editor.selected) {
        selected = editor.selected;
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

    code.addEventListener('click', (event) => {
      const line = event.target.closest('.code-line');
      // Not after marking a part of the text.
      if (!line || !window.getSelection().isCollapsed) return;
      editor.select(line.dataset.id ?? null);
    });
    $('copy-code').addEventListener('click', async ({ currentTarget }) => {
      Dom.flash(currentTarget, (await Dom.copy(text())) ? 'Copied' : 'Copying failed');
    });

    return { render, show, text };
  }

  return { create, sizeText };
})();
