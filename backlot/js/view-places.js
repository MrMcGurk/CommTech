/* Locations, and the people working on the project. */
(function (BL) {
  'use strict';
  const { html, ui } = BL;
  const { useState, useEffect } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Check, Menu, Empty, Tabs, toast } = ui;

  const STATUS = [['idea', 'Idea'], ['scouted', 'Scouted'], ['asked', 'Asked permission'], ['permit', 'Permit pending'], ['confirmed', 'Confirmed'], ['no', 'Not available']];
  const statusName = (k) => (STATUS.find((s) => s[0] === k) || STATUS[0])[1];

  /** Every place named in the script's headings, with its scenes and the real location chosen for it. */
  function setsOf(state, D) {
    const out = {};
    for (const s of D.scenes) { const name = s.loc || 'NO PLACE NAMED', k = BL.slug(name); (out[k] = out[k] || { key: k, name, scenes: [], loc: state.sets[k] && state.locations[state.sets[k].loc] ? state.sets[k].loc : null }).scenes.push(s); }
    return Object.values(out);
  }
  const locOf = (state, scene) => { const l = state.sets[BL.slug(scene.loc || 'NO PLACE NAMED')]; return l && state.locations[l.loc] ? Object.assign({ id: l.loc }, state.locations[l.loc]) : null; };
  const mapLink = (a) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a);

  function LocationsView({ p, D }) {
    const s = p.store.state, ro = !p.canEdit;
    const list = Object.entries(s.locations).map(([id, l]) => Object.assign({ id }, l)).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const [id, setId] = useState(null), sets = setsOf(s, D);
    useEffect(() => { p.setWhere({ view: 'locations' }); }, []);
    const cur = id && s.locations[id] ? Object.assign({ id }, s.locations[id]) : null;
    const photos = (l) => BL.sorted(s.photos).filter((x) => x.loc === l);
    const add = async (forSet) => {
      const n = await ui.prompt('Add a location', 'Name of the real place', '', 'Add location');
      if (!n) return;
      const nid = BL.uid();
      p.store.tx(() => { p.store.put('locations', nid, { name: n, status: 'idea' }); if (forSet) p.store.put('sets', forSet.key, { name: forSet.name, loc: nid }); });
      setId(nid);
    };
    const link = (k, v) => { if (v === '+') { add(k); return; } p.store.put('sets', k.key, v ? { name: k.name, loc: v } : null); };
    const addPhotos = async (loc) => {
      for (const f of await ui.pickFile('image/*', true)) {
        try { const img = await ui.readImage(f, 1280); const L = photos(loc); p.store.put('photos', BL.uid(), { loc, img, o: BL.between(L.length ? L[L.length - 1].o : null, null) }); } catch (e) { toast(e.message, { bad: true }); }
      }
    };
    const loose = sets.filter((k) => !k.loc).length;
    return html`<div class="view"><header class="vh"><div><h1>Locations</h1><p>${loose ? loose + (loose === 1 ? ' place in the script still needs' : ' places in the script still need') + ' a real location.' : sets.length ? 'Every place in the script has a real location.' : 'Match the places in your script to real ones.'}</p></div>
      ${!ro && html`<button class="btn go" onClick=${() => add()}><${Icon} n="plus" />Add location</button>`}</header>
      ${sets.length ? html`<section class="panelbox"><h2>Places in the script</h2><div class="scrollx"><table class="grid"><thead><tr><th>In the script</th><th>Scenes</th><th>Pages</th><th>Shoot at</th></tr></thead><tbody>
        ${sets.map((k) => html`<tr key=${k.key}><th scope="row">${k.name}</th><td>${k.scenes.map((x) => x.num).join(', ')}</td><td>${BL.eighths(k.scenes.reduce((n, x) => n + x.eighths, 0))}</td><td><${Pick} label=${'Location for ' + k.name} hideLabel value=${k.loc} blank="Choose a location" options=${list.map((l) => [l.id, l.name]).concat(ro ? [] : [['+', 'Add a new location…']])} disabled=${ro} onSave=${(v) => link(k, v)} /></td></tr>`)}</tbody></table></div></section>` : null}
      ${!list.length && html`<${Empty} title="No locations yet"><p>Add each real place you might film: address, who to ask, parking, photos from the scout.</p></${Empty}>`}
      <div class="locs">${list.map((l) => { const ph = photos(l.id), used = sets.filter((k) => k.loc === l.id); return html`<button key=${l.id} class=${'loc' + (id === l.id ? ' on' : '')} onClick=${() => setId(l.id)}>
        <span class="shot">${ph[0] ? html`<img src=${ph[0].img} alt="" />` : html`<${Icon} n="locations" s=${26} />`}</span><b>${l.name}</b><span>${l.addr || 'No address yet'}</span><span class=${'pill s-' + (l.status || 'idea')}>${statusName(l.status)}</span><i>${((n) => n + (n === 1 ? ' scene' : ' scenes'))(used.reduce((n, k) => n + k.scenes.length, 0))}</i></button>`; })}</div>
      ${cur && html`<aside class="drawer" aria-label=${cur.name} key=${cur.id}><header><h2>${cur.name}</h2><${IconBtn} n="x" label="Close" onClick=${() => setId(null)} /></header>
        <${Field} label="Name" value=${cur.name} disabled=${ro} onSave=${(v) => v.trim() && p.store.patch('locations', id, { name: v.trim() })} />
        <${Pick} label="Status" value=${cur.status || 'idea'} options=${STATUS} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { status: v })} />
        <${Field} area rows=${2} label="Address" value=${cur.addr} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { addr: v || null })} />
        ${cur.addr && html`<a class="tx" href=${mapLink(cur.addr)} target="_blank" rel="noopener">Open in Google Maps</a>`}
        <${Field} area rows=${2} label="Who to contact" value=${cur.who} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { who: v || null })} />
        <${Field} area rows=${2} label="Parking and load-in" value=${cur.park} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { park: v || null })} />
        <${Field} label="Nearest hospital" value=${cur.hosp} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { hosp: v || null })} />
        <${Field} area rows=${4} label="Notes: power, sound, light, hours" value=${cur.notes} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { notes: v || null })} />
        <${DateList} label="Dates it is not available" value=${cur.off} disabled=${ro} onSave=${(v) => p.store.patch('locations', id, { off: v })} />
        <h4>Scout photos</h4><div class="photos">${photos(id).map((x) => html`<figure key=${x.id}><img src=${x.img} alt="Scout photo" />${!ro && html`<${IconBtn} n="x" s=${14} label="Remove photo" onClick=${() => { p.store.del('photos', x.id); toast('Photo removed.', { act: ['Undo', () => p.store.undo()] }); }} />`}</figure>`)}${!ro && html`<button class="addshot" onClick=${() => addPhotos(id)}><${Icon} n="image" />Add photos</button>`}</div>
        <${BL.Thread} p=${p} c="locations" id=${id} />
        ${!ro && html`<button class="btn danger" onClick=${async () => { if (await ui.ask('Delete this location?', cur.name + ' and its photos will be removed. Scenes set there go back to having no location.', 'Delete', true)) { setId(null); p.store.tx(() => { photos(id).forEach((x) => p.store.del('photos', x.id)); for (const k in s.sets) if (s.sets[k].loc === id) p.store.del('sets', k); p.store.del('locations', id); }); } }}>Delete location</button>`}</aside>`}
    </div>`;
  }

  /** A set of dates, stored as {"2026-05-01": 1}. */
  function DateList({ label, value, onSave, disabled }) {
    const ds = Object.keys(value || {}).sort();
    const [v, setV] = useState('');
    return html`<div class="fl"><span>${label}</span><div class="chips">${ds.map((d) => html`<span key=${d}>${ui.niceDate(d)}${!disabled && html`<button aria-label=${'Remove ' + ui.niceDate(d)} onClick=${() => { const n = Object.assign({}, value); delete n[d]; onSave(n); }}><${Icon} n="x" s=${12} /></button>`}</span>`)}</div>
      ${!disabled && html`<div class="row"><input class="fi" type="date" aria-label=${label} value=${v} onInput=${(e) => setV(e.target.value)} /><button class="btn sm" disabled=${!v} onClick=${() => { onSave(Object.assign({}, value, { [v]: 1 })); setV(''); }}>Add date</button></div>`}</div>`;
  }

  // ---------- people ----------
  const DEPTS = ['Cast', 'Production', 'Directing', 'Camera', 'Lighting', 'Grip', 'Sound', 'Art', 'Wardrobe', 'Makeup', 'Locations', 'Post', 'Other'];
  function PeopleView({ p, D }) {
    const s = p.store.state, ro = !p.canEdit;
    const [tab, setTab] = useState('cast'), [id, setId] = useState(null);
    useEffect(() => { p.setWhere({ view: 'people' }); }, []);
    const all = Object.entries(s.contacts).map(([k, c]) => Object.assign({ id: k }, c)).sort((a, b) => DEPTS.indexOf(a.dept) - DEPTS.indexOf(b.dept) || (a.name || '').localeCompare(b.name || ''));
    const cur = id && s.contacts[id];
    const setC = (k, f) => p.store.patch('contacts', k, f), setChar = (c, f) => p.store.patch('chars', c.key, Object.assign({ name: c.name }, f));
    const add = async (dept, then) => { const n = await ui.prompt(dept === 'Cast' ? 'Add an actor' : 'Add a person', 'Name', '', 'Add'); if (!n) return; const k = BL.uid(); p.store.tx(() => { p.store.put('contacts', k, { name: n, dept }); if (then) then(k); }); setId(k); };
    return html`<div class="view"><header class="vh"><div><h1>Cast and crew</h1><p>Everyone listed here appears on call sheets.</p></div>
      <div class="row"><${Tabs} label="List" value=${tab} onPick=${setTab} options=${[['cast', 'Characters'], ['crew', 'Contacts']]} />${!ro && html`<button class="btn go" onClick=${() => add(tab === 'cast' ? 'Cast' : 'Production')}><${Icon} n="plus" />Add person</button>`}</div></header>
      ${tab === 'cast' ? (D.cast.length ? html`<div class="scrollx"><table class="grid"><thead><tr><th>No.</th><th>Character</th><th>Played by</th><th>Scenes</th><th>Speeches</th><th>About this character</th></tr></thead><tbody>${D.cast.map((c) => { const m = s.chars[c.key] || {}; return html`<tr key=${c.key}><td>${c.no}</td><th scope="row">${c.name}</th>
          <td><${Pick} label=${'Actor for ' + c.name} hideLabel blank="Not cast yet" value=${s.contacts[m.who] ? m.who : ''} disabled=${ro} options=${all.map((x) => [x.id, x.name]).concat(ro ? [] : [['+', 'Add an actor…']])} onSave=${(v) => (v === '+' ? add('Cast', (k) => setChar(c, { who: k })) : setChar(c, { who: v || null }))} /></td>
          <td>${c.scenes.map((x) => D.byId[x].num).join(', ')}</td><td>${c.lines}</td><td><${Field} area rows=${1} width="24em" label=${'About ' + c.name} hideLabel value=${m.bio} placeholder="Want, need, how they talk" disabled=${ro} onSave=${(v) => setChar(c, { bio: v || null })} /></td></tr>`; })}</tbody></table></div>` : html`<${Empty} title="No characters yet"><p>Characters appear here as soon as someone speaks in the script.</p></${Empty}>`)
      : all.length ? html`<div class="scrollx"><table class="grid"><thead><tr><th>Name</th><th>Department</th><th>Role</th><th>Phone</th><th>Email</th><th /></tr></thead><tbody>${all.map((c) => html`<tr key=${c.id}>
          <td><${Field} label="Name" hideLabel width="12em" value=${c.name} disabled=${ro} onSave=${(v) => v.trim() && setC(c.id, { name: v.trim() })} /></td><td><${Pick} label="Department" hideLabel value=${c.dept || 'Other'} options=${DEPTS} disabled=${ro} onSave=${(v) => setC(c.id, { dept: v })} /></td><td><${Field} label="Role" hideLabel width="11em" value=${c.role} disabled=${ro} onSave=${(v) => setC(c.id, { role: v || null })} /></td>
          <td><${Field} label="Phone" hideLabel type="tel" width="9em" value=${c.phone} disabled=${ro} onSave=${(v) => setC(c.id, { phone: v || null })} /></td><td><${Field} label="Email" hideLabel type="email" width="14em" value=${c.email} disabled=${ro} onSave=${(v) => setC(c.id, { email: v || null })} /></td><td><button class="tx" onClick=${() => setId(c.id)}>Details</button></td></tr>`)}</tbody></table></div>` : html`<${Empty} title="No contacts yet"><p>Add your cast and crew so call sheets can list who is needed and when.</p></${Empty}>`}
      ${cur && html`<aside class="drawer" aria-label=${cur.name} key=${id}><header><h2>${cur.name}</h2><${IconBtn} n="x" label="Close" onClick=${() => setId(null)} /></header>
        <${Field} label="Name" value=${cur.name} disabled=${ro} onSave=${(v) => v.trim() && setC(id, { name: v.trim() })} /><div class="two"><${Pick} label="Department" value=${cur.dept || 'Other'} options=${DEPTS} disabled=${ro} onSave=${(v) => setC(id, { dept: v })} /><${Field} label="Role" value=${cur.role} disabled=${ro} onSave=${(v) => setC(id, { role: v || null })} /></div>
        <${Field} label="Phone" type="tel" value=${cur.phone} disabled=${ro} onSave=${(v) => setC(id, { phone: v || null })} /><${Field} label="Email" type="email" value=${cur.email} disabled=${ro} onSave=${(v) => setC(id, { email: v || null })} />
        <${DateList} label="Dates they cannot work" value=${cur.off} disabled=${ro} onSave=${(v) => setC(id, { off: v })} /><${Field} area label="Notes" value=${cur.notes} disabled=${ro} onSave=${(v) => setC(id, { notes: v || null })} />
        ${!ro && html`<button class="btn danger" onClick=${async () => { if (await ui.ask('Remove this person?', cur.name + ' will be taken off the project and its call sheets.', 'Remove', true)) { setId(null); p.store.tx(() => { for (const k in s.chars) if (s.chars[k].who === id) p.store.patch('chars', k, { who: null }); p.store.del('contacts', id); }); } }}>Remove from project</button>`}</aside>`}
    </div>`;
  }
  Object.assign(BL, { LocationsView, PeopleView, setsOf, locOf, mapLink, DEPTS });
})(globalThis.BL = globalThis.BL || {});
