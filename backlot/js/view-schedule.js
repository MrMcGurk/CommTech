/* Stripboard, calendar, call sheets, day out of days, and reports. */
(function (BL) {
  'use strict';
  const { html, ui } = BL;
  const { useState, useEffect } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Menu, Empty, Tabs, toast, niceDate, niceTime, addMins } = ui;

  /** Shoot days in order, each with its scenes, totals, locations, cast and any clashes. */
  function planOf(state, D) {
    const days = Object.entries(state.days).map(([id, d]) => Object.assign({ id }, d));
    days.sort((a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : (a.o || '') < (b.o || '') ? -1 : 1);
    const pos = new Map(D.scenes.map((s, i) => [s.id, i]));
    const order = (a, b) => ((a.m.so || '~') < (b.m.so || '~') ? -1 : (a.m.so || '~') > (b.m.so || '~') ? 1 : pos.get(a.id) - pos.get(b.id));
    days.forEach((d, i) => {
      d.n = i + 1;
      d.scenes = D.scenes.filter((s) => s.m.day === d.id).sort(order);
      d.eighths = d.scenes.reduce((n, s) => n + s.eighths, 0);
      d.mins = d.scenes.reduce((n, s) => n + s.est, 0);
      d.cast = [...new Set(d.scenes.flatMap((s) => s.cast))].sort((a, b) => D.chars[a].no - D.chars[b].no);
      const locs = new Map();
      d.scenes.forEach((s) => { const l = BL.locOf(state, s); if (l) locs.set(l.id, l); });
      d.locs = [...locs.values()];
      d.warn = [];
      if (d.date) {
        for (const k of d.cast) { const c = state.chars[k] && state.contacts[state.chars[k].who]; if (c && c.off && c.off[d.date]) d.warn.push(c.name + ' (' + D.chars[k].name + ') cannot work this day.'); }
        for (const l of d.locs) if (l.off && l.off[d.date]) d.warn.push(l.name + ' is not available this day.');
      }
      if (d.mins > 600) d.warn.push('About ' + BL.mins(d.mins) + ' of shooting. That is a long day before setup and breaks.');
    });
    return { days, loose: D.scenes.filter((s) => !s.m.day || !state.days[s.m.day]).sort(order) };
  }

  function placeStrip(p, D, id, day, before) {
    if (id === before) return;
    const P = planOf(p.store.state, D), L = (day ? P.days.find((d) => d.id === day).scenes : P.loose).filter((s) => s.id !== id);
    const at = before ? L.findIndex((s) => s.id === before) : L.length;
    p.store.tx(() => {
      // Scenes with no saved position yet (fresh from the script) get one so the new order holds.
      if (L.some((s) => !s.m.so) || new Set(L.map((s) => s.m.so)).size < L.length) { const ks = BL.keysBetween(null, null, L.length + 1); L.splice(at, 0, { id }); L.forEach((s, i) => p.store.patch('scenes', s.id, Object.assign({ so: ks[i] }, s.id === id ? { day: day || null } : {}))); return; }
      p.store.patch('scenes', id, { day: day || null, so: BL.between(at > 0 ? L[at - 1].m.so : null, L[at] ? L[at].m.so : null) });
    });
  }
  function nextDate(days) { const d = days.filter((x) => x.date).pop(); const t = d ? ui.fromIso(d.date) : new Date(); t.setDate(t.getDate() + 1); return ui.iso(t); }
  function addDay(p, D, date) { const P = planOf(p.store.state, D), l = P.days[P.days.length - 1], id = BL.uid(); p.store.put('days', id, { date: date || nextDate(P.days), o: BL.between(l ? l.o : null, null), call: '08:00' }); return id; }

  /** Group unscheduled scenes by place, then inside/outside and light, and fill days up to the page target. */
  function autoPlan(p, D, target, start, skipWeekends) {
    const s = p.store.state, P = planOf(s, D), place = (x) => { const l = BL.locOf(s, x); return l ? l.name : '~' + (x.loc || ''); };
    const groups = {};
    for (const x of P.loose) { const night = /night/.test(x.kind) ? 1 : 0; const k = place(x) + '|' + night; (groups[k] = groups[k] || { night, list: [] }).list.push(x); }
    const queue = Object.keys(groups).sort().map((k) => groups[k]);
    queue.forEach((g) => g.list.sort((a, b) => (a.ie + a.loc + a.time < b.ie + b.loc + b.time ? -1 : a.ie + a.loc + a.time > b.ie + b.loc + b.time ? 1 : 0)));
    const plans = []; let cur = null;
    for (const g of queue) for (const x of g.list) {
      if (!cur || cur.night !== g.night || cur.n + x.eighths > target * 8) { if (!cur || cur.list.length) { cur = { night: g.night, n: 0, list: [] }; plans.push(cur); } }
      cur.list.push(x); cur.n += x.eighths;
    }
    const taken = new Set(P.days.map((d) => d.date)), t = ui.fromIso(start);
    let o = P.days.length ? P.days[P.days.length - 1].o : null;
    p.store.tx(() => plans.forEach((pl) => {
      while (taken.has(ui.iso(t)) || (skipWeekends && (t.getDay() === 0 || t.getDay() === 6))) t.setDate(t.getDate() + 1);
      const id = BL.uid(), ks = BL.keysBetween(null, null, pl.list.length); o = BL.between(o, null);
      p.store.put('days', id, { date: ui.iso(t), o, call: pl.night ? '16:00' : '08:00' }); taken.add(ui.iso(t));
      pl.list.forEach((x, i) => p.store.patch('scenes', x.id, { day: id, so: ks[i] }));
    }));
    return plans.length;
  }
  function autoDialog(p, D) {
    const Body = ({ close }) => {
      const P = planOf(p.store.state, D), [n, setN] = useState(D.st.dayPages), [date, setDate] = useState(nextDate(P.days)), [wk, setWk] = useState(0);
      return html`<div class="mb stack"><p>${P.loose.length} unscheduled ${P.loose.length === 1 ? 'scene' : 'scenes'} will be grouped by location, then by day or night, and spread over new shoot days. Days you have already planned stay as they are.</p>
        <${Pick} label="Pages per day" value=${n} onSave=${(v) => setN(+v)} options=${[1, 2, 3, 4, 5, 6, 8, 10].map((v) => [v, v + (v === 1 ? ' page' : ' pages')])} />
        <label class="fl"><span>First shoot day</span><input class="fi" type="date" value=${date} onInput=${(e) => setDate(e.target.value)} /></label>
        <${ui.Check} label="Skip weekends" value=${wk} onSave=${setWk} /></div>
        <footer><button class="btn" onClick=${() => close()}>Cancel</button><button class="btn go" disabled=${!date} onClick=${() => { p.store.patch('meta', 'settings', { dayPages: n }); const k = autoPlan(p, D, n, date, wk); close(); toast('Planned ' + k + (k === 1 ? ' day.' : ' days.'), { act: ['Undo', () => p.store.undo()] }); }}>Build schedule</button></footer>`;
    };
    ui.modal('Build a schedule', Body, { size: 'small' });
  }

  // ---------- stripboard ----------
  function Strips({ p, D, P, go, openDay }) {
    const s = p.store.state, ro = !p.canEdit, [drag, setDrag] = useState(null), [over, setOver] = useState(null);
    const end = () => { setDrag(null); setOver(null); };
    const dropOn = (day, before) => ({ onDragOver: (e) => { if (drag) { e.preventDefault(); e.stopPropagation(); setOver(before || day || 'loose'); } }, onDrop: (e) => { e.preventDefault(); e.stopPropagation(); if (drag) placeStrip(p, D, drag, day, before); end(); } });
    const strip = (x, day) => { const l = BL.locOf(s, x); return html`<li key=${x.id} class=${'strip k-' + x.kind + (over === x.id ? ' into' : '') + (drag === x.id ? ' lift' : '') + (x.m.shot ? ' shotdone' : '')} draggable=${!ro} onDragStart=${(e) => { e.dataTransfer.setData('text/plain', x.head); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => setDrag(x.id)); }} onDragEnd=${end} ...${dropOn(day, x.id)}>
      <b>${x.num}</b><span class="ie">${x.ie || '-'}<br />${x.time || '-'}</span><span class="what"><strong>${x.loc || x.head}</strong><em>${x.m.syn || ''}</em></span><span class="who">${x.cast.map((k) => D.chars[k].no).join(', ')}</span><span class="where">${l ? l.name : ''}</span><span class="pp">${BL.eighths(x.eighths)}</span><span class="tt2">${BL.mins(x.est)}</span>
      <${Menu} cls="ib" icon="more" right title=${'Scene ' + x.num + ' actions'} items=${[{ label: 'Open in script', go: () => go('script', x.id) }, { label: 'Breakdown', go: () => go('breakdown', x.id) }, !ro && { label: x.m.shot ? 'Mark as not shot' : 'Mark as shot', go: () => p.store.patch('scenes', x.id, { shot: x.m.shot ? null : 1 }) }, !ro && '-', !ro && { head: 'Move to' }].concat(ro ? [] : P.days.filter((d) => d.id !== day).map((d) => ({ label: 'Day ' + d.n + ', ' + niceDate(d.date), go: () => placeStrip(p, D, x.id, d.id, null) })), !ro && day ? [{ label: 'Unscheduled', go: () => placeStrip(p, D, x.id, null, null) }] : [])} /></li>`; };
    return html`<div class="strips">
      ${P.days.map((d) => html`<section key=${d.id} class=${'day' + (over === d.id ? ' into' : '')} ...${dropOn(d.id, null)}><header><h2>Day ${d.n}</h2><button class="tx" onClick=${() => openDay(d.id)}>${niceDate(d.date, { weekday: 'long', month: 'long', day: 'numeric' })}</button><span class="grow">${d.locs.map((l) => l.name).join(', ')}</span><span>${BL.eighths(d.eighths)} pages</span><span>about ${BL.mins(d.mins)}</span><button class="btn sm" onClick=${() => openDay(d.id)}>Call sheet</button></header>
        ${d.warn.map((w) => html`<p class="warn" key=${w}>${w}</p>`)}
        <ol>${d.scenes.map((x) => strip(x, d.id))}</ol>${!d.scenes.length && html`<p class="drophere">Drag scenes here, or use a scene’s menu to move it.</p>`}</section>`)}
      <section class=${'day loose' + (over === 'loose' ? ' into' : '')} ...${dropOn(null, null)}><header><h2>Unscheduled</h2><span class="grow" /><span>${P.loose.length} ${P.loose.length === 1 ? 'scene' : 'scenes'}</span></header><ol>${P.loose.map((x) => strip(x, null))}</ol>${!P.loose.length && html`<p class="drophere">${D.scenes.length ? 'Every scene has a shoot day.' : 'Scenes appear here as you write them.'}</p>`}</section></div>`;
  }

  // ---------- calendar ----------
  function Calendar({ p, D, P, openDay }) {
    const first = P.days.find((d) => d.date), [m, setM] = useState(() => { const t = first ? ui.fromIso(first.date) : new Date(); return [t.getFullYear(), t.getMonth()]; }), [drag, setDrag] = useState(null);
    const start = new Date(m[0], m[1], 1), cells = [], ro = !p.canEdit, today = ui.iso(new Date());
    const c = new Date(start); c.setDate(1 - c.getDay());
    do { for (let i = 0; i < 7; i++) { cells.push(new Date(c)); c.setDate(c.getDate() + 1); } } while (c.getMonth() === start.getMonth() && c >= start);
    const move = (n) => { const t = new Date(m[0], m[1] + n, 1); setM([t.getFullYear(), t.getMonth()]); };
    const wk = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));
    return html`<div class="cal"><header class="row"><${IconBtn} n="left" label="Previous month" onClick=${() => move(-1)} /><h2>${start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><${IconBtn} n="right" label="Next month" onClick=${() => move(1)} /></header>
      <div class="calgrid">${wk.map((w) => html`<b key=${w}>${w}</b>`)}${cells.map((t) => { const k = ui.iso(t), ds = P.days.filter((d) => d.date === k); return html`<div key=${k} class=${(t.getMonth() !== m[1] ? 'out' : '') + (k === today ? ' today' : '')} onDragOver=${(e) => { if (drag) e.preventDefault(); }} onDrop=${(e) => { e.preventDefault(); if (drag) p.store.patch('days', drag, { date: k }); setDrag(null); }}>
        <span>${t.getDate()}</span>${ds.map((d) => html`<button key=${d.id} class=${'calday' + (d.warn.length ? ' bad' : '')} draggable=${!ro} onDragStart=${(e) => { e.dataTransfer.setData('text/plain', 'day'); setTimeout(() => setDrag(d.id)); }} onDragEnd=${() => setDrag(null)} onClick=${() => openDay(d.id)}><b>Day ${d.n}</b><span>${niceTime(d.call)}</span><span>Sc. ${d.scenes.map((x) => x.num).join(', ') || 'none'}</span></button>`)}
        ${!ro && !ds.length && html`<button class="calplus" aria-label=${'Add a shoot day on ' + niceDate(k)} onClick=${() => { addDay(p, D, k); }}><${Icon} n="plus" s=${14} /></button>`}</div>`; })}</div></div>`;
  }

  // ---------- call sheet ----------
  function CallSheet({ p, D, P, id, setId, go }) {
    const s = p.store.state, ro = !p.canEdit, d = P.days.find((x) => x.id === id) || P.days[0];
    if (!d) return html`<${Empty} title="No shoot days yet"><p>Add a shoot day, put scenes on it, and its call sheet fills itself in.</p></${Empty}>`;
    const set = (f) => p.store.patch('days', d.id, f);
    const crew = Object.entries(s.contacts).map(([k, c]) => Object.assign({ id: k }, c)).filter((c) => c.dept !== 'Cast').sort((a, b) => BL.DEPTS.indexOf(a.dept) - BL.DEPTS.indexOf(b.dept) || (a.name || '').localeCompare(b.name || ''));
    let clock = addMins(d.call, 60); // allow an hour from call to first shot
    const times = {}; d.scenes.forEach((x) => { times[x.id] = clock; clock = addMins(clock, x.est); });
    const firstFor = (k) => times[(d.scenes.find((x) => x.cast.includes(k)) || {}).id];
    const need = {}; d.scenes.forEach((x) => BL.tagsOf(s, x.m).forEach((t) => { (need[t.cat] = need[t.cat] || new Map()).set(t.name, (need[t.cat].get(t.name) || []).concat(x.num)); }));
    const T = ({ v, auto, save, label }) => (ro ? html`<span>${niceTime(v || auto)}</span>` : html`<input class=${'time' + (v ? '' : ' auto')} type="time" aria-label=${label} value=${v || auto} onChange=${(e) => save(e.target.value || null)} />`);
    const sheet = (print) => {
      const time = (v, auto, save, label) => (print ? niceTime(v || auto) : html`<${T} v=${v} auto=${auto} save=${save} label=${label} />`);
      const area = (v, key, ph, label) => (print ? html`<p>${v}</p>` : html`<${Field} area rows=${2} label=${label} hideLabel value=${v} placeholder=${ph} disabled=${ro} onSave=${(x) => set({ [key]: x || null })} />`);
      return html`<div class="cs"><header class="cshead"><div><h1>${p.title}</h1><p>Day ${d.n} of ${P.days.length}</p></div><div class="call"><span>General call</span><b>${print ? niceTime(d.call) : html`<${T} v=${d.call} auto="08:00" save=${(v) => set({ call: v || '08:00' })} label="General call" />`}</b></div>
          <div class="when">${print ? html`<b>${niceDate(d.date, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</b>` : html`<input class="fi" type="date" aria-label="Shoot date" value=${d.date || ''} disabled=${ro} onChange=${(e) => set({ date: e.target.value || null })} />`}<p>First shot about ${niceTime(addMins(d.call, 60))}, wrap about ${niceTime(clock)}</p></div></header>
        <section class="cols"><div><h3>${d.locs.length > 1 ? 'Locations' : 'Location'}</h3>${d.locs.map((l) => html`<div class="cl" key=${l.id}><b>${l.name}</b><p>${l.addr}</p>${l.park && html`<p>Parking: ${l.park}</p>`}<p>Hospital: ${l.hosp || 'not entered yet'}</p></div>`)}${!d.locs.length && html`<p>No location chosen for these scenes.</p>`}</div>
          ${(!print || d.weather) && html`<div><h3>Weather and daylight</h3>${area(d.weather, 'weather', 'Forecast, sunrise, sunset', 'Weather and daylight')}</div>`}${(!print || d.notes) && html`<div><h3>Notes for everyone</h3>${area(d.notes, 'notes', 'Meals, safety, what to bring', 'Notes for everyone')}</div>`}</section>
        <h3>Scenes</h3><table><thead><tr><th>Time</th><th>Scene</th><th>Setting and action</th><th>Cast</th><th>Pages</th><th>Location</th></tr></thead><tbody>${d.scenes.map((x) => html`<tr key=${x.id}><td>${niceTime(times[x.id])}</td><td>${x.num}</td><td><b>${x.head}</b>${x.m.syn && html`<p>${x.m.syn}</p>`}</td><td>${x.cast.map((k) => D.chars[k].no).join(', ')}</td><td>${BL.eighths(x.eighths)}</td><td>${(BL.locOf(s, x) || {}).name}</td></tr>`)}${!d.scenes.length && html`<tr><td colspan="6">No scenes on this day yet.</td></tr>`}</tbody><tfoot><tr><td colspan="4">Total</td><td>${BL.eighths(d.eighths)}</td><td /></tr></tfoot></table>
        <h3>Cast</h3><table><thead><tr><th>No.</th><th>Actor</th><th>Character</th><th>Call</th><th>On set</th><th>Scenes</th></tr></thead><tbody>${d.cast.map((k) => { const c = s.chars[k] && s.contacts[s.chars[k].who], ct = (d.ct || {})[k] || {}, on = ct.s || firstFor(k), save = (f) => set({ ct: Object.assign({}, d.ct, { [k]: Object.assign({}, ct, f) }) }); const early = addMins(on, -45), auto = early < (d.call || '08:00') || early > on ? d.call || '08:00' : early; return html`<tr key=${k}><td>${D.chars[k].no}</td><td>${c ? c.name : 'Not cast'}</td><td>${D.chars[k].name}</td><td>${time(ct.c, auto, (v) => save({ c: v }), 'Call for ' + D.chars[k].name)}</td><td>${time(ct.s, firstFor(k), (v) => save({ s: v }), 'On set for ' + D.chars[k].name)}</td><td>${d.scenes.filter((x) => x.cast.includes(k)).map((x) => x.num).join(', ')}</td></tr>`; })}${!d.cast.length && html`<tr><td colspan="6">No cast on this day.</td></tr>`}</tbody></table>
        ${Object.keys(need).length ? html`<h3>Bring to set</h3><dl class="need">${BL.CATS.filter(([k]) => need[k]).map(([k, n]) => html`<div key=${k}><dt>${n}</dt><dd>${[...need[k]].map(([name, ns]) => name + ' (' + ns.join(', ') + ')').join('; ')}</dd></div>`)}</dl>` : null}
        <h3>Crew</h3>${crew.length ? html`<table><thead><tr><th>Department</th><th>Name</th><th>Role</th><th>Phone</th><th>Call</th></tr></thead><tbody>${crew.map((c) => html`<tr key=${c.id}><td>${c.dept}</td><td>${c.name}</td><td>${c.role}</td><td>${c.phone}</td><td>${time((d.cr || {})[c.id], d.call || '08:00', (v) => set({ cr: Object.assign({}, d.cr, { [c.id]: v }) }), 'Call for ' + c.name)}</td></tr>`)}</tbody></table>` : html`<p>Add crew under Cast and crew.</p>`}</div>`;
    };
    return html`<div class="cswrap"><div class="row"><${Pick} label="Shoot day" hideLabel value=${d.id} options=${P.days.map((x) => [x.id, 'Day ' + x.n + ', ' + niceDate(x.date)])} onSave=${setId} />
        <button class="btn" onClick=${() => ui.print(sheet(true), { title: p.title + ' call sheet day ' + d.n })}><${Icon} n="print" />Print or save as PDF</button>
        ${!ro && html`<button class="btn" onClick=${async () => { if (await ui.ask('Delete day ' + d.n + '?', 'Its scenes go back to Unscheduled. The call times you set are lost.', 'Delete day', true)) { p.store.tx(() => { d.scenes.forEach((x) => p.store.patch('scenes', x.id, { day: null, so: null })); p.store.del('days', d.id); }); setId(null); } }}>Delete day</button>`}</div>
      ${d.warn.map((w) => html`<p class="warn" key=${w}>${w}</p>`)}${sheet(false)}</div>`;
  }

  // ---------- day out of days ----------
  function doodRows(state, D, P) {
    const days = P.days.filter((d) => d.scenes.length);
    return { days, rows: D.cast.map((c) => { const on = days.map((d) => d.cast.includes(c.key)), a = on.indexOf(true), b = on.lastIndexOf(true); const who = state.chars[c.key] && state.contacts[state.chars[c.key].who]; return { c, who: who ? who.name : '', work: on.filter(Boolean).length, cells: on.map((v, i) => (a < 0 || i < a || i > b ? '' : !v ? 'H' : a === b ? 'SWF' : i === a ? 'SW' : i === b ? 'WF' : 'W')) }; }) };
  }
  const DoodTable = ({ R }) => html`<table class="grid dood"><thead><tr><th>No.</th><th>Character</th><th>Actor</th>${R.days.map((d) => html`<th key=${d.id}>Day ${d.n}<br />${niceDate(d.date, { month: 'short', day: 'numeric' })}</th>`)}<th>Work days</th></tr></thead><tbody>${R.rows.map((r) => html`<tr key=${r.c.key}><td>${r.c.no}</td><th scope="row">${r.c.name}</th><td>${r.who}</td>${r.cells.map((x, i) => html`<td key=${i} class=${'c-' + (x || 'x')}>${x}</td>`)}<td>${r.work}</td></tr>`)}</tbody></table>`;

  function ScheduleView({ p, D, go }) {
    const [tab, setTab] = useState('strips'), [day, setDay] = useState(null), ro = !p.canEdit;
    useEffect(() => { p.setWhere({ view: 'schedule' }); }, []);
    const P = planOf(p.store.state, D), openDay = (id) => { setDay(id); setTab('sheet'); };
    const R = tab === 'dood' ? doodRows(p.store.state, D, P) : null;
    return html`<div class="view"><header class="vh"><div><h1>Schedule</h1><p>${P.days.length} shoot ${P.days.length === 1 ? 'day' : 'days'}, ${P.loose.length} ${P.loose.length === 1 ? 'scene' : 'scenes'} unscheduled</p></div>
      <div class="row"><${Tabs} label="Schedule view" value=${tab} onPick=${setTab} options=${[['strips', 'Stripboard'], ['cal', 'Calendar'], ['sheet', 'Call sheets'], ['dood', 'Day out of days']]} />
        ${!ro && html`<button class="btn" disabled=${!P.loose.length} onClick=${() => autoDialog(p, D)}>Build for me</button><button class="btn go" onClick=${() => { const id = addDay(p, D); if (tab === 'sheet') setDay(id); }}><${Icon} n="plus" />Add shoot day</button>`}</div></header>
      ${tab === 'strips' && html`<div class="legend">${[['int-day', 'Interior day'], ['ext-day', 'Exterior day'], ['int-night', 'Interior night'], ['ext-night', 'Exterior night'], ['dusk', 'Dawn or dusk'], ['mix-day', 'Interior/exterior']].map(([k, n]) => html`<span key=${k}><i class=${'k-' + k} />${n}</span>`)}</div><${Strips} p=${p} D=${D} P=${P} go=${go} openDay=${openDay} />`}
      ${tab === 'cal' && html`<${Calendar} p=${p} D=${D} P=${P} openDay=${openDay} />`}
      ${tab === 'sheet' && html`<${CallSheet} p=${p} D=${D} P=${P} id=${day} setId=${setDay} go=${go} />`}
      ${tab === 'dood' && (R.days.length && R.rows.length ? html`<div class="row"><p class="hint grow">SW starts work, W works, H holds between work days, WF finishes, SWF starts and finishes the same day.</p><button class="btn" onClick=${() => ui.print(html`<div class="pr"><h1>${p.title}: day out of days</h1><${DoodTable} R=${R} /></div>`, { landscape: true, title: p.title + ' day out of days' })}><${Icon} n="print" />Print</button></div><div class="scrollx"><${DoodTable} R=${R} /></div>` : html`<${Empty} title="Nothing to chart yet"><p>Put scenes with speaking characters on shoot days to see who works when.</p></${Empty}>`)}
    </div>`;
  }

  // ---------- reports ----------
  function reportData(p, D, kind) {
    const s = p.store.state, P = planOf(s, D), dn = Object.fromEntries(P.days.map((d) => [d.id, d]));
    if (kind === 'scenes') return { head: ['Scene', 'Heading', 'Page', 'Length', 'Cast', 'Synopsis', 'Shoot day'], rows: D.scenes.map((x) => [x.num, x.head, x.page, BL.eighths(x.eighths), x.cast.map((k) => D.chars[k].name).join(', '), x.m.syn, dn[x.m.day] ? 'Day ' + dn[x.m.day].n : '']) };
    if (kind === 'cast') return { head: ['No.', 'Character', 'Actor', 'Scenes', 'Scene numbers', 'Speeches', 'Words'], rows: D.cast.map((c) => [c.no, c.name, ((s.chars[c.key] && s.contacts[s.chars[c.key].who]) || {}).name, c.scenes.length, c.scenes.map((x) => D.byId[x].num).join(', '), c.lines, c.words]) };
    if (kind === 'elements') { const rows = []; for (const [k, n] of BL.CATS) for (const id of Object.keys(s.elements).filter((i) => s.elements[i].cat === k).sort((a, b) => s.elements[a].name.localeCompare(s.elements[b].name))) { const at = D.scenes.filter((x) => x.m.tags && x.m.tags[id]); if (at.length) rows.push([n, s.elements[id].name, at.map((x) => x.num).join(', '), [...new Set(at.map((x) => dn[x.m.day] && dn[x.m.day].n).filter(Boolean))].sort((a, b) => a - b).join(', ')]); } return { head: ['Category', 'Element', 'Scenes', 'Shoot days'], rows }; }
    return { head: ['Place in the script', 'Real location', 'Status', 'Scenes', 'Length'], rows: BL.setsOf(s, D).map((k) => { const l = k.loc && s.locations[k.loc]; return [k.name, l && l.name, l && { idea: 'Idea', scouted: 'Scouted', asked: 'Asked permission', permit: 'Permit pending', confirmed: 'Confirmed', no: 'Not available' }[l.status || 'idea'], k.scenes.map((x) => x.num).join(', '), BL.eighths(k.scenes.reduce((n, x) => n + x.eighths, 0))]; }) };
  }
  const RNAMES = { scenes: 'Scenes', cast: 'Characters', elements: 'Elements', places: 'Places' };
  function ReportsView({ p, D }) {
    const [kind, setKind] = useState('scenes');
    useEffect(() => { p.setWhere({ view: 'reports' }); }, []);
    const R = reportData(p, D, kind), t = p.title + ' ' + RNAMES[kind].toLowerCase() + ' report';
    const table = html`<table class="grid"><thead><tr>${R.head.map((h) => html`<th key=${h}>${h}</th>`)}</tr></thead><tbody>${R.rows.map((r, i) => html`<tr key=${i}>${r.map((v, j) => html`<td key=${j}>${v}</td>`)}</tr>`)}</tbody></table>`;
    return html`<div class="view"><header class="vh"><div><h1>Reports</h1><p>${D.layout.pages.length} ${D.layout.pages.length === 1 ? 'page' : 'pages'}, ${D.scenes.length} scenes, ${D.cast.length} speaking parts</p></div><div class="row"><${Tabs} label="Report" value=${kind} onPick=${setKind} options=${Object.entries(RNAMES)} /><button class="btn" disabled=${!R.rows.length} onClick=${() => ui.print(html`<div class="pr"><h1>${t}</h1>${table}</div>`, { landscape: true, title: t })}><${Icon} n="print" />Print</button><button class="btn" disabled=${!R.rows.length} onClick=${() => ui.download(t + '.csv', ui.csv([R.head].concat(R.rows)), 'text/csv')}>Spreadsheet (.csv)</button></div></header>
      ${R.rows.length ? html`<div class="scrollx">${table}</div>` : html`<${Empty} title="Nothing to report yet"><p>${kind === 'elements' ? 'Tag props, wardrobe and other needs in Breakdown to list them here.' : 'This report fills in as you write.'}</p></${Empty}>`}</div>`;
  }
  Object.assign(BL, { ScheduleView, ReportsView, planOf, placeStrip, autoPlan, addDay });
})(globalThis.BL = globalThis.BL || {});
