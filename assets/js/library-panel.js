'use strict';

// The dialog with the saved drawings: saves the open one, and opens, renames,
// copies, deletes, exports and imports drawings. It also watches whether another
// tab changes the drawing that is open here.
//
// Where the open drawing comes from is in editor.origin: { id, rev, name, doc }
// of what is saved, or null. The document is the one in the editor that is the
// same as the saved one, so that undoing every change means nothing is unsaved.
const LibraryPanel = (() => {
  const { $, make, button } = Dom;
  const FILE_NAME = 'drawings.svgstudio';
  const THUMBNAIL = 112; // Pixels on its longer side, for sharp screens.
  const CHANGED_KEY = 'svgstudio.library-changed';
  const SAVED_HERE = 'Saved in this browser. Export your drawings now and then to keep a copy of your own.';
  const AT_RISK = 'When the device runs out of space, the browser may delete them. Export your drawings to keep a copy of your own.';
  const DAMAGED = 'This drawing can’t be read. It stays saved as it is.';

  // Hooks:
  //   beforeSave()        changes that wait are to be made now
  //   beforeOpen()        another drawing is to take the place of the open one
  //   onOpened(name)      it did
  //   onBusy()            isBusy() may be different now
  //   onSaved()           the open drawing was saved in the library
  //   onChange()          whether something is unsaved may be different now
  //   notify(text)        shows a message on the page
  function create(editor, library, { beforeSave, beforeOpen, onOpened, onSaved, onBusy, onChange, notify }) {
    const dialog = $('drawings-dialog');
    const list = $('library-list');
    let shown = [];
    let undoRow = null; // { node, before } after deleting.
    let checked; // The origin that was compared last.
    let jobs = 0;
    let turn = Promise.resolve();

    // Runs what reads or writes drawings one after the other, as each may need what
    // the one before it changed.
    function inTurn(job) {
      jobs++;
      onBusy();
      const done = turn.then(job).finally(() => {
        jobs--;
        onBusy();
      });
      turn = done.catch(() => {});
      return done;
    }

    // Whether something is being saved, imported or named.
    const isBusy = () => jobs > 0 || (dialog.open && (!$('library-form').hidden || Boolean(list.querySelector('.library-rename'))));

    const say = (text) => ($('library-status').textContent = text);

    // ===== The open drawing =====

    function isChanged() {
      const { origin, doc, name } = editor;
      return origin ? origin.doc !== doc || origin.name !== name : doc.children.length > 0;
    }

    // The drawing that was open as `was` is the saved one now. Meanwhile it may have
    // been changed further, or another one opened.
    function setOrigin(entry, was) {
      if (editor.origin !== was.origin) return;
      editor.origin = { id: entry.id, rev: entry.rev, name: entry.name, doc: was.doc };
      if (editor.name === was.name) editor.rename(entry.name);
      check();
    }

    // Compares what this page knows with what is saved.
    function check() {
      const { origin } = editor;
      checked = origin;
      const state = !library.isKnown() ? 'nothing' : Library.compare(origin, origin && library.get(origin.id));
      if (state === 'gone') {
        checked = editor.origin = null;
        notify(`“${origin.name}” is no longer among the saved drawings. It is still open here: save it to keep it.`);
      }
      $('conflict').hidden = state !== 'conflict';
      changed();
    }

    function changed() {
      if (editor.origin !== checked) check(); // Undo went to another drawing.
      else {
        renderState();
        onChange();
      }
    }

    function renderState() {
      const { origin, name, doc } = editor;
      const isEmpty = !origin && !doc.children.length;
      const isUnsaved = isChanged();
      $('library-state').replaceChildren(
        ...(isEmpty ? ['The open drawing is empty.'] : [make('strong', {}, name), origin ? (isUnsaved ? ' · unsaved changes' : ' · saved') : ' · not saved yet']),
      );
      $('library-save').disabled = !isUnsaved;
      $('library-save-as').disabled = isEmpty;
    }

    // Saves the open drawing, or asks for a name when it is new. Resolves to whether
    // it was saved.
    const save = () => inTurn(async () => {
      beforeSave();
      const { origin, doc, name } = editor;
      if (!origin) {
        open();
        if (doc.children.length) openForm(true);
        return false;
      }
      const { entry, error, conflict, isGone } = await library.save(origin.id, origin.rev, name, doc);
      if (entry) {
        setOrigin(entry, { origin, name, doc });
        onSaved();
        say(`Saved “${entry.name}”.`);
        draw();
        return true;
      }
      if (conflict) {
        dialog.close();
        await library.refresh();
        check();
        $('load-theirs').focus();
        return false;
      }
      open();
      if (isGone) {
        await library.refresh();
        check();
        openForm(true);
      }
      say(error);
      draw();
      return false;
    });

    function openForm(isOpen) {
      $('library-form').hidden = !isOpen;
      $('library-buttons').hidden = isOpen;
      onBusy();
      if (!isOpen) return;
      $('library-name').value = editor.name;
      $('library-name').focus();
      $('library-name').select();
    }

    const saveAs = () => inTurn(async () => {
      if ($('library-form').hidden) return; // Saved by the press before this one.
      const wanted = $('library-name').value.trim();
      if (!wanted) {
        say('Give the drawing a name first.');
        $('library-name').focus();
        return;
      }
      const { origin, name, doc } = editor;
      const { entry, error } = await library.add(wanted, doc);
      if (error) {
        say(error);
        return;
      }
      openForm(false);
      $('library-search').value = '';
      setOrigin(entry, { origin, name, doc });
      onSaved();
      say(entry.name === wanted ? `Saved “${entry.name}”.` : `Saved as “${entry.name}”, as there is a “${wanted}” already.`);
      draw();
      $('library-save-as').focus();
    });

    // Puts a saved drawing on the page. Returns whether it could.
    function load({ entry, doc }) {
      if (!doc) {
        say(DAMAGED);
        return false;
      }
      beforeOpen();
      editor.replace(doc, entry.name, { id: entry.id, rev: entry.rev, name: entry.name, doc });
      check();
      return true;
    }

    // ===== Another tab =====

    const loadTheirs = () => inTurn(async () => {
      if (!editor.origin) return;
      const found = await library.open(editor.origin.id);
      if (!found.entry) await update();
      else if (load(found)) onOpened(found.entry.name);
      else notify(DAMAGED);
    });

    // The next save replaces the version of the other tab.
    function keepMine() {
      const { origin } = editor;
      const entry = library.get(origin.id);
      if (entry) editor.origin = { ...origin, rev: entry.rev, name: entry.name, doc: null };
      check();
      Dom.announce('Your version stays. Saving it replaces the other one.');
      $('stage').focus();
    }

    // Shows what is saved now.
    async function update() {
      await library.refresh();
      check();
      draw();
    }

    // Other tabs change this setting when they changed the library, which sends an
    // event to this one. A page that was asleep may have missed it.
    window.addEventListener('storage', ({ key }) => key === CHANGED_KEY && inTurn(update));
    document.addEventListener('visibilitychange', () => document.hidden || inTurn(update));

    // ===== The list =====

    // Pictures are only made for the rows that can be seen.
    const seen = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        showPicture(target);
      }
    });

    async function showPicture(image) {
      const { doc } = await library.open(image.dataset.of);
      if (!doc || !image.isConnected) return;
      const scale = THUMBNAIL / Math.max(doc.width, doc.height);
      const svg = SvgExport.toPictureSvg(doc, { width: Math.max(1, doc.width * scale), height: Math.max(1, doc.height * scale) });
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      for (const type of ['load', 'error']) image.addEventListener(type, () => URL.revokeObjectURL(url), { once: true });
      image.src = url;
    }

    function rowOf(entry) {
      const row = make('li', { class: 'library-row', 'data-id': entry.id });
      const isOpen = editor.origin?.id === entry.id;
      const date = (text) => new Date(text).toLocaleDateString('en', { dateStyle: 'medium' });
      const details = `${isOpen ? 'Open now · ' : ''}Changed ${date(entry.updated)} · created ${date(entry.created)}`;
      const picture = make('img', { class: 'library-picture', alt: '', 'data-of': entry.id });
      const pick = make(
        'button',
        { type: 'button', class: 'library-pick', 'data-action': 'open', 'aria-current': isOpen && 'true' },
        picture,
        make('span', { class: 'library-text' }, make('span', { class: 'library-name' }, entry.name), make('span', { class: 'library-details' }, details)),
      );
      pick.addEventListener('click', () =>
        inTurn(async () => {
          if (!dialog.open) return;
          const found = await library.open(entry.id);
          if (!found.entry) await update();
          else if (editor.origin?.id === entry.id && editor.origin.rev === found.entry.rev && !isChanged()) dialog.close();
          else if (load(found)) {
            dialog.close();
            onOpened(found.entry.name);
          }
        }),
      );
      const actions = make('div', { class: 'library-buttons' });
      const act = (name, text, onClick) => {
        const node = button(text, { class: 'button small ghost', 'data-action': name, 'aria-label': `${text} “${entry.name}”` });
        node.addEventListener('click', onClick);
        actions.append(node);
      };
      act('rename', 'Rename', () => rename(entry, row));
      act('duplicate', 'Duplicate', () =>
        inTurn(async () => {
          const { entry: copy, error } = await library.duplicate(entry.id);
          say(error ?? `Duplicated as “${copy.name}”.`);
          draw();
          if (copy) focusRow(copy.id, 'open');
        }),
      );
      act('delete', 'Delete', () => remove(entry));
      row.append(pick, actions);
      seen.observe(picture);
      return row;
    }

    const focusRow = (id, action) => list.querySelector(`[data-id="${CSS.escape(id)}"] [data-action="${action}"]`)?.focus();

    function rename(entry, row) {
      const input = make('input', { type: 'text', class: 'library-rename', maxlength: Library.MAX_NAME, 'aria-label': 'New name', autocomplete: 'off', spellcheck: 'false' });
      input.value = entry.name;
      let isDone = false;
      const done = (byKey, isKept) => {
        if (isDone) return;
        isDone = true;
        inTurn(() => finish(byKey, isKept));
      };
      const finish = async (byKey, isKept) => {
        const name = input.value.trim();
        if (isKept && name && name !== entry.name) {
          const { entry: next, error } = await library.rename(entry.id, name);
          say(error ?? `Renamed to “${next.name}”.`);
          const { origin } = editor;
          if (next && origin?.id === next.id && origin.rev === next.rev - 1) {
            const hadName = editor.name === origin.name;
            editor.origin = { ...origin, rev: next.rev, name: next.name };
            if (hadName) editor.rename(next.name);
          }
          check();
        }
        draw();
        if (byKey) focusRow(entry.id, 'rename');
      };
      input.addEventListener('blur', () => done(false, true));
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault(); // Escape would close the dialog.
        event.stopPropagation();
        done(true, event.key === 'Enter');
      });
      row.firstElementChild.replaceWith(input);
      input.focus();
      input.select();
      onBusy();
    }

    const remove = (entry) => inTurn(async () => {
      const next = shown[shown.findIndex(({ id }) => id === entry.id) + 1]?.id ?? null;
      const result = await library.remove(entry.id);
      if (result.error) {
        say(result.error);
        draw();
        return;
      }
      const origin = editor.origin?.id === entry.id ? editor.origin : null;
      if (origin) {
        checked = editor.origin = null;
        changed();
      }
      const undo = button('Undo', { class: 'button small' });
      const bringBack = async () => {
        const { entry: back, error } = await library.restore(result);
        if (error) {
          say(error);
          return;
        }
        undoRow = null;
        say('');
        if (origin && !editor.origin) editor.origin = origin;
        check();
        draw();
        focusRow(back.id, 'delete');
      };
      undo.addEventListener('click', () => inTurn(bringBack));
      undoRow = { node: make('li', { class: 'undo-row' }, make('span', {}, `“${entry.name}” deleted`), undo), before: next };
      say('');
      draw();
      undo.focus();
    });

    function draw() {
      if (!dialog.open) return;
      renderState();
      const entries = library.list();
      shown = Library.search(entries, $('library-search').value);
      seen.disconnect();
      const rows = shown.map(rowOf);
      if (undoRow) {
        const at = rows.findIndex((row) => row.dataset.id === undoRow.before);
        rows.splice(at < 0 ? rows.length : at, 0, undoRow.node);
      }
      list.replaceChildren(...rows);
      if (!rows.length) list.append(make('li', { class: 'note' }, entries.length ? 'Nothing found.' : 'No saved drawings yet.'));
      $('library-export').disabled = !entries.length;
      $('library-search').hidden = !entries.length;
      showSpace();
    }

    // How much room the drawings take, and how much is left for more: what the
    // browser gives, up to the limit of the library.
    async function showSpace() {
      const used = library.size();
      let left = Library.MAX_SIZE - used;
      let isAtRisk = false;
      try {
        const { usage, quota } = await navigator.storage.estimate();
        const free = quota - usage;
        left = Math.min(left, free);
        const isRefused = Settings.get('persist') === 'refused' && !(await navigator.storage.persisted());
        isAtRisk = Library.isAtRisk({ isRefused, free, quota });
      } catch {
        // Not every browser tells, and none for a page from disk.
      }
      $('library-space').textContent = `${Dom.sizeText(used)} used, ${Dom.sizeText(Math.max(0, left))} free`;
      $('library-note').textContent = isAtRisk ? AT_RISK : SAVED_HERE;
    }

    // ===== Files =====

    const exportAll = () => inTurn(async () => {
      const { parts, count, left } = await library.exportFile();
      Dom.download(FILE_NAME, new Blob(parts), 'application/x-svgstudio+json');
      say(`Exported ${count} ${count === 1 ? 'drawing' : 'drawings'} to ${FILE_NAME}.${left ? ` ${left} can’t be read and ${left === 1 ? 'is' : 'are'} not in it.` : ''}`);
    });

    const importAll = (file) => inTurn(async () => {
      say('Reading the file…');
      let text = '';
      if (file.size <= Library.MAX_FILE) {
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          // Not a text, which is no file of ours.
        }
      }
      const { count, renamed, error } = file.size > Library.MAX_FILE ? { error: Library.FILE_TOO_BIG } : await library.importFile(text);
      if (error) {
        say(error);
        return;
      }
      $('library-search').value = '';
      draw();
      say(`Imported ${count} ${count === 1 ? 'drawing' : 'drawings'}${renamed ? `, ${renamed} with a new name as the old one was taken` : ''}.`);
    });

    // Opens the dialog with what came of importing a file.
    async function openFile(file) {
      open();
      await importAll(file);
    }

    // ===== The dialog =====

    function open() {
      if (dialog.open) return;
      beforeSave();
      $('library-search').value = '';
      undoRow = null;
      say('');
      dialog.showModal();
      openForm(false);
      draw();
      list.scrollTop = 0;
    }

    $('library-save').addEventListener('click', save);
    $('library-save-as').addEventListener('click', () => openForm(true));
    $('library-confirm').addEventListener('click', saveAs);
    $('library-cancel').addEventListener('click', () => {
      openForm(false);
      $('library-save-as').focus();
    });
    $('library-name').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault(); // Else the key also presses the button that gets the focus.
      saveAs();
    });
    $('library-search').addEventListener('input', draw);
    $('library-export').addEventListener('click', exportAll);
    $('library-import').addEventListener('click', () => $('library-file').click());
    $('library-file').addEventListener('change', ({ target }) => {
      const [file] = target.files;
      if (file) importAll(file);
      target.value = '';
    });
    $('load-theirs').addEventListener('click', loadTheirs);
    $('keep-mine').addEventListener('click', keepMine);

    dialog.addEventListener('close', onBusy);

    return { open, openFile, save, check, changed, isChanged, isBusy };
  }

  return { create };
})();
