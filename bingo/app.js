/* Family bingo. One link opens one game. Everything typed by a person is put on
   screen as text (textContent), never as markup. */
(function () {
'use strict';

// ── Looks ────────────────────────────────────────────────────────────────
// Five panes, lit and unlit, for each look. tests/colors.test.mjs checks that
// the words can be read on all of them.
const PALETTES = {
  sanctuary: { name: 'Stained glass', bg: '#1c1030', raise: '#32204f', go: '#ffb833', lit: ['#ff7189', '#ffb833', '#3ed598', '#58b4ff', '#c58bff'], dim: ['#6b1733', '#6a3d06', '#0b5039', '#14447a', '#4a2580'] },
  lagoon:    { name: 'Lagoon', bg: '#06262e', raise: '#0d3d49', go: '#ffe08a', lit: ['#7cf0c8', '#46d6e8', '#7ab8ff', '#ffe08a', '#ffa48f'], dim: ['#0d5142', '#0a5260', '#1c437a', '#5c4a10', '#6b2c20'] },
  hibiscus:  { name: 'Hibiscus', bg: '#2b0a24', raise: '#4a173e', go: '#ffd166', lit: ['#ff85ab', '#ff9c5b', '#ffd166', '#f79be6', '#ff8078'], dim: ['#751a41', '#6e330b', '#5f4508', '#661f5b', '#731c20'] },
  mixtape:   { name: 'Mixtape', bg: '#14143a', raise: '#262659', go: '#ffe14d', lit: ['#35e0d0', '#ff7fbd', '#ffe14d', '#a99bff', '#7be05a'], dim: ['#07504f', '#6f1b4b', '#5c4b08', '#3a2f8f', '#235214'] },
};
const COLS = { 5: [0, 1, 2, 3, 4], 4: [0, 1, 3, 4], 3: [0, 2, 4] };
const SIZES = [[24, 5], [16, 4], [8, 3]];
const ORD = ['1st', '2nd', '3rd'];

const ERRORS = {
  no_signal: 'No signal. Try again in a moment.',
  name_taken: 'Somebody already has that name.',
  bad_name: 'Type a name of up to 20 letters.',
  long_saying: 'Keep each saying under 80 characters.',
  blank_saying: 'Type a saying first.',
  same_saying: 'That one is already on the list.',
  no_saying: 'Somebody just deleted that one.',
  no_theme: 'Somebody just deleted that theme.',
  theme_in_use: 'This theme is being played. Play another one first, then delete it.',
  few_sayings: 'This theme needs at least 8 sayings.',
  bad_theme: 'Give the theme a name of up to 40 letters.',
  full: 'That is as many as the game can hold.',
  round_over: 'That round ended before your square got through.',
  no_player: 'Your name was taken off the list. Join again to keep playing.',
};
const says = e => ERRORS[e && e.code] || 'That did not work. Try again.';

// ── Small tools ──────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const svg = (tag, attrs, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids); return el;
};
// Redraws a part only when what it shows has changed, so a tap or a half-typed
// word is not lost because somebody else did something.
function fill(box, sig, build) {
  sig = JSON.stringify(sig);
  if (box._sig === sig) return;
  box._sig = sig;
  const at = box.contains(document.activeElement) && document.activeElement.getAttribute('data-k');
  box.replaceChildren(...[build()].flat(9).filter(Boolean));
  if (at) { const el = [...box.querySelectorAll('[data-k]')].find(x => x.getAttribute('data-k') === at); if (el) el.focus({ preventScroll: true }); }
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

// ── What this phone remembers ────────────────────────────────────────────
// Only the key itself: a link can pick up a full stop or a space on its way through a chat.
const KEY = ((location.hash || '').match(/^#([A-Za-z0-9_-]+)/) || [])[1] || '';
const SHELF = 'bingo:' + KEY;
const mem = Object.assign({ token: null, state: null, queue: [], seen: [] }, (() => { try { return JSON.parse(localStorage.getItem(SHELF)) || {}; } catch (e) { return {}; } })());
const keep = () => { try { localStorage.setItem(SHELF, JSON.stringify(mem)); } catch (e) { /* private mode: it lasts until the page closes */ } };

const ui = { tab: 'card', theme: null, offline: false, gone: false };

// ── Talking to the game ──────────────────────────────────────────────────
let flight = null;     // the check for news that is on its way, if any
async function ask(fn, args) {
  const cfg = window.BINGO, stop = new AbortController(), timer = setTimeout(() => stop.abort(), 9000);
  if (fn === 'state' || fn === 'mark') flight = { stop, at: Date.now() };
  const headers = { apikey: cfg.apiKey, 'Content-Type': 'application/json' };
  let res, body;
  try {
    res = await fetch(`${cfg.url}/rest/v1/rpc/bingo_${fn}`, { method: 'POST', headers, body: JSON.stringify({ p_key: KEY, ...args }), signal: stop.signal, cache: 'no-store' });
    body = await res.json();
  } catch (e) { throw { code: 'no_signal' }; } finally { clearTimeout(timer); }
  if (res.ok) return body;
  throw { code: body && body.code === 'P0001' ? body.message : 'no_signal' };
}

// Takes in what the game sent, unless this phone already has something newer.
function take(s) {
  if (!s) return;
  if (s.same) return celebrate();
  const old = mem.state;
  if (old && s.v < old.v) return;
  mem.state = s;
  if (s.token) { mem.token = s.token; mem.seen = s.wins.map(w => w.id); }   // just joined: bingos from before aren't news
  if (mem.token && !s.me) { mem.token = null; mem.queue = []; closeSheets(); toast(ERRORS.no_player); }
  if (s.me && old && old.me && s.round && (!old.round || old.round.id !== s.round.id)) {
    mem.queue = mem.queue.filter(q => q.round === s.round.id);
    closeBingo(); closeSheets(x => x._round === false);      // "Start a new round?" was about the one that just ended
    if (s.round.by && s.round.by !== s.me.name) toast(`${s.round.by} started round ${s.round.n}.`);
  }
  ui.lastNews = Date.now();
  keep(); render(); celebrate();
}

let syncing = false, again = false, timer = 0, misses = 0;
async function sync() {
  if (syncing) { again = true; return; }
  syncing = true; clearTimeout(timer);
  try {
    while (mem.token && mem.queue.length) {
      const q = mem.queue[0], who = mem.token; q.sent = true;
      let s = null;
      try { s = await ask('mark', { p_token: mem.token, p_round: q.round, p_cell: q.cell, p_on: q.on }); }
      catch (e) { q.sent = false; if (e.code === 'no_signal') throw e; if (e.code === 'round_over') toast(ERRORS.round_over); }
      mem.queue = mem.queue.filter(x => x !== q); keep();
      if (who !== mem.token) continue;
      if (s) take(s); else render();
    }
    // An answer meant for whoever was playing here a moment ago (before joining, or
    // before switching to somebody else) is thrown away, and asked for again.
    const who = mem.token, s = await ask('state', { p_token: who, p_since: mem.state ? mem.state.v : null });
    if (who === mem.token) take(s); else again = true;
    misses = 0; setOffline(false);
  } catch (e) {
    if (e && e.code === 'no_game') { ui.gone = true; syncing = false; render(); return; }
    misses++; if (misses > 1 || mem.queue.length) setOffline(true);
  }
  syncing = false;
  if (again) { again = false; return sync(); }
  plan();
}
function plan() {
  clearTimeout(timer);
  if (document.visibilityState === 'hidden') return;
  const quiet = Date.now() - Math.max(ui.lastNews || 0, ui.lastTouch || 0) > 180000;
  timer = setTimeout(sync, misses ? Math.min(2000 * misses, 10000) : quiet ? 6000 : 2000);
}
function setOffline(on) { if (ui.offline !== on) { ui.offline = on; render(); } }

// For everything but marking a square: needs signal, and says so if there is none.
async function act(btn, fn, args, note) {
  const who = mem.token;
  if (btn) btn.disabled = true;
  if (note) note.textContent = '';
  try { const s = await ask(fn, { p_token: who, ...args }); if (who === mem.token) take(s); return s; }
  catch (e) { if (note) note.textContent = says(e); else toast(says(e)); if (e.code !== 'no_signal') sync(); return null; }
  finally { if (btn) btn.disabled = false; }
}

// ── The game, as this phone should show it ───────────────────────────────
function linesOf(n) {
  const r = [...Array(n).keys()];
  return [...r.map(y => r.map(x => y * n + x)), ...r.map(x => r.map(y => y * n + x)), r.map(i => i * n + i), r.map(i => i * n + n - 1 - i)];
}
const best = (n, marked) => Math.max(...linesOf(n).map(l => l.filter(c => marked.includes(c)).length));
const mine = () => mem.state.players.find(p => p.id === mem.state.me.id);
function myMarks() {       // what the game has, plus taps still on their way
  const on = new Set(mine().marked), rd = mem.state.round;
  for (const q of mem.queue) if (rd && q.round === rd.id) q.on ? on.add(q.cell) : on.delete(q.cell);
  return [...on];
}
const themeOf = id => mem.state.themes.find(t => t.id === id);
const playing = () => themeOf(mem.state.round ? mem.state.round.theme : mem.state.theme) || mem.state.themes[0];
const sizeFor = count => (SIZES.find(s => count >= s[0]) || [0, 0])[1];

let last = { cell: -1, at: 0 };
function tap(cell) {
  const now = Date.now(), twice = last.cell === cell && now - last.at < 350;      // a double tap is one tap
  last = { cell, at: now };
  if (twice) return;
  const rd = mem.state.round, marks = myMarks();
  // A slip on a winning square would give up first place, so that one is asked about.
  if (marks.includes(cell) && best(rd.size, marks) === rd.size && best(rd.size, marks.filter(c => c !== cell)) < rd.size) return slipSheet(rd.id, cell);
  put(cell);
}
function put(cell) {
  const rd = mem.state.round, on = !myMarks().includes(cell);
  const waiting = mem.queue.find(q => q.round === rd.id && q.cell === cell && !q.sent);
  if (waiting) waiting.on = on; else mem.queue.push({ round: rd.id, cell, on });
  if (on && navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* not allowed */ }
  keep(); render(); sync();
}

// ── Drawing the window ───────────────────────────────────────────────────
const WIDE = { W: .85, M: .72, m: .72, w: .65, i: .23, l: .28, I: .24, j: .23, '!': .24, '.': .22, ',': .22, "'": .18, '’': .21, f: .35, t: .35, r: .37, '-': .32 };
const widthOf = s => [...s].reduce((a, c) => a + (WIDE[c] || (c > '\u2000' ? 1 : c >= 'A' && c <= 'Z' ? .57 : .48)), 0);
// The biggest lettering that fits, as a share of the pane's width.
function fit(text, n, wide = 1) {
  const words = (text.match(/[^ -]*-|[^ -]+/g) || ['']).map(w => widthOf(w) * wide), room = .85, high = { 5: .96, 4: .9, 3: .84 }[n];
  const min = { 5: .125, 4: .115, 3: .09 }[n];
  for (let fs = { 5: .21, 4: .2, 3: .175 }[n]; fs > min; fs -= .004) {
    let lines = 1, x = 0, ok = true;
    for (const w of words) {
      if (w * fs > room) { ok = false; break; }
      if (x && (x + .2 + w) * fs > room) { lines++; x = w; } else x += (x ? .2 : 0) + w;
    }
    if (ok && lines * fs * 1.08 <= high) return fs.toFixed(3);
  }
  return String(min);
}
function fan(litCount) {
  const at = (deg, rx, ry) => { const a = deg * Math.PI / 180; return [180 - rx * Math.cos(a), 94 - ry * Math.sin(a)].map(v => v.toFixed(1)).join(' '); };
  const g = svg('svg', { class: 'fan', viewBox: '0 0 360 94', 'aria-hidden': 'true' });
  [...'BINGO'].forEach((ch, i) => {
    const a = i * 36, b = a + 36, lit = i < litCount, c = 'abcde'[i], [x, y] = at(a + 18, 126, 66).split(' ');
    const p = svg('path', { d: `M${at(a, 180, 92)} A180 92 0 0 1 ${at(b, 180, 92)} L${at(b, 44, 24)} A44 24 0 0 0 ${at(a, 44, 24)}Z` });
    p.style.fill = `var(--${c}${lit ? '' : '-dim'})`;
    const t = svg('text', { x, y: (+y + 10).toFixed(1) }, ch); t.style.fill = lit ? 'var(--ink)' : 'var(--paper)';
    g.append(p, t);
  });
  const sun = svg('path', { d: `M${at(0, 44, 24)} A44 24 0 0 1 ${at(180, 44, 24)}Z` }); sun.style.fill = litCount === 5 ? 'var(--paper)' : 'var(--raise)';
  g.append(sun); return g;
}
const letters = (n, b) => b >= n ? 5 : Math.floor(b / n * 5);
const pane = (n, i) => { const c = 'abcde'[COLS[n][i % n]]; return { '--lit': `var(--${c})`, '--dim': `var(--${c}-dim)` }; };

// A whole window. Panes stay in place between updates, so light fades in.
function windowEl(onTap) {
  const box = h('div', { class: 'window' }), top = h('div'), grid = h('div', { class: 'grid' });
  box.append(top, grid);
  let was = '', panes = [];
  box.show = ({ n, cells, words, free, marked, heard = {}, line = [] }) => {
    const sig = JSON.stringify([n, cells, cells.map(c => words[c]), free]);
    if (sig !== was) {
      was = sig; box.className = 'window s' + n;
      panes = cells.map((c, i) => {
        const text = c ? words[c] || '' : free;
        const vars = { ...pane(n, i), '--fs': fit(text, n, c ? 1 : 1.45) };
        return onTap && c ? h('button', { type: 'button', vars, onclick: () => onTap(i) }, text) : h('div', { vars }, text);
      });
      grid.replaceChildren(...panes);
    }
    const count = letters(n, best(n, marked));
    if (top._n !== count) { top._n = count; top.replaceChildren(fan(count)); }
    panes.forEach((el, i) => {
      const lit = marked.includes(i), by = !lit && cells[i] && heard[cells[i]];
      el.className = ['pane', !cells[i] && 'free', lit && 'lit', by && 'heard', line.includes(i) && 'line'].filter(Boolean).join(' ');
      if (el.tagName === 'BUTTON') {
        el.setAttribute('aria-pressed', lit);
        el.setAttribute('aria-label', words[cells[i]] + (by ? `, heard by ${by}` : ''));
      }
    });
  };
  return box;
}
function mini(p, rd) {
  return h('span', { class: 'mini', vars: { '--n': rd.size }, 'aria-hidden': 'true' },
    p.cells.map((c, i) => h('i', { class: p.marked.includes(i) && 'lit', vars: pane(rd.size, i) })));
}

// ── Screens ──────────────────────────────────────────────────────────────
let screen = null;     // the parts of the screen being shown

function paint(name) {
  const p = PALETTES[name] || PALETTES.sanctuary, root = document.documentElement.style;
  [...'abcde'].forEach((c, i) => { root.setProperty('--' + c, p.lit[i]); root.setProperty(`--${c}-dim`, p.dim[i]); });
  root.setProperty('--bg', p.bg); root.setProperty('--ink', p.bg); root.setProperty('--raise', p.raise); root.setProperty('--go', p.go);
  document.querySelector('meta[name=theme-color]').setAttribute('content', p.bg);
}

function render() {
  const s = mem.state;
  if (!KEY || ui.gone) return blank('This link doesn’t open a game.', 'Ask whoever sent it for the whole link, including the part after the #.');
  if (!s) return ui.offline ? blank('No signal yet.', 'The game opens as soon as this phone is back online.') : null;
  paint(playing().palette); document.title = named(playing().name);
  if (!s.me) return joinScreen();
  gameScreen();
}
function blank(title, text) {
  screen = null;
  $('app').replaceChildren(h('div', { class: 'wait' }, h('h1', { class: 'top' }, title), h('p', {}, text)));
}
const named = name => /bingo/i.test(name) ? name : name + ' Bingo';
const title = name => h('h1', { class: named(name).length > 22 && 'long' }, named(name));

function joinScreen() {
  const s = mem.state, t = playing();
  if (!screen || screen.kind !== 'join') {
    const name = h('input', { id: 'name', maxlength: 20, autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'go' });
    const note = h('p', { class: 'note', role: 'alert' });
    const go = h('button', { class: 'btn', type: 'button' }, 'Join the game');
    const join = async () => {
      if (go.disabled) return;
      const nm = name.value.trim();
      if (!nm) { note.textContent = 'Type your name first.'; return; }
      const same = mem.state.players.find(p => p.name.toLowerCase() === nm.toLowerCase());
      if (same) return comeBack(same);
      const r = await act(go, 'join', { p_name: nm, p_token: undefined }, note);
      if (r) welcome();
    };
    go.addEventListener('click', join);
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
    screen = { kind: 'join', head: h('div'), off: h('div'), back: h('div'), fan: h('div', { class: 'window' }, fan(5)) };
    $('app').replaceChildren(screen.off, screen.head, screen.fan,
      h('div', { class: 'part' }, h('label', { for: 'name' }, 'Your name'), name, note, h('div', { class: 'part' }, go)), screen.back);
  }
  fill(screen.off, ui.offline, offline);
  fill(screen.head, t.name, () => h('div', { class: 'top' }, title(t.name)));
  fill(screen.back, s.players.map(p => [p.id, p.name]), () => s.players.length ? h('div', { class: 'part' }, h('h2', {}, 'Already playing? Tap your name'),
    h('div', { class: 'chips' }, s.players.map(p => h('button', { class: 'chip', type: 'button', 'data-k': p.id, onclick: () => comeBack(p) }, p.name)))) : null);
}
function comeBack(p) {
  sheet(`Carry on as ${p.name}?`, (body, close) => {
    const note = h('p', { class: 'note', role: 'alert' });
    const yes = h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(yes, 'join', { p_player: p.id, p_token: undefined }, note)) { close(); welcome(); } } }, `I’m ${p.name}`);
    body.append(h('p', {}, 'You’ll get the card and squares that go with that name.'), note, yes, h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'That’s not me'));
  });
}
function welcome() { ui.tab = 'card'; window.scrollTo(0, 0); render(); }
const offline = () => ui.offline ? h('p', { class: 'offline', role: 'status' }, 'No signal. Keep tapping, it’ll catch up.') : null;

function gameScreen() {
  const s = mem.state, rd = s.round, t = playing(), me = mine();
  if (!screen || screen.kind !== 'game') {
    const tabs = [['card', 'My card'], ['family', 'Family'], ['sayings', 'Sayings']];
    screen = { kind: 'game', off: h('div'), head: h('div'), tabs: {}, panels: {} };
    for (const [id] of tabs) screen.panels[id] = h('main', { id: 'panel-' + id, role: 'tabpanel', 'aria-labelledby': 'tab-' + id });
    const bar = h('div', { role: 'tablist' }, tabs.map(([id, label]) => screen.tabs[id] = h('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'panel-' + id, onclick: () => go(id) }, label)));
    buildCard(screen.panels.card); buildFamily(screen.panels.family); buildSayings(screen.panels.sayings);
    $('app').replaceChildren(screen.off, screen.head, ...Object.values(screen.panels), h('nav', { class: 'tabs' }, bar));
  }
  fill(screen.off, ui.offline, offline);
  fill(screen.head, [t.name, me.name], () => h('div', { class: 'top' }, title(t.name),
    h('button', { class: 'sticker', type: 'button', 'data-k': 'me', 'aria-label': `You are ${me.name}. Change name`, onclick: meSheet }, me.name)));
  for (const id in screen.tabs) { screen.tabs[id].setAttribute('aria-selected', id === ui.tab); screen.panels[id].hidden = id !== ui.tab; }
  drawCard(); drawFamily(rd); drawSayings();
}
function go(tab) { ui.tab = tab; render(); window.scrollTo(0, 0); }

// My card
function buildCard(box) {
  screen.win = windowEl(tap); screen.latest = h('div', { class: 'latest', 'aria-live': 'polite' }); screen.lobby = h('div');
  box.append(screen.win, screen.latest, screen.lobby);
}
function drawCard() {
  const s = mem.state, rd = s.round, me = mine();
  screen.win.hidden = screen.latest.hidden = !rd; screen.lobby.hidden = !!rd;
  if (!rd) {
    const t = playing(), have = t.sayings.length, n = sizeFor(have);
    fill(screen.lobby, [t.id, have, s.players.map(p => p.name)], () => [
      h('div', { class: 'window' }, fan(0)),
      h('div', { class: 'part' }, h('h2', {}, n ? 'Ready when everyone is' : 'First, add some sayings'),
        h('p', {}, n ? `${plural(have, 'saying')} makes ${n} by ${n} cards. Everyone gets a different one.` : `${have} so far. 8 is enough to start, and 24 fills a 5 by 5 card.`),
        h('p', { class: 'soft' }, `Here so far: ${s.players.map(p => p.name).join(', ')}`)),
      h('div', { class: 'part' }, n ? h('button', { class: 'btn', type: 'button', onclick: e => startRound(e.currentTarget, t.id) }, 'Deal the cards') : null,
        h('button', { class: n ? 'btn quiet' : 'btn', type: 'button', onclick: () => go('sayings') }, 'Add sayings'),
        h('button', { class: 'btn quiet', type: 'button', onclick: invite }, 'Invite family'))]);
    return;
  }
  const heard = Object.fromEntries(s.heard.map(x => [x.id, x.by])), marked = myMarks(), win = s.wins.find(w => w.player === me.id);
  screen.win.show({ n: rd.size, cells: me.cells, words: rd.words, free: playing().free, marked, heard, line: win ? win.line : [] });
  const last = s.heard[0], ringed = me.cells.some((c, i) => c && heard[c] && !marked.includes(i));
  fill(screen.latest, [last, ringed, last && rd.words[last.id], rd.id], () => last
    ? [h('p', {}, `${last.by} heard `, h('q', {}, rd.words[last.id])), ringed && h('p', { class: 'soft small' }, 'Outlined means someone else heard it. Tap to mark yours.')]
    : h('p', { class: 'soft' }, 'Tap a square when you hear it. Tap again to undo.'));
}

// Family
function buildFamily(box) {
  screen.people = h('div'); screen.heard = h('div');
  box.append(screen.people,
    h('div', { class: 'part' }, h('button', { class: 'btn', type: 'button', onclick: () => newRound(playing().id) }, 'Start a new round'),
      h('button', { class: 'btn quiet', type: 'button', onclick: invite }, 'Invite family')), screen.heard);
}
function placeOf(p) {
  const i = mem.state.wins.findIndex(w => w.player === p.id);
  return i < 0 ? 0 : i + 1;
}
function drawFamily(rd) {
  const s = mem.state;
  const away = p => rd && p.cells ? rd.size - best(rd.size, p.marked) : 99;
  const list = [...s.players].sort((a, b) => (placeOf(a) || 99) - (placeOf(b) || 99) || away(a) - away(b) || a.id - b.id);
  fill(screen.people, [rd && [rd.id, rd.n], list, s.wins.map(w => w.id)], () => [h('h2', {}, rd ? `Round ${rd.n}` : 'Who’s here'), h('div', {}, list.map(p => {
    const pl = placeOf(p), line = !rd || !p.cells ? '' : pl ? `Bingo, ${ORD[pl - 1] || pl + 'th'}` : `${away(p)} away from bingo`;
    return h('button', { class: 'row', type: 'button', 'data-k': p.id, onclick: () => personSheet(p.id) }, rd && p.cells && mini(p, rd),
      h('span', { class: 'mid' }, h('span', { class: 'who' }, p.name + (p.id === s.me.id ? ' (you)' : '')), h('br'),
        h('span', { class: 'soft small' }, [line, p.won && `won ${plural(p.won, 'round')}`].filter(Boolean).join(', '))));
  }))]);
  fill(screen.heard, rd && [rd.id, s.heard, s.heard.map(x => rd.words[x.id])], () => !rd || !s.heard.length ? null : h('div', { class: 'part' }, h('h2', {}, `Heard ${s.heard.length} this round`),
    h('ul', {}, s.heard.map(x => h('li', {}, h('div', { class: 'row' }, h('span', { class: 'mid' }, rd.words[x.id], h('br'),
      h('span', { class: 'soft small' }, `${x.by}, ${new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`))))))));
}
function personSheet(id) {
  const p0 = mem.state.players.find(x => x.id === id);
  sheet(`${p0.name}’s card`, (body, close) => {
    const rd = mem.state.round, w = mem.state.wins.find(x => x.player === id);
    if (rd && p0.cells) {
      const el = windowEl(null); body.append(el);
      el.show({ n: rd.size, cells: p0.cells, words: rd.words, free: playing().free, marked: p0.marked, line: w ? w.line : [] });
    } else body.append(h('p', { class: 'soft' }, 'No card yet. Cards are dealt when a round starts.'));
    if (id !== mem.state.me.id) body.append(h('button', { class: 'btn quiet', type: 'button', onclick: () => { close(); removeSheet(p0); } }, `Take ${p0.name} off the list`));
    body.append(h('button', { class: 'btn', type: 'button', onclick: close }, 'Close'));
  });
}
function removeSheet(p) {
  sheet(`Take ${p.name} off the list?`, (body, close) => {
    const note = h('p', { class: 'note', role: 'alert' });
    const yes = h('button', { class: 'btn bad', type: 'button', onclick: async () => { if (await act(yes, 'remove_player', { p_player: p.id }, note)) close(); } }, `Take ${p.name} off`);
    body.append(h('p', {}, 'Their card for this round goes too. They can join again with the same name.'), note, yes, h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Keep them'));
  });
}
function newRound(themeId) {
  const s = mem.state, t = themeOf(themeId), change = s.round && s.round.theme !== themeId, n = sizeFor(t.sayings.length);
  if (!n) { toast(ERRORS.few_sayings); return; }
  if (!s.round) return startRound(null, themeId);
  const from = s.round.id;      // if somebody else starts one first, this does nothing
  sheet(change ? `Switch everyone to ${t.name}?` : 'Start a new round?', (body, close) => {
    const note = h('p', { class: 'note', role: 'alert' });
    const yes = h('button', { class: 'btn', type: 'button', onclick: async () => { if (await startRound(yes, themeId, note, from)) close(); } }, 'Deal new cards');
    body.append(h('p', {}, `Everyone’s card is swapped for a new ${n} by ${n} one, and the squares marked so far are cleared. Rounds already won still count.`), note, yes,
      h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Keep this round'));
  })._round = false;
}
function slipSheet(round, cell) {
  sheet('Take back your bingo?', (body, close) => {
    body.append(h('p', {}, 'That square is part of it. Clearing the square gives up your place in this round.'),
      h('button', { class: 'btn', type: 'button', onclick: close }, 'Keep my bingo'),
      h('button', { class: 'btn bad', type: 'button', onclick: () => { close(); if (mem.state.round.id === round && myMarks().includes(cell)) put(cell); } }, 'Take it back'));
  })._round = false;
}
async function startRound(btn, themeId, note, from = null) {
  const r = await act(btn, 'new_round', { p_round: from, p_theme: themeId }, note);
  if (r) { closeBingo(); go('card'); }
  return r;
}
function invite() {
  const link = location.href.split('#')[0] + '#' + KEY;
  sheet('Invite family', body => {
    const q = window.qrcode(0, 'M'); q.addData(link); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    const send = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (navigator.share) { try { await navigator.share({ title: playing().name, url: link }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch (e) { out.hidden = false; out.focus(); out.select(); }
    } }, 'Send the link');
    const out = h('input', { readonly: true, value: link, hidden: true, 'aria-label': 'Link to the game' });
    body.append(svg('svg', { class: 'qr', viewBox: `0 0 ${n} ${n}`, role: 'img', 'aria-label': 'Code to scan to join', 'shape-rendering': 'crispEdges' }, svg('path', { d, fill: '#000' })),
      h('p', {}, 'Point a phone camera at this, or send the link. Anyone who has it can play, so keep it in the family.'), send, out);
  });
}
function meSheet() {
  sheet('You', (body, close) => {
    const name = h('input', { id: 'rename', maxlength: 20, value: mem.state.me.name, autocapitalize: 'words' }), note = h('p', { class: 'note', role: 'alert' });
    const save = h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(save, 'rename', { p_name: name.value }, note)) { close(); toast('Name saved.'); } } }, 'Save name');
    body.append(h('label', { for: 'rename' }, 'Your name'), name, note, save,
      h('button', { class: 'btn quiet', type: 'button', onclick: () => {
        mem.token = null; mem.queue = []; mem.state.me = null; mem.state.v = 0; keep(); close(); render(); sync();
      } }, 'Play as somebody else on this phone'));
  });
}

// Sayings and themes
function buildSayings(box) {
  const text = h('textarea', { id: 'add', rows: 3, autocapitalize: 'sentences' }), note = h('p', { class: 'note', role: 'alert' });
  const add = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const lines = text.value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!lines.length) { note.textContent = ERRORS.blank_saying; return; }
    if (lines.some(l => [...l].length > 80)) { note.textContent = ERRORS.long_saying; return; }
    const r = await act(add, 'add_sayings', { p_theme: shown().id, p_texts: lines }, note);
    if (!r) return;
    text.value = '';
    toast(!r.added ? 'Already on the list.' : mem.state.round && shown().id === mem.state.round.theme ? `Added ${plural(r.added, 'saying')}. In play from the next round.` : `Added ${plural(r.added, 'saying')}.`);
  } }, 'Add to the list');
  text.addEventListener('focus', () => { ui.theme = shown().id; });      // stays with this theme, even if somebody switches the game to another
  screen.themes = h('div'); screen.about = h('div'); screen.list = h('div');
  box.append(screen.themes, screen.about, h('div', { class: 'part' }, h('label', { for: 'add' }, 'Add sayings, one on each line'), text, note, h('div', { class: 'part' }, add)), screen.list);
}
const shown = () => themeOf(ui.theme) || playing();
function drawSayings() {
  const s = mem.state, t = shown(), live = s.round ? s.round.theme : s.theme, count = t.sayings.length, n = sizeFor(count);
  fill(screen.themes, [s.themes.map(x => [x.id, x.name]), t.id], () => [h('h2', {}, 'Themes'), h('div', { class: 'chips' },
    s.themes.map(x => h('button', { class: 'chip', type: 'button', 'data-k': x.id, 'aria-pressed': String(x.id === t.id), onclick: () => { ui.theme = x.id; render(); } }, x.name)),
    h('button', { class: 'chip', type: 'button', 'data-k': 'new', onclick: () => themeSheet(null) }, 'New theme'))]);
  fill(screen.about, [t.id, t.name, count, live], () => h('div', { class: 'part' }, h('h2', {}, t.name),
    h('p', {}, n ? `${plural(count, 'saying')}, enough for ${n} by ${n} cards.` : `${plural(count, 'saying')}. Add ${8 - count} more to play it.`),
    h('p', {}, h('button', { class: 'link', type: 'button', 'data-k': 'edit', onclick: () => themeSheet(t.id) }, 'Change name and colors')),
    t.id !== live && n ? h('button', { class: 'btn', type: 'button', 'data-k': 'play', onclick: () => newRound(t.id) }, 'Play this theme') : null));
  fill(screen.list, [t.id, t.sayings], () => count ? h('div', { class: 'part' }, h('h2', {}, 'On the list'), h('p', { class: 'soft small' }, 'Tap one to change or delete it.'),
    h('ul', {}, t.sayings.map(x => h('li', {}, h('button', { class: 'row', type: 'button', 'data-k': x.id, onclick: () => sayingSheet(x) }, h('span', { class: 'mid' }, x.text)))))) : null);
}
function sayingSheet(x) {
  sheet('Change this saying', (body, close) => {
    const text = h('textarea', { id: 'edit', maxlength: 80, rows: 2, value: x.text }), note = h('p', { class: 'note', role: 'alert' });
    const save = h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(save, 'edit_saying', { p_saying: x.id, p_text: text.value }, note)) { close(); toast('Saying saved.'); } } }, 'Save saying');
    const del = h('button', { class: 'btn bad', type: 'button', onclick: async () => { if (await act(del, 'delete_saying', { p_saying: x.id }, note)) { close(); toast('Saying deleted.'); } } }, 'Delete saying');
    body.append(h('label', { for: 'edit' }, 'Saying'), text, x.by && h('p', { class: 'soft small' }, `Added by ${x.by}`), note, save, del, h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Cancel'));
  });
}
function themeSheet(id) {
  const t = id && themeOf(id);
  let pick = t ? t.palette : 'lagoon';
  sheet(t ? 'Change this theme' : 'New theme', (body, close) => {
    const name = h('input', { id: 'tname', maxlength: 40, value: t ? t.name : '', autocapitalize: 'words' });
    const free = h('input', { id: 'tfree', maxlength: 20, value: t ? t.free : 'Free' }), note = h('p', { class: 'note', role: 'alert' });
    const looks = h('div', { role: 'group', 'aria-label': 'Colors' });
    const draw = () => looks.replaceChildren(...Object.entries(PALETTES).map(([k, p]) => h('button', { class: 'glass', type: 'button', 'aria-pressed': String(k === pick), onclick: () => { pick = k; draw(); } },
      h('span', {}, p.lit.map(c => { const i = h('i'); i.style.background = c; return i; })), p.name)));
    draw();
    const save = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const r = await act(save, 'save_theme', { p_theme: id || null, p_name: name.value, p_palette: pick, p_free: free.value }, note);
      if (r) { ui.theme = r.saved; close(); render(); toast(t ? 'Theme saved.' : 'Theme made. Now add its sayings.'); }
    } }, t ? 'Save theme' : 'Make theme');
    body.append(h('label', { for: 'tname' }, 'Name'), name, h('label', { for: 'tfree' }, 'Words on the free square'), free, h('label', {}, 'Colors'), looks, note, save);
    const live = mem.state.round ? mem.state.round.theme : mem.state.theme;
    if (t && id !== live) { const del = h('button', { class: 'btn bad', type: 'button', onclick: async () => { if (await act(del, 'delete_theme', { p_theme: id }, note)) { ui.theme = null; close(); render(); toast('Theme deleted.'); } } }, `Delete ${t.name} and its ${plural(t.sayings.length, 'saying')}`); body.append(del); }
    body.append(h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Cancel'));
  });
}

// ── Sheets, toasts and the big moment ────────────────────────────────────
function sheet(heading, build) {
  closeSheets();
  const from = document.activeElement, head = h('h2', { id: 'sheet-h', tabindex: -1 }, heading), box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-h' }, head);
  const shade = h('div', { class: 'shade', onclick: e => { if (e.target === shade) close(); } }, box);
  const close = () => { if (!shade.isConnected) return; shade.remove(); $('app').inert = false; if (from && from.isConnected) from.focus({ preventScroll: true }); celebrate(); };
  build(box, close);
  if (!box.querySelector('.btn:last-child') || heading === 'Invite family' || heading === 'You') box.append(h('button', { class: 'btn quiet', type: 'button', onclick: close }, 'Close'));
  shade._close = close; $('sheets').append(shade); $('app').inert = true; head.focus({ preventScroll: true });
  return shade;
}
function closeSheets(which = () => true) { for (const s of [...$('sheets').querySelectorAll('.shade')]) if (which(s)) s._close(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeBingo(); closeSheets(); } });

let toastTimer = 0;
function toast(text) {
  $('toast').replaceChildren(h('p', {}, text));
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').replaceChildren(), 4000);
}

const typing = () => { const el = document.activeElement; return !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && !!el.value && !el.closest('[hidden]'); };
document.addEventListener('focusout', () => setTimeout(celebrate, 500));

// Shows each bingo once on every phone. A bingo taken back (a square unmarked by
// mistake) goes away again.
function celebrate() {
  const s = mem.state; if (!s || !s.me || !s.round) return;
  const open = $('sheets').querySelector('.bingo');
  if (open) { if (!s.wins.some(w => w.id === open._win)) closeBingo(); return; }
  if ($('sheets').querySelector('.shade') || typing()) return;       // in the middle of something: it waits until they are done
  const i = s.wins.findIndex(w => !mem.seen.includes(w.id)); if (i < 0) return;
  const w = s.wins[i], p = s.players.find(x => x.id === w.player); if (!p || !p.cells) return;
  mem.seen = [...mem.seen, w.id].slice(-200); keep();
  const me = p.id === s.me.id, win = windowEl(null), head = h('h2', { tabindex: -1 }, 'Bingo!');
  win.show({ n: s.round.size, cells: p.cells, words: s.round.words, free: playing().free, marked: p.marked, line: w.line });
  const next = () => { closeBingo(); celebrate(); };
  const box = h('div', { class: 'bingo', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Bingo' }, h('div', {}, head,
    h('p', { class: 'name' }, (me ? 'You got it' : p.name) + (i ? `, ${ORD[i] || i + 1 + 'th'}` : ' first')), win,
    h('button', { class: 'btn', type: 'button', onclick: next }, 'Keep playing'),
    h('button', { class: 'btn quiet', type: 'button', onclick: () => { closeBingo(); newRound(playing().id); } }, 'Start a new round')));
  box._win = w.id;
  for (let k = 0; k < 28; k++) { const d = h('i', { class: 'shard', 'aria-hidden': 'true' }); d.style.left = Math.random() * 98 + 'vw'; d.style.background = `var(--${'abcde'[k % 5]})`; d.style.animationDelay = Math.random() * 1.2 + 's'; box.append(d); }
  $('sheets').append(box); $('app').inert = true; head.focus({ preventScroll: true });
}
function closeBingo() { const b = $('sheets').querySelector('.bingo'); if (b) { b.remove(); if (!$('sheets').querySelector('.shade')) $('app').inert = false; } }

// ── Start ────────────────────────────────────────────────────────────────
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return clearTimeout(timer);
  if (syncing && flight && Date.now() - flight.at > 2500) flight.stop.abort();      // asked before the phone was locked: that answer isn't coming
  sync();
});
// An open keyboard covers the bottom of the page on iPhones. Sheets and messages sit above it.
if (window.visualViewport) {
  const v = window.visualViewport, lift = () => document.documentElement.style.setProperty('--kb', (v.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))) + 'px');
  v.addEventListener('resize', lift); v.addEventListener('scroll', lift);
}
window.addEventListener('online', sync); window.addEventListener('pageshow', e => { if (e.persisted) sync(); });
window.addEventListener('hashchange', () => location.reload());
document.addEventListener('pointerdown', () => { ui.lastTouch = Date.now(); }, { passive: true });
for (const q of mem.queue) q.sent = false;
render();
if (KEY) sync();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
