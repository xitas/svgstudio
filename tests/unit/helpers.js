'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// The file in assets/js that defines each global.
const FILES = {
  Arrange: 'arrange.js',
  CodeEdit: 'code-edit.js',
  Editor: 'editor.js',
  Example: 'example.js',
  Gradients: 'gradients.js',
  Library: 'library.js',
  Moves: 'moves.js',
  PathEdit: 'path-edit.js',
  Resize: 'resize.js',
  Settings: 'settings.js',
  ShapeForm: 'shape-form.js',
  Share: 'share.js',
  Store: 'store.js',
  SvgCss: 'svg-css.js',
  SvgDoc: 'svg-doc.js',
  SvgExport: 'svg-export.js',
  SvgGeom: 'svg-geom.js',
  SvgRead: 'svg-read.js',
  SvgWrite: 'svg-write.js',
  SwCore: 'sw-core.js',
  Theme: 'theme.js',
  Work: 'work.js',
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

// Those and the state of the editor.
const EDITOR = ['Moves', 'Resize', 'Arrange', 'PathEdit', 'Gradients', 'ShapeForm', 'Editor', 'Example'];
const loadEditor = (...more) => loadScripts(['SvgGeom', 'SvgDoc', 'SvgWrite', 'Xml', 'SvgCss', 'SvgRead', ...EDITOR, ...more]);

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

module.exports = { ROOT, loadScripts, loadDrawing, loadEditor, fakeStorage };
