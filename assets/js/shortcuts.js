'use strict';

// The list of keyboard shortcuts, for Windows and Linux and for the Mac.
const Shortcuts = (() => {
  const { make } = Dom;
  const isMac = /Mac|iP/.test(navigator.platform);

  // "+" joins keys, and a space is a word between them. Ctrl, Alt and Shift have
  // signs of their own on a Mac.
  const LIST = [
    ['Undo', 'Ctrl+Z'],
    ['Redo', 'Ctrl+Shift+Z', 'Ctrl+Y'],
    ['Save the drawing', 'Ctrl+S'],
    ['Copy a share link', 'Alt+L'],
    ['Select all shapes', 'Ctrl+A'],
    ['Duplicate', 'Ctrl+D'],
    ['Delete', 'Delete', 'Backspace'],
    ['Group', 'Ctrl+G'],
    ['Ungroup', 'Ctrl+Shift+G'],
    ['Forward or back', 'Ctrl+]', 'Ctrl+['],
    ['To the front or the back', 'Ctrl+Shift+]', 'Ctrl+Shift+['],
    ['Next or previous shape', 'Tab', 'Shift+Tab'],
    ['Move by 1 or by 10', 'Arrow keys', 'Shift+Arrow keys'],
    ['Go into a group, or to the points of a path', 'Enter'],
    ['Leave a group, deselect, or cancel a drag', 'Esc'],
    ['Finish a path', 'Enter'],
    ['Zoom', 'Ctrl+Wheel'],
    ['Keep proportions, or turn by 15°', 'Shift+Drag'],
    ['Resize from the center', 'Alt+Drag'],
    ['Drag without snapping', 'Ctrl+Drag', 'Alt+Drag'],
    ['This list', '?'],
    ['Close a dialog or menu', 'Esc'],
  ];
  const MAC = { Ctrl: '⌘', Alt: '⌥', Shift: '⇧', Backspace: '⌫' };
  // These are the Control key on a Mac too, or another key there.
  const MAC_ONLY = { 'Drag without snapping': ['Control+Drag', '⌥+Drag'], Redo: ['⌘+⇧+Z'], Delete: ['⌫'] };

  const keysOf = (text, names = {}) => text.split('+').flatMap((key, i) => [...(i ? [' + '] : []), make('kbd', {}, names[key] ?? key)]);
  const cell = (all, names) => make('td', {}, ...all.flatMap((text, i) => [...(i ? [' or '] : []), make('span', { class: 'keys' }, ...keysOf(text, names))]));

  function table() {
    const head = make('tr', {}, ...['Action', 'Windows and Linux', 'Mac'].map((text) => make('th', { scope: 'col' }, text)));
    const rows = LIST.map(([action, ...keys]) => make('tr', {}, make('th', { scope: 'row' }, action), cell(keys), cell(MAC_ONLY[action] ?? keys, MAC)));
    return make('table', { class: 'shortcuts' }, make('thead', {}, head), make('tbody', {}, ...rows));
  }

  const notes = () => [
    make('p', { class: 'note' }, 'Keys for shapes work while the drawing or the list of shapes is in use. ? doesn’t work while you type, and on a Mac neither does ⌥ + L, which types a character there.'),
    make('p', { class: 'note' }, 'In some languages, Firefox uses Alt + L for one of its menus. Copy the share link from the ⋯ menu there.'),
  ];

  return { isMac, create: () => [table(), ...notes()] };
})();
