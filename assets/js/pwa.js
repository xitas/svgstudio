'use strict';

// The installable app: the manifest, the service worker with its update bar,
// the offer to install, and files opened with the installed app.
const Pwa = (() => {
  const DISMISSED_KEY = 'installDismissed';
  const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

  // nodes: { updateBar, updateNote, updateReload, installOffer, installHeader,
  // installDismiss, installItem }.
  // - isBusy(): something is being saved, exported, imported or edited as code, so
  //   an update has to wait.
  // - getLoss(): what a reload would lose, as a sentence, or ''.
  // - onOffline(): the app is saved and works offline.
  // - onInstall(), onDismiss(): a button of the offer was pressed.
  // - onFiles(files): files were opened with the installed app.
  // Returns { refresh }, to call when one of the answers may have changed.
  function create(nodes, { isBusy, getLoss, onOffline, onInstall, onDismiss, onFiles }) {
    const { protocol, hostname } = window.location;
    const served = protocol === 'http:' || protocol === 'https:';
    const serviceWorker = served && (protocol === 'https:' || LOCAL.includes(hostname)) ? window.navigator.serviceWorker : undefined;

    // ===== Offline and updates =====

    let waitingWorker = null;
    let reloading = false;

    function offerUpdate() {
      nodes.updateBar.hidden = !waitingWorker || isBusy();
      nodes.updateNote.textContent = getLoss();
    }

    function watchWorker(registration) {
      const offer = (worker) => {
        waitingWorker = worker;
        offerUpdate();
      };
      const waitFor = (worker) =>
        worker?.addEventListener('statechange', () => {
          // The first worker has no older version to replace.
          if (worker.state === 'installed' && serviceWorker.controller) offer(worker);
        });
      if (registration.waiting && serviceWorker.controller) offer(registration.waiting);
      waitFor(registration.installing);
      registration.addEventListener('updatefound', () => waitFor(registration.installing));
    }

    if (serviceWorker) {
      serviceWorker.addEventListener('controllerchange', () => {
        onOffline();
        // Only after the person pressed Reload.
        if (reloading) window.location.reload();
      });
      if (serviceWorker.controller) onOffline();
      // Without a service worker only the offline use is missing.
      serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).then(watchWorker, () => {});
    }

    nodes.updateReload.addEventListener('click', () => {
      if (isBusy()) return;
      reloading = true;
      // Another window may already have switched to the new version.
      if (waitingWorker.state === 'installed') waitingWorker.postMessage({ type: 'skip-waiting' });
      else window.location.reload();
    });

    // ===== Install =====

    if (served) {
      const manifest = document.createElement('link');
      manifest.rel = 'manifest';
      manifest.href = 'manifest.webmanifest';
      document.head.append(manifest);
    }

    let installEvent = null;
    function showInstall(event) {
      installEvent = event;
      nodes.installItem.hidden = !event;
      nodes.installOffer.hidden = !event || Settings.get(DISMISSED_KEY) === true;
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      showInstall(event);
    });
    window.addEventListener('appinstalled', () => showInstall(null));
    for (const button of [nodes.installItem, nodes.installHeader]) {
      button.addEventListener('click', () => {
        const event = installEvent;
        // The browser allows one answer for each event.
        showInstall(null);
        onInstall();
        event.prompt();
      });
    }
    nodes.installDismiss.addEventListener('click', () => {
      Settings.set(DISMISSED_KEY, true);
      showInstall(installEvent);
      onDismiss();
    });

    // Chromium on computers.
    window.launchQueue?.setConsumer(async ({ files }) => {
      if (files.length) onFiles(await Promise.all(files.map((handle) => handle.getFile().catch(() => null))));
    });

    return { refresh: offerUpdate };
  }

  return { create };
})();
