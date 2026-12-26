'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScripts } = require('./helpers.js');
const { compute } = require('../../tools/sw-version.js');

const { SwCore } = loadScripts(['SwCore']);
const SCOPE = 'https://xitas.github.io/svgstudio/';
const read = (name) => fs.readFileSync(path.join(ROOT, name));

test('the version and the list of files are up to date', () => {
  const { version, shell } = compute();
  assert.equal(SwCore.VERSION, version, 'run: node tools/sw-version.js');
  assert.deepEqual(SwCore.SHELL, shell);
  assert.equal(SwCore.pageVersion(read('index.html').toString()), version);
  // Everything the page loads works offline.
  const loaded = [...read('index.html').toString().matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(([, file]) => file);
  assert.ok(loaded.length > 20);
  assert.deepEqual(loaded.filter((file) => !shell.includes(file)), []);
});

test('the version changes with any file, but not with itself', () => {
  const { version } = compute();
  const withChange = (name, change) => compute(ROOT, (file) => (file === name ? Buffer.from(change(read(file).toString('latin1')), 'latin1') : read(file))).version;
  for (const name of SwCore.SHELL) assert.notEqual(withChange(name, (content) => `${content} `), version, name);
  assert.equal(withChange('index.html', (html) => html.replace(/(svgstudio-version" content=")[^"]*/, '$1other')), version);
  assert.equal(withChange('assets/js/sw-core.js', (code) => code.replace(/VERSION = '[^']*'/, "VERSION = 'other'")), version);
});

test('answers only for the page and its files', () => {
  const route = (address, method = 'GET') => SwCore.route(method, new URL(address, SCOPE).href, SCOPE);
  for (const address of ['', 'index.html', '?from=home', '#s1=abc']) assert.equal(route(address), 'page', address);
  for (const address of ['assets/js/app.js', 'assets/css/tokens.css', 'manifest.webmanifest']) assert.equal(route(address), 'shell', address);
  for (const address of [
    'assets/js/app.js?v=2',
    'assets/js/other.js',
    'assets/',
    'sw.js',
    'README.md',
    '/other-app/index.html',
    '/svgstudios/index.html',
    'https://example.com/svgstudio/index.html',
    'blob:https://xitas.github.io/svgstudio/index.html',
  ]) {
    assert.equal(route(address), null, address);
  }
  assert.equal(route('', 'POST'), null);
  assert.equal(SwCore.route('GET', 'not a url', SCOPE), null);
});

test('keys never have a query or what is in a share link', () => {
  const key = (address) => SwCore.keyFor(new URL(address, SCOPE).href, SCOPE);
  assert.equal(key('#s1=secret'), 'index.html');
  assert.equal(key('index.html?a=1#s1=secret'), 'index.html');
  assert.equal(key('assets/js/app.js'), 'assets/js/app.js');
  assert.equal(key('/other-app/'), null);
});

test('deletes only old caches of this app', () => {
  assert.equal(SwCore.SHELL_CACHE, `svgstudio-shell-${SwCore.VERSION}`);
  assert.deepEqual(
    SwCore.stale([SwCore.SHELL_CACHE, 'svgstudio-shell-old', 'svgstudio-other', 'text-diff-shell-1', 'svgstudios-1', 'my-svgstudio-1']),
    ['svgstudio-shell-old', 'svgstudio-other'],
  );
});

// Runs sw.js with a stand-in for the browser. `server` answers fetch().
function startWorker(server) {
  const stores = new Map();
  const listeners = {};
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      addAll: async (requests) => {
        for (const { url } of requests) store.set(url, await server(url));
      },
      match: async (key) => store.get(key)?.clone(),
    };
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) };
  const self = {
    registration: { scope: SCOPE },
    clients: { claim: async () => {} },
    skipWaiting: () => (self.skipped = true),
    addEventListener: (type, listener) => (listeners[type] = listener),
  };
  class Request {
    constructor(url) {
      this.url = url;
    }
  }
  new Function('self', 'caches', 'fetch', 'importScripts', 'Request', 'SwCore', read('sw.js').toString())(
    self, caches, async ({ url }) => server(url), () => {}, Request, SwCore,
  );
  const wait = async (type) => {
    let done;
    listeners[type]({ waitUntil: (promise) => (done = promise) });
    await done;
  };
  const get = async (address) => {
    let answer = null;
    listeners.fetch({ request: { method: 'GET', url: new URL(address, SCOPE).href }, respondWith: (promise) => (answer = promise) });
    return answer && (await answer).text();
  };
  return { self, stores, listeners, wait, get };
}

const page = (version, text) => `<meta name="svgstudio-version" content="${version}">${text}`;

test('the worker answers from the network or its saved files', async () => {
  let version = SwCore.VERSION;
  let online = true;
  let status = 200;
  const worker = startWorker((url) => {
    if (!online) throw new TypeError('offline');
    const isPage = !/assets|manifest/.test(url);
    return new Response(isPage ? page(version, 'now') : `network ${url}`, { status });
  });
  worker.stores.set('svgstudio-shell-old', new Map());
  worker.stores.set('other-app', new Map());
  await worker.wait('install');
  await worker.wait('activate');
  assert.deepEqual([...worker.stores.keys()], ['other-app', SwCore.SHELL_CACHE]);
  const saved = [...worker.stores.get(SwCore.SHELL_CACHE).keys()];
  assert.deepEqual(saved, SwCore.SHELL);

  // The saved page and scripts always belong together.
  worker.stores.get(SwCore.SHELL_CACHE).set('index.html', new Response('saved page'));
  assert.equal(await worker.get('#s1=secret'), page(version, 'now'));
  version = 'newer';
  assert.equal(await worker.get(''), 'saved page');
  version = SwCore.VERSION;
  status = 503;
  assert.equal(await worker.get(''), 'saved page');
  online = false;
  assert.equal(await worker.get('?a=1#s1=secret'), 'saved page');
  assert.equal(await worker.get('assets/js/app.js'), 'network assets/js/app.js');
  assert.equal(await worker.get('README.md'), null);
  assert.deepEqual([...worker.stores.get(SwCore.SHELL_CACHE).keys()], saved, 'answering saves nothing');

  assert.equal(worker.self.skipped, undefined);
  worker.listeners.message({ data: { type: 'skip-waiting' } });
  assert.equal(worker.self.skipped, true);
});

test('the worker does not install files of another version', async () => {
  const worker = startWorker(() => new Response(page('newer', '')));
  await assert.rejects(worker.wait('install'), /another version/);
});
