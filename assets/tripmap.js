// The map: every idea and every planned event that has a place, in one view.
// Opened from the map button in Ideas.
//
// The planner hands over plain data (BeachMap.setup, at the end of index.html)
// and this file only reads it. Nothing here saves to the trip.
//
// What leaves the phone: the background is pictures from OpenStreetMap, so its
// server sees the phone's internet address, this site's address, and which part
// of the world is on screen. Names, dates, people, notes and addresses are
// drawn on the phone and never sent. Nothing is asked for until the map opens.
//
// Leaflet 1.9.4 (assets/vendor) is loaded on first open, so the planner itself
// is no slower for having a map.
(function () {
  'use strict';
  const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const LEAFLET = { js: 'assets/vendor/leaflet-1.9.4.js', css: 'assets/vendor/leaflet-1.9.4.css' };
  const PIN = 44;            // a thumb's width
  const APART = 34;          // closer than this on screen, pins cover each other
  const P = window.BeachPlaces;

  let host = null;           // { items, trip, flights, directions, openEvent }
  let root, els, map, layer, tiles, opener = null;
  let show = 'all', picked = null, crowd = null, listOpen = false, fitted = false;
  let items = [], drawn = '', tilesFailed = false;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;   // names are people's own words, never markup
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const isPlanned = it => it.on.length > 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function whenLine(o) { return `${o.day}, ${o.date} at ${o.time}${o.done ? ' · Done' : ''}`; }

  // ── What is on the map, and what is not ──────────────────────────────
  function read() {
    const trip = host.trip();
    items = host.items().map(it => {
      const at = P.locate(it, trip);
      return Object.assign({}, it, at, { pinned: at.lat !== undefined });
    });
    // A saved spot thousands of miles from everything else is a bad look-up.
    const pins = items.filter(x => x.pinned);
    if (pins.length > 2) {
      const mid = k => pins.map(x => x[k]).sort((a, b) => a - b)[Math.floor(pins.length / 2)];
      const centre = { lat: mid('lat'), lng: mid('lng') };
      pins.forEach(x => { if (P.metres(centre, x) > 1500000) { x.pinned = false; x.why = 'unsure'; } });
    }
  }
  const shown = () => items.filter(x => x.pinned && (show === 'all' || (show === 'planned') === isPlanned(x)));
  const unpinned = () => items.filter(x => !x.pinned);

  // ── The page ─────────────────────────────────────────────────────────
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.8l-5.3 2.9 1.1-6L3.4 9.5l6-.8z"/></svg>';
  function build() {
    root = el('div', 'tmap');
    root.id = 'mapView';
    root.style.display = 'none';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'mapTitle');

    const bar = el('div', 'tmap-bar');
    const title = el('h2', '', 'Map');
    title.id = 'mapTitle';
    const shut = el('button', 'tmap-x', '✕');
    shut.setAttribute('aria-label', 'Close the map');
    shut.addEventListener('click', close);
    bar.append(title, shut);

    const pick = el('div', 'tmap-pick');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', 'What to show');
    const tabs = [['all', 'All'], ['planned', 'Planned'], ['ideas', 'Ideas']].map(([key, label]) => {
      const b = el('button', `tmap-tab ${key}`);
      b.dataset.show = key;
      b.innerHTML = '<i aria-hidden="true"></i><span></span>';
      b.dataset.label = label;
      b.addEventListener('click', () => { show = key; picked = crowd = null; draw(true); fit(); });
      return b;
    });
    pick.append(...tabs);

    const jump = el('div', 'tmap-jump');
    const stage = el('div', 'tmap-stage');
    const note = el('div', 'tmap-note');
    note.setAttribute('role', 'status');
    note.hidden = true;
    const box = el('div', 'tmap-box');
    stage.append(box, note, jump);
    const foot = el('div', 'tmap-foot');

    root.append(bar, pick, stage, foot);
    document.body.appendChild(root);
    els = { shut, tabs, jump, box, note, foot };
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isOpen()) close();
      if (e.key === 'Tab' && isOpen()) keepFocus(e);
    });
    window.addEventListener('resize', () => { if (isOpen() && map) map.invalidateSize(); });
  }
  function keepFocus(e) {
    const stops = [...root.querySelectorAll('button, a[href], [tabindex="0"]')].filter(n => n.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0], last = stops[stops.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  let loading = null;
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve();
    if (loading) return loading;
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = LEAFLET.css;
    // Ahead of the page's own styles, which set the map's fonts and buttons.
    document.head.insertBefore(css, document.head.firstChild);
    const styled = new Promise(done => { css.onload = css.onerror = done; });
    loading = new Promise((done, failed) => {
      const s = document.createElement('script');
      s.src = LEAFLET.js;
      s.onload = done;
      s.onerror = () => { s.remove(); css.remove(); failed(new Error('map code')); };
      document.head.appendChild(s);
    }).then(() => styled);
    loading.catch(() => { loading = null; });   // so opening it again tries again
    return loading;
  }

  function startMap() {
    const L = window.L;
    const calm = still();
    map = L.map(els.box, { zoomControl: false, minZoom: 3, maxZoom: 19, zoomSnap: 0.5, zoomAnimation: !calm, fadeAnimation: !calm, markerZoomAnimation: !calm, inertia: !calm });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    map.attributionControl.setPrefix(false);
    tiles = L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(map);
    // No signal: the pins are still right, so say so rather than look broken.
    let ok = 0, bad = 0;
    tiles.on('loading', () => { ok = bad = 0; });
    tiles.on('tileload', () => { ok++; if (tilesFailed) { tilesFailed = false; say(); } });
    tiles.on('tileerror', () => { bad++; if (!ok && bad > 2 && !tilesFailed) { tilesFailed = true; say(); } });
    layer = L.layerGroup().addTo(map);
    map.on('click', () => { if (picked || crowd) { picked = crowd = null; draw(true); } });
  }

  function say() {
    const n = shown().length;
    const text = tilesFailed ? 'The background needs signal. Pins are in the right place.'
      : n ? '' : show === 'all' ? 'Nothing here has a place yet.' : show === 'planned' ? 'No planned events with a place yet.' : 'No ideas with a place yet.';
    els.note.textContent = text;
    els.note.hidden = !text;
  }

  // ── Drawing ──────────────────────────────────────────────────────────
  // Pins that would sit on top of each other at this zoom become one bubble
  // with a count. Tapping it zooms in until they come apart.
  function group(pins) {
    const out = [];
    pins.forEach(pin => {
      const at = map.project([pin.lat, pin.lng]);
      const g = out.find(x => x.at.distanceTo(at) < APART);
      if (g) g.pins.push(pin); else out.push({ at, pins: [pin] });
    });
    return out;
  }
  function pinHtml(it) {
    if (!isPlanned(it)) return `<span class="tpin idea">${STAR}</span>`;
    const allDone = it.on.every(o => o.done);
    const next = it.on.find(o => !o.done) || it.on[0];
    const more = it.on.length > 1 ? '+' : '';
    const word = document.createElement('i');
    if (more && !allDone) word.className = 'long';
    word.textContent = allDone ? '✓' : next.day + more;
    return `<span class="tpin planned${allDone ? ' done' : ''}">${word.outerHTML}</span>`;
  }
  function pinLabel(it) {
    return `${it.name}. ${isPlanned(it) ? `Planned, ${it.on.map(whenLine).join('; ')}` : 'Idea, not on a day yet'}`;
  }

  function draw(force) {
    if (!map) { drawFoot(); drawTabs(); return; }
    const L = window.L, pins = shown();
    if (picked && !items.some(x => x.id === picked && x.pinned)) picked = null;
    if (crowd && !crowd.every(id => pins.some(x => x.id === id))) crowd = null;
    // Redrawing under a finger would drop the tap, so only when something changed.
    const sig = JSON.stringify([map.getZoom(), show, picked, pins.map(x => [x.id, x.name, x.lat, x.lng, x.on])]);
    if (force || sig !== drawn) {
      drawn = sig;
      const had = document.activeElement && els.box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      layer.clearLayers();
      group(pins).forEach(g => {
        const one = g.pins.length === 1 ? g.pins[0] : null;
        const on = g.pins.some(x => x.id === picked);
        const planned = g.pins.filter(isPlanned).length;
        const mix = !planned ? 'ideas' : planned === g.pins.length ? 'planned' : 'both';
        const lat = one ? one.lat : g.pins.reduce((n, x) => n + x.lat, 0) / g.pins.length;
        const lng = one ? one.lng : g.pins.reduce((n, x) => n + x.lng, 0) / g.pins.length;
        const teardrop = one && isPlanned(one);
        const m = L.marker([lat, lng], {
          keyboard: true, riseOnHover: true, zIndexOffset: on ? 1000 : 0,
          icon: L.divIcon({
            className: `tpin-wrap${on ? ' on' : ''}`,
            iconSize: [PIN, PIN], iconAnchor: [PIN / 2, teardrop ? PIN : PIN / 2],
            html: one ? pinHtml(one) : `<span class="tpin many ${mix}"><i>${g.pins.length}</i></span>`,
          }),
        });
        const act = () => (one ? choose(one.id) : openGroup(g.pins));
        m.on('click', act);
        m.addTo(layer);
        const node = m.getElement();
        node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
        node.dataset.key = g.pins.map(x => x.id).join(' ');
        node.setAttribute('aria-label', one ? pinLabel(one)
          : `${g.pins.length} places close together: ${g.pins.map(x => x.name).join(', ')}. Zoom in.`);
        if (had && had === node.dataset.key) node.focus({ preventScroll: true });
      });
    }
    drawTabs(); drawJump(); drawFoot(); say();
  }

  function drawTabs() {
    const pins = items.filter(x => x.pinned), n = { all: pins.length, planned: pins.filter(isPlanned).length };
    n.ideas = n.all - n.planned;
    els.tabs.forEach(b => {
      b.querySelector('span').textContent = `${b.dataset.label} ${n[b.dataset.show]}`;
      b.setAttribute('aria-pressed', String(b.dataset.show === show));
    });
  }
  function drawJump() {
    const parts = P.areas(shown());
    els.jump.hidden = parts.length < 2;
    els.jump.textContent = '';
    if (parts.length < 2) return;
    parts.forEach(a => {
      const b = el('button', '', `${a.name} · ${a.pins.length}`);
      b.addEventListener('click', () => { picked = crowd = null; draw(true); fit(a.pins); });
      els.jump.appendChild(b);
    });
  }

  // ── Under the map: the pin that was tapped, or what has no pin ───────
  function drawFoot() {
    const it = picked && items.find(x => x.id === picked);
    const top = els.foot.scrollTop;
    els.foot.textContent = '';
    if (it) els.foot.appendChild(card(it));
    else if (crowd) els.foot.appendChild(crowdList());
    else els.foot.appendChild(leftOut());
    els.foot.scrollTop = top;
    if (map) map.invalidateSize({ pan: false });
  }
  function card(it) {
    const box = el('div', 'tmap-card');
    const head = el('div', 'tmap-card-h');
    const words = el('div');
    words.appendChild(el('h3', '', it.name));
    if (isPlanned(it)) it.on.forEach(o => words.appendChild(el('p', 'tmap-when planned', whenLine(o))));
    else words.appendChild(el('p', 'tmap-when idea', 'Idea, not on a day yet'));
    const x = el('button', 'tmap-x small', '✕');
    x.setAttribute('aria-label', `Close ${it.name}`);
    x.addEventListener('click', () => { picked = null; draw(true); els.shut.focus({ preventScroll: true }); });
    head.append(words, x);
    const row = el('div', 'tmap-acts');
    const go = el('a', 'main', 'Directions');
    go.href = host.directions(it);
    go.target = '_blank';
    go.rel = 'noopener';
    row.appendChild(go);
    if (isPlanned(it)) {
      const o = it.on.find(v => !v.done) || it.on[0];
      const b = el('button', '', `Open on ${o.day}`);
      b.addEventListener('click', () => { close({ keepFocus: true }); host.openEvent(it.id, o); });
      row.appendChild(b);
    }
    box.append(head, row);
    return box;
  }
  function row(it, tag) {
    const li = el(tag || 'li');
    li.appendChild(el('b', '', it.name));
    li.appendChild(el('span', `tmap-when ${isPlanned(it) ? 'planned' : 'idea'}`, isPlanned(it) ? it.on.map(whenLine).join('; ') : 'Idea'));
    return li;
  }
  function crowdList() {
    const box = el('div', 'tmap-card');
    box.appendChild(el('h3', '', `${crowd.length} in the same spot`));
    crowd.map(id => items.find(x => x.id === id)).forEach(it => {
      const b = row(it, 'button');
      b.className = 'tmap-rowbtn';
      b.addEventListener('click', () => choose(it.id));
      box.appendChild(b);
    });
    return box;
  }
  const WHY = { none: 'No address', unsure: 'Not sure where this is' };
  function leftOut() {
    const box = el('div', 'tmap-left'), out = unpinned(), planes = host.flights();
    const n = out.length + planes;
    if (!n) return box;
    const b = el('button', 'tmap-more', `${n} not on the map`);
    b.setAttribute('aria-expanded', String(listOpen));
    b.addEventListener('click', () => {
      listOpen = !listOpen;
      drawFoot();
      els.foot.querySelector('.tmap-more').focus({ preventScroll: true });
    });
    box.appendChild(b);
    if (!listOpen) return box;
    const ul = el('ul');
    out.forEach(it => {
      const li = row(it);
      li.appendChild(el('span', 'tmap-why', WHY[it.why] || WHY.unsure));
      ul.appendChild(li);
    });
    if (planes) {
      const li = el('li');
      li.appendChild(el('b', '', plural(planes, 'flight', 'flights')));
      li.appendChild(el('span', 'tmap-why', 'Flights are on Lists'));
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return box;
  }

  // ── Moving around ────────────────────────────────────────────────────
  // A teardrop stands above its place, and the island buttons cover the top edge.
  const topRoom = () => (els.jump.hidden ? 52 : 104);
  function fit(pins) {
    if (!map) return;
    if (!pins) { const a = P.areas(shown()); pins = a.length ? a[0].pins : []; }
    if (!pins.length) return;
    map.fitBounds(pins.map(p => [p.lat, p.lng]), { paddingTopLeft: [26, topRoom()], paddingBottomRight: [26, 30], maxZoom: 15 });
  }
  function choose(id) {
    picked = id; crowd = null;
    draw(true);   // the card takes some of the map's height
    const it = items.find(x => x.id === id);
    map.panInside([it.lat, it.lng], { paddingTopLeft: [70, topRoom() + 12], paddingBottomRight: [40, 40] });
  }
  function openGroup(pins) {
    const spread = pins.some(p => P.metres(p, pins[0]) > 25);
    if (spread && map.getZoom() < map.getMaxZoom()) {
      picked = crowd = null;
      const b = window.L.latLngBounds(pins.map(p => [p.lat, p.lng]));
      const want = map.getBoundsZoom(b, false, window.L.point(PIN * 2, PIN * 2));
      map.setView(b.getCenter(), Math.min(map.getMaxZoom(), Math.max(want, map.getZoom() + 1)));
      return;
    }
    crowd = pins.map(p => p.id); picked = null;
    draw(true);
  }

  // ── Open, close, keep up ─────────────────────────────────────────────
  function isOpen() { return !!root && root.style.display !== 'none'; }
  function open() {
    if (!host) return;
    if (!root) build();
    opener = document.activeElement;
    root.style.display = 'flex';
    document.documentElement.classList.add('tmap-on');
    read();
    drawTabs(); drawFoot();
    els.shut.focus({ preventScroll: true });
    if (map) { map.invalidateSize({ pan: false }); draw(true); if (!fitted) { fit(); fitted = shown().length > 0; } return; }
    els.note.textContent = 'Opening the map…';
    els.note.hidden = false;
    loadLeaflet().then(() => {
      if (!isOpen() || map) return;
      drawJump();   // the first view leaves room for these
      startMap();
      map.setView([21.45, -157.95], 9, { animate: false });   // anywhere: the fit below replaces it before it is seen
      fit(); fitted = shown().length > 0;
      map.on('zoomend', () => draw());   // only now: a marker has no element until the map has a view
      draw(true);
    }).catch(err => {
      console.error('map', err);
      if (!isOpen()) return;
      els.note.textContent = "The map couldn't load. Check your signal, then close it and open it again.";
      els.note.hidden = false;
    });
  }
  function close(opt) {
    if (!isOpen()) return;
    root.style.display = 'none';
    document.documentElement.classList.remove('tmap-on');
    if (!(opt && opt.keepFocus) && opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  // The trip changed (someone else's save, usually) while the map is up.
  function refresh() {
    if (!isOpen()) return;
    read();
    draw();
  }

  window.BeachMap = { setup(h) { host = h; }, open, close, refresh, isOpen };
})();
