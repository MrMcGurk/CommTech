/* On-device storage (IndexedDB). Pictures and saved versions are stored one record each so typing never rewrites them. */
(function (BL) {
  'use strict';
  const HEAVY = new Set(['frames', 'photos', 'versions']);
  let handle = null;
  const mem = { projects: new Map(), heavy: new Map() };
  const DB = { ok: true, HEAVY };

  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error || new Error('Storage was refused')); });

  DB.open = async () => {
    try {
      const r = indexedDB.open('backlot', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('heavy', { keyPath: 'k' }); };
      handle = await req(r);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { console.warn('IndexedDB unavailable', e); DB.ok = false; }
  };
  const range = (pid) => IDBKeyRange.bound(pid + '/', pid + '/\uffff');

  DB.list = async () => {
    const all = handle ? await req(handle.transaction('projects').objectStore('projects').getAll()) : [...mem.projects.values()];
    return all.map((p) => ({ id: p.id, title: p.title, updated: p.updated, created: p.created, room: p.room, mode: p.mode, pages: p.pages, scenes: p.scenes })).sort((a, b) => b.updated - a.updated);
  };
  DB.load = async (id) => {
    let rec, heavy;
    if (handle) {
      const t = handle.transaction(['projects', 'heavy']);
      [rec, heavy] = await Promise.all([req(t.objectStore('projects').get(id)), req(t.objectStore('heavy').getAll(range(id)))]);
    } else { rec = mem.projects.get(id); heavy = [...mem.heavy.values()].filter((h) => h.k.startsWith(id + '/')); }
    if (!rec) return null;
    rec = Object.assign({}, rec, { state: Object.assign({}, rec.state), base: Object.assign({}, rec.base) });
    for (const c of HEAVY) { rec.state[c] = {}; rec.base[c] = {}; }
    for (const h of heavy) {
      const [, c, eid] = h.k.split('/');
      if (h.v) rec.state[c][eid] = h.v;
      // `same` avoids holding two copies of every picture.
      if (h.same) rec.base[c][eid] = h.v; else if (h.b) rec.base[c][eid] = h.b;
    }
    return rec;
  };
  /** Save a project; `touched` is a set of "coll/id" keys for heavy records that changed. */
  DB.save = async (rec, state, base, touched) => {
    const lite = (s) => { const o = {}; for (const c in s) if (!HEAVY.has(c)) o[c] = s[c]; return o; };
    const full = Object.assign({}, rec, { state: lite(state), base: lite(base || {}) });
    const heavy = [...touched].map((key) => {
      const [c, id] = key.split('/');
      const v = state[c][id] || null, b = (base && base[c] && base[c][id]) || null;
      const same = !!b && BL.eq(v, b);
      return { k: rec.id + '/' + key, v, b: same ? null : b, same };
    });
    if (!handle) { mem.projects.set(rec.id, full); heavy.forEach((h) => mem.heavy.set(h.k, h)); return; }
    const t = handle.transaction(['projects', 'heavy'], 'readwrite');
    t.objectStore('projects').put(full);
    const hs = t.objectStore('heavy');
    for (const h of heavy) if (h.v || h.b) hs.put(h); else hs.delete(h.k);
    await done(t);
  };
  DB.remove = async (id) => {
    if (!handle) { mem.projects.delete(id); return; }
    const t = handle.transaction(['projects', 'heavy'], 'readwrite');
    t.objectStore('projects').delete(id);
    t.objectStore('heavy').delete(range(id));
    await done(t);
  };
  BL.DB = DB;
})(globalThis.BL = globalThis.BL || {});
