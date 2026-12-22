/* Script view: scene list, page, comments, versions, find and replace, page preview. */
(function (BL) {
  'use strict';
  const { html, ui, TYPES, Editor } = BL;
  const { useState, useEffect, useRef } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Check, Menu, Tabs, Empty, toast, ago } = ui;

  /** Re-render when the project changes; used by dialogs, which live outside the main tree. */
  BL.useLive = function (p) {
    const [, tick] = useState(0);
    useEffect(() => { const f = () => tick((n) => n + 1); const a = p.store.on(f), b = p.on(f); return () => { a(); b(); }; }, [p]);
  };

  // ---------- comments (shared by every view) ----------
  function addComment(p, target, text) {
    const me = BL.me();
    p.store.put('comments', BL.uid(), { c: target.c, ref: target.ref, q: target.q, text, by: me.name || 'Guest', color: me.color, ts: Date.now() });
  }
  function Compose({ onSend, label, placeholder, focus }) {
    const [v, set] = useState('');
    const send = () => { const t = v.trim(); if (t) { onSend(t); set(''); } };
    const ref = useRef(null);
    useEffect(() => { if (focus) ref.current.focus(); }, [focus]);
    return html`<form class="compose" onSubmit=${(e) => { e.preventDefault(); send(); }}>
      <textarea class="fi" ref=${ref} rows="2" aria-label=${label} placeholder=${placeholder} value=${v} onInput=${(e) => set(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } }} />
      <button class="btn" disabled=${!v.trim()}>${label}</button></form>`;
  }
  function Comment({ p, c, where, onGo }) {
    const [open, setOpen] = useState(false);
    const can = p.mode !== 'view', mine = c.by === (BL.me().name || 'Guest') || p.canEdit;
    return html`<article class=${'cm' + (c.done ? ' done' : '')} style=${{ '--c': c.color || '#5b686b' }}>
      <header><b>${c.by}</b><time>${ago(c.ts)}</time></header>
      ${where && html`<button class="where" onClick=${onGo}>${where}</button>`}
      <p>${c.text}</p>
      ${BL.sorted(c.replies || {}, 'ts').sort((a, b) => a.ts - b.ts).map((r) => html`<div class="reply" key=${r.id} style=${{ '--c': r.color || '#5b686b' }}><b>${r.by}</b> <time>${ago(r.ts)}</time><p>${r.text}</p></div>`)}
      ${can && html`<footer><button class="tx" onClick=${() => setOpen(!open)}>Reply</button><button class="tx" onClick=${() => p.store.patch('comments', c.id, { done: c.done ? null : 1 })}>${c.done ? 'Reopen' : 'Resolve'}</button>
        ${mine && html`<button class="tx" onClick=${() => { p.store.del('comments', c.id); toast('Comment deleted.', { act: ['Undo', () => p.store.undo()] }); }}>Delete</button>`}</footer>`}
      ${open && html`<${Compose} focus=${1} label="Reply" onSend=${(t) => { const me = BL.me(); p.store.patch('comments', c.id, { replies: Object.assign({}, c.replies, { [BL.uid(8)]: { text: t, by: me.name || 'Guest', color: me.color, ts: Date.now() } }) }); setOpen(false); }} />`}
    </article>`;
  }
  /** Comments attached to one thing (a shot, a location, a scene). */
  function Thread({ p, c, id }) {
    const list = Object.entries(p.store.state.comments).map(([k, v]) => Object.assign({ id: k }, v)).filter((x) => x.c === c && x.ref === id).sort((a, b) => a.ts - b.ts);
    return html`<section class="thread"><h4>Comments</h4>${list.map((x) => html`<${Comment} key=${x.id} p=${p} c=${x} />`)}
      ${p.mode !== 'view' && html`<${Compose} label="Comment" placeholder="Add a comment" onSend=${(t) => addComment(p, { c, ref: id }, t)} />`}</section>`;
  }

  function CommentsPanel({ p, D, cur, ed, focus, setFocus }) {
    const [show, setShow] = useState('open');
    const pos = new Map(D.list.map((b, i) => [b.id, i]));
    const all = Object.entries(p.store.state.comments).map(([id, v]) => Object.assign({ id }, v)).filter((c) => c.c === 'blocks');
    const list = all.filter((c) => (show === 'open' ? !c.done : c.done)).sort((a, b) => (pos.has(a.ref) ? pos.get(a.ref) : 1e9) - (pos.has(b.ref) ? pos.get(b.ref) : 1e9) || a.ts - b.ts);
    const b = cur && p.store.get('blocks', cur);
    const snip = (id) => { const x = p.store.get('blocks', id); return x ? BL.plain(x.x || '').slice(0, 60) || TYPES[x.t].name : null; };
    return html`<div class="pan">
      ${p.mode !== 'view' && (b ? html`<div class="target"><span>On: ${snip(cur) || 'this line'}</span></div><${Compose} focus=${focus} label="Comment" placeholder="Comment on this line" onSend=${(t) => { addComment(p, { c: 'blocks', ref: cur }, t); setShow('open'); setFocus(0); }} />` : html`<p class="hint">Click a line in the script to comment on it.</p>`)}
      <${Tabs} label="Comment filter" value=${show} onPick=${setShow} options=${[['open', 'Open (' + all.filter((c) => !c.done).length + ')'], ['done', 'Resolved (' + all.filter((c) => c.done).length + ')']]} />
      ${list.map((c) => html`<${Comment} key=${c.id} p=${p} c=${c} where=${snip(c.ref) || 'Line was deleted'} onGo=${() => { if (ed.current && p.store.get('blocks', c.ref)) { ed.current.caret(c.ref, 0); ed.current.reveal(c.ref, true); } }} />`)}
      ${!list.length && html`<p class="hint">${show === 'open' ? 'No open comments.' : 'Nothing resolved yet.'}</p>`}
    </div>`;
  }

  // ---------- versions ----------
  function compare(p, v) {
    const old = JSON.parse(v.data).blocks, now = p.store.state.blocks;
    const all = {};
    for (const id in old) all[id] = old[id];
    for (const id in now) all[id] = now[id];
    const rows = BL.sorted(all).map((b) => {
      const a = old[b.id], c = now[b.id];
      if (!a) return { b, k: 'add', x: c.x || '' };
      if (!c) return { b, k: 'del', x: a.x || '' };
      if ((a.x || '') === (c.x || '') && a.t === c.t) return { b, k: a.o === c.o ? 'same' : 'moved', x: c.x || '' };
      return { b, k: 'chg', a: a.x || '', x: c.x || '' };
    }).filter((r) => r.x || r.a);
    const count = (k) => rows.filter((r) => r.k === k).length;
    const near = new Set();
    rows.forEach((r, i) => { if (r.k !== 'same') for (let j = i - 2; j <= i + 2; j++) near.add(j); });
    const words = (r) => {
      const out = []; let at = 0;
      for (const h of BL.wordHunks(r.a, r.x)) { out.push(r.a.slice(at, h.s)); if (h.e > h.s) out.push(html`<del>${r.a.slice(h.s, h.e)}</del>`); if (h.r) out.push(html`<ins>${h.r}</ins>`); at = h.e; }
      out.push(r.a.slice(at)); return out;
    };
    ui.modal('Changes since “' + v.name + '”', ({ close }) => html`<div class="mb diff">
      <p>${count('add')} added, ${count('del')} removed, ${count('chg')} rewritten, ${count('moved')} moved.</p>
      ${rows.map((r, i) => (near.has(i) ? html`<div key=${r.b.id} class=${'dl t-' + r.b.t + ' ' + r.k}>${r.k === 'chg' ? words(r) : r.k === 'add' ? html`<ins>${r.x}</ins>` : r.k === 'del' ? html`<del>${r.x}</del>` : r.x}</div>` : near.has(i - 1) ? html`<div key=${r.b.id} class="skip">…</div>` : null))}
      ${!near.size && html`<p>The script has not changed since this version.</p>`}</div>
      <footer><button class="btn" onClick=${() => close()}>Close</button></footer>`, { size: 'wide' });
  }
  function VersionsPanel({ p }) {
    const list = Object.entries(p.store.state.versions).map(([id, v]) => Object.assign({ id }, v)).sort((a, b) => b.ts - a.ts);
    return html`<div class="pan">
      ${p.canEdit && html`<button class="btn wide" onClick=${async () => { const n = await ui.prompt('Save a version', 'Version name', 'Draft ' + (list.filter((v) => !v.auto).length + 1), 'Save version'); if (n) { p.addVersion(n); toast('Version saved.'); } }}>Save this version</button>`}
      <p class="hint">Versions keep the script and title page. A copy is also kept automatically before each sitting’s first edit.</p>
      ${list.map((v) => html`<article class="ver" key=${v.id}><b>${v.name}</b><span>${new Date(v.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${v.by}${v.auto ? ' (automatic)' : ''}</span>
        <div><button class="tx" onClick=${() => compare(p, v)}>Compare</button>
        ${p.canEdit && html`<button class="tx" onClick=${async () => { if (await ui.ask('Restore this version?', 'The script goes back to “' + v.name + '”. The current script is saved as a version first.', 'Restore')) { p.restore(v); toast('Restored “' + v.name + '”.'); } }}>Restore</button>
        <button class="tx" onClick=${async () => { if (await ui.ask('Delete this version?', '“' + v.name + '” will be removed. The script itself is not affected.', 'Delete', true)) p.store.tx(() => p.store.del('versions', v.id), { noUndo: true }); }}>Delete</button>`}</div></article>`)}
    </div>`;
  }

  // ---------- scene panel ----------
  const COLORS = ['', '#e4572e', '#e9b949', '#5fa777', '#4c8fc7', '#9b72cf', '#d977a5', '#8a9699'];
  const Swatches = ({ value, onSave, disabled }) => html`<div class="sw" role="group" aria-label="Color">${COLORS.map((c) => html`<button type="button" key=${c} class=${(value || '') === c ? 'on' : ''} disabled=${disabled} aria-label=${c ? 'Color ' + (COLORS.indexOf(c)) : 'No color'} aria-pressed=${(value || '') === c} style=${{ background: c || 'transparent' }} onClick=${() => onSave(c || null)} />`)}</div>`;
  function ScenePanel({ p, D, scene, go }) {
    if (!scene) return html`<div class="pan"><p class="hint">Click inside a scene to see its details. Scenes start with a heading such as INT. KITCHEN - DAY.</p></div>`;
    const s = p.store.state, m = scene.m, set = (f) => p.store.patch('scenes', scene.id, f), ro = !p.canEdit;
    const day = m.day && s.days[m.day], shots = Object.values(s.shots).filter((x) => x.sc === scene.id).length;
    const link = s.sets[BL.slug(scene.loc)], loc = link && s.locations[link.loc];
    return html`<div class="pan" key=${scene.id}>
      <h3 class="sh"><span class=${'dot k-' + scene.kind} />${scene.num}. ${scene.head}</h3>
      <p class="facts">${BL.eighths(scene.eighths)} pages · page ${scene.page} · about ${BL.mins(scene.est)} to shoot</p>
      <${Field} area rows=${3} label="Synopsis" value=${m.syn} disabled=${ro} placeholder="What changes in this scene?" onSave=${(v) => set({ syn: v || null })} />
      <div class="fl"><span>Card color</span><${Swatches} value=${m.color} disabled=${ro} onSave=${(v) => set({ color: v })} /></div>
      <${Field} area rows=${3} label="Production notes" value=${m.notes} disabled=${ro} onSave=${(v) => set({ notes: v || null })} />
      <dl class="links">
        <dt>Cast</dt><dd>${scene.cast.map((k) => D.chars[k].name).join(', ') || 'None'}</dd>
        <dt>Elements</dt><dd><button class="tx" onClick=${() => go('breakdown', scene.id)}>${Object.keys(m.tags || {}).filter((k) => s.elements[k]).length} tagged</button></dd>
        <dt>Shots</dt><dd><button class="tx" onClick=${() => go('boards', scene.id)}>${shots || 'None yet'}</button></dd>
        <dt>Location</dt><dd><button class="tx" onClick=${() => go('locations')}>${loc ? loc.name : 'Not chosen'}</button></dd>
        <dt>Shoot day</dt><dd><button class="tx" onClick=${() => go('schedule')}>${day ? ui.niceDate(day.date) : 'Not scheduled'}</button></dd>
      </dl>
      <${Thread} p=${p} c="scenes" id=${scene.id} />
    </div>`;
  }

  // ---------- page preview ----------
  const seg = (l) => {
    if (!l.st) return l.text;
    const out = [];
    for (let i = 0; i < l.text.length;) { let j = i + 1; while (j < l.text.length && l.st[j] === l.st[i]) j++; const st = l.st[i]; out.push(st ? html`<span class=${(st & 1 ? 'sb ' : '') + (st & 2 ? 'si ' : '') + (st & 4 ? 'su' : '')}>${l.text.slice(i, j)}</span>` : l.text.slice(i, j)); i = j; }
    return out;
  };
  const Line = ({ l, nums, rev }) => {
    const col = l.align === 'r' ? l.col + l.w - l.text.length : l.align === 'c' ? l.col + (l.w - l.text.length) / 2 : l.col;
    const at = (c) => ({ top: (6 + l.y) * 16 + 'px', left: c * 9.6 + 'px' });
    return html`<div class=${'pl' + (l.bold ? ' sb' : '')} style=${at(col)}>${seg(l)}</div>
      ${nums && l.num !== undefined && html`<div class="pl" style=${at(l.col - 4 - l.num.length)}>${l.num}</div><div class="pl" style=${at(77)}>${l.num}</div>`}
      ${rev && l.rev === rev && html`<div class="pl" style=${at(80)}>*</div>`}`;
  };
  function Preview({ p, D }) {
    const st = D.st, rev = st.rev ? BL.REVISIONS[st.rev] : null, cls = 'sheet' + (st.paper === 'a4' ? ' a4' : '');
    return html`<div class="preview">
      <div class=${cls} aria-label="Title page">${BL.titleLines(p.store.state.meta.title, p.title, st.paper).map((l, i) => html`<${Line} key=${i} l=${l} />`)}</div>
      ${D.layout.pages.map((pg) => html`<div class=${cls} key=${pg.n} aria-label=${'Page ' + pg.n}>
        ${rev && html`<div class="pl" style=${{ top: '48px', left: '144px' }}>${rev[0]} Rev. ${st.revDate}</div>`}
        ${pg.n > 1 && html`<div class="pl" style=${{ top: '48px', left: (74 - String(pg.n).length) * 9.6 + 'px' }}>${pg.n}.</div>`}
        ${pg.lines.map((l, i) => html`<${Line} key=${i} l=${l} nums=${st.nums} rev=${st.rev} />`)}</div>`)}
    </div>`;
  }

  // ---------- dialogs ----------
  function titleDialog(p) {
    const Body = ({ close }) => {
      BL.useLive(p);
      const t = p.store.get('meta', 'title') || {}, D = BL.derive(p.store.state);
      const set = (k, v) => p.store.patch('meta', 'title', { [k]: v || null });
      return html`<div class="mb split"><div class="stack">
          <${Field} label="Title" value=${t.title || p.title} disabled=${!p.canEdit} onSave=${(v) => p.store.tx(() => { set('title', v); if (v.trim()) p.store.patch('meta', 'info', { title: v.trim() }); })} />
          <${Field} label="Credit" value=${t.credit} placeholder="Written by" disabled=${!p.canEdit} onSave=${(v) => set('credit', v)} />
          <${Field} label="Author" value=${t.author} disabled=${!p.canEdit} onSave=${(v) => set('author', v)} />
          <${Field} label="Based on" value=${t.source} disabled=${!p.canEdit} onSave=${(v) => set('source', v)} />
          <${Field} label="Draft" value=${t.draft} placeholder="Second draft" disabled=${!p.canEdit} onSave=${(v) => set('draft', v)} />
          <${Field} label="Draft date" value=${t.date} disabled=${!p.canEdit} onSave=${(v) => set('date', v)} />
          <${Field} area label="Contact" value=${t.contact} disabled=${!p.canEdit} onSave=${(v) => set('contact', v)} />
          <${Field} label="Copyright" value=${t.copyright} disabled=${!p.canEdit} onSave=${(v) => set('copyright', v)} />
        </div><div class="mini"><div class=${'sheet' + (D.st.paper === 'a4' ? ' a4' : '')}>${BL.titleLines(t, p.title, D.st.paper).map((l, i) => html`<${Line} key=${i} l=${l} />`)}</div></div></div>
        <footer><button class="btn go" onClick=${() => close()}>Done</button></footer>`;
    };
    ui.modal('Title page', Body, { size: 'wide' });
  }
  function setupDialog(p) {
    const Body = ({ close }) => {
      BL.useLive(p);
      const st = BL.settingsOf(p.store.state), set = (f) => p.store.patch('meta', 'settings', f), ro = !p.canEdit;
      const lock = (on) => p.store.tx(() => {
        const D = BL.derive(p.store.state);
        for (const s of D.scenes) p.store.patch('scenes', s.id, { num: on ? s.num : null });
        set({ lock: on, nums: on ? 1 : st.nums });
      });
      const rev = BL.REVISIONS[st.rev];
      return html`<div class="mb stack">
        <div class="two"><${Pick} label="Paper" value=${st.paper} disabled=${ro} options=${Object.entries(BL.PAPER).map(([k, v]) => [k, v.name])} onSave=${(v) => set({ paper: v })} />
        <${Pick} label="Space above scene headings" value=${st.headSpace} disabled=${ro} options=${[[2, 'Two lines'], [1, 'One line']]} onSave=${(v) => set({ headSpace: +v })} /></div>
        <${Check} label="Bold scene headings" value=${st.boldHead} disabled=${ro} onSave=${(v) => set({ boldHead: v })} />
        <${Check} label="Add (CONT'D) when a character keeps speaking after action" value=${st.contd} disabled=${ro} onSave=${(v) => set({ contd: v })} />
        <h3>Scene numbers</h3>
        <${Check} label="Show and print scene numbers" value=${st.nums} disabled=${ro} onSave=${(v) => set({ nums: v })} />
        <${Check} label="Lock scene numbers, so scenes added later become 4A, 4B" value=${st.lock} disabled=${ro} onSave=${lock} />
        <h3>Revisions</h3>
        <p class="hint">Once the crew has a printed script, start a revision. Changed lines get a star in the margin and pages carry the revision color’s name.</p>
        ${st.rev ? html`<p class="revnow"><span style=${{ background: rev[1] }} />${rev[0]} revision, ${st.revDate}</p><${Check} label="Mark changes as I write" value=${st.revOn} disabled=${ro} onSave=${(v) => set({ revOn: v })} />` : null}
        <div class="row">
          ${st.rev < BL.REVISIONS.length - 1 && html`<button class="btn" disabled=${ro} onClick=${() => { p.addVersion('Before ' + BL.REVISIONS[st.rev + 1][0] + ' revision'); set({ rev: st.rev + 1, revOn: 1, revDate: new Date().toLocaleDateString() }); }}>Start ${BL.REVISIONS[st.rev + 1][0]} revision</button>`}
          ${st.rev ? html`<button class="btn" disabled=${ro} onClick=${async () => { if (await ui.ask('Clear revisions?', 'All revision stars are removed and the script goes back to a white draft.', 'Clear revisions')) p.store.tx(() => { for (const id in p.store.state.blocks) if (p.store.state.blocks[id].r) p.store.patch('blocks', id, { r: null }); set({ rev: 0, revOn: 0, revDate: null }); }); }}>Clear revisions</button>` : null}
        </div></div>
        <footer><button class="btn go" onClick=${() => close()}>Done</button></footer>`;
    };
    ui.modal('Script setup', Body);
  }
  function keysDialog() {
    const M = Editor.MOD, A = Editor.ALT;
    const rows = [['Next element', 'Enter'], ['Switch element or add a parenthetical', 'Tab'], ['New line inside an element', 'Shift+Enter'], ...Editor.ORDER.map((t, i) => [TYPES[t].name, A + (i + 1)]), ['Bold, italic, underline', M + 'B, ' + M + 'I, ' + M + 'U'], ['Undo, redo', M + 'Z, ' + M + 'Shift+Z'], ['Find and replace', M + 'F'], ['Comment on this line', M + 'Shift+M'], ['Start this line on a new page', M + 'Enter'], ['Leave the page (for keyboard navigation)', 'Esc']];
    ui.modal('Keyboard shortcuts', ({ close }) => html`<div class="mb"><table class="keys"><tbody>${rows.map(([a, k]) => html`<tr key=${a}><td>${a}</td><td><kbd>${k}</kbd></td></tr>`)}</tbody></table></div><footer><button class="btn go" onClick=${() => close()}>Done</button></footer>`);
  }

  // ---------- find and replace ----------
  function FindBar({ p, ed, close }) {
    const [q, setQ] = useState(''), [r, setR] = useState(''), [cs, setCs] = useState(false), [at, setAt] = useState(-1), ref = useRef(null);
    BL.hooks.useLayoutEffect(() => { ref.current.focus(); }, []);
    const hits = [];
    if (q) {
      // One Unicode character can change length when lowercased, so match with a regex instead of toLowerCase().
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'gu' : 'giu');
      for (const b of BL.blocksOf(p.store.state.blocks)) for (const m of (b.x || '').matchAll(re)) hits.push({ id: b.id, off: m.index, n: m[0].length });
    }
    const go = (i) => { if (!hits.length) return; i = (i + hits.length) % hits.length; setAt(i); const h = hits[i], e = ed.current; if (e) { e.select({ id: h.id, off: h.off }, { id: h.id, off: h.off + h.n }); e.reveal(h.id, true); } };
    const back = () => ref.current && ref.current.focus();
    const swap = () => { const i = Math.min(Math.max(at, 0), hits.length - 1), h = hits[i]; if (!h) return; const x = p.store.get('blocks', h.id).x; ed.current.cmd(() => { ed.current.edit(h.id, { x: x.slice(0, h.off) + r + x.slice(h.off + h.n) }); return { a: { id: h.id, off: h.off }, b: { id: h.id, off: h.off + r.length } }; }); setAt(i - 1); back(); };
    const all = () => {
      const by = {}; hits.forEach((h) => (by[h.id] = by[h.id] || []).push(h));
      ed.current.cmd(() => { for (const id in by) { let x = p.store.get('blocks', id).x; for (const h of by[id].reverse()) x = x.slice(0, h.off) + r + x.slice(h.off + h.n); ed.current.edit(id, { x }); } });
      toast('Replaced ' + hits.length + (hits.length === 1 ? ' match.' : ' matches.'), { act: ['Undo', () => p.store.undo()] }); setAt(-1);
    };
    return html`<div class="find" role="search" onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <input class="fi" ref=${ref} placeholder="Find" aria-label="Find" value=${q} onInput=${(e) => { setQ(e.target.value); setAt(-1); }} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); go(at + (e.shiftKey ? -1 : 1)); back(); } }} />
      <span class="count" aria-live="polite">${q ? (hits.length ? (at >= 0 ? at + 1 + ' of ' : '') + hits.length : 'No matches') : ''}</span>
      <${IconBtn} n="up" label="Previous match" disabled=${!hits.length} onClick=${() => { go(at - 1); back(); }} /><${IconBtn} n="down" label="Next match" disabled=${!hits.length} onClick=${() => { go(at + 1); back(); }} />
      ${p.canEdit && html`<input class="fi" placeholder="Replace with" aria-label="Replace with" value=${r} onInput=${(e) => setR(e.target.value)} />
      <button class="btn sm" disabled=${!hits.length} onClick=${swap}>Replace</button><button class="btn sm" disabled=${!hits.length} onClick=${all}>Replace all</button>`}
      <${Check} label="Match case" value=${cs} onSave=${(v) => setCs(!!v)} /><${IconBtn} n="x" label="Close find" onClick=${close} /></div>`;
  }

  // ---------- the view ----------
  function ScriptView({ p, D, go, focusScene, clearFocus }) {
    const host = useRef(null), sc = useRef(null), ed = useRef(null);
    const small = innerWidth < 1100;
    const [cur, setCur] = useState(null), [tab, setTab] = useState('scene'), [side, setSide] = useState(small ? false : BL.pref('side') !== false), [nav, setNav] = useState(small ? false : BL.pref('nav') !== false);
    const [find, setFind] = useState(false), [pages, setPages] = useState(false), [zoom, setZoom] = useState(BL.pref('zoom') || 0), [fit, setFit] = useState(1), [focus, setFocus] = useState(0);
    const open = (t) => { setTab(t); setSide(true); };

    useEffect(() => {
      if (pages) return;
      const e = new Editor(host.current, p, { scroller: () => sc.current, onCursor: (id) => { setCur(id); p.setWhere({ view: 'script', block: id }); }, onPin: (id) => { e.caret(id, 0); open('comments'); } });
      ed.current = e; if (/[?&]debug\b/.test(location.search)) globalThis.ED = e;
      p.onPeers = () => e.queueOverlay();
      if (cur && p.store.get('blocks', cur)) e.reveal(cur, true);
      else if (!focusScene && p.canEdit && !small) { const l = D.list; if (l.length === 1) e.caret(l[0].id, 0); }
      return () => { p.onPeers = null; ed.current = null; e.destroy(); };
    }, [p, pages, p.canEdit]);
    useEffect(() => {
      if (!focusScene || !ed.current) return;
      if (p.store.get('blocks', focusScene)) { ed.current.caret(focusScene, 0); ed.current.reveal(focusScene, true); }
      clearFocus();
    }, [focusScene]);
    useEffect(() => {
      const r = new ResizeObserver(() => { const w = sc.current.clientWidth; setFit(Math.min(1.25, Math.max(0.42, (w - (w < 700 ? 8 : 48)) / 816))); });
      r.observe(sc.current); return () => r.disconnect();
    }, []);
    useEffect(() => {
      const key = (e) => {
        if (!(e.ctrlKey || e.metaKey) || document.querySelector('.veil')) return;
        const k = e.key.toLowerCase();
        if (k === 'f' && !e.shiftKey) { e.preventDefault(); setPages(false); setFind(true); }
        if (k === 'm' && e.shiftKey) { e.preventDefault(); open('comments'); setFocus((n) => n + 1); }
      };
      document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
    }, []);

    const b = cur && p.store.get('blocks', cur);
    let scene = null;
    if (b) for (const s of D.scenes) { if (s.o < b.o || s.id === cur) scene = s; else break; }
    const z = zoom || fit, ro = !p.canEdit || pages, E = (f) => () => ed.current && f(ed.current);
    const jump = (id) => { if (ed.current) { ed.current.caret(id, 0); ed.current.reveal(id, true); } if (small) setNav(false); };
    const hold = (e) => e.preventDefault(); // toolbar buttons must not take the cursor off the page
    const T = ({ n, label, f, on }) => html`<${IconBtn} n=${n} label=${label} on=${on} disabled=${ro} onClick=${E(f)} />`;
    const words = D.list.reduce((n, q) => n + ((q.x || '').match(/\S+/g) || []).length, 0);
    const curPage = b && D.layout.pos[cur] ? D.layout.pos[cur].page : 1;

    return html`<div class=${'sv' + (nav ? ' hasnav' : '') + (side ? ' hasside' : '')}>
      ${nav && html`<nav class="scenes" aria-label="Scenes"><header><h2>Scenes</h2><span>${D.scenes.length}</span></header>
        <ol>${D.scenes.map((s) => html`<li key=${s.id}><button class=${s === scene ? 'on' : ''} aria-current=${s === scene ? 'true' : undefined} onClick=${() => jump(s.id)}><span class=${'bar k-' + s.kind} /><b>${s.num}</b><span class="hd">${s.head}</span><i>${BL.eighths(s.eighths)}</i></button></li>`)}</ol>
        ${!D.scenes.length && html`<p class="hint">Type INT. or EXT. at the start of a line to make a scene.</p>`}</nav>`}
      <section class="writer">
        <div class="bar2" role="toolbar" aria-label="Script tools">
          <${IconBtn} n="nav" label="Scene list" on=${nav} onClick=${() => { setNav(!nav); if (!small) BL.pref('nav', !nav); }} />
          <select class="fi type" aria-label="Element type" disabled=${ro || !b} value=${b ? b.t : 'action'} onChange=${(e) => { const t = e.target.value; ed.current.setType(t); }}>${Editor.ORDER.map((t, i) => html`<option key=${t} value=${t}>${TYPES[t].name}</option>`)}</select>
          <span class="grp" onMouseDown=${hold}>
            <button class="ib tt" aria-label="Bold" title="Bold" disabled=${ro} onClick=${E((e) => e.toggle('**'))}><b>B</b></button>
            <button class="ib tt" aria-label="Italic" title="Italic" disabled=${ro} onClick=${E((e) => e.toggle('*'))}><i>I</i></button>
            <button class="ib tt" aria-label="Underline" title="Underline" disabled=${ro} onClick=${E((e) => e.toggle('_'))}><u>U</u></button></span>
          <span class="grp" onMouseDown=${hold}>${T({ n: 'undo', label: 'Undo', f: (e) => e.undo() })}${T({ n: 'redo', label: 'Redo', f: (e) => e.undo(true) })}</span>
          <span class="grp"><${IconBtn} n="search" label="Find and replace" on=${find} onClick=${() => { setPages(false); setFind(!find); }} />
          <${IconBtn} n="comment" label="Comment on this line" onClick=${() => { open('comments'); setFocus((n) => n + 1); }} />
          <${IconBtn} n="page" label=${pages ? 'Back to writing' : 'See printed pages'} on=${pages} onClick=${() => { setFind(false); setPages(!pages); }} /></span>
          <${Menu} label="Format" items=${[
            { label: 'Title page', go: () => titleDialog(p) }, { label: 'Script setup and revisions', go: () => setupDialog(p) }, '-',
            { label: 'Dual dialogue', disabled: ro, go: () => ed.current.dual() }, { label: 'Start on a new page', key: Editor.MOD + 'Enter', disabled: ro, on: b && b.pb, go: () => ed.current.pageStart() }, '-',
            { label: 'Keyboard shortcuts', go: keysDialog }]} />
          <span class="grow" />
          <select class="fi zoom" aria-label="Zoom" value=${zoom} onChange=${(e) => { const v = +e.target.value; setZoom(v); BL.pref('zoom', v); }}><option value="0">Fit</option>${[0.75, 1, 1.25, 1.5, 1.75].map((v) => html`<option key=${v} value=${v}>${v * 100}%</option>`)}</select>
          <${IconBtn} n="side" label="Details panel" on=${side} onClick=${() => { setSide(!side); if (!small) BL.pref('side', !side); }} />
        </div>
        ${find && html`<${FindBar} p=${p} ed=${ed} close=${() => setFind(false)} />`}
        <div class="desk" ref=${sc}><div class="zoom" style=${{ zoom: z }}>${pages ? html`<${Preview} key="p" p=${p} D=${D} />` : html`<div key="e" ref=${host} />`}</div></div>
        <div class="foot"><span>Page ${curPage} of ${D.layout.pages.length}</span><span>${words.toLocaleString()} words</span><span class="wide">About ${D.layout.pages.length} min on screen</span>${D.st.revOn && D.st.rev ? html`<span class="revchip"><i style=${{ background: BL.REVISIONS[D.st.rev][1] }} />${BL.REVISIONS[D.st.rev][0]} revision</span>` : null}</div>
      </section>
      ${side && html`<aside class="side" aria-label="Details">
        <${Tabs} label="Panel" value=${tab} onPick=${setTab} options=${[['scene', 'Scene'], ['comments', 'Comments'], ['versions', 'Versions']]} />
        ${tab === 'scene' ? html`<${ScenePanel} p=${p} D=${D} scene=${scene} go=${go} />` : tab === 'comments' ? html`<${CommentsPanel} p=${p} D=${D} cur=${cur} ed=${ed} focus=${focus} setFocus=${setFocus} />` : html`<${VersionsPanel} p=${p} />`}
      </aside>`}
    </div>`;
  }

  Object.assign(BL, { ScriptView, Thread, Swatches, titleDialog, setupDialog });
})(globalThis.BL = globalThis.BL || {});
