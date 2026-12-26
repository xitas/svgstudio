'use strict';

// Connects the page's controls to the modules behind them.
const App = (() => {
  const PUBLIC_URL = 'https://xitas.github.io/svgstudio/';
  const SAVE_MS = 300;
  const WIDE = '(min-width: 75rem)'; // Room for the code beside the rest.
  const PHONE = '(max-width: 40rem)';
  const CODE_WIDTH = { usual: 330, min: 240, max: 800 };
  const MIN_MIDDLE = 320;

  // Another site could lay its own page over this one to catch clicks. GitHub
  // Pages can't send the header that forbids that, and a policy in the page
  // can't say it either, so inside a frame the app does not start.
  if (window.top !== window.self) {
    refuseFrame();
    return {};
  }

  const { $ } = Dom;
  const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];
  const phone = window.matchMedia(PHONE);

  function refuseFrame() {
    const message = document.createElement('p');
    message.textContent = 'SVGStudio can’t run inside another page.';
    const link = document.createElement('a');
    link.textContent = 'Open SVGStudio in its own tab';
    const { protocol, href } = window.location;
    link.href = protocol === 'file:' ? PUBLIC_URL : href.replace(/#[^]*$/, '');
    link.target = '_blank';
    link.rel = 'noopener';
    const box = document.createElement('main');
    box.className = 'framed';
    box.append(message, link);
    document.body.replaceChildren(box);
  }

  // ===== Messages above the columns =====

  function notify(text) {
    $('notice-text').textContent = text;
    $('notice').hidden = !text;
  }
  $('notice-close').addEventListener('click', () => {
    notify('');
    $('stage').focus();
  });

  // ===== The drawing on this device =====

  let hasSaveProblem = false;
  let saveTimer = null;

  function restore() {
    const saved = Settings.get('drawing');
    if (saved === null) return {};
    try {
      return { doc: SvgWrite.readProject(saved.project), name: String(saved.name).slice(0, 100) };
    } catch (error) {
      if (!(error instanceof SvgDoc.DocError)) throw error;
      notify('The drawing saved on this device can’t be read, so this is a new one.');
      return {};
    }
  }

  function save() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    const isSaved = Settings.set('drawing', { name: editor.name, project: SvgWrite.projectOf(editor.doc) });
    if (!isSaved && !hasSaveProblem) {
      notify('This drawing can’t be saved on this device: it is too big, or the browser blocks saving. Export it to keep it.');
    }
    if (isSaved && hasSaveProblem) notify('');
    hasSaveProblem = !isSaved;
  }

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_MS);
  }
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => document.hidden && save());

  // ===== Settings =====

  function codeOptions() {
    const decimals = Settings.get('decimals', 2);
    return { decimals: [0, 1, 2, 3].includes(decimals) ? decimals : 2, pretty: Settings.get('pretty', true) !== false };
  }

  const DEFAULT_GRID = 20;
  function gridOptions() {
    const size = Settings.get('grid-size', DEFAULT_GRID);
    return { isOn: Settings.get('grid', false) === true, size: size >= 0.1 && size <= 10_000 ? size : DEFAULT_GRID };
  }

  const settingFields = [...document.querySelectorAll('[data-setting]')];
  function showSettings() {
    const options = codeOptions();
    for (const field of settingFields) field.value = String(options[field.dataset.setting]);
  }
  for (const field of settingFields) {
    field.addEventListener('change', () => {
      Settings.set(field.dataset.setting, JSON.parse(field.value));
      showSettings();
      preview.render();
      code.render();
    });
  }

  function showTheme() {
    for (const button of themeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === Theme.current()));
    }
  }
  for (const button of themeButtons) {
    button.addEventListener('click', () => {
      Theme.choose(button.dataset.themeChoice);
      showTheme();
    });
  }

  // ===== The parts of the page =====

  const restored = restore();
  const editor = Editor.create({ ...restored, onChange: showChange });
  const preview = Preview.create($('stage'), editor, {
    options: codeOptions,
    grid: gridOptions,
    onZoom: showZoom,
    onMode: showTool,
    onPath: (d, isSelecting) => panel.addPath(d, isSelecting),
    onLeavePen: () => panel.stopDrawing(),
    onProblem: Dom.announce,
  });
  editor.measureWith(preview.measureText);
  const panel = ShapePanel.create($('shape-panel'), editor, {
    onExample: () => editor.replace(Example.create(), Example.NAME),
    onAct: act,
    onType: chooseTool,
    onFinish: () => preview.pen.finish(),
    onPoints: (isOn) => preview.setMode(isOn ? 'points' : 'select'),
    onPoint: (action) => preview.points.act(action),
    onHandles: (key, isOn) => preview.setMode(isOn ? 'gradient' : 'select', isOn ? key : null),
    measureText: preview.measureText,
  });
  const arrange = ArrangeBar.create(editor, { onAct: act });
  $('menu-arrange').append(arrange.node);
  const shapes = ShapesRow.create($('chips'), $('chip-menu'), editor, { onAct: act });
  const code = CodePanel.create(editor, { options: codeOptions });

  // The pen is in use while a new path is chosen in the panel.
  function chooseTool() {
    if (panel.isDrawing !== (preview.mode === 'pen')) preview.setMode(panel.isDrawing ? 'pen' : 'select');
  }

  function showTool() {
    const { pen, points, mode, paint } = preview;
    panel.showTool({ mode, paint, count: pen.count, isChosen: points.isChosen, isSmooth: points.isSmooth });
    showHistory();
  }

  // The handles of a gradient are there while its fields are in use. The drawing
  // has them, and zooming helps to reach them, so those don't count as leaving.
  // Clicks count as well, as some browsers give a clicked button no focus. A press
  // on a label or a gap gives it to the main part of the page, which says nothing:
  // the click tells where it was.
  function leaveGradient({ type, target }) {
    if (type === 'focusin' && target === $('main')) return;
    if (preview.mode !== 'gradient' || panel.isInField(preview.paint, target)) return;
    if (target instanceof Element && target.closest('#stage, .zoom')) return;
    preview.setMode('select');
  }
  for (const type of ['focusin', 'click']) document.addEventListener(type, leaveGradient);

  const short = (value) => String(Math.round(value * 100) / 100);

  function showChange(what) {
    if (what.doc) {
      preview.render();
      showCanvas();
    } else if (what.selection) preview.renderOverlay();
    if (what.doc || what.selection) {
      panel.render();
      chooseTool();
      showTool();
      shapes.render();
      arrange.render();
      code.render();
      showList();
      showGroup();
    }
    if (what.selection) {
      preview.reveal();
      announceSelection();
    }
    if (what.name) showName();
    showHistory();
    if (what.doc || what.name) saveSoon();
  }

  function announceSelection() {
    const { elements } = editor;
    const box = editor.boxOf();
    const size = box ? `, ${Math.round(box.width)} by ${Math.round(box.height)}` : '';
    Dom.announce(elements.length ? `${nameOf(elements)} selected${size}` : 'Nothing selected');
  }

  const nameOf = (elements) => (elements.length === 1 ? ShapeForm.labelOf(elements[0]) : `${elements.length} shapes`);

  // Says which group is being worked in.
  function showGroup() {
    const { context } = editor;
    $('group-bar').hidden = context === null;
    $('canvas-line').hidden = context !== null;
    if (context !== null) $('group-text').textContent = `Inside “${ShapeForm.labelOf(SvgDoc.find(editor.doc, context))}”`;
  }
  $('group-leave').addEventListener('click', () => {
    editor.leave();
    $('stage').focus();
  });

  function showHistory() {
    const canUndo = editor.canUndo || preview.pen.count > 0;
    if ((document.activeElement === $('undo') && !canUndo) || (document.activeElement === $('redo') && !editor.canRedo)) $('stage').focus();
    $('undo').disabled = !canUndo;
    $('redo').disabled = $('menu-redo').disabled = !editor.canRedo;
  }

  function showName() {
    if (document.activeElement !== $('document-name')) $('document-name').value = editor.name;
    document.title = editor.name === Editor.UNTITLED ? 'SVGStudio' : `${editor.name} – SVGStudio`;
  }

  function showList() {
    const { length } = editor.doc.children;
    $('shapes-note').textContent = length > 1 ? 'The last one is in front' : length ? '' : 'None yet';
  }

  function act(action, id) {
    if (id && !editor.ids.includes(id)) editor.select(id);
    const { elements } = editor;
    if (!elements.length) return;
    const problem = editor.act(action);
    if (problem) notify(problem);
    else if (action === 'delete') Dom.announce(`${nameOf(elements)} deleted`);
    else if (/^(align|distribute|flip)/.test(action)) Dom.announce(`${nameOf(elements)}: done`);
  }

  // During a drag this cancels it, and while a path is drawn it takes back the
  // last point.
  const undo = () => preview.cancel() || preview.pen.undo() || editor.undo();

  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', editor.redo);
  $('menu-redo').addEventListener('click', () => {
    editor.redo();
    if (!editor.canRedo) openMenu(false);
  });

  const nameField = $('document-name');
  nameField.addEventListener('input', () => editor.rename(nameField.value));
  nameField.addEventListener('blur', () => (nameField.value = editor.name));
  nameField.addEventListener('keydown', (event) => event.key === 'Enter' && nameField.blur());

  // ===== The canvas line and the zoom =====

  const gridField = Field.create('gridSize', {
    onInput(value) {
      Settings.set('grid-size', value);
      preview.renderGrid();
    },
    onEnd() {},
  });
  $('grid').addEventListener('click', () => {
    Settings.set('grid', !gridOptions().isOn);
    showGrid();
  });
  function showGrid() {
    $('grid').setAttribute('aria-pressed', String(gridOptions().isOn));
    gridField.show(gridOptions().size);
    preview.renderGrid();
  }

  const pageFields = Object.fromEntries(
    [['width', 'canvasWidth'], ['height', 'canvasHeight'], ['background', 'fill']].map(([key, field]) => {
      const made = Field.create(field, {
        onInput: (value) => editor.setPage(key, value),
        onEnd: () => editor.endStep(),
        ...(key === 'background' && { paints: ['color', 'none'], label: 'Background' }),
      });
      $('canvas-form').append(made.node);
      return [key, made];
    }),
  );
  $('canvas-form').append(gridField.node);

  function showCanvas() {
    const { width, height, background } = editor.doc;
    $('document-size').textContent = `${short(width)} × ${short(height)}`;
    $('canvas-line').replaceChildren(
      `Canvas ${short(width)} × ${short(height)}`,
      Dom.make('span', { class: 'canvas-background' }, ` · background ${background === 'none' ? 'transparent' : background}`),
    );
    for (const [key, field] of Object.entries(pageFields)) {
      if (!field.node.contains(document.activeElement)) field.show(editor.doc[key]);
    }
  }
  $('canvas-line').addEventListener('click', () => {
    const isOpen = $('canvas-form').hidden;
    $('canvas-form').hidden = !isOpen;
    $('canvas-line').setAttribute('aria-expanded', String(isOpen));
  });

  const zoomButtons = [...document.querySelectorAll('[data-zoom]')];
  for (const button of zoomButtons) button.addEventListener('click', () => preview.choose(button.dataset.zoom));
  function showZoom(zoom, choice) {
    $('zoom-value').textContent = `${Math.round(zoom * 100)}%`;
    for (const button of zoomButtons) button.setAttribute('aria-pressed', String(button.dataset.zoom === choice));
  }

  // ===== The code column and the tabs of phones =====

  const wide = window.matchMedia(WIDE);
  let isCodeOpen = false;
  let codeWidth = CODE_WIDTH.usual;

  function openCode(isOpen) {
    isCodeOpen = isOpen;
    $('app').classList.toggle('code-folded', !isOpen);
    $('code-open').setAttribute('aria-expanded', String(isOpen));
    showCode();
  }
  const showCode = () => code.show(phone.matches ? $('app').dataset.tab === 'code' : isCodeOpen);

  for (const [id, isOpen] of [['code-open', true], ['code-close', false]]) {
    $(id).addEventListener('click', () => {
      openCode(isOpen);
      if (wide.matches) Settings.set('code-open', isOpen);
      $(isOpen ? 'code-close' : 'code-open').focus();
    });
  }
  const foldByWidth = () => openCode(wide.matches && Settings.get('code-open', true) !== false);
  wide.addEventListener('change', foldByWidth);
  phone.addEventListener('change', showCode);

  function setCodeWidth(width) {
    const room = $('workbench').clientWidth - $('shape-panel').offsetWidth - MIN_MIDDLE;
    codeWidth = Math.round(Math.max(CODE_WIDTH.min, Math.min(CODE_WIDTH.max, room, width)));
    $('workbench').style.setProperty('--code-width', `${codeWidth}px`);
    for (const [name, value] of [['min', CODE_WIDTH.min], ['max', CODE_WIDTH.max], ['now', codeWidth]]) $('resizer').setAttribute(`aria-value${name}`, value);
  }
  $('resizer').addEventListener('pointerdown', (event) => {
    const resizer = event.currentTarget;
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    const [startX, startWidth] = [event.clientX, codeWidth];
    const move = (moved) => setCodeWidth(startWidth - (moved.clientX - startX));
    resizer.addEventListener('pointermove', move);
    const stop = () => {
      resizer.removeEventListener('pointermove', move);
      Settings.set('code-width', codeWidth);
    };
    resizer.addEventListener('lostpointercapture', stop, { once: true });
  });
  $('resizer').addEventListener('keydown', (event) => {
    const width = { ArrowLeft: codeWidth + 16, ArrowRight: codeWidth - 16, Home: CODE_WIDTH.min, End: CODE_WIDTH.max }[event.key];
    if (width === undefined) return;
    event.preventDefault();
    setCodeWidth(width);
    Settings.set('code-width', codeWidth);
  });

  const tabButtons = [...document.querySelectorAll('[data-tab-choice]')];
  for (const button of tabButtons) {
    button.addEventListener('click', () => {
      $('app').dataset.tab = button.dataset.tabChoice;
      for (const other of tabButtons) {
        if (other === button) other.setAttribute('aria-current', 'page');
        else other.removeAttribute('aria-current');
      }
      showCode();
      panel.startAtTop();
    });
  }

  // ===== The ⋯ menu =====

  function openMenu(isOpen) {
    $('more-menu').hidden = !isOpen;
    $('more').setAttribute('aria-expanded', String(isOpen));
    $('new-confirm').hidden = true;
  }
  $('more').addEventListener('click', () => openMenu($('more-menu').hidden));
  document.addEventListener('pointerdown', (event) => {
    if (!$('more-holder').contains(event.target)) openMenu(false);
  });
  $('more-holder').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || $('more-menu').hidden) return;
    event.stopPropagation();
    openMenu(false);
    $('more').focus();
  });

  function startNew() {
    openMenu(false);
    preview.pen.drop();
    notify('');
    editor.replace(Editor.newPage());
    $('stage').focus();
  }
  $('new-drawing').addEventListener('click', () => {
    if (!editor.doc.children.length) {
      startNew();
      return;
    }
    $('new-confirm').hidden = false;
    $('new-yes').focus();
  });
  $('new-yes').addEventListener('click', startNew);
  $('new-no').addEventListener('click', () => {
    $('new-confirm').hidden = true;
    $('new-drawing').focus();
  });

  // ===== Export and import =====

  // Without the characters that file names can't have.
  const fileName = () => `${editor.name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}\s]+/gu, ' ').trim().replace(/^\.+|\.+$/g, '') || 'drawing'}.svg`;
  for (const id of ['export', 'download']) {
    $(id).addEventListener('click', () => {
      Dom.download(fileName(), code.text(), 'image/svg+xml');
      Dom.announce(`${fileName()} downloaded`);
    });
  }

  let waiting = null; // A drawing that was read and is to replace this one.
  let importCount = 0;

  function askToReplace(next) {
    waiting = next;
    $('replace-confirm').hidden = !next;
    if (!next) return;
    $('replace-text').textContent = `Replace this drawing with “${next.name}”? Undo brings it back until you close the page.`;
    $('replace-yes').focus();
  }

  function useImported({ doc, name, summary }) {
    askToReplace(null);
    preview.pen.drop();
    editor.replace(doc, name);
    const empty = doc.children.length ? '' : `“${name}” has no shapes to show. `;
    notify(`${empty}${summary}`.trim());
    if (!summary && !empty) Dom.announce(`${name} imported`);
    $('stage').focus();
  }

  async function importFile(file) {
    const turn = ++importCount;
    askToReplace(null);
    notify('');
    // Only the start of a file that is too large, which is enough to refuse it.
    const text = await file.slice(0, SvgRead.MAX_BYTES + 1).text().catch(() => null);
    if (turn !== importCount) return;
    const { doc, summary, error } = text === null ? { error: 'The file can’t be opened' } : SvgRead.read(text);
    if (error) {
      notify(`“${file.name}” wasn’t imported. ${error}`);
      return;
    }
    const next = { doc, summary, name: file.name.replace(/\.svg$/i, '').slice(0, 100) || Editor.UNTITLED };
    if (editor.doc.children.length) askToReplace(next);
    else useImported(next);
  }

  $('replace-yes').addEventListener('click', () => useImported(waiting));
  const keep = () => {
    askToReplace(null);
    $('stage').focus();
  };
  $('replace-no').addEventListener('click', keep);
  $('replace-confirm').addEventListener('keydown', (event) => event.key === 'Escape' && keep());

  const chooseFile = () => {
    openMenu(false);
    $('import-file').click();
  };
  $('import').addEventListener('click', chooseFile);
  $('menu-import').addEventListener('click', chooseFile);
  $('import-file').addEventListener('change', ({ target }) => {
    const [file] = target.files;
    if (file) importFile(file);
    target.value = ''; // So that the same file can be chosen again.
  });

  // A file dropped beside the preview would otherwise replace the page.
  const hasFiles = ({ dataTransfer }) => Boolean(dataTransfer?.types.includes('Files'));
  const isOnStage = ({ target }) => $('stage').contains(target);
  document.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = isOnStage(event) ? 'copy' : 'none';
    $('stage').classList.toggle('is-drop-target', isOnStage(event));
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) $('stage').classList.remove('is-drop-target');
  });
  document.addEventListener('drop', (event) => {
    $('stage').classList.remove('is-drop-target');
    if (!hasFiles(event)) return;
    event.preventDefault();
    const [file] = event.dataTransfer.files;
    if (file && isOnStage(event)) importFile(file);
  });

  // ===== Keyboard =====

  document.addEventListener('keydown', (event) => {
    const { target, key, code: place, shiftKey, altKey } = event;
    if (event.defaultPrevented || altKey || Dom.isTyping(target)) return;
    const isInMenu = Boolean(target.closest?.('.menu'));
    const isOnShapes = target === document.body || target === $('main') || Boolean(target.closest?.('#stage, #chips'));
    const chip = target.closest?.('.chip');
    const id = chip?.dataset.id ?? null; // Null is what is selected.

    if (event.ctrlKey || event.metaKey) {
      const letter = key.toLowerCase();
      if (letter === 'z' || (letter === 'y' && !shiftKey)) {
        event.preventDefault();
        if (letter === 'y' || shiftKey) preview.cancel() || editor.redo();
        else undo();
        return;
      }
      if (letter === 'a' && isOnShapes && !shiftKey) {
        event.preventDefault();
        editor.select(editor.siblings.filter(({ visible, locked }) => visible && !locked).map((element) => element.id));
        return;
      }
      if (isInMenu || (!id && !editor.ids.length)) return;
      const order = { BracketRight: shiftKey ? 'front' : 'forward', BracketLeft: shiftKey ? 'bottom' : 'back' }[place] ?? { ']': 'forward', '[': 'back' }[key];
      const action = letter === 'g' ? (shiftKey ? 'ungroup' : 'group') : letter === 'd' && !shiftKey ? 'duplicate' : order;
      if (!action) return;
      event.preventDefault();
      act(action, id);
      return;
    }
    if (!isOnShapes) return;
    // The tool goes first, as Delete may be for a point. On the stage it had the
    // key already.
    if (!chip && !target.closest('#stage') && preview.key(event)) return;
    if ((key === 'Delete' || key === 'Backspace') && (id || editor.ids.length)) {
      event.preventDefault();
      act('delete', id);
    }
  });

  // ===== Start =====

  showTheme();
  showSettings();
  setCodeWidth(Number(Settings.get('code-width')) || CODE_WIDTH.usual);
  foldByWidth();
  showCanvas();
  showName();
  showList();
  showHistory();
  preview.render();
  panel.render();
  shapes.render();
  showGrid();
  return {};
})();
