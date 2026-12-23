/* An open project: loading, autosave, versions, live sharing, import and export. */
(function (BL) {
  'use strict';
  const { uid, DB, Store, Sync, FirebaseTransport } = BL;
  const COLORS = ['#c2410c', '#1d6fa5', '#2f7d4f', '#8a3ffc', '#b3261e', '#8a6100', '#0f766e', '#a8327d'];

  // ---------- who is using this device ----------
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
  let me = read('backlot.me') || { name: '', color: COLORS[Math.floor(Math.random() * COLORS.length)] };
  BL.me = () => me;
  BL.setMe = (v) => { me = Object.assign({}, me, v); write('backlot.me', me); if (BL.app && BL.app.project) BL.app.project.sendPresence(); };
  BL.pref = (k, v) => { const p = read('backlot.prefs') || {}; if (v === undefined) return p[k]; p[k] = v; write('backlot.prefs', p); return v; };

  class Project {
    constructor(rec) {
      this.id = rec.id; this.created = rec.created || Date.now(); this.updated = rec.updated || Date.now();
      this.room = rec.room || null; this.mode = rec.mode || 'edit'; this.owner = !!rec.owner;
      this.store = new Store(rec.state); this.base = rec.base || {};
      this.status = this.room ? 'connecting' : 'local';
      this.peers = {}; this.where = {}; this.touched = new Set(); this.saved = true; this.listeners = new Set();
      this.store.canWrite = (c) => this.mode === 'edit' || (this.mode === 'comment' && c === 'comments');
      let told = 0;
      this.store.onRefused = () => { if (Date.now() - told > 4000) { told = Date.now(); BL.ui.toast(this.mode === 'comment' ? 'You joined with a comment-only link, so the project itself is locked.' : 'You joined with a view-only link.'); } };
      this.store.on((changes, origin) => {
        for (const ch of changes) if (DB.HEAVY.has(ch.c)) this.touched.add(ch.c + '/' + ch.id);
        if (origin === 'local') {
          this.updated = Date.now();
          if (!this.snapped && changes.some((c) => c.c === 'blocks')) { this.snapped = true; setTimeout(() => this.autoVersion(changes), 0); }
          if (this.channel && !this.room) this.channel.postMessage({ changes: changes.map((c) => ({ c: c.c, id: c.id, val: c.after })) });
        }
        this.queueSave();
      });
      this.openChannel();
    }
    static async open(id) { const rec = await DB.load(id); return rec ? new Project(rec) : null; }
    static async create(state, extra = {}) {
      const p = new Project(Object.assign({ id: uid(), created: Date.now(), state, owner: true }, extra));
      for (const c of DB.HEAVY) for (const id in p.store.state[c]) p.touched.add(c + '/' + id);
      await p.save();
      return p;
    }
    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    changed() { for (const fn of [...this.listeners]) fn(); }
    get title() { const i = this.store.get('meta', 'info'); return (i && i.title) || 'Untitled'; }
    get canEdit() { return this.mode === 'edit'; }

    // ---------- saving ----------
    queueSave() {
      if (this.closed) return;
      this.saved = false;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.save(), 300);
    }
    async save() {
      clearTimeout(this.saveTimer);
      const touched = this.touched; this.touched = new Set();
      const D = BL.derive(this.store.state);
      const rec = { id: this.id, title: this.title, created: this.created, updated: this.updated, room: this.room, mode: this.mode, owner: this.owner, pages: D.layout.pages.length, scenes: D.scenes.length };
      try {
        await DB.save(rec, this.store.state, this.sync ? this.sync.base : this.base, touched);
        this.saved = true; this.saveError = false;
      } catch (e) {
        touched.forEach((k) => this.touched.add(k));
        if (!this.saveError) BL.ui.toast('This device could not save the project' + (e && e.name === 'QuotaExceededError' ? ' because its storage is full. Remove some pictures, or' : '. To be safe,') + ' download a backup from the File menu.', { bad: true, ms: 20000 });
        this.saveError = true;
      }
      this.changed();
    }
    async close() {
      this.closed = true;
      if (this.sync) this.base = this.sync.base;
      const s = this.sync; this.sync = s;
      await this.save();
      this.detach();
      if (this.channel) this.channel.close();
      this.listeners.clear();
    }

    // Two tabs on the same project would overwrite each other's saves, so they pass changes along.
    openChannel() {
      if (typeof BroadcastChannel === 'undefined') return;
      this.channel = new BroadcastChannel('backlot-' + this.id);
      this.channel.onmessage = (e) => {
        const m = e.data;
        if (m.reload) { location.reload(); return; }
        if (this.room) return;
        if (m.hello) { const all = []; for (const c of BL.COLLS) for (const id in this.store.state[c]) all.push({ c, id, val: this.store.state[c][id] }); this.channel.postMessage({ full: all }); }
        if (m.changes) this.store.remote(m.changes);
        if (m.full && !this.greeted) {
          this.greeted = true;
          const keep = new Set(m.full.map((x) => x.c + '/' + x.id)), gone = [];
          for (const c of BL.COLLS) for (const id in this.store.state[c]) if (!keep.has(c + '/' + id)) gone.push({ c, id, val: null });
          this.store.remote(m.full.concat(gone));
        }
      };
      if (!this.room) this.channel.postMessage({ hello: 1 });
      setTimeout(() => { this.greeted = true; }, 1500);
    }

    // ---------- versions ----------
    snapshot() {
      const s = this.store.state, scenes = {};
      for (const id in s.scenes) if (s.scenes[id].num) scenes[id] = { num: s.scenes[id].num };
      return JSON.stringify({ blocks: s.blocks, title: s.meta.title || null, scenes });
    }
    addVersion(name, auto, data) {
      const v = { name, by: me.name || 'Someone', ts: Date.now(), data: data || this.snapshot(), auto: auto ? 1 : null };
      this.store.tx(() => {
        this.store.put('versions', uid(), v);
        if (auto) BL.sorted(this.store.state.versions, 'ts').filter((x) => x.auto).sort((a, b) => b.ts - a.ts).slice(8).forEach((x) => this.store.del('versions', x.id));
      }, { noUndo: true });
    }
    /** Keep a copy of the script as it stood before this sitting's first edit. */
    autoVersion(changes) {
      if (!this.canEdit) return;
      const blocks = Object.assign({}, this.store.state.blocks);
      for (const ch of changes) if (ch.c === 'blocks') { if (ch.before) blocks[ch.id] = ch.before; else delete blocks[ch.id]; }
      if (Object.keys(blocks).length < 3) return;
      const data = JSON.stringify(Object.assign(JSON.parse(this.snapshot()), { blocks }));
      const last = Object.values(this.store.state.versions).sort((a, b) => b.ts - a.ts)[0];
      if (last && last.data === data) return;
      this.addVersion('Before this session', true, data);
    }
    restore(v) {
      const d = JSON.parse(v.data), s = this.store;
      this.addVersion('Before restoring “' + v.name + '”', true);
      s.tx(() => {
        for (const id in s.state.blocks) if (!d.blocks[id]) s.del('blocks', id);
        for (const id in d.blocks) s.put('blocks', id, d.blocks[id]);
        if (d.title) s.put('meta', 'title', d.title);
      });
    }

    // ---------- live sharing ----------
    link(mode = 'edit') { return location.href.split('#')[0] + '#/join/' + this.room + (mode === 'edit' ? '' : '/' + mode); }
    setStatus(s) { if (this.status !== s) { this.status = s; this.changed(); } }
    async goLive() {
      const code = BL.roomCode(), t = new FirebaseTransport(code);
      await t.open({ create: true, title: this.title });
      this.room = code; this.mode = 'edit'; this.owner = true; this.base = {};
      this.attach(t, {});
      if (this.channel) this.channel.postMessage({ reload: 1 });
      await this.save();
    }
    /** Reconnect to the room this project already belongs to. */
    async connect() {
      if (!this.room || this.sync) return;
      this.setStatus('connecting');
      const t = new FirebaseTransport(this.room);
      try {
        await t.open();
        const data = await t.load();
        if (this.closed) { t.close(); return; }
        this.attach(t, data);
      } catch (e) {
        t.close();
        if (this.closed) return;
        this.liveError = e.message;
        if (e.code === 'closed' || e.code === 'missing') { this.endRoom('This project is no longer shared live. Your copy is still here and everything in it is saved on this device.'); return; }
        this.setStatus('error');
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.connect(), 20000);
      }
    }
    attach(t, data) {
      this.t = t; this.liveError = null;
      const sync = new Sync(this.store, t, this.base);
      this.sync = sync;
      sync.onBase = (c, id) => { if (DB.HEAVY.has(c)) this.touched.add(c + '/' + id); this.queueSave(); };
      sync.onStatus = () => {
        if (sync.error && sync.error !== this.lastError) { this.lastError = sync.error; BL.ui.toast('A change could not be sent to the live project. It is saved here and will be retried.', { bad: true }); }
        if (!sync.pending) sync.error = this.lastError = null;
        this.changed();
      };
      t.onError = (e) => { this.liveError = e.message; this.detach(); this.setStatus('error'); BL.ui.toast(e.message + ' You can keep working; changes are saved on this device.', { bad: true }); };
      t.onConnection = (up) => this.setStatus(up ? 'live' : 'offline');
      t.onPeers = (p) => { this.peers = p; this.changed(); if (this.onPeers) this.onPeers(p); };
      t.onClosed = () => { if (!this.ending) this.endRoom('The live session was ended by the person who shared it. Your copy is still here.'); };
      sync.start(data);
      this.status = 'connecting';
      t.presence(this.presenceInfo());
      this.changed();
    }
    detach() {
      clearTimeout(this.retry);
      if (this.sync) { this.base = this.sync.base; this.sync.stop(); this.sync = null; }
      if (this.t) { this.t.close(); this.t = null; }
      this.peers = {};
      if (this.onPeers) this.onPeers({});
    }
    endRoom(message) {
      this.detach();
      this.room = null; this.base = {}; this.mode = 'edit';
      this.setStatus('local');
      this.save();
      if (message) BL.ui.toast(message, { ms: 10000 });
    }
    async stopSharing() {
      const t = this.t;
      if (!t) return;
      this.ending = true;
      // Stop following the room before erasing it, or this device would take the erasure as edits to its own copy.
      this.detach();
      try { await t.destroy(); this.endRoom('Live sharing is off. Everyone keeps their own copy.'); } catch (e) { this.connect(); throw e; } finally { this.ending = false; }
    }
    presenceInfo() { return BL.clean(Object.assign({ name: me.name || 'Guest', color: me.color, at: Date.now(), mode: this.mode }, this.where)); }
    setWhere(w) {
      if (BL.eq(w, this.where)) return;
      this.where = w; this.sendPresence();
    }
    sendPresence() {
      if (!this.t || this.presenceTimer) return;
      this.presenceTimer = setTimeout(() => { this.presenceTimer = null; if (this.t) this.t.presence(this.presenceInfo()); }, 400);
    }
    static async join(code, mode) {
      const mine = (await DB.list()).find((p) => p.room === code);
      if (mine) {
        // Opening a view-only link to a project you can already edit does not take editing away.
        return Project.open(mine.id);
      }
      const t = new FirebaseTransport(code);
      try { await t.open(); const data = await t.load(); t.close(); return await Project.create(data, { base: data, room: code, mode, owner: false }); } catch (e) { t.close(); throw e; }
    }

    // ---------- export ----------
    exportOpts() {
      const s = this.store.state, D = BL.derive(s);
      return { D, title: Object.assign({ title: this.title }, s.meta.title), nums: D.st.nums ? D.nums : null, scenes: s.scenes };
    }
    pdf(opt = {}) {
      const s = this.store.state, D = BL.derive(s), st = D.st, rev = st.rev ? BL.REVISIONS[st.rev] : null;
      const r = BL.scriptPdf(D.layout, {
        paper: st.paper, nums: st.nums, rev: st.rev, title: this.title, pages: opt.pages,
        header: rev ? rev[0] + ' Rev. ' + (st.revDate || '') : '',
        titleLines: opt.noTitle ? null : BL.titleLines(s.meta.title, this.title, st.paper),
      });
      if (r.lost.length) BL.ui.toast('The PDF font has no ' + r.lost.slice(0, 6).join(' ') + ', so those print as “?”. Fountain and Final Draft exports keep them.', { bad: true });
      return r.bytes;
    }
    export(kind) {
      const o = this.exportOpts(), list = o.D.list, n = this.title;
      if (kind === 'pdf') BL.ui.download(n + '.pdf', this.pdf(), 'application/pdf');
      if (kind === 'fountain') BL.ui.download(n + '.fountain', BL.toFountain(list, o), 'text/plain;charset=utf-8');
      if (kind === 'fdx') BL.ui.download(n + '.fdx', BL.toFdx(list, o), 'application/xml');
      if (kind === 'backup') BL.ui.download(n + '.backlot', JSON.stringify({ app: 'backlot', v: 1, saved: new Date().toISOString(), state: this.store.state }), 'application/json');
    }
  }

  // ---------- building project contents ----------
  function stateFrom(parsed, title) {
    const st = new Store().state;
    const ids = addBlocks(st, parsed, null);
    st.meta.info = { title: (parsed.title.title && BL.plain(parsed.title.title).replace(/\s+/g, ' ')) || title || 'Untitled' };
    if (Object.keys(parsed.title).length) st.meta.title = Object.assign({}, parsed.title, { title: undefined });
    for (const n of parsed.notes) st.comments[uid()] = { c: 'blocks', ref: ids[n.at] || ids[0], text: n.text, by: 'Imported note', color: '#5b686b', ts: Date.now() };
    const heads = parsed.blocks.map((b, i) => [b, ids[i]]).filter(([b]) => b.t === 'heading');
    if (heads.length && heads.every(([b]) => b.num)) st.meta.settings = { nums: 1, lock: 1 };
    for (const c in st) for (const id in st[c]) { const v = BL.clean(st[c][id]); if (v) st[c][id] = v; else delete st[c][id]; }
    return { state: st, ids };
  }
  function addBlocks(st, parsed, after) {
    const keys = BL.keysBetween(after, null, parsed.blocks.length);
    return parsed.blocks.map((b, i) => {
      const id = uid(), { num, syn, ...rest } = b;
      st.blocks[id] = Object.assign({ o: keys[i] }, rest);
      if (num || syn) st.scenes[id] = BL.clean({ num, syn });
      return id;
    });
  }
  BL.blankState = (title) => stateFrom({ title: {}, blocks: [{ t: 'heading', x: '' }], notes: [], skipped: [] }, title).state;

  async function parseFile(file) {
    const text = await file.text(), name = file.name.replace(/\.[^.]+$/, '');
    if (/\.(backlot|json)$/i.test(file.name)) {
      let d;
      try { d = JSON.parse(text); } catch { throw new Error('"' + file.name + '" is not a readable Backlot backup.'); }
      if (d.app !== 'backlot' || !d.state || typeof d.state !== 'object') throw new Error('"' + file.name + '" is not a Backlot backup.');
      const st = new Store().state;
      for (const c of BL.COLLS) for (const id in d.state[c] || {}) if (/^[^.#$/[\]]+$/.test(id)) { const v = BL.clean(d.state[c][id]); if (v && typeof v === 'object') st[c][id] = v; }
      for (const c of ['frames', 'photos']) for (const id in st[c]) if (!/^data:image\//.test(st[c][id].img || '')) delete st[c][id];
      return { state: st, name };
    }
    if (/\.pdf$/i.test(file.name) || text.startsWith('%PDF')) throw new Error('PDF scripts cannot be imported. Export the script as Final Draft (.fdx) or Fountain instead.');
    const parsed = /\.fdx$/i.test(file.name) || /<FinalDraft/.test(text.slice(0, 500)) ? BL.parseFdx(text) : BL.parseFountain(text);
    if (!parsed.blocks.length) throw new Error('"' + file.name + '" has no script text in it.');
    return Object.assign(stateFrom(parsed, name), { parsed, name });
  }

  Object.assign(BL, { Project, COLORS, stateFrom, parseFile });
})(globalThis.BL = globalThis.BL || {});
