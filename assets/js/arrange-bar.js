'use strict';

// The buttons that line up, distribute, mirror and group the selected shapes.
const ArrangeBar = (() => {
  const { make } = Dom;
  const isMac = /Mac|iP/.test(navigator.platform);
  const key = (name) => (isMac ? `⌘${name.replace('Shift+', '⇧')}` : `Ctrl+${name}`);

  // [action, label, icon, the shapes it needs]
  const BUTTONS = [
    ['align-left', 'Align left', 'M4 3v18M8 7h12M8 17h7', 1],
    ['align-center', 'Align centers', 'M12 3v18M5 7h14M8 17h8', 1],
    ['align-right', 'Align right', 'M20 3v18M4 7h12M9 17h7', 1],
    ['align-top', 'Align top', 'M3 4h18M7 8v12M17 8v7', 1],
    ['align-middle', 'Align middles', 'M3 12h18M7 5v14M17 8v8', 1],
    ['align-bottom', 'Align bottom', 'M3 20h18M7 4v12M17 9v7', 1],
    ['distribute-x', 'Distribute horizontally', 'M4 4v16M20 4v16M10 8h4v8h-4z', 3],
    ['distribute-y', 'Distribute vertically', 'M4 4h16M4 20h16M8 10h8v4H8z', 3],
    ['flip-x', 'Flip horizontally', 'M12 3v2M12 8v3M12 14v3M12 20v1M8.5 7v10H3zM15.5 7v10H21z', 1],
    ['flip-y', 'Flip vertically', 'M3 12h2M8 12h3M14 12h3M20 12h1M7 8.5h10V3zM7 15.5h10V21z', 1],
    ['group', `Group (${key('G')})`, 'M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M7 7h6v6H7zM11 13v4h6v-6h-4', 1],
    ['ungroup', `Ungroup (${key('Shift+G')})`, 'M4 4h8v8H4zM15 12h5v8h-8v-5', 1],
  ];

  function create(editor, { onAct }) {
    const buttons = BUTTONS.map(([action, label, path, least]) => {
      const attributes = { viewBox: '0 0 24 24', class: 'line-icon', 'aria-hidden': 'true', focusable: 'false' };
      const node = make('button', { type: 'button', class: 'icon-button', 'data-arrange': action, 'aria-label': label.replace(/ \(.*/, ''), title: label }, Dom.svg('svg', attributes, Dom.svg('path', { d: path })));
      node.addEventListener('click', () => onAct(action));
      return { node, action, least };
    });

    function render() {
      const free = editor.elements.filter(({ locked }) => !locked);
      const hasGroup = free.some(({ type }) => type === 'group');
      for (const { node, action, least } of buttons) {
        // One that has the focus keeps it, although it does nothing now.
        node.setAttribute('aria-disabled', String(free.length < least || (action === 'ungroup' && !hasGroup)));
      }
    }
    render();
    return { node: make('div', { class: 'arrange', role: 'group', 'aria-label': 'Arrange' }, ...buttons.map(({ node }) => node)), render };
  }

  return { create };
})();
