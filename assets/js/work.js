'use strict';

// The open drawing on this device, so that it is there again the next time. It is
// in the database. When the page is left there is no time to wait for that, so a
// copy goes to localStorage first, which is quicker and smaller. The copy is
// removed once the database has it. No DOM.
//
// Until version 1 of the database, the drawing was only in localStorage, in the
// same form and place as that copy. So it is moved the same way.
const Work = (() => {
  const COPY_KEY = 'svgstudio.drawing';
  const KEY = 'drawing';

  // getStorage() returns localStorage, or throws.
  function create(store, getStorage, { now = () => Date.now() } = {}) {
    let copied = null; // The text of the copy that this page made or found.

    function readCopy() {
      try {
        return getStorage().getItem(COPY_KEY);
      } catch {
        return null;
      }
    }

    function writeCopy(text) {
      try {
        const storage = getStorage();
        storage.removeItem(COPY_KEY); // An old one would be worse than none.
        copied = null;
        storage.setItem(COPY_KEY, text);
        copied = text;
        return true;
      } catch {
        return false;
      }
    }

    // Not one that another tab made since.
    function removeCopy(text) {
      if (text === null || readCopy() !== text) return;
      getStorage().removeItem(COPY_KEY);
      copied = null;
    }

    function parse(text) {
      try {
        const work = JSON.parse(text);
        return work !== null && typeof work === 'object' ? work : null;
      } catch {
        return null;
      }
    }
    const timeOf = (work) => (Number.isFinite(work?.time) ? work.time : 0);

    // Stores the text unless there is a newer one. Returns whether the database
    // took it.
    async function keep(text, time) {
      try {
        await store.run(['work'], async (tx) => {
          const there = parse((await tx.get('work', KEY)) ?? 'null');
          if (!there || timeOf(there) <= time) tx.put('work', KEY, text);
        });
        return true;
      } catch {
        return false;
      }
    }

    async function save(work, { isLeaving = false } = {}) {
      const time = now();
      const text = JSON.stringify({ ...work, time });
      const hasCopy = isLeaving && writeCopy(text);
      const old = copied;
      if (await keep(text, time)) {
        removeCopy(old);
        return true;
      }
      return hasCopy || writeCopy(text);
    }

    // The drawing that was stored last by any tab. isReadable(work) says whether it
    // can be opened. Returns { work, isDamaged }: null when there is none, or none
    // that can be read, which stays where it is until the next one is saved.
    async function load(isReadable) {
      const text = readCopy();
      const copy = text === null ? null : parse(text);
      let stored = null;
      try {
        stored = (await store.read(['work'], (tx) => tx.get('work', KEY))) ?? null;
      } catch {
        // Blocked. The copy is all there is.
      }
      const kept = stored === null ? null : parse(stored);
      const isGood = (work) => work !== null && isReadable(work);
      const isCopyGood = isGood(copy);
      if (isCopyGood && (!kept || timeOf(copy) >= timeOf(kept) || !isGood(kept))) {
        copied = text;
        // Only what the database gives back the same counts as moved.
        const isMoved = await keep(text, isGood(kept) ? timeOf(copy) : Infinity);
        const back = isMoved && (await store.read(['work'], (tx) => tx.get('work', KEY)).catch(() => null));
        if (back === text) removeCopy(text);
        return { work: copy, isDamaged: false };
      }
      if (isGood(kept)) {
        if (isCopyGood) removeCopy(text); // It is older.
        return { work: kept, isDamaged: false };
      }
      return { work: null, isDamaged: text !== null || stored !== null };
    }

    return { load, save };
  }

  return { COPY_KEY, create };
})();
