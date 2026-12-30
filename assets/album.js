// assets/album.js: the crew album page. Browse by day, add, pick, and send on.
//
// What the page may show and do is decided by the trip storage, not here; this
// only leaves out buttons that would be refused. Every name on the page is put
// in as text, never as markup.
(function () {
  'use strict';
  const A = window.BeachAccounts, D = window.BeachData, N = window.AlbumNet, Q = window.AlbumAdd, S = window.AlbumSave;
  if (!N) return;
  const $ = id => document.getElementById(id);
  let trip = A.trips().find(t => D.tripId(t) === localStorage.getItem('beachplz_activeTrip')) || A.trips()[0];
  if (!trip) return;
  let photos = [], info = { role: trip.role, me: trip.me }, mark = null, loaded = false, seen = false;
  let shown = '', who = '', picking = false, picked = new Set(), onSheet = null, viewing = null, back = null;

  // ── Small tools ──────────────────────────────────────────────────────────
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => { if (v === null || v === undefined) return; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && !/^aria|^data/.test(k)) e[k] = v; else e.setAttribute(k, v); });
    kids.flat().forEach(k => { if (k !== null && k !== undefined && k !== false) e.append(k); });
    return e;
  }
  // Fills an element, leaving out the parts that do not apply.
  const into = (e, ...kids) => e.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false && k !== ''));
  const ICONS = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', down: '<path d="M12 4v11M7 10.5l5 5 5-5M4 20h16"/>', up: '<path d="M12 15V4M7.5 8L12 3.5 16.5 8M5 12v7a1.5 1.5 0 001.5 1.5h11A1.5 1.5 0 0019 19v-7"/>',
    box: '<path d="M4 8h16v11a2 2 0 01-2 2H6a2 2 0 01-2-2zM3 4h18v4H3zM10 12h4"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
    off: '<path d="M3 3l18 18M10 5.3A10 10 0 0112 5c6 0 9.5 7 9.5 7a16 16 0 01-2.7 3.5M6.5 6.7A15 15 0 002.5 12S6 19 12 19a9.5 9.5 0 004.5-1.2"/>',
  };
  function icon(name) { const s = el('span', { class: 'al-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`; return s; }
  const crew = key => (trip.crew || []).find(c => c.key === key) || { name: '', color: '' };
  const nameOf = p => D.clean(crew(p.who).name) || '';
  function dot(p) { const c = crew(p.who); return el('span', { class: 'al-dot', 'aria-hidden': 'true', style: `background:${/^#[0-9a-f]{3,6}$/i.test(c.color || '') ? c.color : '#5c8f97'}` }, (c.name || '?')[0].toUpperCase()); }
  const dayName = (d, long) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' });
  function dayNumber(d) { const n = Math.round((new Date(d + 'T12:00:00') - new Date(trip.start_date + 'T12:00:00')) / 864e5) + 1; return d >= trip.start_date && d <= trip.end_date ? n : null; }
  const clock = p => (p.taken ? new Date(p.taken).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '');
  const count = n => `${n} photo${n === 1 ? '' : 's'}`;
  const size = b => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
  const words = e => A.words(e);
  let toastTimer; function toast(text, act, fn) { const t = $('toast'); clearTimeout(toastTimer); into(t, text, act ? el('button', { type: 'button', onclick: () => { t.className = 'al-toast'; fn(); } }, act) : ''); t.className = 'al-toast on'; toastTimer = setTimeout(() => { t.className = 'al-toast'; }, act ? 9000 : 5000); }
  const canAdd = () => /^(system_admin|trip_admin|crew)$/.test(info.role) && !!info.me, runs = () => /_admin$/.test(info.role);
  const visible = () => photos.filter(p => !who || (who === 'mine' ? p.mine : p.who === who));

  // ── The list ─────────────────────────────────────────────────────────────
  let opening = null, askAgain = false;
  function load() { if (opening) { askAgain = true; return opening; } opening = get().finally(() => { opening = null; if (askAgain) { askAgain = false; load(); } }); return opening; }
  async function get() {
    try {
      const out = await N.open(trip.id, loaded ? mark : null);
      info = out; mark = out.mark; seen = true;
      if (!out.unchanged) { take(out.photos); N.keepList(trip.id, { photos: out.photos, role: out.role, me: out.me }); N.keepOnly(trip.id, out.photos).catch(() => {}); }
      else if (!loaded) take([]);
      dress();
      // Files of a deleted photo that were not confirmed gone: ask once more.
      (out.erase || []).slice(0, 20).reduce((p, file) => p.then(() => N.call('DELETE', `/left/${trip.id}/${file}`)).catch(() => {}), Promise.resolve());
    } catch (e) {
      if (e instanceof A.Refused && e.why === 'not_on_trip') { await A.forgetAlbumOf([trip.id]); location.replace('trips.html'); return; }
      if (loaded) return;
      const kept = e instanceof A.Refused ? null : await N.lastList(trip.id);
      if (kept) { info = { role: kept.role, me: kept.me }; take(kept.photos); dress(); toast('No signal. Showing what this phone has.'); return; }
      $('days').replaceChildren(el('div', { class: 'al-empty' }, el('p', {}, words(e)), el('button', { type: 'button', class: 'al-big', onclick: () => { $('days').replaceChildren(el('div', { class: 'al-spin', role: 'status', 'aria-label': 'Loading' })); load(); } }, 'Try again')));
    }
  }
  function take(list) {
    photos = list; loaded = true;
    const ids = new Set(photos.map(p => p.id)); picked.forEach(id => { if (!ids.has(id)) picked.delete(id); });
    paint(); newcomer();
    if (viewing && !ids.has(viewing)) closeOne(); else if (viewing) paintOne();
  }
  // Somebody joined after this phone last looked at the trip: fetch the names, once.
  let asked = '';
  async function newcomer() {
    const miss = [...new Set(photos.map(p => p.who))].filter(k => !(trip.crew || []).some(c => c.key === k)).sort().join(); if (!miss || miss === asked) return;
    asked = miss;
    try { trip = (await A.refreshTrips()).find(t => t.id === trip.id) || trip; } catch (e) { asked = ''; return; }
    if (!miss.split(',').some(k => trip.crew.some(c => c.key === k))) return;
    document.querySelectorAll('.al-t').forEach(t => t.remove()); paint(); shown = ''; if (viewing) paintOne();
  }

  // ── The page ─────────────────────────────────────────────────────────────
  const near = 'IntersectionObserver' in window ? new IntersectionObserver(seenThem => seenThem.forEach(x => { if (x.isIntersecting) { near.unobserve(x.target); fill(x.target); } }), { rootMargin: '600px 0px' }) : null;
  function fill(tile) { const p = photos.find(x => x.id === tile.dataset.id); if (!p) return; N.picture(trip.id, p, 't').then(u => { const i = tile.querySelector('img'); i.onload = () => tile.classList.add('in'); i.src = u; }).catch(() => { if (near) setTimeout(() => near.observe(tile), 8000); }); }
  function tile(p) {
    const label = `Photo${nameOf(p) ? ` from ${nameOf(p)}` : ''}, ${dayName(p.day)}${clock(p) ? `, ${clock(p)}` : ''}${p.hidden ? ', hidden' : ''}`;
    const t = el('button', { type: 'button', class: `al-t${p.hidden ? ' hid' : ''}`, 'data-id': p.id, 'aria-label': label, onclick: () => (picking ? (p.hidden ? toast('This one is hidden. Put it back first.') : toggle([p])) : openOne(p.id)) },
      el('img', { alt: '', draggable: false }), p.hidden ? el('span', { class: 'al-hid' }, icon('off')) : null, dot(p), el('span', { class: 'al-tick' }, icon('check')));
    if (near) near.observe(t); else fill(t);
    return t;
  }
  function paint() {
    const list = visible(), days = [...new Set(list.map(p => p.day))];
    chips();
    if (!list.length) {
      $('days').replaceChildren(el('div', { class: 'al-empty' }, el('p', {}, photos.length ? 'Nothing here from them yet.' : 'No photos yet.'), !photos.length && canAdd() ? el('p', {}, 'Add yours, and the whole crew sees them here.') : null, !photos.length && canAdd() ? el('button', { type: 'button', class: 'al-big', onclick: pickFiles }, 'Add photos') : null));
    } else {
      // Tiles already on the page are used again, so nothing blinks when one arrives.
      const had = new Map([...document.querySelectorAll('.al-t')].map(t => [t.dataset.id + t.classList.contains('hid'), t]));
      $('days').replaceChildren(...days.map(d => { const its = list.filter(p => p.day === d), n = dayNumber(d);
        return el('section', { class: 'al-day' }, el('div', { class: 'al-dh' }, el('h2', {}, dayName(d)), n ? el('span', {}, `Day ${n}`) : null, el('span', { class: 'al-n' }, count(its.length)), el('button', { type: 'button', class: 'al-dp', 'data-day': d, onclick: () => toggle(its) })),
          el('div', { class: 'al-grid' }, its.map(p => had.get(p.id + !!p.hidden) || tile(p)))); }));
    }
    ticks();
  }
  function chips() {
    const box = $('chips'), people = [...new Set(photos.map(p => p.who))].filter(k => !(k === info.me)), chip = (text, on, fn, more) => el('button', Object.assign({ type: 'button', class: 'al-chip', 'aria-pressed': String(on), onclick: fn }, more), text);
    box.hidden = !photos.length;
    if (picking) {
      const from = el('select', { class: 'al-chip', 'aria-label': 'Pick someone’s photos', onchange: e => { const k = e.target.value; e.target.value = ''; toggle(photos.filter(p => p.who === k), true); } }, el('option', { value: '' }, 'Someone’s photos'), people.map(k => el('option', { value: k }, D.clean(crew(k).name) || 'Someone who left')));
      into(box, chip('Everything', false, () => toggle(photos)), chip('Mine', false, () => toggle(photos.filter(p => p.mine))), people.length ? from : '');
    } else {
      const set = k => () => { who = who === k ? '' : k; paint(); };
      into(box, chip('Everyone', !who, () => { who = ''; paint(); }), photos.some(p => p.mine) ? chip('Mine', who === 'mine', set('mine')) : '',
        ...people.map(k => { const b = chip('', who === k, set(k), { class: 'al-chip al-face', 'aria-label': `Photos from ${D.clean(crew(k).name) || 'someone who left'}` }); b.append(dot({ who: k })); return b; }));
    }
  }
  function toggle(some, only) {
    const its = some.filter(p => !p.hidden), all = its.length && its.every(p => picked.has(p.id));
    its.forEach(p => { if (all && !only) picked.delete(p.id); else picked.add(p.id); });
    ticks();
  }
  function ticks() {
    document.body.classList.toggle('al-picking', picking);
    document.querySelectorAll('.al-t').forEach(t => { const on = picking && picked.has(t.dataset.id); t.classList.toggle('on', on); if (picking) t.setAttribute('aria-pressed', String(on)); else t.removeAttribute('aria-pressed'); });
    document.querySelectorAll('.al-dp').forEach(b => { const its = visible().filter(p => p.day === b.dataset.day && !p.hidden), on = its.length > 0 && its.every(p => picked.has(p.id)); b.textContent = on ? 'Day picked' : 'Pick this day'; b.setAttribute('aria-pressed', String(on)); });
    const n = picked.size;
    $('title').textContent = picking ? `${n} picked` : 'Crew album';
    $('sub').textContent = picking ? 'Tap photos, or grab a whole day' : `${D.clean(trip.name)}${loaded ? ` · ${count(photos.length)}` : ''}`;
    $('pick').textContent = picking ? 'Cancel' : 'Select'; $('pick').hidden = !photos.length;
    $('act').hidden = !picking; $('sendPicked').disabled = !n; $('sendPicked').textContent = n ? `Send ${count(n)}` : 'Pick some photos';
  }
  function dress() { document.documentElement.classList.toggle('bp-look', !canAdd()); $('addTop').hidden = !canAdd(); if (info.limit) $('sub').title = `${size(info.used)} of ${size(info.limit)} used`; }
  function setPicking(on) { picking = on; if (!on) picked.clear(); chips(); ticks(); }
  $('pick').onclick = () => setPicking(!picking);
  $('sendPicked').onclick = () => sendSheet(photos.filter(p => picked.has(p.id)));

  // ── A sheet at a time ────────────────────────────────────────────────────
  // Behind an open sheet or photo nothing takes a tap or a Tab key.
  const behind = () => [document.querySelector('.al-head'), $('chips'), $('going'), $('days'), $('act'), document.querySelector('.bar')].filter(Boolean);
  function still() { const on = !$('sheet').hidden || !$('one').hidden; behind().forEach(e => { e.inert = on; }); $('one').inert = !$('sheet').hidden && !$('one').hidden; document.body.classList.toggle('al-still', on); }
  function openSheet(kind, ...kids) { if (!onSheet) back = document.activeElement; onSheet = kind; const s = $('sheet'); into(s, el('span', { class: 'al-grab' }), kids); if (s.hidden) { s.hidden = $('dim').hidden = false; still(); s.focus(); } }
  let onClose = null;
  function closeSheet() { if (!onSheet) return; onSheet = null; $('sheet').hidden = $('dim').hidden = true; still(); const f = onClose; onClose = null; if (f) f(); if (back && back.isConnected) back.focus(); back = null; }
  $('dim').onclick = closeSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (onSheet) closeSheet(); else if (viewing) closeOne(); else if (picking) setPicking(false); } else if (viewing && !onSheet && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowLeft' ? -1 : 1); });
  const note = (h, t, good) => el('div', { class: `al-note${good ? ' good' : ''}` }, el('b', {}, h), t);
  const heading = (t, s) => [el('h2', { id: 'sheetTitle', class: 'al-sh' }, t), s ? el('p', { class: 'al-ss' }, s) : null];

  // ── Adding ───────────────────────────────────────────────────────────────
  function pickFiles() { if (!canAdd()) return; if (info.full) { toast(words(new A.Refused('album_full'))); return; } $('files').click(); }
  window.albumAdd = pickFiles; $('addTop').onclick = pickFiles;
  $('files').onchange = () => { const f = [...$('files').files]; $('files').value = ''; if (!f.length) return; setPicking(false); addSheet(); Q.add(trip.id, f).catch(e => toast(words(e))); };
  // Built once and then kept up to date in place, so a tap or a screen reader
  // never loses its spot because one more photo went through.
  let adding = null;
  function addSheet() {
    if (onSheet !== 'add') {
      const bar = el('i'), a = adding = { title: el('h2', { id: 'sheetTitle', class: 'al-sh' }), sub: el('p', { class: 'al-ss', role: 'status' }), bar, track: el('div', { class: 'al-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-label': 'Photos added' }, bar), mini: el('div', { class: 'al-mini' }), notes: el('div'), told: '', tiles: new Map(),
        hold: el('button', { type: 'button', class: 'al-big plain', onclick: () => (Q.paused ? Q.go() : Q.pause()) }), close: el('button', { type: 'button', class: 'al-big', onclick: () => { if (!Q.left) Q.forget(); closeSheet(); } }) };
      openSheet('add', a.title, a.sub, a.track, a.mini, a.notes, el('div', { class: 'al-row' }, a.hold, a.close));
    }
    paintAdding();
  }
  $('going').onclick = addSheet;
  const only = l => l.filter((x, i) => l.indexOf(x) === i);
  function paintAdding() {
    const all = Q.items.length, done = Q.items.filter(x => x.state === 'done').length, old = Q.items.filter(x => x.state === 'done' && x.new === false).length, bad = Q.items.filter(x => x.state === 'failed'), left = Q.left, g = $('going');
    const early = left > 0 && !done && Q.items.every(x => /^(readying|failed)$/.test(x.state));
    const how = Q.paused ? 'Paused' : Q.waiting ? 'Waiting for signal' : early ? 'Getting photos ready' : 'Adding photos';
    g.hidden = !left && !bad.length; g.textContent = left ? `${how}: ${left} to go` : `${count(bad.length)} not added. See why`;
    if (onSheet !== 'add' || !adding) return;
    const a = adding, sum = [done - old ? `${done - old} added` : '', old ? `${old} already there` : '', bad.length ? `${bad.length} not added` : ''].filter(Boolean).join(', ');
    const say = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    say(a.title, left ? (early ? 'Getting your photos ready' : `Adding ${count(all)}`) : !bad.length ? 'All in the album' : done ? 'Some are in the album' : 'Not added');
    say(a.sub, left ? (done ? `${done} ${done === 1 ? 'is' : 'are'} in the album, ${left} to go` : `${left} to go`) : sum);
    a.track.setAttribute('aria-valuemax', all); a.track.setAttribute('aria-valuenow', done + bad.length); a.bar.style.width = `${all ? Math.round((done + bad.length) / all * 100) : 0}%`;
    const its = Q.items.slice(0, 200); [...a.tiles].forEach(([x, t]) => { if (!its.includes(x)) { t.remove(); a.tiles.delete(x); } });
    its.forEach(x => { let t = a.tiles.get(x); if (!t) { t = el('span'); a.tiles.set(x, t); a.mini.append(t); } const was = x.state + !!x.url; if (t.dataset.was === was) return; t.dataset.was = was; t.className = x.state; into(t, x.url ? el('img', { src: x.url, alt: '' }) : null, x.state === 'done' ? el('span', { class: 'al-tick' }, icon('check')) : null); });
    const names = l => { const n = only(l.map(x => x.name).filter(Boolean)); return n.length ? ` ${n.length > 3 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : n.join(', ')}.` : ''; };
    const notes = only(bad.map(x => x.why)).map(w => { const l = bad.filter(x => x.why === w); return [`${count(l.length)} not added`, words(new A.Refused(w)) + names(l)]; });
    if (left) {
      if (!Q.safe) notes.push(Q.waiting && !Q.paused ? ['Waiting for signal', 'Keep this page open. This phone has no room to put the photos by, so they go on only while the page is here.'] : ['Keep this page open', 'If you close it now, you may have to pick some of these again.']);
      else notes.push(Q.waiting && !Q.paused ? ['Waiting for signal', 'Your photos are safe on this phone. They go on when it’s back and this page is open.'] : ['Lost signal? No problem.', 'It picks up where it stopped. Keep this page open until it’s done, because iPhones pause it when you leave.']);
      notes.push(['Location is taken off', 'Your photos keep their date, so each one lands on the right day.', true]);
    }
    if (a.told !== JSON.stringify(notes)) { a.told = JSON.stringify(notes); into(a.notes, notes.map(n => note(...n))); }
    a.hold.hidden = !left; say(a.hold, Q.paused ? 'Keep going' : 'Pause'); say(a.close, left ? 'Close' : 'Done'); a.close.classList.toggle('plain', left > 0);
  }
  Q.onchange = paintAdding;
  let soon; Q.onadded = () => { clearTimeout(soon); soon = setTimeout(load, Q.left ? 4000 : 300); };
  window.beachBusy = () => !!(onSheet || viewing || picking || Q.left);

  // ── One photo ────────────────────────────────────────────────────────────
  function openOne(id) { viewing = id; shown = ''; back = document.activeElement; $('one').hidden = false; still(); paintOne(); $('one').focus(); }
  function closeOne() { const id = viewing; viewing = null; $('one').hidden = true; $('one').replaceChildren(); still(); const t = document.querySelector(`.al-t[data-id="${CSS.escape(id)}"]`); if (t) t.focus(); }
  function step(n) { const l = visible(), i = l.findIndex(p => p.id === viewing), p = l[i + n]; if (p) { viewing = p.id; paintOne(); } }
  function paintOne() {
    const l = visible(), i = l.findIndex(p => p.id === viewing), p = l[i]; if (!p) { closeOne(); return; }
    // The list is asked for every minute. Nothing changed here, nothing moves.
    const is = JSON.stringify([p, l[i - 1] && l[i - 1].id, l[i + 1] && l[i + 1].id, info.role, nameOf(p)]); if (is === shown) return; shown = is;
    const img = el('img', { alt: `Photo${nameOf(p) ? ` from ${nameOf(p)}` : ''}` }), n = dayNumber(p.day), name = nameOf(p) || 'Someone who left', mayDelete = p.mine || runs(), canPut = info.role !== 'read_only';
    N.picture(trip.id, p, 't').then(u => { if (viewing === p.id && !img.src) img.src = u; }).catch(() => {});
    N.picture(trip.id, p, 'v').then(u => { if (viewing === p.id) img.src = u; }).catch(e => { if (viewing === p.id) toast(words(e)); });
    [l[i + 1], l[i - 1]].filter(Boolean).forEach(q => N.picture(trip.id, q, 'v').catch(() => {}));
    let x0 = null;
    const stage = el('div', { class: 'al-stage', ontouchstart: e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, ontouchend: e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 60 && !(window.visualViewport && visualViewport.scale > 1.05)) step(d < 0 ? 1 : -1); } }, img,
      i > 0 ? el('button', { type: 'button', class: 'al-nav prev', 'aria-label': 'Newer photo', onclick: () => step(-1) }, icon('left')) : null, i < l.length - 1 ? el('button', { type: 'button', class: 'al-nav next', 'aria-label': 'Older photo', onclick: () => step(1) }, icon('right')) : null);
    const when = [n ? `Day ${n}` : '', clock(p) || 'no time in the photo, so the day is a guess'].filter(Boolean).join(', ');
    into($('one'), [
      el('div', { class: 'al-oh' }, el('button', { type: 'button', class: 'al-back', 'aria-label': 'Back to the album', onclick: closeOne }, icon('left')), el('b', {}, dayName(p.day))), stage,
      el('div', { class: 'al-by' }, dot(p), el('div', {}, el('b', {}, p.mine ? 'You added this' : `${name} added this`), when ? el('span', {}, when) : null)),
      p.hidden ? note('Someone asked to take this down', `Only ${p.mine ? 'you' : name} and the Trip Admins can see it now. ${canPut ? 'Delete it, or put it back.' : 'You can delete it.'}`) : el('button', { type: 'button', class: 'al-big', onclick: () => sendSheet([p]) }, 'Save or send'),
      p.hidden && canPut ? el('button', { type: 'button', class: 'al-big', onclick: () => put(p, 'album_restore', 'It’s back in the album.') }, 'Put it back') : null,
      mayDelete ? el('button', { type: 'button', class: 'al-big bad', onclick: () => ask(p) }, 'Delete photo') : null,
      !mayDelete && canAdd() ? el('button', { type: 'button', class: 'al-big bad', onclick: () => hide(p) }, 'Take this photo down') : null,
      !mayDelete && canAdd() ? el('p', { class: 'al-fine' }, `Anyone in the crew can tap this. It hides right away, and then ${name === 'Someone who left' ? 'a Trip Admin' : `${name} or a Trip Admin`} deletes it or puts it back.`) : null]);
  }
  async function put(p, fn, good) { try { await A.rpc(fn, { p_trip: trip.id, p_id: p.id }); toast(good); await load(); } catch (e) { toast(words(e)); } }
  async function hide(p) {
    try { await A.rpc('album_hide', { p_trip: trip.id, p_id: p.id }); } catch (e) { toast(words(e)); return; }
    take(photos.filter(x => x.id !== p.id)); toast('Taken down. The crew can’t see it now.', 'Undo', () => put(p, 'album_restore', 'It’s back in the album.')); load();
  }
  function ask(p) {
    const out = el('p', { class: 'al-say', role: 'status' });
    openSheet('delete', ...heading('Delete this photo?', 'It goes for the whole crew, and it can’t be undone.'), note('Copies stay where they are', 'Anyone who already saved it still has theirs.'), out,
      el('div', { class: 'al-row' }, el('button', { type: 'button', class: 'al-big plain', onclick: closeSheet }, 'Keep it'), el('button', { type: 'button', class: 'al-big bad', onclick: async e => { const b = e.currentTarget; b.disabled = true; out.textContent = '';
        try { await N.call('DELETE', `/photo/${trip.id}/${p.id}`); closeSheet(); take(photos.filter(x => x.id !== p.id)); toast('Deleted.'); load(); } catch (x) { out.textContent = words(x); b.disabled = false; load(); } } }, 'Delete')));
  }

  // ── Sending on ───────────────────────────────────────────────────────────
  function sendSheet(list) {
    if (!list.length) return;
    const bytes = list.reduce((n, p) => n + p.bytes, 0), share = S.canShare(), many = S.shareGroups(list).length > 1;
    const row = (ic, h, t, main, fn) => el('button', { type: 'button', class: `al-way${main ? ' main' : ''}`, onclick: fn }, icon(ic), el('span', {}, el('b', {}, h), t));
    const toPhone = S.iphone && share;      // an iPhone saves to Photos from its share sheet
    openSheet('send', ...heading(`Send ${count(list.length)}`, `Full size, about ${size(bytes)}`),
      row('down', /iPhone|Android/.test(navigator.userAgent) ? 'Save to this phone' : 'Save to this device', toPhone ? `On an iPhone, tap Save Image${list.length > 1 ? 's' : ''} next and ${list.length > 1 ? 'they land' : 'it lands'} in Photos.` : S.iphone ? `${list.length > 1 ? 'They go' : 'It goes'} to your Files app.` : `${list.length > 1 ? 'They go' : 'It goes'} where your browser saves pictures.`, true, () => inGroups(list, toPhone ? 'Save' : 'Download')),
      share ? row('up', 'Send to another app', 'Google Photos, Drive, Messages, or any app on your phone that takes photos.', false, () => inGroups(list, 'Send')) : null,
      list.length > 1 ? row('box', 'One big file', 'Every photo in one download. Best on a computer.', false, () => bigFile(list)) : null,
      many && share ? note('Lots of photos go in groups', 'Phones only take so many at once. You’ll tap once for each group, and it keeps count for you.') : null,
      el('button', { type: 'button', class: 'al-big plain', onclick: closeSheet }, 'Cancel'));
  }
  async function inGroups(list, verb) {
    const groups = S.shareGroups(list), stop = new AbortController(); let sent = 0, past = 0, lost = 0;
    openSheet('group', el('div', { id: 'group' })); onClose = () => stop.abort();
    const box = $('group'), of = i => (groups.length > 1 ? `Group ${i + 1} of ${groups.length}` : count(list.length));
    const show = (i, h, s, ...kids) => { if (!stop.signal.aborted) into(box, heading(h, s), el('div', { class: 'al-track' }, el('i', { style: `width:${Math.round((sent + past + lost) / list.length * 100)}%` })), kids); };
    const quit = el('button', { type: 'button', class: 'al-big plain', onclick: closeSheet }, 'Stop here');
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i], where = el('p', { class: 'al-say', role: 'status' }, `Getting ${count(g.length)}…`);
      show(i, of(i), sent ? `${sent} of ${list.length} done` : null, where, quit);
      let files; const have = new Map();
      while (!files) {
        try { files = await S.bring(trip.id, g, nameOf, n => { where.textContent = n ? `Getting ${count(g.length)}: ${n} here` : `Getting ${count(g.length)}…`; }, stop.signal, have); }
        catch (e) { if (stop.signal.aborted) return; await new Promise(go => show(i, of(i), words(e), have.size ? el('p', { class: 'al-say' }, `${have.size} of ${g.length} are here already.`) : null, el('button', { type: 'button', class: 'al-big', onclick: go }, 'Try again'), quit)); show(i, of(i), null, where, quit); }
      }
      if (stop.signal.aborted) return;
      lost += g.length - files.length;
      if (!files.length) continue;
      if (verb === 'Download') { await S.download(files); sent += files.length; continue; }
      await new Promise(next => { const say = el('p', { class: 'al-say', role: 'status' });
        const go = el('button', { type: 'button', class: 'al-big', onclick: async () => { go.disabled = true; say.textContent = '';
          try { if (await S.share(files)) { sent += files.length; next(); return; } say.textContent = 'Nothing was sent. Tap to open it again.'; }
          catch (e) { say.textContent = `Your phone wouldn’t open its share sheet. Tap to try again${list.length > 1 ? ', or use One big file' : ''}.`; }
          go.disabled = false; } }, `${verb} ${groups.length > 1 && files.length === 10 ? 'these 10' : files.length === 1 ? 'this photo' : `these ${files.length}`}`);
        show(i, of(i), `${count(files.length)} ready`, verb === 'Save' ? note('In the next window', files.length > 1 ? 'Tap Save Images. They land in your Photos app.' : 'Tap Save Image. It lands in your Photos app.') : null, say, go,
          groups.length > 1 ? el('button', { type: 'button', class: 'al-big plain', onclick: () => { past += files.length; next(); } }, 'Skip this group') : null, quit); go.focus(); });
      if (stop.signal.aborted) return;
    }
    const rest = [past ? `${past} skipped` : '', lost ? `${lost} not in the album any more` : ''].filter(Boolean).join(', ');
    show(0, past || lost ? `${sent} of ${list.length} done` : 'That’s everything', [rest && `${rest}.`, verb === 'Download' && sent ? 'Look in your downloads.' : ''].filter(Boolean).join(' ') || null, el('button', { type: 'button', class: 'al-big', onclick: () => { closeSheet(); if (picking) setPicking(false); } }, 'Done'));
  }
  function bigFile(list) {
    const parts = S.zipParts(list), say = el('p', { class: 'al-say', role: 'status' }), stop = new AbortController(), name = i => `${D.clean(trip.name)} photos${parts.length > 1 ? ` part ${i + 1}` : ''}`;
    const buttons = parts.map((p, i) => { const have = new Map(), label = parts.length > 1 ? `Download part ${i + 1}, ${count(p.length)}` : 'Download';
      return el('button', { type: 'button', class: 'al-big', onclick: async e => {
        const b = e.currentTarget; buttons.forEach(x => { x.disabled = true; }); say.textContent = 'Starting…';
        try {
          const n = await S.zip(trip.id, p, nameOf, name(i), k => { say.textContent = `Putting it together: ${k} of ${p.length}. Keep this page open.`; }, stop.signal, have);
          if (stop.signal.aborted) return;
          say.textContent = n === null ? 'Nothing was saved. Tap to try again.' : `${parts.length > 1 ? `Part ${i + 1} is` : 'It’s'} saved, with ${count(n)} in it.`; if (n !== null) b.textContent = `${label} again`;
        } catch (x) { if (stop.signal.aborted) return; say.textContent = x instanceof A.Refused || x instanceof TypeError ? words(x) : 'There wasn’t room to put it together. Pick fewer photos and try again.'; }
        buttons.forEach(x => { x.disabled = false; });
      } }, label); });
    openSheet('zip', ...heading(parts.length > 1 ? `${parts.length} big files` : 'One big file', `${count(list.length)}, about ${size(list.reduce((n, p) => n + p.bytes, 0))}`),
      S.iphone ? note('On an iPhone', 'It lands in the Files app, not in Photos. Save to this phone is the one for Photos.') : null,
      parts.length > 1 ? note('One at a time', 'Each part is a file of its own. Wait for one to finish before you tap the next.') : null,
      ...buttons, say, el('button', { type: 'button', class: 'al-big plain', onclick: closeSheet }, 'Done'));
    onClose = () => stop.abort();
  }

  // ── Start ────────────────────────────────────────────────────────────────
  ticks(); dress();
  load().then(() => { if (location.hash === '#add') history.replaceState(null, '', location.pathname); });
  Q.resume().catch(() => {});
  setInterval(() => { if (document.visibilityState === 'visible' && !opening) load(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && seen) load(); });
  addEventListener('online', () => load());
  // Signed out, or somebody else signed in, in another tab or before this page
  // was brought back: nothing of the one before may stay on the screen.
  const me = A.uid(), same = () => { if (A.uid() !== me) { document.body.hidden = true; location.reload(); } };
  addEventListener('pageshow', e => { if (e.persisted) same(); }); addEventListener('storage', e => { if (e.key === 'bp-auth' || e.key === null) same(); });
  window.albumPage = { load, photos: () => photos };
})();
