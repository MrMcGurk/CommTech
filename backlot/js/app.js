/* App shell: project list, navigation, sharing. */
(function (BL) {
  'use strict';
  const { html, ui, DB, Project, FirebaseTransport } = BL;
  const { useState, useEffect, useRef } = BL.hooks;
  const { Icon, IconBtn, Field, Menu, Empty, toast, ago } = ui;
  const app = (BL.app = { project: null }), inst = BL.install;

  const VIEWS = [['script', 'Script'], ['scenes', 'Cards'], ['breakdown', 'Breakdown'], ['boards', 'Boards'], ['locations', 'Locations'], ['people', 'People'], ['schedule', 'Schedule'], ['reports', 'Reports']];
  const goTo = (h) => { if (location.hash !== h) location.hash = h; };

  function setTheme(t) { BL.pref('theme', t); applyTheme(); }
  function applyTheme() { const t = BL.pref('theme') || 'auto'; document.documentElement.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; }
  const themeItems = () => [{ head: 'Appearance' }].concat([['auto', 'Match this device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, n]) => ({ label: n, on: (BL.pref('theme') || 'auto') === k, go: () => setTheme(k) })));

  async function needName() {
    if (BL.me().name) return true;
    const n = await ui.prompt('What should people call you?', 'Your name, shown on comments and next to your cursor', '', 'Continue');
    if (n) BL.setMe({ name: n.slice(0, 40) });
    return !!n;
  }
  function profile() {
    ui.modal('Your name and color', ({ close }) => {
      const [c, setC] = useState(BL.me().color), ref = useRef(null);
      return html`<form onSubmit=${(e) => { e.preventDefault(); BL.setMe({ name: ref.current.value.trim().slice(0, 40), color: c }); close(); if (app.redraw) app.redraw(); }}><div class="mb stack"><label class="fl"><span>Name</span><input class="fi" ref=${ref} maxlength="40" defaultValue=${BL.me().name} /></label>
        <div class="fl"><span>Cursor and comment color</span><div class="sw">${BL.COLORS.map((x, i) => html`<button type="button" key=${x} class=${c === x ? 'on' : ''} aria-label=${'Color ' + (i + 1)} aria-pressed=${c === x} style=${{ background: x }} onClick=${() => setC(x)} />`)}</div></div></div>
        <footer><button type="button" class="btn" onClick=${() => close()}>Cancel</button><button class="btn go">Save</button></footer></form>`;
    }, { size: 'small' });
  }

  // ---------- sharing ----------
  const RULES = `"backlot": {
  "rooms": {
    "$room": {
      ".read": "$room.length >= 12",
      ".write": "$room.length >= 12"
    }
  }
}`;
  async function copyText(t, what) {
    try { await navigator.clipboard.writeText(t); toast(what + ' copied.'); } catch { ui.prompt('Copy this', what, t, 'Done'); }
  }
  async function share(p) {
    if (!(await needName())) return;
    ui.modal('Work together', ({ close }) => {
      BL.useLive(p);
      const [busy, setBusy] = useState(false), [err, setErr] = useState(null);
      const start = async () => { setBusy(true); setErr(null); try { await p.goLive(); } catch (e) { setErr(e); } setBusy(false); };
      if (!FirebaseTransport.available) return html`<div class="mb"><p>Live sharing is not set up on this site. Add a database address in config.js. You can still send a backup file from the File menu.</p></div><footer><button class="btn go" onClick=${() => close()}>Done</button></footer>`;
      if (!p.room) return html`<div class="mb stack"><p>Go live and anyone with the link can write, comment, draw boards and plan the shoot with you at the same time.</p>
          <p class="hint">The project is copied to this site’s online database. Anyone who has the link can open it, so share it only with people you trust, and leave out private phone numbers and addresses.</p>
          ${err && html`<div class="warn"><p>${err.message}</p>${err.code === 'denied' && html`<p>Whoever runs the Firebase project needs to add this inside "rules":</p><pre>${RULES}</pre><button class="btn sm" onClick=${() => copyText(RULES, 'Rules')}>Copy rules</button>`}</div>`}</div>
        <footer><button class="btn" onClick=${() => close()}>Not now</button><button class="btn go" autofocus disabled=${busy} onClick=${start}>${busy ? 'Connecting…' : 'Go live'}</button></footer>`;
      const code = p.room.replace(/(.{4})(?=.)/g, '$1-'), peers = Object.values(p.peers).filter((x) => x && x.name);
      const row = (label, mode, note) => html`<div class="linkrow"><div><b>${label}</b><span>${note}</span></div><button class="btn" onClick=${() => copyText(p.link(mode), 'Link')}><${Icon} n="link" />Copy link</button></div>`;
      return html`<div class="mb stack">
          <div class="code"><span>Project code</span><b>${code}</b></div>
          ${location.protocol === 'file:' ? html`<p>You opened Backlot from a file, so there is no web link to send. Others can type this code under “Join a live project”.</p>` : html`${p.canEdit && row('Can edit', 'edit', 'Write and change everything')}${row('Can comment', 'comment', 'Read everything, add comments')}${row('Can view', 'view', 'Read only')}`}
          <p class="hint">The project code always gives editing. Comment and view links lock the controls, but they do not stop a determined person from editing.</p>
          <h3>Here now</h3><ul class="here"><li style=${{ '--c': BL.me().color }}>${BL.me().name} (you)</li>${peers.map((x, i) => html`<li key=${i} style=${{ '--c': x.color }}>${x.name}${x.mode === 'view' ? ', viewing' : x.mode === 'comment' ? ', commenting' : ''}</li>`)}</ul>
          ${p.status === 'error' && html`<p class="warn">${p.liveError}</p>`}</div>
        <footer>${p.owner && html`<button class="btn danger" disabled=${!p.t} onClick=${async () => { if (await ui.ask('Stop sharing with everyone?', 'The live copy is erased and the links stop working. Everyone keeps the copy on their own device.', 'Stop sharing', true)) { try { await p.stopSharing(); close(); } catch (e) { toast('Sharing could not be stopped: ' + e.message, { bad: true }); } } }}>Stop sharing</button>`}<span class="grow" /><button class="btn go" onClick=${() => close()}>Done</button></footer>`;
    });
  }

  async function importInto(p) {
    const [f] = await ui.pickFile('.fountain,.fdx,.txt,.spmd,.md,.backlot,.json');
    if (!f) return;
    try {
      const r = await BL.parseFile(f);
      const q = await Project.create(r.state); await q.close();
      if (r.parsed && r.parsed.skipped.length) toast('Imported. ' + r.parsed.skipped.length + ' section or outline lines have no place in a script page and were left out.');
      goTo('#/p/' + q.id);
    } catch (e) { toast(e.message, { bad: true }); }
  }

  // ---------- project shell ----------
  const STATUS = { connecting: 'Connecting…', live: 'Live', offline: 'Offline, changes are kept here', error: 'Not connected, retrying' };
  function Shell({ p, view }) {
    const [, tick] = useState(0), [focus, setFocus] = useState(null);
    useEffect(() => {
      let t = null;
      const f = () => { if (!t) t = setTimeout(() => { t = null; tick((n) => n + 1); }, 50); };
      const a = p.store.on(f), b = p.on(f);
      app.redraw = f;
      return () => { a(); b(); clearTimeout(t); app.redraw = null; };
    }, [p]);
    useEffect(() => { document.title = p.title + ' - Backlot'; });
    useEffect(() => {
      const key = (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA)$/.test(e.target.nodeName) || e.target.isContentEditable;
        if (k === 's') { e.preventDefault(); p.save().then(() => !p.saveError && toast('Saved on this device. Backlot also saves as you go.')); }
        if (k === 'z' && !typing && !document.querySelector('.veil') && p.canEdit) { e.preventDefault(); if (e.shiftKey) p.store.redo(); else p.store.undo(); }
      };
      document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
    }, [p]);
    const D = BL.derive(p.store.state);
    const go = (v, scene) => { setFocus(scene || null); goTo('#/p/' + p.id + '/' + v); };
    const V = { script: BL.ScriptView, scenes: BL.ScenesView, breakdown: BL.BreakdownView, boards: BL.BoardsView, locations: BL.LocationsView, people: BL.PeopleView, schedule: BL.ScheduleView, reports: BL.ReportsView }[view] || BL.ScriptView;
    const peers = Object.entries(p.peers).filter(([, x]) => x && x.name);
    const status = p.room ? STATUS[p.status] : p.saveError ? 'Not saved' : p.saved ? 'Saved on this device' : 'Saving…';
    return html`<div class="shell">
      <header class="top"><a class="home" href="#/" aria-label="All projects" title="All projects"><${Icon} n="left" /></a>
        <${Field} cls="ptitle" label="Project title" hideLabel value=${p.title} disabled=${!p.canEdit} onSave=${(v) => v.trim() && p.store.tx(() => { p.store.patch('meta', 'info', { title: v.trim() }); if ((p.store.get('meta', 'title') || {}).title) p.store.patch('meta', 'title', { title: v.trim() }); })} />
        <span class=${'stat ' + (p.room ? p.status : p.saveError ? 'error' : '')} role="status">${status}</span>${p.mode !== 'edit' && html`<span class="pill">${p.mode === 'view' ? 'View only' : 'Comment only'}</span>`}<span class="grow" />
        <span class="faces">${peers.slice(0, 5).map(([k, x]) => html`<span key=${k} class="face" style=${{ '--c': x.color }} title=${x.name + ' is in ' + ((VIEWS.find((v) => v[0] === x.view) || ['', 'the project'])[1])}>${x.name.trim().slice(0, 1).toUpperCase()}</span>`)}${peers.length > 5 && html`<span class="face more">+${peers.length - 5}</span>`}</span>
        <${Menu} label="File" right items=${[{ head: 'Export script' }, { label: 'PDF', go: () => p.export('pdf') }, { label: 'Final Draft (.fdx)', go: () => p.export('fdx') }, { label: 'Fountain (.fountain)', go: () => p.export('fountain') }, '-', { label: 'Import as a new project', go: () => importInto(p) }, { label: 'Download project backup', go: () => p.export('backup') }, '-', { label: 'Title page', go: () => BL.titleDialog(p) }, { label: 'Script setup and revisions', go: () => BL.setupDialog(p) }, { label: 'Your name and color', go: profile }, '-'].concat(themeItems())} />
        <button class="btn go" onClick=${() => share(p)}><${Icon} n="share" /><span class="lbl">${p.room ? 'Sharing' : 'Share'}</span></button></header>
      <nav class="rail" aria-label="Project">${VIEWS.map(([k, n]) => html`<a key=${k} href=${'#/p/' + p.id + '/' + k} class=${view === k ? 'on' : ''} aria-current=${view === k ? 'page' : undefined} onClick=${() => setFocus(null)}><${Icon} n=${k} s=${21} /><span>${n}</span></a>`)}</nav>
      <main><${V} key=${view} p=${p} D=${D} go=${go} focusScene=${focus} clearFocus=${() => setFocus(null)} /></main></div>`;
  }

  // ---------- project list ----------
  function Home() {
    const [list, setList] = useState(null), [code, setCode] = useState(''), [, tick] = useState(0);
    const load = () => DB.list().then(setList);
    useEffect(() => { load(); document.title = 'Backlot'; app.redraw = () => tick((n) => n + 1); return () => { app.redraw = null; }; }, []);
    const make = async (state) => { const p = await Project.create(state); await p.close(); goTo('#/p/' + p.id + '/script'); };
    const create = async () => { const t = await ui.prompt('New project', 'Working title', '', 'Create project'); if (t) make(BL.blankState(t)); };
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const join = (e) => { e.preventDefault(); const m = /#\/join\/([A-Za-z0-9]+)(\/\w+)?/.exec(code); goTo('#/join/' + (m ? m[1] + (m[2] || '') : clean)); };
    const rename = async (x) => { const t = await ui.prompt('Rename project', 'Title', x.title); if (!t) return; const p = await Project.open(x.id); if (!p.canEdit) { toast('You can only view this project.'); await p.close(); return; } p.store.patch('meta', 'info', { title: t }); await p.close(); load(); };
    const dup = async (x) => { const p = await Project.open(x.id), st = p.store.state; await p.close(); const q = await Project.create(Object.assign({}, st, { meta: Object.assign({}, st.meta, { info: { title: x.title + ' (copy)' } }) })); await q.close(); load(); };
    const del = async (x) => { if (await ui.ask('Delete “' + x.title + '”?', x.room ? 'This removes your copy from this device. The live project stays online for everyone else.' : 'This removes the project from this device for good. Download a backup first if you might want it again.', 'Delete', true)) { await DB.remove(x.id); load(); } };
    const back = async (x) => { const p = await Project.open(x.id); p.export('backup'); await p.close(); };
    return html`<div class="homepage"><header class="hometop"><h1 class="mark"><i /><i /><i /><i /><span>Backlot</span></h1><span class="grow" />
        <button class="btn" onClick=${profile}>${BL.me().name || 'Set your name'}</button><${Menu} cls="btn" label="Appearance" right items=${themeItems()} /></header>
      ${!DB.ok && html`<p class="warn">This browser is blocking storage, so nothing will be saved after you close the tab. Leave private browsing, or download backups as you work.</p>`}
      <div class="homegrid"><section><h2>Projects</h2>
          ${list && list.length ? html`<ul class="plist">${list.map((x) => html`<li key=${x.id}><a href=${'#/p/' + x.id + '/script'}><b>${x.title}</b><span>${x.pages || 1} ${x.pages === 1 ? 'page' : 'pages'}, ${x.scenes || 0} ${x.scenes === 1 ? 'scene' : 'scenes'}. Changed ${ago(x.updated)}${x.room ? '. Shared live' : ''}</span></a>
            <${Menu} cls="ib" icon="more" right title=${'Actions for ' + x.title} items=${[{ label: 'Rename', go: () => rename(x) }, { label: 'Duplicate', go: () => dup(x) }, { label: 'Download backup', go: () => back(x) }, '-', { label: 'Delete', danger: 1, go: () => del(x) }]} /></li>`)}</ul>`
          : list ? html`<${Empty} title="Nothing here yet"><p>Start a blank script, bring one in from another program, or open the example to see how a finished project fits together.</p></${Empty}>` : null}</section>
        <section class="start"><button class="btn go big" onClick=${create}><${Icon} n="plus" />New project</button><button class="btn big" onClick=${() => importInto()}>Import a script</button><p class="hint">Final Draft (.fdx), Fountain, plain text, or a Backlot backup. Celtx and Fade In can both export these.</p><button class="btn big" onClick=${() => make(BL.sampleState())}>Open the example</button>
          <form class="join" onSubmit=${join}><label class="fl"><span>Join a live project</span><input class="fi" placeholder="Code or link" value=${code} onInput=${(e) => setCode(e.target.value)} autocomplete="off" /></label><button class="btn" disabled=${clean.length < 12}>Join</button></form>
          ${inst.ready && inst.prompt ? html`<button class="btn big" onClick=${inst.go}>Install Backlot</button><p class="hint">Opens in its own window and works without internet. Your projects here come with it.</p>` : inst.ready && inst.how ? html`<p class="hint">${inst.how}</p>` : null}</section></div></div>`;
  }

  // ---------- routing ----------
  let token = 0;
  const root = () => document.getElementById('app');
  const show = (v) => BL.renderTo(v, root());
  async function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/'), mine = ++token;
    if (parts[0] === 'p' && parts[1]) {
      if (!app.project || app.project.id !== parts[1]) {
        await leave();
        const p = await Project.open(parts[1]);
        if (mine !== token) { if (p) p.close(); return; }
        if (!p) { toast('That project is not on this device.', { bad: true }); goTo('#/'); return; }
        app.project = p;
        if (p.room) p.connect();
      }
      show(html`<${Shell} key=${app.project.id} p=${app.project} view=${parts[2] || 'script'} />`);
      return;
    }
    await leave();
    if (mine !== token) return;
    if (parts[0] === 'join' && parts[1]) {
      show(html`<div class="wait"><p>Joining the live project…</p></div>`);
      if (!(await needName())) { goTo('#/'); return; }
      try {
        const p = await Project.join(parts[1].toUpperCase(), /^(view|comment)$/.test(parts[2]) ? parts[2] : 'edit');
        if (mine !== token) { p.close(); return; }
        app.project = p;
        p.connect();
        location.replace('#/p/' + p.id + '/script');
      } catch (e) { toast(e.message, { bad: true }); goTo('#/'); }
      return;
    }
    show(html`<${Home} key="home" />`);
  }
  async function leave() { const p = app.project; if (!p) return; app.project = null; show(html`<div class="wait" />`); await p.close(); }

  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => { if (document.hidden && app.project) app.project.save(); });
  window.addEventListener('pagehide', () => { if (app.project) app.project.save(); });
  window.addEventListener('beforeunload', (e) => { if (app.project && !app.project.saved) { app.project.save(); if (app.project.saveError) e.preventDefault(); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  applyTheme();
  DB.open().then(route);
})(globalThis.BL = globalThis.BL || {});
