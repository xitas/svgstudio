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
    const lines = []; // { node, text, path, isOn }
    let selected = null;
    let frame = 0;
    let isShown = false;

    const text = () => SvgWrite.toSvg(editor.doc, options());

    function renderNow() {
      frame = 0;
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
      $('code-size').textContent = sizeText(new TextEncoder().encode(SvgWrite.joinParts(parts, options())).length);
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

    return { render, show, text };
  }

  return { create, sizeText };
})();
