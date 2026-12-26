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
  const FILE_NAME = 'svgstudio-drawings.json';
  const THUMBNAIL = 112; // Pixels on its longer side, for sharp screens.
  const DAMAGED = 'This drawing can’t be read. It stays saved as it is.';

  // Hooks:
  //   beforeSave()        changes that wait are to be made now
  //   beforeOpen()        another drawing is to take the place of the open one
  //   onOpened(name)      it did
  //   onSaved()           the open drawing was saved in the library
  //   onChange()          whether something is unsaved may be different now
  //   notify(text)        shows a message on the page
  function create(editor, library, { beforeSave, beforeOpen, onOpened, onSaved, onChange, notify }) {
    const dialog = $('drawings-dialog');
    const list = $('library-list');
    let shown = [];
    let undoRow = null; // { node, before } after deleting.
    let checked; // The origin that was compared last.

    const say = (text) => ($('library-status').textContent = text);

    // ===== The open drawing =====

    function isChanged() {
      const { origin, doc, name } = editor;
      return origin ? origin.doc !== doc || origin.name !== name : doc.children.length > 0;
    }

    function setOrigin(entry, doc) {
      editor.origin = entry && { id: entry.id, rev: entry.rev, name: entry.name, doc };
      if (entry) editor.rename(entry.name);
      check();
    }

    // Compares what this page knows with what is saved.
    function check() {
      const { origin } = editor;
      checked = origin;
      const state = Library.compare(origin, origin && library.get(origin.id));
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

    // Saves the open drawing, or asks for a name when it is new. Returns whether
    // it was saved.
    function save() {
      beforeSave();
      const { origin, doc, name } = editor;
      if (!origin) {
        open();
        if (doc.children.length) openForm(true);
        return false;
      }
      const { entry, error, conflict, isGone } = library.save(origin.id, origin.rev, name, doc);
      if (entry) {
        setOrigin(entry, doc);
        onSaved();
        say(`Saved “${entry.name}”.`);
        draw();
        return true;
      }
      if (conflict) {
        dialog.close();
        check();
        $('load-theirs').focus();
        return false;
      }
      open();
      if (isGone) {
        check();
        openForm(true);
      }
      say(error);
      draw();
      return false;
    }

    function openForm(isOpen) {
      $('library-form').hidden = !isOpen;
      $('library-buttons').hidden = isOpen;
      if (!isOpen) return;
      $('library-name').value = editor.name;
      $('library-name').focus();
      $('library-name').select();
    }

    function saveAs() {
      const wanted = $('library-name').value.trim();
      if (!wanted) {
        say('Give the drawing a name first.');
        $('library-name').focus();
        return;
      }
      const { doc } = editor;
      const { entry, error } = library.add(wanted, doc);
      if (error) {
        say(error);
        return;
      }
      openForm(false);
      $('library-search').value = '';
      setOrigin(entry, doc);
      onSaved();
      say(entry.name === wanted ? `Saved “${entry.name}”.` : `Saved as “${entry.name}”, as there is a “${wanted}” already.`);
      draw();
      $('library-save-as').focus();
    }

    // Puts a saved drawing on the page.
    function load(entry) {
      const doc = Library.docOf(entry);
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

    function loadTheirs() {
      const entry = library.get(editor.origin.id);
      if (!entry) check();
      else if (load(entry)) onOpened(entry.name);
      else notify(DAMAGED);
    }

    // The next save replaces the version of the other tab.
    function keepMine() {
      const { origin } = editor;
      const entry = library.get(origin.id);
      if (entry) editor.origin = { ...origin, rev: entry.rev, name: entry.name, doc: null };
      check();
      Dom.announce('Your version stays. Saving it replaces the other one.');
      $('stage').focus();
    }

    window.addEventListener('storage', ({ key }) => {
      if (key !== Library.KEY && key !== null) return;
      check();
      draw();
    });

    // ===== The list =====

    // Pictures are only made for the rows that can be seen.
    const seen = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        showPicture(target);
      }
    });

    function showPicture(image) {
      const doc = Library.docOf(library.get(image.dataset.of) ?? {});
      if (!doc) return;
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
      pick.addEventListener('click', () => {
        const fresh = library.get(entry.id);
        if (!fresh) draw();
        else if (editor.origin?.id === entry.id && !isChanged()) dialog.close();
        else if (load(fresh)) {
          dialog.close();
          onOpened(fresh.name);
        }
      });
      const actions = make('div', { class: 'library-buttons' });
      const act = (name, text, onClick) => {
        const node = button(text, { class: 'button small ghost', 'data-action': name, 'aria-label': `${text} “${entry.name}”` });
        node.addEventListener('click', onClick);
        actions.append(node);
      };
      act('rename', 'Rename', () => rename(entry, row));
      act('duplicate', 'Duplicate', () => {
        const { entry: copy, error } = library.duplicate(entry.id);
        say(error ?? `Duplicated as “${copy.name}”.`);
        draw();
        if (copy) focusRow(copy.id, 'open');
      });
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
        const name = input.value.trim();
        if (isKept && name && name !== entry.name) {
          const { entry: next, error } = library.rename(entry.id, name);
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
    }

    function remove(entry) {
      const next = shown[shown.findIndex(({ id }) => id === entry.id) + 1]?.id ?? null;
      const result = library.remove(entry.id);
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
      undo.addEventListener('click', () => {
        const { entry: back, error } = library.restore(result);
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
      });
      undoRow = { node: make('li', { class: 'undo-row' }, make('span', {}, `“${entry.name}” deleted`), undo), before: next };
      say('');
      draw();
      undo.focus();
    }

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
      if (library.damaged()) say('Some saved drawings can’t be read. They are put aside, as svgstudio.drawings-damaged in this browser’s storage, once you save.');
    }

    // ===== Files =====

    function exportAll() {
      const { text, count, left } = library.exportFile();
      Dom.download(FILE_NAME, text, 'application/json');
      say(`Exported ${count} ${count === 1 ? 'drawing' : 'drawings'} to ${FILE_NAME}.${left ? ` ${left} can’t be read and ${left === 1 ? 'is' : 'are'} not in it.` : ''}`);
    }

    async function importAll(file) {
      let text = '';
      if (file.size <= Library.MAX_FILE) {
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          // Not a text, which is no file of ours.
        }
      }
      const { count, renamed, error } = file.size > Library.MAX_FILE ? { error: 'The file is over the 20 MB limit.' } : library.importFile(text);
      if (error) {
        say(error);
        return;
      }
      $('library-search').value = '';
      draw();
      say(`Imported ${count} ${count === 1 ? 'drawing' : 'drawings'}${renamed ? `, ${renamed} with a new name as the old one was taken` : ''}.`);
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

    return { open, save, check, changed, isChanged };
  }

  return { create };
})();
