// Finding an idea in a long list: a search box, and a button per island.
//
// Which island an idea is on is worked out here each time and never saved, so an
// idea whose address is filled in later moves to its island by itself. It goes by,
// in this order: the pin (assets/places.js), the address, the name, the note. Two
// islands in one of those settles nothing, so the next one is asked. An idea that
// says nowhere is counted under "No island" rather than guessed at.
//
// A trip outside Hawaii gets a button per town instead, from the addresses. With
// only one island or town there is nothing to choose, so there are no buttons.
//
// Nothing here asks a look-up service, and nothing is added to the trip: what is
// typed or chosen stays on this phone until the page is opened again.
(function (root) {
  'use strict';
  const P = root.BeachPlaces || (typeof require === 'function' ? require('./places.js') : null);

  // ── Which island ───────────────────────────────────────────────────────────
  // Zip codes. Every 968 one is on Oahu.
  const ZIPS = {
    'Oahu': '701 706 707 709 712 717 730 731 734 744 759 762 782 786 789 791 792 795 797',
    'Big Island': '704 710 718 719 720 721 725 726 727 728 737 738 739 740 743 745 749 750 755 760 764 771 772 773 774 776 777 778 780 781 783 785',
    'Maui': '708 713 732 733 753 761 767 768 779 784 788 790 793',
    'Kauai': '703 705 714 715 716 722 741 746 747 751 752 754 756 765 766 769 796',
    'Molokai': '729 742 748 757 770',
    'Lanai': '763',
  };
  const ISLE_OF_ZIP = {};
  Object.keys(ZIPS).forEach(isle => ZIPS[isle].split(' ').forEach(z => { ISLE_OF_ZIP['96' + z] = isle; }));

  // Words that are on one island only. Left out because they are on two: Waimea,
  // Punaluu, Kilauea, North Shore. "Kailua" is Oahu's unless it says Kona.
  const WORDS = {
    'Oahu': ['oahu', 'honolulu', 'waikiki', 'kapolei', 'ko olina', 'waianae', 'makaha', 'haleiwa', 'kaneohe', 'kailua', 'lanikai', 'laie', 'kahuku', 'wahiawa', 'mililani', 'pearl harbor', 'pearl city', 'waipahu', 'aiea', 'ewa beach', 'waimanalo', 'hawaii kai', 'diamond head', 'hanauma', 'waimea bay', 'waimea valley', 'waialua', 'pupukea', 'kakaako', 'ala moana', 'manoa', 'kaimuki', 'nuuanu', 'schofield', 'kualoa', 'hauula', 'kaaawa', 'makapuu'],
    'Big Island': ['big island', 'hawaii island', 'island of hawaii', 'hilo', 'kona', 'pahoa', 'puna', 'volcano national park', 'volcanoes national park', 'volcano village', 'kamuela', 'waikoloa', 'hawi', 'honokaa', 'honomu', 'keaau', 'naalehu', 'captain cook', 'holualoa', 'kealakekua', 'mauna kea', 'mauna loa', 'waipio', 'laupahoehoe', 'papaikou', 'akaka falls', 'punaluu black sand'],
    'Maui': ['maui', 'lahaina', 'kihei', 'wailea', 'paia', 'road to hana', 'kahului', 'wailuku', 'haleakala', 'makawao', 'kaanapali', 'kapalua'],
    'Kauai': ['kauai', 'lihue', 'kapaa', 'poipu', 'princeville', 'hanalei', 'koloa', 'waimea canyon', 'na pali', 'napali', 'hanapepe'],
    'Molokai': ['molokai', 'kaunakakai'],
    'Lanai': ['lanai city', 'island of lanai'],   // a lanai is also a porch
  };
  // Towns whose name means something else anywhere but in an address.
  const IN_ADDRESS = { 'Big Island': ['volcano', 'mountain view', 'ocean view'], 'Maui': ['hana', 'haiku', 'kula'], 'Lanai': ['lanai'] };
  // Named after one island and sold on all of them.
  const BRANDS = /\b(kona (coffee|brewing|brews?)|maui brewing|hilo hattie|honolulu (coffee|cookie))\b/g;

  // "Makapuʻu Lighthouse-Trail" → " makapuu lighthouse trail ", so that a word can
  // be looked for with a space before it.
  const spaced = s => ` ${P.plain(`x ${s === undefined || s === null ? '' : s}`).slice(1).replace(/-/g, ' ').replace(/\s+/g, ' ').trim()} `;
  // The one island these words name, or '' for none and for more than one.
  function said(text, lists) {
    const t = spaced(text).replace(BRANDS, ' ').replace(/ kailua kona /g, ' kona ');
    const hits = Object.keys(WORDS).filter(isle => lists.some(l => (l[isle] || []).some(w => t.includes(` ${w} `))));
    return hits.length === 1 ? hits[0] : '';
  }
  const num = v => typeof v === 'number' && isFinite(v) && v !== 0;
  const note = item => String(item.n || '').replace(/^Custom activity\s*/, '');
  function islandOf(item, trip) {
    const pin = P.locate(item, trip), isle = P.isleOf(pin.lat !== undefined ? pin : num(item.lat) && num(item.lng) ? item : {});
    if (isle) return isle.name;
    const addr = String(item.addr || ''), zip = /\b(96[78]\d\d)(-\d{4})?\s*(,[^,\d]*)?$/.exec(addr.trim());
    if (zip) { const z = zip[1].startsWith('968') ? 'Oahu' : ISLE_OF_ZIP[zip[1]]; if (z) return z; }
    // The town first: Kona St is in Honolulu.
    const after = addr.includes(',') ? addr.slice(addr.indexOf(',') + 1) : '';
    return said(after, [WORDS, IN_ADDRESS]) || said(addr, [WORDS, IN_ADDRESS]) || said(item.name, [WORDS]) || said(note(item), [WORDS]);
  }
  // "517 S Alister St, Port Aransas, TX 78373" → "Port Aransas"
  function townOf(item) {
    const parts = String(item.addr || '').split(',').map(s => s.trim());
    const at = parts.findIndex((s, i) => i > 0 && /^[A-Z]{2}(\s+\d{5}(-\d{4})?)?$/.test(s));
    const town = at > 0 ? parts[at - 1] : '';
    return town && !/\d/.test(town) ? town : String(item.near || '').trim();
  }

  const _known = new Map();   // worked out once per idea as it stands
  function areaOf(item, trip) {
    const hawaii = P.inHawaii(trip);
    const key = JSON.stringify([hawaii, item.name, item.addr, item.n, item.lat, item.lng, item.near]);
    if (!_known.has(key)) {
      if (_known.size > 2000) _known.clear();
      _known.set(key, hawaii ? islandOf(item, trip) : townOf(item));
    }
    return _known.get(key);
  }

  // The buttons, and the one each idea is under. `acts` is every idea on the list.
  const MOST = 6;
  function areas(acts, trip) {
    const of = new Map(), count = new Map(), same = new Map();
    acts.forEach(a => {
      let name = areaOf(a, trip);
      // "Hilo" and "hilo" are one town, by whichever was met first.
      const k = P.plain(name);
      if (name) { if (!same.has(k)) same.set(k, name); name = same.get(k); count.set(name, (count.get(name) || 0) + 1); }
      of.set(a.id, name);
    });
    const kind = P.inHawaii(trip) ? 'island' : 'town';
    let names = [...count.keys()].sort((x, y) => count.get(y) - count.get(x));
    if (names.length < 2) return { kind, names: [], of };
    if (names.length > MOST) {
      const rest = new Set(names.slice(MOST - 1)), other = 'Other towns';
      of.forEach((v, id) => { if (rest.has(v)) of.set(id, other); });
      names = names.slice(0, MOST - 1).concat(other);
    }
    const none = `No ${kind}`;
    if ([...of.values()].includes('')) { of.forEach((v, id) => { if (!v) of.set(id, none); }); names.push(none); }
    return { kind, names, of, none };
  }

  // ── Searching ──────────────────────────────────────────────────────────────
  // Every word typed has to start a word of the idea, in any order. 2: all of them
  // are in its name. 1: some are in its address, note or kind. 0: no.
  function match(item, q, more) {
    const want = spaced(q).trim().split(' ').filter(Boolean);
    if (!want.length) return 1;
    const name = spaced(`${item.name} ${more && more.name || ''}`);
    if (want.every(w => name.includes(` ${w}`))) return 2;
    const kind = item.type === 'custom' || item.type === 'other' ? '' : item.type;
    const all = name + spaced([item.addr, note(item), item.local, kind, more && more.area].filter(Boolean).join(' '));
    return want.every(w => all.includes(` ${w}`)) ? 1 : 0;
  }

  // ── The box and the buttons ────────────────────────────────────────────────
  // The same ones stand over each list of ideas (the page, the + sheet and the
  // side list on a computer), and say the same thing in all of them. They are
  // built once: a list that is drawn again because somebody else changed the trip
  // must not take the box, and the keyboard, away from whoever is typing.
  const FEW = 5;   // a list this short is seen whole
  const now = { q: '', area: '' };
  let here = { kind: 'island', names: [], of: new Map() }, redraw = () => {}, timer = null;
  const boxes = [];
  const typed = () => now.q.trim();
  const on = () => !!(typed() || now.area);

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  function glass() {
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.3 15.3L20 20');
    s.appendChild(p);
    return s;
  }
  function mount(host) {
    const box = el('div', 'if-box'), input = el('input', 'if-q'), x = el('button', 'if-x', '✕'), row = el('div', 'if-areas'), says = el('p', 'if-says');
    input.type = 'search'; input.placeholder = 'Search ideas'; input.maxLength = 80; input.autocomplete = 'off'; input.enterKeyHint = 'search';
    input.setAttribute('aria-label', 'Search ideas');
    input.setAttribute('autocapitalize', 'none'); input.setAttribute('autocorrect', 'off'); input.spellcheck = false;
    x.type = 'button'; x.hidden = true; x.setAttribute('aria-label', 'Clear the search');
    row.setAttribute('role', 'group'); row.hidden = true;
    says.setAttribute('role', 'status');
    input.addEventListener('input', () => {
      now.q = input.value;
      boxes.forEach(b => { if (b.input !== input) b.input.value = now.q; b.x.hidden = !now.q; });
      clearTimeout(timer);
      timer = setTimeout(redraw, 120);   // once the finger rests, not at every letter
    });
    // Search on the keyboard puts the keyboard away, to see what was found.
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    x.addEventListener('click', () => { set({ q: '' }); input.focus(); });
    box.append(glass(), input, x);
    host.append(box, row, says);
    boxes.push({ host, input, x, row, says });
  }
  function set(to) {
    Object.assign(now, to);
    clearTimeout(timer);
    boxes.forEach(b => { if (b.input.value !== now.q) b.input.value = now.q; b.x.hidden = !now.q; });
    redraw();
  }
  function start(draw) {
    redraw = draw;
    document.querySelectorAll('[data-find]').forEach(mount);
  }

  // What is left of a list, names that match before the rest. `nameOf` gives the
  // name on the card when that is not the idea's own.
  function narrow(acts, nameOf) {
    const q = typed();
    const left = now.area ? acts.filter(a => here.of.get(a.id) === now.area) : acts;
    if (!q) return left;
    const hits = left.map(a => [a, match(a, q, { name: nameOf ? nameOf(a) : '', area: here.names.length && here.of.get(a.id) !== here.none ? here.of.get(a.id) : '' })]);
    return hits.filter(h => h[1] === 2).concat(hits.filter(h => h[1] === 1)).map(h => h[0]);
  }
  // Called before the lists are drawn, with every idea there is.
  function look(acts, trip) {
    here = areas(acts, trip);
    if (now.area && !here.names.includes(now.area)) now.area = '';
  }
  // Called after, with the ideas a list would hold if no island was chosen, so that
  // each button says what a tap on it will show.
  function sync(host, acts, nameOf) {
    const b = boxes.find(x => x.host === host);
    if (!b) return;
    const keep = now.area; now.area = '';
    const found = narrow(acts, nameOf); now.area = keep;
    const shown = now.area ? found.filter(a => here.of.get(a.id) === now.area).length : found.length;
    host.hidden = here.of.size <= FEW && !on();
    b.row.hidden = !here.names.length;
    b.row.setAttribute('aria-label', `Which ${here.kind}`);
    if (b.row.children.length !== here.names.length || [...b.row.children].some((c, i) => c.dataset.area !== here.names[i])) {
      b.row.replaceChildren(...here.names.map(name => {
        const c = el('button', 'if-area');
        c.type = 'button'; c.dataset.area = name;
        c.append(el('span', '', name), el('b'), el('i', '', '✕'));
        c.lastChild.setAttribute('aria-hidden', 'true');
        c.addEventListener('click', () => set({ area: now.area === name ? '' : name }));
        return c;
      }));
    }
    [...b.row.children].forEach(c => {
      const mine = c.dataset.area === now.area;
      c.setAttribute('aria-pressed', String(mine));
      c.children[1].textContent = String(found.filter(a => here.of.get(a.id) === c.dataset.area).length);
    });
    const words = !on() ? '' : `${shown} ${shown === 1 ? 'idea' : 'ideas'}`;
    if (b.says.textContent !== words) b.says.textContent = words;
  }
  // For an empty list: why, and one button that helps. `only` is set when the list
  // is a part of the ideas: { says: 'starred', all: () => show the whole list }.
  function nothing(only) {
    const where = !now.area ? '' : now.area === here.none ? ` under “${now.area}”` : ` ${here.kind === 'island' ? 'on' : 'in'} ${now.area}`;
    const box = el('div', 'ac if-none'), left = el('div', 'ac-left'), what = only ? `Nothing ${only.says}` : 'Nothing', wide = !!(only || now.area);
    left.append(el('div', '', typed() ? `${what}${where} matches “${typed()}”.` : `${what}${where} yet.`));
    const go = el('button', 'ideas-below-more', typed() ? (wide ? 'Look in all ideas' : 'Clear the search') : `Show every ${here.kind}`);
    go.type = 'button';
    go.addEventListener('click', () => {
      if (!typed()) { set({ area: '' }); return; }
      if (!wide) { set({ q: '' }); return; }
      if (only) only.all();
      set({ area: '' });
    });
    left.append(go);
    box.append(left);
    return box;
  }

  const api = { areaOf, areas, match, start, look, narrow, sync, nothing, on, typed, set };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachFind = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
