'use strict';

// The database of the app (IndexedDB), which has room for far more than
// localStorage. Values are kept by key in three places:
//   library   'list': what is known of each saved drawing, see library.js
//   projects  the content of a saved drawing by its id, as a text
//   work      'drawing': the open drawing, see work.js
const Store = (() => {
  const NAME = 'svgstudio';
  const VERSION = 1;
  const PLACES = ['library', 'projects', 'work'];

  // getFactory() returns indexedDB, or throws. A database that doesn't open in
  // time counts as blocked, so that the page still starts.
  function create(getFactory, { openMs = 5000 } = {}) {
    let opening = null;

    function open() {
      opening ??= new Promise((resolve, reject) => {
        const request = getFactory().open(NAME, VERSION);
        const timer = setTimeout(() => reject(new Error('The database does not open')), openMs);
        request.onupgradeneeded = () => {
          for (const place of PLACES) request.result.createObjectStore(place);
        };
        request.onerror = () => {
          clearTimeout(timer);
          reject(request.error);
        };
        request.onsuccess = () => {
          clearTimeout(timer);
          const db = request.result;
          // A newer version of the app wants to change it, or the browser closed it.
          db.onversionchange = () => {
            db.close();
            opening = null;
          };
          db.onclose = () => (opening = null);
          resolve(db);
        };
      });
      opening.catch(() => (opening = null)); // The next use tries again.
      return opening;
    }

    // Runs job(tx) with tx.get(place, key), tx.put(place, key, value) and
    // tx.remove(place, key). All of it is stored, or nothing: when the job throws
    // or something can't be stored, this throws and nothing has changed. Between
    // reading and writing, no other tab can change the same places. The job may
    // only wait for tx.get().
    async function run(places, job, { isReading = false } = {}) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = isReading ? db.transaction(places, 'readonly') : db.transaction(places, 'readwrite', { durability: 'strict' });
        let result;
        let problem = null;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(problem ?? tx.error ?? new Error('Nothing was stored'));
        const ask = (request) =>
          new Promise((done) => {
            request.onsuccess = () => done(request.result);
          });
        const steps = {
          get: (place, key) => ask(tx.objectStore(place).get(key)),
          put: (place, key, value) => void tx.objectStore(place).put(value, key),
          remove: (place, key) => void tx.objectStore(place).delete(key),
        };
        job(steps).then(
          (value) => {
            result = value;
            tx.commit?.(); // Sooner, as the page may be about to close.
          },
          (error) => {
            problem = error;
            try {
              tx.abort();
            } catch {
              reject(error); // It ended already.
            }
          },
        );
      });
    }

    const read = (places, job) => run(places, job, { isReading: true });

    return { run, read };
  }

  return { create };
})();
