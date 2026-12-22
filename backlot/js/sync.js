/* Live collaboration.
   Sync keeps `base` (what the server last said) beside the local store and three-way merges the two, so people can
   type in the same paragraph, work offline, and catch up later. The transport underneath is Firebase; tests swap in a fake. */
(function (BL) {
  'use strict';
  const { eq, mergeEntity } = BL;

  class Sync {
    constructor(store, transport, base) {
      this.store = store; this.t = transport;
      this.base = {};
      for (const c of BL.COLLS) this.base[c] = Object.assign({}, (base && base[c]) || {});
      this.inflight = new Set(); this.dirty = new Set();
      this.timer = null; this.stopped = false; this.error = null;
      this.onStatus = () => {}; this.onBase = () => {};
      this.off = store.on((changes, origin) => {
        if (origin !== 'local') return;
        for (const ch of changes) this.dirty.add(ch.c + '/' + ch.id);
        this.schedule();
      });
    }
    /** Reconcile with the server's current contents, then follow changes. */
    start(snapshot) {
      const list = [];
      for (const c of BL.COLLS) {
        const srv = snapshot[c] || {}, local = this.store.state[c], base = this.base[c];
        for (const id of new Set([...Object.keys(srv), ...Object.keys(local), ...Object.keys(base)])) {
          const r = this._merge(c, id, srv[id] || null);
          if (r) list.push(r);
        }
      }
      this.store.remote(list);
      this.t.listen((c, id, val) => this.onRemote(c, id, val));
      this.schedule(0);
    }
    _setBase(c, id, val) {
      if (val === null) delete this.base[c][id]; else this.base[c][id] = val;
      this.onBase(c, id);
    }
    /** Fold a server value into the local copy; returns the store change, if any. */
    _merge(c, id, srv) {
      if (!this.base[c]) return null;
      srv = BL.clean(srv);
      const base = this.base[c][id] || null, local = this.store.get(c, id);
      let next;
      if (eq(local, base) || eq(local, srv)) next = srv;
      else if (eq(srv, base)) next = local;
      else if (local === null) next = null;  // I deleted it
      else if (srv === null) next = local;   // they deleted it while I was editing: keep the work
      else next = mergeEntity(base, local, srv);
      if (!eq(srv, base)) this._setBase(c, id, srv);
      if (!eq(next, srv)) { this.dirty.add(c + '/' + id); this.schedule(); }
      return eq(next, local) ? null : { c, id, val: next };
    }
    onRemote(c, id, val) {
      if (this.stopped || this.inflight.has(c + '/' + id)) return; // settled in _landed()
      const r = this._merge(c, id, val);
      if (r) this.store.remote([r]);
    }
    schedule(ms = 200) {
      if (this.stopped || this.timer) return;
      this.timer = setTimeout(() => { this.timer = null; this.flush(); }, ms);
    }
    flush() {
      if (this.stopped) return;
      const jobs = [];
      for (const key of [...this.dirty]) {
        if (this.inflight.has(key)) continue; // stays dirty until the write in progress lands
        this.dirty.delete(key);
        const i = key.indexOf('/'), c = key.slice(0, i), id = key.slice(i + 1);
        const sent = this.store.get(c, id), base = this.base[c][id] || null;
        if (!eq(sent, base)) jobs.push({ key, c, id, sent, base });
      }
      const bulk = jobs.filter((j) => j.sent === null), edits = [];
      const fresh = jobs.filter((j) => j.sent !== null && j.base === null);
      // A first upload goes up in batches. Otherwise use transactions, so two people adding the same record both survive.
      (fresh.length > 60 ? bulk : edits).push(...fresh);
      edits.push(...jobs.filter((j) => j.sent !== null && j.base !== null));

      let chunk = [], size = 0;
      const send = () => {
        if (!chunk.length) return;
        const c = chunk; chunk = []; size = 0;
        c.forEach((j) => this.inflight.add(j.key));
        this.t.write(c.map((j) => [j.c, j.id, j.sent])).then(() => c.forEach((j) => this._landed(j, j.sent)), (e) => this._failed(c, e));
      };
      for (const j of bulk) {
        const n = j.sent ? JSON.stringify(j.sent).length : 20;
        if (chunk.length && (size + n > 1500000 || chunk.length >= 400)) send();
        chunk.push(j); size += n;
      }
      send();
      for (const j of edits) {
        this.inflight.add(j.key);
        this.t.transact(j.c, j.id, (cur) => (cur ? mergeEntity(j.base, j.sent, cur) : j.sent)).then((v) => this._landed(j, v), (e) => this._failed([j], e));
      }
      this.onStatus();
    }
    _landed(j, value) {
      this.inflight.delete(j.key);
      if (this.stopped) return;
      value = BL.clean(value);
      const local = this.store.get(j.c, j.id);
      // Anything typed since the write left is relative to what was sent, not to the old base.
      const next = eq(local, j.sent) ? value : local === null ? null : value === null ? local : mergeEntity(j.sent, local, value);
      this._setBase(j.c, j.id, value);
      if (!eq(next, local)) this.store.remote([{ c: j.c, id: j.id, val: next }]);
      if (!eq(next, value)) { this.dirty.add(j.key); this.schedule(); }
      this.onRemote(j.c, j.id, this.t.peek(j.c, j.id)); // changes that arrived while the write was travelling
      this.onStatus();
    }
    _failed(jobs, e) {
      jobs.forEach((j) => { this.inflight.delete(j.key); this.dirty.add(j.key); });
      if (this.stopped) return;
      this.error = e; this.onStatus();
      this.schedule(5000);
    }
    get pending() { return this.dirty.size + this.inflight.size; }
    stop() { this.stopped = true; clearTimeout(this.timer); this.off(); }
  }

  // ---------- Firebase transport ----------
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => { s.remove(); rej(fail('offline', 'The live connection code did not load. Reload the page and try again.')); };
    document.head.appendChild(s);
  });
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(fail('offline', 'The live database did not answer. Check the internet connection and try again.')), ms))]);
  const explain = (e) => {
    if (e && e.code && /^(offline|missing|closed|denied)$/.test(e.code)) return e;
    if (/permission/i.test((e && (e.code || '')) + ' ' + (e && e.message))) return fail('denied', 'The database refused the connection. Its rules need a section for Backlot.');
    return fail('offline', 'The live connection failed: ' + ((e && e.message) || 'unknown error'));
  };

  class FirebaseTransport {
    constructor(code) { this.code = code; this.me = BL.uid(8); this.cache = {}; this.offs = []; }
    static get available() { return !!(globalThis.BACKLOT_CONFIG && BACKLOT_CONFIG.databaseURL); }

    async open({ create, title } = {}) {
      if (!FirebaseTransport.available) throw fail('offline', 'Live sharing is not set up. Add a databaseURL in config.js.');
      if (typeof firebase === 'undefined') await loadScript('lib/firebase-app-compat.js');
      if (!firebase.database) await loadScript('lib/firebase-database-compat.js');
      const app = firebase.apps.find((a) => a.name === 'backlot') || firebase.initializeApp({ databaseURL: BACKLOT_CONFIG.databaseURL }, 'backlot');
      this.db = app.database();
      this.root = this.db.ref(BACKLOT_CONFIG.root + '/' + this.code);
      this.db.goOnline();
      try {
        const head = (await within(this.root.child('head').once('value'), 15000)).val();
        if (!head && !create) throw fail('missing', 'No live project has that code. Check the code, or ask for the link again.');
        if (head && head.closed) throw fail('closed', 'This live project was ended by the person who shared it.');
        // Prove that writing works before any listener is attached: a refused write would otherwise roll back local work.
        if (!head) await within(this.root.child('head').set({ title: title || 'Untitled', at: Date.now() }), 15000);
        await within(this.root.child('presence/' + this.me).set({ at: Date.now() }), 15000);
        return head;
      } catch (e) { throw explain(e); }
    }
    async load() {
      try { return (await within(this.root.child('data').once('value'), 45000)).val() || {}; } catch (e) { throw explain(e); }
    }
    _on(ref, ev, fn) {
      const cb = ref.on(ev, fn, (e) => { if (this.onError) this.onError(explain(e)); });
      this.offs.push(() => ref.off(ev, cb));
    }
    listen(fn) {
      for (const c of BL.COLLS) {
        const ref = this.root.child('data/' + c), cache = (this.cache[c] = {});
        const got = (s) => { cache[s.key] = s.val(); fn(c, s.key, cache[s.key]); };
        this._on(ref, 'child_added', got);
        this._on(ref, 'child_changed', got);
        this._on(ref, 'child_removed', (s) => { delete cache[s.key]; fn(c, s.key, null); });
      }
    }
    peek(c, id) { return (this.cache[c] && this.cache[c][id]) || null; }
    write(list) {
      const up = {};
      for (const [c, id, v] of list) up['data/' + c + '/' + id] = v;
      return this.root.update(up);
    }
    async transact(c, id, fn) {
      const r = await this.root.child('data/' + c + '/' + id).transaction(fn, undefined, false);
      return r.snapshot.val();
    }
    presence(info) {
      const ref = this.root.child('presence/' + this.me);
      this.info = info;
      if (this.watching) { ref.set(info).catch(() => {}); return; }
      this.watching = true;
      this._on(this.db.ref('.info/connected'), 'value', (s) => {
        const up = !!s.val();
        if (this.onConnection) this.onConnection(up);
        if (up) { ref.onDisconnect().remove(); ref.set(this.info).catch(() => {}); }
      });
      this._on(this.root.child('presence'), 'value', (s) => {
        const all = s.val() || {};
        delete all[this.me];
        if (this.onPeers) this.onPeers(all);
      });
      this._on(this.root.child('head/closed'), 'value', (s) => { if (s.val() && this.onClosed) this.onClosed(); });
    }
    close() {
      this.offs.forEach((f) => f()); this.offs = [];
      if (!this.root) return;
      const ref = this.root.child('presence/' + this.me);
      ref.onDisconnect().cancel().catch(() => {});
      ref.remove().catch(() => {});
    }
    /** End the room for everyone. The closed marker goes first so nobody mistakes the wipe for edits. */
    async destroy() {
      await this.root.child('head').update({ closed: true });
      await this.root.child('data').remove();
    }
  }

  Object.assign(BL, { Sync, FirebaseTransport });
})(globalThis.BL = globalThis.BL || {});
