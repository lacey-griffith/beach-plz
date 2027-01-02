// assets/tour.js: a short look around for someone new, and for their first trip.
//
// A hello, then one card per stop, each pointing at the real button on the
// page. Which stops depends on what the person can do on the trip:
//
//   Crew            the plan, Add plan, Lists
//   runs the trip   the plan, Add plan, inviting people, Lists
//   Read Only       the plan, the map, Lists
//
// And over the form for a new trip, the first time it is opened: the days, the
// town, and who is coming.
//
// Who is new?
//   With accounts (assets/beach-accounts.js), someone who has just signed in.
//   What they have seen is kept on the account (mark_tour in
//   supabase/migrations), so a new phone doesn't start it over, and on this
//   phone too, so a planner that has nothing to show doesn't have to ask.
//   Without them, someone who has just said who they are on this phone: a new
//   trip, an invite link, or the "who are you" card. Those leave bp_tour_due.
//   A phone that was already in use is left alone. What was seen is kept on the
//   phone, and handed to the account at the first sign-in.
//
// Somebody who joined a trip and later runs one gets the inviting stop then, on
// its own. To see it all again: Trips, Show me around. Or index.html#tour.
//
// The planner calls BeachTour.loaded(ok) once its trip has, or has not, loaded,
// and when somebody says who they are. Without accounts it also has to say what
// trip that is: tourTrip(), in index.html. Forms call BeachTour.form(seen).
(function (root) {
  'use strict';
  const T = {};
  root.BeachTour = T;
  const KEY = 'bp_tour', DUE = 'bp_tour_due', PHONE = 'phone', RUNS = ['system_admin', 'trip_admin'];
  const TRIES = 30, TRY_MS = 1000;      // how long a first look waits for a free moment

  // ── Which stops ──────────────────────────────────────────────────────────
  // `seen` is what the account remembers. `again` is someone asking for it.
  T.stops = function (role, seen, again) {
    const runs = RUNS.includes(role);
    if (!again && seen.includes('basics')) return runs && !seen.includes('invite') ? ['invite'] : [];
    return ['plan', role === 'read_only' ? 'map' : 'add'].concat(runs ? ['invite'] : [], ['lists']);
  };
  // What is remembered afterwards, skipped or not.
  T.marks = stops => (stops.includes('plan') ? ['basics'] : []).concat(stops.includes('invite') ? ['invite'] : [], stops.includes('where') ? ['start'] : []);
  const FORM = ['when', 'where', 'who'];

  // "Salem, MA" is Salem. A street, or several towns at once, is no name for one.
  T.town = text => (/^\s*([^\d,;:&/|+<>]{2,28}?)\s*(,|$)/.exec(String(text || '').replace(/\s(and|to|then)\s/gi, ' & ')) || [])[1] || '';

  // **Bold** marks a button by its name. `at` lists where a stop can be, and the
  // first one on the screen is used: the phone's button, then the wide page's.
  // More than one thing in a place means all of them together. Either can depend
  // on where we are: `accounts`, and the `town` of a trip somebody just started.
  const STOPS = {
    plan: {
      at: [['.cv-bar', '.cal-carousel-wrap'], ['.cal-wrap']], top: true, tall: true, title: 'Here’s the plan',
      text: 'The arrows change the day. **Trip** shows every day at once.', wide: 'Every day has its own column. Tap a plan to see more about it.',
    },
    add: { at: [['.bar-add'], ['.sidebar .add-btn']], title: 'Add what you’d like to do', text: c => (c.town ? `Local spots near ${c.town} go in your ideas. Tap here to put one on a day, or add your own.` : 'Everyone on the trip sees it, and you can change it any time.') },
    map: { at: [['.ideas-below-hdr .map-btn'], ['.ideas-side-hdr .map-btn']], title: 'See it on a map', text: 'Every plan and idea, and the drive between a day’s stops.' },
    invite: {
      at: c => [[c.accounts ? '.hdr [data-tap="showTripsHome"]' : '.hdr [data-tap="openTripSettings"]']], top: true, title: 'Invite your crew',
      text: c => (c.accounts ? 'Tap **Trips**, then **People and invites**. Everyone gets their own link to text.' : 'Tap here, then **Create an invite link**. Text it to each person coming.'),
    },
    lists: { at: [['.bar-lists'], ['#listsLink']], top: true, title: 'Lists for everyone, and for you', text: c => `Everyone shares the shopping list. ${c.accounts ? 'Only you can see your packing list.' : 'Your packing list is your own.'}` },
    // Over the form for a new trip: the planner's, then the one in trips.html.
    when: { at: [['#ntStart', '#ntEnd', '#ntLenChips'], ['#nStart', '#nEnd']], title: 'When are you going?', text: 'A guess is fine. You can change the dates any time.' },
    where: { at: [['#ntLocation'], ['#nPlace']], title: 'Name the town', text: 'Local spots near it go in your ideas: coffee, book stores, markets, museums and more.' },
    who: { at: [['#ntCrew'], ['#nCrew']], title: 'Who’s coming?', text: 'Type first names, with commas, and include yours. You can invite them once the trip is made.' },
  };
  const AGAIN = '**Trips** is where you start another trip, or see this again.';
  const COUNT = ['', 'one quick stop', 'two quick stops', 'three quick stops', 'four quick stops'];

  // ── What has been seen ───────────────────────────────────────────────────
  const words = v => (Array.isArray(v) ? v.filter(x => ['basics', 'invite', 'start'].includes(x)) : []);
  // `id` is the account, or PHONE without one.
  function kept(id) {
    let k = null; try { k = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* as if there were none */ }
    const seen = words(k && k.seen), owed = words(k && k.owed);
    if (k && k.who === id) return { who: id, seen, owed };
    // Seen on this phone before its first sign-in: the account is told.
    if (k && k.who === PHONE) return { who: id, seen, owed: seen };
    return { who: id, seen: [], owed: [] };
  }
  const due = () => { try { return localStorage.getItem(DUE) === '1'; } catch (e) { return false; } };
  const notDue = () => { try { localStorage.removeItem(DUE); } catch (e) { /* shown once more, at worst */ } };
  // Somebody new: the next planner that opens shows them around.
  T.welcome = () => { try { localStorage.setItem(DUE, '1'); } catch (e) { /* no storage, no tour */ } };
  const keep = k => { try { localStorage.setItem(KEY, JSON.stringify(k)); } catch (e) { /* the account still knows */ } };
  const add = (a, b) => [...new Set(a.concat(b))];
  async function person() {
    const { data } = await (await root.BeachAccounts.ready).auth.getSession();
    return data.session ? data.session.user.id : null;
  }
  // Finished with no signal: told to the account the next time the planner opens.
  async function pay(k) {
    if (!k.owed.length || k.who === PHONE) return;
    try { await root.BeachAccounts.rpc('mark_tour', { p_seen: k.owed }); }
    catch (e) { if (!(e instanceof root.BeachAccounts.Refused)) return; }   // a refusal would only be refused again
    k.owed = []; keep(k);
  }

  // ── When ─────────────────────────────────────────────────────────────────
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const free = () => document.visibilityState === 'visible' && !(typeof root.isMidTask === 'function' && root.isMidTask());
  const today = () => { const d = new Date(), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

  const can = () => !T.isOpen() && !!root.HTMLDialogElement && !!HTMLDialogElement.prototype.showModal;
  let asking = false;
  T.again = () => { asking = true; return T.loaded(true); };
  T.loaded = async function (ok) {
    const A = root.BeachAccounts, accounts = !!(A && A.active);
    const asked = asking || location.hash === '#tour'; asking = false;
    if (!ok || !can()) return;
    // Off the address, or a refresh would start it over.
    if (location.hash === '#tour') history.replaceState(null, '', location.pathname + location.search);
    try {
      const trip = accounts ? A.tripHere() : typeof root.tourTrip === 'function' ? root.tourTrip() : null;
      const id = !trip ? null : accounts ? await person() : PHONE;
      if (!id || !(accounts || asked || due())) return;
      // Without accounts anybody on a trip can invite people to it.
      const role = !accounts && asked ? 'trip_admin' : trip.role, k = kept(id);
      await pay(k);
      if (!asked) {
        if (trip.end_date < today() || !T.stops(role, k.seen).length) return;
        if (accounts) k.seen = add(k.seen, words((await A.rpc('my_account')).tours));
        keep(k);
      }
      const stops = T.stops(role, k.seen, asked);
      if (!stops.length) return;
      for (let i = 0; !free(); i++) { if (i === TRIES) return; await wait(TRY_MS); }
      if (!can()) return;
      await show(stops, { accounts, town: !asked && RUNS.includes(role) ? T.town(trip.location) : '' }, asked ? null : trip);
      seen(k, T.marks(stops)); notDue();
      await pay(k);
    } catch (e) { /* no signal, or signed out: the next time the planner opens */ }
  };
  function seen(k, marks) { k.seen = add(k.seen, marks); if (k.who !== PHONE) k.owed = add(k.owed, marks); keep(k); }

  // Over a form for a new trip. `known` is what the account remembers, where the
  // page has asked. Says whether it will be shown, then resolves `after`.
  T.form = function (known, after) {
    let who = PHONE; try { who = (JSON.parse(localStorage.getItem(KEY) || 'null') || {}).who || PHONE; } catch (e) { /* as if there were none */ }
    const k = kept(who);
    if (!can() || add(k.seen, words(known)).includes('start') || !found({ at: STOPS.when.at }).length) return false;
    show(FORM, { form: true }, null).then(() => { seen(k, ['start']); if (after) after(); });
    return true;
  };

  // ── On the screen ────────────────────────────────────────────────────────
  let box = null;
  T.isOpen = () => !!box;
  // Builds elements rather than markup, so a name is never read as code.
  function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
  const say = text => text.split('**').map((t, i) => (i % 2 ? el('b', '', t) : t));
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  const of = (v, c) => (typeof v === 'function' ? v(c || {}) : v);
  function found(stop, c) {
    for (const group of of(stop.at, c)) {
      const on = group.map(q => [...document.querySelectorAll(q)].find(e => e.getClientRects().length)).filter(Boolean);
      if (on.length === group.length) return c && c.form ? on.map(e => e.closest('.edit-field') || e) : on;   // a box with its label
    }
    return [];
  }

  // Resolves when it is over, whether it was finished or skipped.
  function show(stops, how, hello) {
    return new Promise(over => {
      const hole = el('div', 'tour-hole'), title = el('h2', 'tour-title'), text = el('p', 'tour-text'), more = el('p', 'tour-more', ...say(AGAIN)), dots = el('div', 'tour-dots');
      const skip = button('tour-skip', 'Skip', end), next = button('tour-next', 'Next', () => { if (at === stops.length - 1) end(); else go(at + 1); });
      const star = el('img', 'tour-star'); star.src = 'assets/blue-star.png'; star.alt = '';
      const said = el('div', 'tour-said', title, text, more), card = el('div', 'tour-card', star, said, el('div', 'tour-foot', dots, skip, next));
      title.id = 'tourTitle'; text.id = 'tourText'; dots.setAttribute('role', 'img');
      said.setAttribute('aria-live', 'polite');
      // One shape with a hole in it: less for a phone to draw than a shadow that
      // reaches every edge.
      const NS = 'http://www.w3.org/2000/svg', dim = document.createElementNS(NS, 'svg'), shade = document.createElementNS(NS, 'path');
      dim.setAttribute('class', 'tour-dim'); dim.append(shade);
      [dim, hole].forEach(e => e.setAttribute('aria-hidden', 'true'));
      box = el('dialog', 'tour', dim, hole, card); box.tabIndex = -1;
      box.setAttribute('aria-labelledby', title.id); box.setAttribute('aria-describedby', text.id);
      let at = -1, timer = null;

      function go(i) {
        at = i;
        const s = STOPS[stops[i]], last = i === stops.length - 1;
        box.classList.toggle('is-hello', !s);
        if (s) {
          title.textContent = s.title;
          const wide = s.wide && !found({ at: [of(s.at, how)[0]] }).length;
          text.replaceChildren(...say(wide ? s.wide : of(s.text, how))); more.hidden = !(last && stops.length > 1) || !!how.form;
          dots.replaceChildren(...stops.map((x, n) => el('i', n === i ? 'on' : '')));
          dots.hidden = stops.length === 1;
          dots.setAttribute('aria-label', `Stop ${i + 1} of ${stops.length}`);
          next.textContent = last ? 'Got it' : 'Next'; skip.hidden = last;
          reach(s);
        } else {
          const me = (hello.crew || []).find(c => c.key === hello.me), runs = RUNS.includes(hello.role);
          title.textContent = (me ? `Hi ${me.name}` : 'Hi') + (runs ? '!' : ', you’re in!');
          text.replaceChildren(el('b', '', hello.name), ` is ready ${runs ? 'to plan' : 'for you'}. Want to see how it works? It’s ${COUNT[stops.length]}.`);
          next.textContent = 'Show me around'; dots.hidden = more.hidden = true;
        }
        place();
      }
      // Brings a stop onto the screen. The bar at the bottom is always there.
      function reach(s) {
        const all = found(s, how), on = all[0];
        if (s.top) scrollTo({ top: 0, behavior: 'instant' });
        if (!on) return;
        const r = on.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) on.scrollIntoView({ block: 'center', behavior: 'instant' });
        // The plan, on a small screen: up, so there is room for the card under it.
        else if (s.tall && innerHeight - r.top < 400) scrollBy({ top: r.top - 16, behavior: 'instant' });
      }
      // Done again and again while it is open: the page under it can be drawn
      // afresh at any moment, and a phone can be turned.
      function place() {
        const W = innerWidth, H = innerHeight, EDGE = 12, PAD = 6, GAP = 16, h = card.offsetHeight, w = card.offsetWidth;
        const on = at < 0 ? [] : found(STOPS[stops[at]], how).map(e => e.getBoundingClientRect());
        const page = `M0 0H${W}V${H}H0Z`;
        hole.hidden = !on.length;
        if (!on.length) { card.style.top = `${Math.max(EDGE, (H - h) / 2)}px`; card.style.left = `${(W - w) / 2}px`; shade.setAttribute('d', page); return; }
        const r = { l: Math.min(...on.map(x => x.left)) - PAD, t: Math.min(...on.map(x => x.top)) - PAD, r: Math.max(...on.map(x => x.right)) + PAD, b: Math.max(...on.map(x => x.bottom)) + PAD };
        // What is taller than the page shows ends above the bar at the bottom.
        const bar = document.querySelector('.bar'), floor = bar && bar.getClientRects().length && r.t < bar.getBoundingClientRect().top - PAD * 2 ? bar.getBoundingClientRect().top - EDGE : H - EDGE;
        const tall = r.b > floor;
        r.l = Math.max(4, r.l); r.r = Math.min(W - 4, r.r); r.t = Math.max(4, r.t); r.b = Math.min(H - 4, r.b);
        let under = H - r.b - GAP - EDGE >= h;
        let side = 0;
        if (tall && floor - h - GAP - r.t > 90) { under = true; r.b = floor - h - GAP; }
        else if (!under && r.t - GAP - EDGE < h) {
          // No room under or over it, as on a phone on its side: next to it. And
          // if it is as wide as the page, show its top, with the card under that.
          side = W - r.r - GAP - EDGE >= w ? r.r + GAP : r.l - GAP - EDGE >= w ? r.l - GAP - w : 0;
          if (!side) { under = true; r.b = Math.max(r.t + 48, H - EDGE - h - GAP); }
        }
        const mid = (r.l + r.r) / 2, left = side || Math.min(W - w - EDGE, Math.max(EDGE, mid - w / 2));
        const top = Math.min((tall ? floor : H - EDGE) - h, side ? r.t : under ? r.b + GAP : r.t - GAP - h);
        const R = Math.min(20, (r.b - r.t) / 2, (r.r - r.l) / 2), c = (x, y) => `a${R} ${R} 0 0 1 ${x * R} ${y * R}`;
        shade.setAttribute('d', `${page}M${r.l + R} ${r.t}H${r.r - R}${c(1, 1)}V${r.b - R}${c(-1, 1)}H${r.l + R}${c(-1, -1)}V${r.t + R}${c(1, -1)}Z`);
        Object.assign(hole.style, { left: `${r.l}px`, top: `${r.t}px`, width: `${r.r - r.l}px`, height: `${r.b - r.t}px` });
        Object.assign(card.style, { left: `${left}px`, top: `${Math.max(EDGE, top)}px` });
      }
      function end() {
        if (!box) return;
        clearInterval(timer); removeEventListener('resize', place);
        box.close(); box.remove(); box = null;
        if (!how.form) scrollTo({ top: 0, behavior: 'instant' });
        over();
      }
      // A finger on the dimmed page doesn't scroll it. In the card it can, for a
      // small screen with very large text.
      box.addEventListener('touchmove', e => { if (!e.target.closest('.tour-card') || card.scrollHeight <= card.clientHeight) e.preventDefault(); }, { passive: false });
      box.addEventListener('wheel', e => { if (!e.target.closest('.tour-card')) e.preventDefault(); }, { passive: false });
      box.addEventListener('cancel', e => { e.preventDefault(); end(); });     // Escape, or back on Android
      box.addEventListener('close', end);
      document.body.append(box);
      box.showModal();
      go(hello && stops.length > 1 ? -1 : 0);
      box.focus({ preventScroll: true });     // read out as a whole; Tab goes to the buttons
      addEventListener('resize', place);
      timer = setInterval(place, 250);
    });
  }
})(typeof window === 'undefined' ? globalThis : window);
