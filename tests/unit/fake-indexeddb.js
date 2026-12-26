'use strict';

// A stand-in for the parts of IndexedDB that store.js uses. Transactions that
// write wait for each other, as in a browser, change nothing when they are
// aborted, and end by themselves once nothing is asked of them any more. Values
// are copied on the way in and out.
function fakeIndexedDB() {
  const databases = new Map(); // By name: { version, places: Map of Maps }.
  // `room`: how many characters fit. `fail`: makes open() fail. `hang`: open() never
  // answers. `isLossy`: what is written is said to be stored, but is not.
  const control = { room: Infinity, fail: false, hang: false, isLossy: false, databases };
  const used = (places) => [...places.values()].flatMap((place) => [...place.values()]).reduce((sum, value) => sum + JSON.stringify(value).length, 0);
  let turn = Promise.resolve(); // The writing transactions so far.

  function transaction(base, names, mode) {
    const tx = { error: null, objectStore: (name) => place(name) };
    const own = new Map(); // Copies of the places, which take their place at the end.
    const waiting = [];
    let isOver = false;
    let finish;
    const ended = new Promise((resolve) => (finish = resolve));

    function end(error) {
      if (isOver) return;
      isOver = true;
      tx.error = error;
      if (!error && mode === 'readwrite' && !control.isLossy) for (const [name, items] of own) base.places.set(name, items);
      finish();
      queueMicrotask(() => (error ? tx.onabort?.() : tx.oncomplete?.()));
    }
    // A task for each request. Without another one in the meantime, it is complete.
    function step() {
      if (isOver) return;
      const next = waiting.shift();
      if (!next) {
        end(null);
        return;
      }
      next();
      setImmediate(step);
    }
    function ask(work) {
      if (isOver) throw new DOMException('The transaction is over', 'TransactionInactiveError');
      const request = {};
      waiting.push(() => {
        request.result = work();
        request.onsuccess?.();
      });
      return request;
    }
    function place(name) {
      if (!names.includes(name)) throw new DOMException(`${name} is not in the transaction`, 'NotFoundError');
      const items = () => {
        if (!own.has(name)) own.set(name, new Map(base.places.get(name)));
        return own.get(name);
      };
      const write = (work) => {
        if (mode !== 'readwrite') throw new DOMException('Only for reading', 'ReadOnlyError');
        return ask(work);
      };
      return {
        get: (key) => ask(() => structuredClone(items().get(key))),
        put(value, key) {
          const copy = structuredClone(value);
          return write(() => {
            items().set(key, copy);
            if (used(new Map([...base.places, ...own])) > control.room) end(new DOMException('full', 'QuotaExceededError'));
          });
        },
        delete: (key) => write(() => void items().delete(key)),
      };
    }
    tx.abort = () => {
      if (isOver) throw new DOMException('It is over', 'InvalidStateError');
      end(new DOMException('aborted', 'AbortError'));
    };
    const start = () => {
      setImmediate(step);
      return ended;
    };
    if (mode === 'readwrite') turn = turn.then(start);
    else turn.then(start);
    return tx;
  }

  return {
    control,
    open(name, version) {
      const request = {};
      if (control.hang) return request;
      setImmediate(() => {
        if (control.fail) {
          request.error = new DOMException('blocked', 'InvalidStateError');
          request.onerror?.();
          return;
        }
        const isNew = !databases.has(name);
        if (isNew) databases.set(name, { version, places: new Map() });
        const base = databases.get(name);
        request.result = {
          createObjectStore: (place) => void base.places.set(place, new Map()),
          transaction: (names, mode) => transaction(base, names, mode),
          close() {},
        };
        if (isNew) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

module.exports = { fakeIndexedDB };
