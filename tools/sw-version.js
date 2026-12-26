'use strict';

// Writes the service worker's list of files and its version, a hash of those
// files, into assets/js/sw-core.js, and the version into index.html, so the
// worker can tell a page that was made for its own files. Run it after changing
// any file the page loads; a unit test fails until then.
// Usage: node tools/sw-version.js
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PAGE = 'index.html';
const CORE = 'assets/js/sw-core.js';
const META = /(<meta name="svgstudio-version" content=")[^"]*(">)/;
const BLOCK = /(\/\/ Written by tools\/sw-version\.js.*\n)[\s\S]*?( *\/\/ End of what tools\/sw-version\.js writes\.)/;

function shellFiles(root = ROOT) {
  const list = (folder, keep) =>
    fs
      .readdirSync(path.join(root, folder))
      .filter(keep)
      .sort()
      .map((name) => `${folder}/${name}`);
  return [
    PAGE,
    'manifest.webmanifest',
    ...list('assets/css', (name) => name.endsWith('.css')),
    ...list('assets/js', (name) => name.endsWith('.js')),
    // Only the source of the others.
    ...list('assets/icons', (name) => name !== 'icon.svg'),
  ];
}

// Returns { version, shell }. read(name) gives the bytes of a file.
function compute(root = ROOT, read = (name) => fs.readFileSync(path.join(root, name))) {
  const shell = shellFiles(root);
  const hash = crypto.createHash('sha256');
  for (const name of shell) {
    let bytes = read(name);
    // What this tool writes does not count.
    if (name === PAGE) bytes = bytes.toString('utf8').replace(META, '$1$2');
    if (name === CORE) bytes = bytes.toString('utf8').replace(BLOCK, '$1$2');
    hash.update(`${name}\0`).update(bytes).update('\0');
  }
  return { version: hash.digest('hex').slice(0, 12), shell };
}

function write(root = ROOT) {
  const { version, shell } = compute(root);
  const lines = [`  const VERSION = '${version}';`, '  const SHELL = [', ...shell.map((name) => `    '${name}',`), '  ];', ''];
  for (const [name, pattern, middle] of [
    [CORE, BLOCK, lines.join('\n')],
    [PAGE, META, version],
  ]) {
    const file = path.join(root, name);
    const before = fs.readFileSync(file, 'utf8');
    if (!pattern.test(before)) throw new Error(`${name} has no place for the version`);
    fs.writeFileSync(file, before.replace(pattern, (_, start, end) => start + middle + end));
  }
  return { version, shell };
}

module.exports = { compute, write };

if (require.main === module) {
  const { version, shell } = write();
  console.log(`Version ${version}: ${shell.length} files`);
}
