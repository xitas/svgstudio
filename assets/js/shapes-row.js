'use strict';

// The shapes as chips in their order, the last one in front, with a menu for
// each. A group can be opened to show its shapes below it. On phones they are a
// list.
const ShapesRow = (() => {
  const { make } = Dom;
  const DRAG_START = 5;
  const LONG_PRESS_MS = 500;
  const ICONS = {
    hidden: 'M4 4l16 16M9.5 5.4A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6 7.5A16 16 0 0 0 2.5 12S6 19 12 19a9.5 9.5 0 0 0 4-.9',
    locked: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
    grip: 'M5 8h14M5 12h14M5 16h14',
    open: 'M9 6l6 6-6 6',
  };
  const isMac = /Mac|iP/.test(navigator.platform);
  const keys = (key) => (isMac ? `⌘${key}` : `Ctrl+${key}`);
  // [action, label, key, whether it is there]
  const ACTIONS = [
    // For fingers, which have no Shift key.
    ['toggle', (_, editor, id) => (editor.ids.includes(id) ? 'Remove from selection' : 'Add to selection'), '', (_, editor) => editor.ids.length > 0],
    ['forward', () => 'Bring forward', keys(']')],
    ['back', () => 'Send back', keys('[')],
    ['front', () => 'To front', keys('Shift+]')],
    ['bottom', () => 'To back', keys('Shift+[')],
    ['duplicate', () => 'Duplicate', keys('D')],
    ['group', () => 'Group', keys('G'), (_, editor) => editor.ids.length > 1],
    ['ungroup', () => 'Ungroup', keys('Shift+G'), ({ type }) => type === 'group'],
    ['hide', ({ visible }) => (visible ? 'Hide' : 'Show'), ''],
    ['lock', ({ locked }) => (locked ? 'Unlock' : 'Lock'), ''],
    ['rename', () => 'Rename', 'F2'],
    ['delete', () => 'Delete', isMac ? '⌫' : 'Del'],
  ];

  function icon(name) {
    const attributes = { viewBox: '0 0 24 24', class: 'chip-icon', 'aria-hidden': 'true', focusable: 'false' };
    return Dom.svg('svg', attributes, Dom.svg('path', { d: ICONS[name] }));
  }

  // The paint that says most about a shape, as a style, or null.
  function swatchOf({ fill, stroke }, gradients) {
    const paint = Gradients.lookUp([fill, stroke].find((one) => one && one !== 'none') ?? 'none', gradients);
    if (paint === 'none') return null;
    return paint.stops ? Gradients.css(paint) : `linear-gradient(${paint}, ${paint})`;
  }

  // onAct(action, id) does everything but renaming.
  function create(list, menu, editor, { onAct }) {
    const chips = new Map(); // By id: { item, node, main, inside, element, isSelected }
    const opened = new Set(); // The ids of groups.
    let open = null; // The menu: { id, opener }
    let drag = null;
    let renaming = null;
    let cancelDragClick = false;

    // ===== Chips =====

    function createChip(id) {
      const main = make('button', { type: 'button', class: 'chip-main', 'aria-pressed': 'false' });
      const more = make('button', { type: 'button', class: 'chip-more', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, '⋯');
      const grip = make('span', { class: 'chip-grip', 'aria-hidden': 'true' }, icon('grip'));
      const twist = make('button', { type: 'button', class: 'chip-twist', 'aria-expanded': 'false', hidden: true }, icon('open'));
      const node = make('div', { class: 'chip', 'data-id': id }, grip, twist, main, more);
      const item = make('li', { class: 'chip-item' }, node);
      main.addEventListener('click', ({ shiftKey, ctrlKey, metaKey }) => {
        if (!cancelDragClick) {
          if (shiftKey || ctrlKey || metaKey) editor.toggle(id);
          else editor.select(id);
        }
        cancelDragClick = false;
      });
      twist.addEventListener('click', () => {
        if (!opened.delete(id)) opened.add(id);
        // What is hidden now can't stay the place to work in.
        else if (SvgDoc.pathTo(editor.doc, editor.context).some((group) => group.id === id)) editor.select(id);
        render();
      });
      more.addEventListener('click', () => (open?.id === id ? closeMenu() : openMenu(id, more)));
      node.addEventListener('contextmenu', (event) => {
        if (renaming) return;
        event.preventDefault();
        openMenu(id, more);
      });
      return { item, node, main, more, twist, inside: null, element: null, isSelected: false };
    }

    function render() {
      const { doc, ids } = editor;
      const selected = new Set(ids);
      const kept = new Set();
      // The groups that are being worked in are marked, but not opened, as that
      // would take room from the drawing while someone clicks in it.
      const around = new Set(SvgDoc.pathTo(doc, editor.context).map(({ id }) => id));

      function itemOf(element) {
        const { id } = element;
        kept.add(id);
        if (!chips.has(id)) chips.set(id, createChip(id));
        const chip = chips.get(id);
        const isSelected = selected.has(id);
        if (chip.element !== element || chip.gradients !== doc.gradients) showElement(chip, element, doc.gradients);
        if (chip.isSelected !== isSelected) {
          chip.isSelected = isSelected;
          chip.main.setAttribute('aria-pressed', String(isSelected));
          chip.node.classList.toggle('chip-selected', isSelected);
          if (isSelected) requestAnimationFrame(() => revealIn(chip.node));
        }
        chip.node.classList.toggle('chip-around', around.has(id));
        const isOpen = element.type === 'group' && opened.has(id);
        chip.twist.setAttribute('aria-expanded', String(isOpen));
        chip.item.classList.toggle('chip-open', isOpen);
        if (isOpen) {
          chip.inside ??= make('ul', { class: 'chips-inside' });
          chip.inside.setAttribute('aria-label', `Shapes of ${ShapeForm.labelOf(element)}`);
          Dom.sync(chip.inside, element.children.map(itemOf));
        }
        Dom.sync(chip.item, isOpen ? [chip.node, chip.inside] : [chip.node]);
        return chip.item;
      }

      const focused = list.contains(document.activeElement) ? document.activeElement : null;
      Dom.sync(list, doc.children.map(itemOf));
      for (const id of chips.keys()) if (!kept.has(id)) chips.delete(id);
      if (open && !kept.has(open.id)) closeMenu(false);
      // Moving a node takes its focus away, and a deleted one can't have it.
      if (focused?.isConnected) focused.focus();
      else if (focused) (list.querySelector('.chip-main') ?? document.getElementById('stage')).focus();
    }

    function showElement(chip, element, gradients) {
      const label = ShapeForm.labelOf(element);
      const swatch = make('span', { class: 'swatch', 'aria-hidden': 'true' });
      const color = swatchOf(element, gradients);
      if (color) swatch.style.backgroundImage = color;
      else swatch.classList.add('swatch-none');
      const states = [];
      if (!element.visible) states.push(icon('hidden'), make('span', { class: 'sr-only' }, ' (hidden)'));
      if (element.locked) states.push(icon('locked'), make('span', { class: 'sr-only' }, ' (locked)'));
      const isGroup = element.type === 'group';
      chip.main.replaceChildren(...(isGroup ? [] : [swatch]), make('span', { class: 'chip-label' }, label), ...states);
      chip.twist.hidden = !isGroup;
      chip.twist.setAttribute('aria-label', `Shapes of ${label}`);
      chip.more.setAttribute('aria-label', `Actions for ${label}`);
      chip.node.classList.toggle('chip-hidden', !element.visible);
      chip.element = element;
      chip.gradients = gradients;
    }

    // The group that an element is in, or the drawing, as a list of children.
    const siblingsOf = (id) => SvgDoc.pathTo(editor.doc, id).at(-2)?.children ?? editor.doc.children;

    // Scrolls only the list, not the page around it.
    function revealIn(node) {
      const [box, view] = [node.getBoundingClientRect(), list.getBoundingClientRect()];
      if (box.top < view.top) list.scrollTop -= view.top - box.top;
      else if (box.bottom > view.bottom) list.scrollTop += box.bottom - view.bottom;
    }

    list.addEventListener('keydown', (event) => {
      cancelDragClick = false;
      const main = event.target.closest('.chip-main');
      if (!main) return;
      if (event.key === 'F2') {
        event.preventDefault();
        rename(main.parentNode.dataset.id);
        return;
      }
      const all = [...list.querySelectorAll('.chip-main')];
      const at = all.indexOf(main);
      const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (next === undefined || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      all[next]?.focus();
    });

    // ===== Renaming, in the chip =====

    function rename(id) {
      const chip = chips.get(id);
      if (!chip || renaming) return;
      const label = ShapeForm.labelOf(chip.element);
      const input = make('input', { type: 'text', class: 'chip-input', 'aria-label': `New name of ${label}`, maxlength: '100', spellcheck: 'false', autocomplete: 'off' });
      input.value = label;
      renaming = id;
      chip.main.hidden = true;
      chip.main.after(input);
      input.focus();
      input.select();
      let isOver = false;
      const finish = (isKept, returnFocus) => {
        if (isOver) return;
        isOver = true;
        renaming = null;
        const text = input.value;
        input.remove();
        chip.main.hidden = false;
        if (isKept && text.trim() !== label) editor.renameShape(id, text);
        if (returnFocus) chip.main.focus();
      };
      input.addEventListener('blur', () => finish(true, false));
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(event.key === 'Enter', true);
        }
      });
    }

    // ===== The menu =====

    function openMenu(id, opener) {
      closeMenu(false);
      const { element } = chips.get(id);
      const order = siblingsOf(id);
      const isFirst = order[0].id === id;
      const isLast = order.at(-1).id === id;
      const off = { forward: isLast, front: isLast, back: isFirst, bottom: isFirst, delete: element.locked };
      menu.replaceChildren(
        ...ACTIONS.filter(([, , , isThere]) => !isThere || isThere(element, editor)).map(([action, text, key]) => {
          const item = make('button', { type: 'button', role: 'menuitem', class: 'menu-item', tabindex: '-1', 'data-action': action, disabled: Boolean(off[action]) }, text(element, editor, id));
          if (key) item.append(make('span', { class: 'menu-key', 'aria-hidden': 'true' }, key));
          item.addEventListener('click', () => {
            closeMenu();
            if (action === 'rename') rename(id);
            else if (action === 'toggle') editor.toggle(id);
            else onAct(action, id);
          });
          return item;
        }),
      );
      menu.setAttribute('aria-label', `Actions for ${ShapeForm.labelOf(element)}`);
      menu.hidden = false;
      open = { id, opener };
      opener.setAttribute('aria-expanded', 'true');
      place(opener.getBoundingClientRect());
      menu.querySelector(':enabled').focus();
    }

    // Below the button, or above it where there is more room.
    function place(at) {
      const { offsetWidth: width, offsetHeight: height } = menu;
      const { innerWidth, innerHeight } = window;
      const below = at.bottom + 4;
      const top = below + height <= innerHeight - 8 ? below : at.top - 4 - height;
      menu.style.left = `${Math.max(8, Math.min(innerWidth - 8 - width, at.right - width))}px`;
      menu.style.top = `${Math.max(8, Math.min(innerHeight - 8 - height, top))}px`;
    }

    function closeMenu(returnFocus = true) {
      if (!open) return;
      const { opener } = open;
      open = null;
      menu.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      if (returnFocus) opener.focus();
    }

    menu.addEventListener('keydown', (event) => {
      const items = [...menu.querySelectorAll(':enabled')];
      const at = items.indexOf(document.activeElement);
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
      if (next !== undefined) items.at(next % items.length).focus();
      else if (event.key === 'Escape' || event.key === 'Tab') closeMenu();
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
    document.addEventListener('pointerdown', (event) => {
      if (open && !menu.contains(event.target) && !open.opener.contains(event.target)) closeMenu(false);
    });
    window.addEventListener('resize', () => closeMenu(false));
    list.addEventListener('scroll', () => closeMenu(false));

    // ===== Dragging to another place, and long presses =====

    // Chips move among those of the same group.
    const boxes = () => [...drag.item.parentNode.children].map((node) => node.getBoundingClientRect());

    function showPlace(index) {
      const nodes = [...drag.item.parentNode.children];
      nodes.forEach((node, i) => {
        node.classList.toggle('drop-before', i === index);
        node.classList.toggle('drop-after', index === nodes.length && i === index - 1);
      });
    }

    function endDrag() {
      if (!drag) return;
      clearTimeout(drag.timer);
      drag.node.classList.remove('chip-dragged');
      showPlace(-1);
      drag = null;
    }

    list.addEventListener('pointerdown', (event) => {
      const node = event.target.closest('.chip');
      cancelDragClick = false;
      if (!node || event.button !== 0 || renaming || event.target.closest('.chip-more, .chip-twist')) return;
      endDrag();
      const isTouch = event.pointerType === 'touch';
      const isGrip = Boolean(event.target.closest('.chip-grip'));
      drag = { node, item: node.parentNode, id: node.dataset.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, canMove: isGrip || !isTouch, isMoving: false, index: -1 };
      if (isTouch && !isGrip) {
        drag.timer = setTimeout(() => {
          const { id } = drag;
          endDrag();
          cancelDragClick = true;
          openMenu(id, chips.get(id).more);
        }, LONG_PRESS_MS);
      }
    });
    document.addEventListener('pointermove', (event) => {
      if (drag?.pointer !== event.pointerId) return;
      const { clientX, clientY } = event;
      if (!drag.isMoving) {
        if (Math.hypot(clientX - drag.x, clientY - drag.y) < DRAG_START) return;
        if (!drag.canMove) {
          endDrag(); // The finger scrolls the list.
          return;
        }
        drag.isMoving = true;
        drag.node.classList.add('chip-dragged');
      }
      const all = boxes();
      const isColumn = getComputedStyle(drag.item.parentNode).flexDirection === 'column';
      drag.index = Moves.dropIndex(all, clientX, clientY, isColumn);
      showPlace(drag.index);
    });
    document.addEventListener('pointerup', (event) => {
      if (drag?.pointer !== event.pointerId) return;
      const { id, isMoving, index } = drag;
      endDrag();
      if (!isMoving) return;
      cancelDragClick = true;
      const order = siblingsOf(id);
      const from = order.findIndex((element) => element.id === id);
      const to = Moves.indexWithout(from, index);
      if (to === from) return;
      editor.moveTo(id, to);
      Dom.announce(`Moved to place ${to + 1} of ${order.length}`);
    });
    document.addEventListener('pointercancel', endDrag);
    document.addEventListener('keydown', (event) => event.key === 'Escape' && endDrag());

    return { render, rename };
  }

  return { create };
})();
