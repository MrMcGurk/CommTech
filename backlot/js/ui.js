/* Shared interface pieces, built on Preact + htm. */
(function (BL) {
  'use strict';
  const { html, render, useState, useEffect, useLayoutEffect, useRef } = htmPreact;

  const PATHS = {
    script: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7', scenes: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
    breakdown: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', boards: 'M3 6h18v12H3zM3 15l5-4 4 3 4-5 5 5', locations: 'M12 21s7-6.5 7-11.5A7 7 0 0 0 5 9.500C5 14.500 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
    people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.300 3.300 0 0 1 0 6.200M18 14.500c2.200.8 3.500 2.700 3.500 5.500',
    schedule: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3M8 17h7', reports: 'M5 20V4M5 20h15M9 16v-4M13 16V8M17 16v-6',
    undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6', comment: 'M4 5h16v11H10l-5 4v-4H4z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', more: 'M5 12h.01M12 12h.01M19 12h.01',
    left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7', print: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z', play: 'M7 4l13 8-13 8z', pause: 'M8 5v14M16 5v14',
    side: 'M3 5h18v14H3zM15 5v14', nav: 'M3 5h18v14H3zM9 5v14', page: 'M6 3h12v18H6z', history: 'M4 12a8 8 0 1 0 3-6.200M4 4v4h4M12 8v5l3 2', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', pencil: 'M4 20l1-5L16 4l4 4L9 19z', check: 'M5 12l5 5L20 6', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', theme: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
  };
  const Icon = ({ n, s = 18 }) => html`<svg class="ic" width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${n === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[n]} /></svg>`;
  const IconBtn = ({ n, label, onClick, on, disabled, s, cls = '' }) => html`<button type="button" class=${'ib ' + cls + (on ? ' on' : '')} aria-label=${label} title=${label} aria-pressed=${on === undefined ? undefined : !!on} disabled=${disabled} onClick=${onClick}><${Icon} n=${n} s=${s} /></button>`;

  /** Text box that keeps its own draft while focused and saves shortly after typing pauses. */
  function Field({ value, onSave, area, label, cls = '', type = 'text', placeholder, disabled, rows = 3, list, suffix, hideLabel, width, min, max, step }) {
    value = value === undefined || value === null ? '' : String(value);
    const [draft, setDraft] = useState(null);
    const timer = useRef(null), latest = useRef(null), save = useRef(onSave), start = useRef(''), blurT = useRef(null);
    save.current = onSave;
    const commit = () => {
      clearTimeout(timer.current); timer.current = null;
      if (latest.current === null) return;
      const v = latest.current; latest.current = null;
      save.current(v);
      start.current = v;
    };
    useEffect(() => () => { clearTimeout(blurT.current); commit(); }, []);
    // A collaborator's edit to the same field merges into the draft instead of being typed over.
    const seen = useRef(value);
    useEffect(() => {
      if (draft !== null && latest.current !== null && value !== seen.current && value !== latest.current && area) {
        const m = BL.merge3(start.current, latest.current, value);
        start.current = value; latest.current = m; setDraft(m);
      } else if (draft !== null && latest.current === null && value !== seen.current) setDraft(value);
      seen.current = value;
    }, [value]);
    const props = {
      class: 'fi', placeholder, disabled, 'aria-label': label, value: draft === null ? value : draft,
      onFocus: () => { clearTimeout(blurT.current); start.current = value; },
      onInput: (e) => { latest.current = e.target.value; setDraft(e.target.value); clearTimeout(timer.current); timer.current = setTimeout(commit, 500); },
      // Hold the draft until the saved value has come back round, so the box never flashes its old text.
      onBlur: () => { commit(); clearTimeout(blurT.current); blurT.current = setTimeout(() => setDraft(null), 250); },
      onKeyDown: (e) => { if (e.key === 'Enter' && !area) e.target.blur(); },
    };
    const box = area ? html`<textarea rows=${rows} ...${props} />` : html`<input type=${type} list=${list} min=${min} max=${max} step=${step} ...${props} />`;
    if (hideLabel || !label) return html`<span class=${'fw ' + cls} style=${width ? { width } : null}>${box}${suffix && html`<i>${suffix}</i>`}</span>`;
    return html`<label class=${'fl ' + cls}><span>${label}</span><span class="fw">${box}${suffix && html`<i>${suffix}</i>`}</span></label>`;
  }
  /** options: array of strings or [value, label] */
  function Pick({ value, options, onSave, label, hideLabel, cls = '', disabled, blank }) {
    const sel = html`<select class="fi" aria-label=${label} disabled=${disabled} value=${value === undefined || value === null ? '' : value} onChange=${(e) => { const v = e.target.value; e.target.value = value === undefined || value === null ? '' : value; onSave(v); }}>
      ${blank !== undefined && html`<option value="">${blank}</option>`}
      ${options.map((o) => (Array.isArray(o) ? html`<option key=${o[0]} value=${o[0]}>${o[1]}</option>` : html`<option key=${o} value=${o}>${o}</option>`))}
    </select>`;
    return hideLabel || !label ? html`<span class=${'fw ' + cls}>${sel}</span>` : html`<label class=${'fl ' + cls}><span>${label}</span><span class="fw">${sel}</span></label>`;
  }
  const Check = ({ value, onSave, label, disabled }) => html`<label class="ck"><input type="checkbox" checked=${!!value} disabled=${disabled} onChange=${(e) => onSave(e.target.checked ? 1 : 0)} /><span>${label}</span></label>`;

  function Menu({ label, icon, items, cls = 'btn', right, title }) {
    const [open, setOpen] = useState(false), ref = useRef(null);
    useEffect(() => {
      if (!open) return;
      const off = (e) => { if (!ref.current.contains(e.target)) setOpen(false); };
      const key = (e) => { if (e.key === 'Escape') { setOpen(false); ref.current.querySelector('button').focus(); } };
      document.addEventListener('pointerdown', off); document.addEventListener('keydown', key);
      return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', key); };
    }, [open]);
    return html`<span class="menu" ref=${ref}>
      <button type="button" class=${cls} aria-expanded=${open} aria-label=${title || label} title=${title} onClick=${() => setOpen(!open)}>${icon && html`<${Icon} n=${icon} />`}${label}</button>
      ${open && html`<div class=${'pop' + (right ? ' right' : '')}>${items.filter(Boolean).map((it, i) => it === '-' ? html`<hr key=${i} />` : it.head ? html`<b key=${i}>${it.head}</b>`
        : html`<button type="button" key=${i} class=${(it.danger ? 'danger' : '') + (it.on ? ' on' : '')} disabled=${it.disabled} onClick=${() => { setOpen(false); it.go(); }}>${it.label}${it.key && html`<kbd>${it.key}</kbd>`}${it.on && html`<${Icon} n="check" s=${14} />`}</button>`)}</div>`}
    </span>`;
  }

  // ---------- dialogs and messages ----------
  let modalStack = [];
  const modalHost = () => document.getElementById('modals');
  function drawModals() { render(html`${modalStack.map((m) => html`<${Modal} key=${m.id} m=${m} />`)}`, modalHost()); }
  function Modal({ m }) {
    const ref = useRef(null);
    useLayoutEffect(() => { // before paint, so the first keystroke is never lost
      const back = document.activeElement, d = ref.current;
      const first = d.querySelector('[autofocus]') || d.querySelector('input,select,textarea') || d.querySelector('button.go') || d.querySelector('button');
      if (first) first.focus();
      return () => { if (back && back.isConnected) back.focus(); };
    }, []);
    const key = (e) => {
      if (e.key === 'Escape' && !m.sticky) { e.stopPropagation(); m.close(); }
      if (e.key === 'Tab') {
        const f = [...ref.current.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    return html`<div class="veil" onMouseDown=${(e) => { if (e.target === e.currentTarget && !m.sticky) m.close(); }}>
      <div class=${'modal ' + (m.size || '')} role="dialog" aria-modal="true" aria-label=${m.title} ref=${ref} onKeyDown=${key}>
        <header><h2>${m.title}</h2><${IconBtn} n="x" label="Close" onClick=${() => m.close()} /></header>
        <${m.body} close=${m.close} />
      </div></div>`;
  }
  function modal(title, body, opts = {}) {
    return new Promise((res) => {
      const m = Object.assign({ id: BL.uid(6), title, body }, opts);
      m.close = (v) => { if (!modalStack.includes(m)) return; if (opts.beforeClose && opts.beforeClose(v) === false) return; modalStack = modalStack.filter((x) => x !== m); drawModals(); res(v); };
      modalStack.push(m); drawModals();
    });
  }
  const ask = (title, text, yes, danger) => modal(title, ({ close }) => html`<div class="mb"><p>${text}</p></div><footer><button class="btn" onClick=${() => close(false)}>Cancel</button><button class=${'btn ' + (danger ? 'danger' : 'go')} autofocus onClick=${() => close(true)}>${yes}</button></footer>`, { size: 'small' });
  const prompt = (title, label, value = '', yes = 'Save') => modal(title, ({ close }) => {
    const ref = useRef(null);
    useLayoutEffect(() => { ref.current.focus(); ref.current.select(); }, []);
    return html`<form onSubmit=${(e) => { e.preventDefault(); const v = ref.current.value.trim(); if (v) close(v); }}><div class="mb"><label class="fl"><span>${label}</span><input class="fi" ref=${ref} defaultValue=${value} /></label></div><footer><button type="button" class="btn" onClick=${() => close()}>Cancel</button><button class="btn go">${yes}</button></footer></form>`;
  }, { size: 'small' });

  let toasts = [];
  function toast(text, opts = {}) {
    const t = { id: BL.uid(6), text, bad: opts.bad, act: opts.act };
    toasts = toasts.filter((x) => x.text !== text).slice(-1).concat(t);
    const draw = () => render(html`${toasts.map((x) => html`<div key=${x.id} class=${'toast' + (x.bad ? ' bad' : '')} role=${x.bad ? 'alert' : 'status'}><span>${x.text}</span>${x.act && html`<button onClick=${() => { x.act[1](); toasts = toasts.filter((y) => y !== x); draw(); }}>${x.act[0]}</button>`}<${IconBtn} n="x" s=${14} label="Dismiss" onClick=${() => { toasts = toasts.filter((y) => y !== x); draw(); }} /></div>`)}`, document.getElementById('toasts'));
    draw();
    setTimeout(() => { toasts = toasts.filter((x) => x !== t); draw(); }, opts.ms || (opts.bad ? 9000 : 4500));
  }

  // ---------- files ----------
  function download(name, data, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }
  function pickFile(accept, multiple) {
    return new Promise((res) => {
      const i = document.createElement('input');
      i.type = 'file'; i.accept = accept; i.multiple = !!multiple;
      i.onchange = () => res([...i.files]); i.oncancel = () => res([]);
      i.click();
    });
  }
  /** Read a picture file, shrunk so projects stay light enough to sync. */
  async function readImage(file, max = 1280, quality = 0.82) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error('"' + file.name + '" is not a picture this browser can open.'); });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', quality);
    } finally { URL.revokeObjectURL(url); }
  }
  const csv = (rows) => '\uFEFF' + rows.map((r) => r.map((v) => {
    let s = v === undefined || v === null ? '' : String(v);
    if (/^[=+@\t\r]|^-\D/.test(s)) s = "'" + s; // stop spreadsheets running typed text as a formula
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');

  /** Print any view: it is rendered into a print-only sheet. */
  function print(body, { landscape, title } = {}) {
    const host = document.getElementById('print');
    const style = document.getElementById('print-style');
    const old = document.title;
    const st = BL.app && BL.app.project ? BL.settingsOf(BL.app.project.store.state) : BL.SETTINGS;
    style.textContent = '@page{size:' + BL.PAPER[st.paper].css + (landscape ? ' landscape' : '') + ';margin:0.5in}';
    render(body, host);
    if (title) document.title = title;
    const imgs = [...host.querySelectorAll('img')].map((i) => i.decode().catch(() => {}));
    Promise.all(imgs).then(() => {
      window.print();
      document.title = old;
      setTimeout(() => render(null, host), 1000);
    });
  }

  // ---------- dates ----------
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fromIso = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const niceDate = (s, o = { weekday: 'short', month: 'short', day: 'numeric' }) => (s ? fromIso(s).toLocaleDateString(undefined, o) : 'No date');
  const niceTime = (t) => { if (!/^\d\d?:\d\d$/.test(t || '')) return t || ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const addMins = (t, n) => { const [h, m] = (t || '08:00').split(':').map(Number); const v = (((h * 60 + m + Math.round(n)) % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); };
  const ago = (ts) => { const s = (Date.now() - ts) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };

  const Empty = ({ title, children }) => html`<div class="empty"><h3>${title}</h3>${children}</div>`;
  const Tabs = ({ value, options, onPick, label }) => html`<div class="tabs" role="group" aria-label=${label}>${options.map(([k, n]) => html`<button key=${k} type="button" class=${k === value ? 'on' : ''} aria-pressed=${k === value} onClick=${() => onPick(k)}>${n}</button>`)}</div>`;

  Object.assign(BL, { html, renderTo: render, hooks: { useState, useEffect, useLayoutEffect, useRef }, ui: { Icon, IconBtn, Field, Pick, Check, Menu, Empty, Tabs, modal, ask, prompt, toast, download, pickFile, readImage, csv, print, iso, fromIso, niceDate, niceTime, addMins, ago } });
})(globalThis.BL = globalThis.BL || {});
