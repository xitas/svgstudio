'use strict';

// Checks of the page and its scripts as text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const html = read('index.html');
const scripts = fs.readdirSync(path.join(ROOT, 'assets', 'js')).map((name) => `assets/js/${name}`);

// Ways to turn text into markup or code.
const UNSAFE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|DOMParser|srcdoc)\b|\bdocument\.write|\beval\s*\(|\bFunction\s*\(|\b(?:setTimeout|setInterval)\s*\(\s*['"`]/;

test('no script turns text into markup or code', () => {
  for (const name of [...scripts, 'sw.js']) assert.doesNotMatch(read(name), UNSAFE, name);
  for (const bad of ['a.innerHTML = b', 'a.outerHTML = b', 'a.insertAdjacentHTML(b)', 'document.writeln(a)', 'eval (a)', 'new Function(a)', "setTimeout('a')"]) assert.match(bad, UNSAFE);
});

test('the page has no inline scripts, handlers or styles', () => {
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
  assert.doesNotMatch(html, /\s(?:on[a-z]+|style)=/i);
});

test('the page only points to its own files', () => {
  const addresses = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map(([, address]) => address).filter((address) => !address.startsWith('#'));
  assert.ok(addresses.length > 30);
  for (const address of addresses) {
    assert.match(address, /^assets\//);
    assert.ok(fs.existsSync(path.join(ROOT, address)), address);
  }
  assert.doesNotMatch(read('assets/css/style.css') + read('assets/css/tokens.css'), /url\(|@import/);
});

// Otherwise browsers get the scripts one after another, which on a slow
// connection takes several times as long.
test('every script at the end of the page is loaded ahead, in the same order', () => {
  const [head, body] = html.split('<body>');
  const find = (part, pattern) => [...part.matchAll(pattern)].map(([, address]) => address);
  const ahead = find(head, /<link rel="preload" as="script" href="([^"]+)">/g);
  assert.deepEqual(ahead, find(body, /<script src="([^"]+)"><\/script>/g));
  const all = [...find(head, /<script src="([^"]+)"><\/script>/g), ...ahead];
  // The service worker loads this one.
  assert.deepEqual(all.sort(), scripts.filter((name) => name !== 'assets/js/sw-core.js').sort());
});

test('the version is the same everywhere', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(JSON.parse(read('package-lock.json')).version, version);
  assert.ok(html.includes(`<p class="note" id="app-version">SVGStudio ${version}</p>`));
  assert.equal(read('CHANGELOG.md').match(/^## (\S+)/m)[1], version);
});
