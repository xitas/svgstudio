'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// The file in assets/js that defines each global.
const FILES = {
  Settings: 'settings.js',
  SvgCss: 'svg-css.js',
  SvgDoc: 'svg-doc.js',
  SvgGeom: 'svg-geom.js',
  SvgRead: 'svg-read.js',
  SvgWrite: 'svg-write.js',
  Theme: 'theme.js',
  Xml: 'xml.js',
};

// Runs page scripts together, the way <script> tags share globals, and returns
// their globals.
function loadScripts(names, { window = {}, document = {} } = {}) {
  const source = names
    .map((name) => fs.readFileSync(path.join(ROOT, 'assets', 'js', FILES[name]), 'utf8'))
    .join('\n');
  return new Function('window', 'document', `${source}\nreturn { ${names.join(', ')} };`)(window, document);
}

// The modules of the drawing, which need no page.
const loadDrawing = () => loadScripts(['SvgGeom', 'SvgDoc', 'SvgWrite', 'Xml', 'SvgCss', 'SvgRead']);

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

module.exports = { ROOT, loadScripts, loadDrawing, fakeStorage };
