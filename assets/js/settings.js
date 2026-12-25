'use strict';

// Saved settings. Keys are prefixed because localStorage is shared with every
// other app on the same origin. When storage is blocked or full, values are
// kept in memory, so the page still works until it is closed.
const Settings = (() => {
  const PREFIX = 'svgstudio.';
  const unsaved = new Map();

  function get(key, fallback = null) {
    if (unsaved.has(key)) return unsaved.get(key);
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  // Returns whether the value was saved beyond this page.
  function set(key, value) {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      unsaved.delete(key);
      return true;
    } catch {
      unsaved.set(key, value);
      return false;
    }
  }

  function remove(key) {
    unsaved.delete(key);
    try {
      window.localStorage.removeItem(PREFIX + key);
    } catch {
      // Nothing was stored.
    }
  }

  return { get, set, remove };
})();
