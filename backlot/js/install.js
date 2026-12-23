/* Installing Backlot as an app, and keeping it available offline. Does nothing when opened from a file. */
(function (BL) {
  'use strict';
  const web = /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator && isSecureContext;
  const inst = (BL.install = { ready: false, prompt: null, how: null, app: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true });
  const redraw = () => { if (BL.app && BL.app.redraw) BL.app.redraw(); };
  // Ask the browser not to clear projects when the device runs low on space.
  const persist = () => { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); };
  if (inst.app) persist();
  if (!web) return;

  if (!inst.app && /^Apple/.test(navigator.vendor)) inst.how = navigator.maxTouchPoints > 1 ? 'To install Backlot, open the Share menu and choose Add to Home Screen.' : 'To install Backlot in Safari, choose File > Add to Dock.';
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); inst.prompt = e; redraw(); });
  addEventListener('appinstalled', () => { inst.prompt = null; persist(); redraw(); });
  inst.go = async () => { const e = inst.prompt; if (!e) return; inst.prompt = null; redraw(); await e.prompt(); };

  // Offer the button only once every file is stored, so an installed copy is never missing pieces.
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline use is not available:', e.message));
    navigator.serviceWorker.ready.then(() => { inst.ready = true; redraw(); });
  });
})(globalThis.BL = globalThis.BL || {});
