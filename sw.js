'use strict';

// The service worker: makes the app work offline. The page registers it only
// over https or on localhost. assets/js/sw-core.js decides what it caches and
// how it answers.
//
// - On install it saves the app's own files, and then waits: the page shows
//   "A new version is ready · Reload", and only the person reloads.
// - On activate it deletes this app's old caches.
// - Nothing is saved while answering requests.
importScripts('assets/js/sw-core.js');

const saved = async (key) => (await caches.open(SwCore.SHELL_CACHE)).match(key);

async function install() {
  const cache = await caches.open(SwCore.SHELL_CACHE);
  await cache.addAll(SwCore.SHELL.map((path) => new Request(path, { cache: 'reload' })));
  const page = await cache.match(SwCore.PAGE);
  // The files changed on the server in the meantime. The browser tries again.
  if (SwCore.pageVersion(await page.text()) !== SwCore.VERSION) throw new Error('The page belongs to another version');
}

async function activate() {
  const old = SwCore.stale(await caches.keys());
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.clients.claim();
}

// The network's page only when it was made for the saved files: a newer page
// would not work with older scripts.
async function answerPage(request, key) {
  let response;
  try {
    response = await fetch(request);
    if (response.ok && SwCore.pageVersion(await response.clone().text()) === SwCore.VERSION) return response;
  } catch {
    // Offline.
  }
  return (await saved(key)) ?? response ?? Response.error();
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { scope } = self.registration;
  const kind = SwCore.route(request.method, request.url, scope);
  if (!kind) return;
  const key = SwCore.keyFor(request.url, scope);
  event.respondWith(kind === 'page' ? answerPage(request, key) : saved(key).then((copy) => copy ?? fetch(request)));
});

self.addEventListener('message', ({ data }) => {
  if (data?.type === 'skip-waiting') self.skipWaiting();
});
