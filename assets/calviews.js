// assets/calviews.js: how the planner's calendar is shown on a phone.
//
//   Day   one day at a time, swiped (drawn by renderCardCalendar in index.html)
//   Trip  every day on one line, with the open ones marked (drawn here)
//
// The bar above the calendar switches between them. A wide screen has no bar:
// it always shows the grid of every day.
//
// The trip list only reads. It takes its stops from `state` and its flights
// from the Flights list, the same places the day cards do, so it does not care
// where the trip is stored. Nothing in it can move, change or take off a plan:
// a tap opens the day, and + opens the usual "Add to" sheet for that day.
//
// Loaded in <head>. Everything it uses from index.html is looked up when a view
// is drawn, not when this file loads.
(function (w) {
  'use strict';
  const SHOWN = 2;      // stops named on a line; the rest are counted
  // 'all' is what the swiped day used to be called, and 'day' was a version of
  // it that nobody could reach any more. Both are Day now.
  const clean = v => (v === 'trip' ? 'trip' : 'day');

  // Two answers are kept. The one a person picked on the bar is what the next
  // visit opens on. The one on screen right now lasts until the page is closed,
  // so a page that refreshes itself comes back as it was, and opening a day from
  // the trip list does not change what someone picked.
  const hereKey = trip => `bp_view_${trip}`;
  function start(trip) {
    let here = null;
    try { here = sessionStorage.getItem(hereKey(trip)); } catch (e) { /* blocked: the picked one will do */ }
    return clean(here || TripKeys.get('calView', trip));
  }
  // Words typed into Take with or Meals but not added yet. The boxes go when the
  // trip list is drawn, so what was in them is held until Day is back.
  let typed = [];
  const boxes = () => [...document.querySelectorAll('#calGrid .cc-col input.dinner-add-input')].map(box => {
    const col = box.closest('.cc-col');
    return { box, key: `${col.dataset.dayId}/${[...col.querySelectorAll('input.dinner-add-input')].indexOf(box)}` };
  });

  function set(view, picked) {
    const was = ui.calView;
    ui.calView = clean(view);
    if (was === 'day' && isTrip()) typed = boxes().filter(b => b.box.value).map(b => ({ key: b.key, text: b.box.value }));
    try { sessionStorage.setItem(hereKey(_activeTrip.id), ui.calView); } catch (e) { /* same */ }
    if (picked) TripKeys.set('calView', ui.calView, _activeTrip.id);
    renderAll();
    if (was === 'trip' && !isTrip()) {
      boxes().forEach(b => { const t = typed.find(x => x.key === b.key); if (t && !b.box.value) b.box.value = t.text; });
      typed = [];
    }
  }
  const isTrip = () => ui.calView === 'trip';

  function syncBar() {
    document.querySelectorAll('.cv-bar button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === ui.calView)));
  }

  function openDay(dayId) {
    ui.curDay = dayId;
    set('day', false);
    // The list is taller than most days, so the day could open above the screen.
    const bar = document.querySelector('.cv-bar');
    if (!bar) return;
    if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
    bar.querySelector('[data-view="day"]').focus({ preventScroll: true });
  }

  // 'past', 'today' or 'ahead', by the date on this phone.
  function when(dayIndex) {
    const iso = dayIso(dayIndex), n = new Date();
    if (!iso) return 'ahead';
    const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    return iso < today ? 'past' : iso === today ? 'today' : 'ahead';
  }

  // Not everyone is there for the whole trip. A member who comes later or leaves
  // earlier carries their own joinDate or leaveDate (Lists reads the same two),
  // and a day they are away for is not an open day of theirs.
  function awayOn(dayIndex) {
    const iso = dayIso(dayIndex);
    const me = ((_fullRecord && Array.isArray(_fullRecord.members) && _fullRecord.members) || []).find(m => m && m.id === ui.currentWho);
    if (!iso || !me) return '';
    return me.leaveDate && iso > me.leaveDate ? 'left' : me.joinDate && iso < me.joinDate ? 'early' : '';
  }

  // What is on a day, in time order. `all` counts everything on it; `items` is
  // what the Show filter lets through.
  function plansFor(day, dayIndex) {
    const items = [];
    let all = 0;
    const slots = state.placed[day.id] || {};
    for (let s = 0; s < TOTAL_SLOTS; s++) {
      const entry = slots[s];
      const act = entry && entry.isStart ? getAct(entry.actId) : null;
      if (!act) continue;
      all++;
      const who = entry.attendees && entry.attendees.length ? entry.attendees : [entry.who || (state.people[0] || {}).id];
      if (ui.visibleIds && !who.some(id => ui.visibleIds.has(id))) continue;
      items.push({
        at: H_START * 60 + s * 30, time: slotToTime(s), name: getEffective(entry, act).name,
        done: isEventDone(entry), look: categoryStyle(entry.meal ? 'food' : act.type),
      });
    }
    const iso = dayIso(dayIndex);
    all += ((_fullRecord && Array.isArray(_fullRecord.flights) && _fullRecord.flights) || []).filter(f => f && iso && f.date === iso).length;
    flightsForDay(day.id).forEach(({ f }) => {
      const t = flightClock(f.dep), at = flightMinutes(f.dep);
      items.push({ at: at == null ? -1 : at, time: t ? `${t.h} ${t.ap}` : '', name: flightTitle(f).replace(/^Flight /, ''), flight: true, done: false, look: categoryStyle('travel') });
    });
    return { all, items: items.sort((a, b) => a.at - b.at) };
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 15.500v-2l-7.500-4.700V3.700a1.500 1.500 0 0 0-3 0v5.100L3 13.500v2l7.500-2.300v4.600L8.500 19.300V21l3.500-1 3.500 1v-1.700l-2-1.500v-4.600z"/></svg>';

  function row(day, dayIndex) {
    const t = when(dayIndex);
    const { all, items } = plansFor(day, dayIndex);
    const away = awayOn(dayIndex);
    const open = !all && t !== 'past' && !away;
    const li = el('li', `cv-row is-${t}${open ? ' is-open' : ''}${away ? ' is-away' : ''}`);
    li.dataset.dayId = day.id;

    const go = el('button', 'cv-go');
    go.type = 'button';
    go.onclick = () => openDay(day.id);
    const date = el('span', 'cv-date');
    date.append(el('span', 'cv-dow', t === 'today' ? 'Today' : day.name), el('span', 'cv-num', day.date.replace(/\D+/g, '')));
    const what = el('span', 'cv-what');
    const wish = dayWish(dayIndex);
    if (wish) what.appendChild(el('span', 'cv-wish', wish.text));

    let said;
    if (!items.length) {
      said = open ? 'Open day' : !all ? 'No plans' : 'Nothing for who you’re showing';
      what.appendChild(el('span', 'cv-none', said));
    } else {
      // Today leads with what is still to come; a finished stop is the last
      // thing anyone opens the list to look for.
      const order = t === 'today' ? items.filter(i => !i.done).concat(items.filter(i => i.done)) : items;
      order.slice(0, SHOWN).forEach(i => {
        const chip = el('span', `cv-chip${i.done ? ' done' : ''}`);
        chip.style.cssText = `background:${i.look.bg};border-color:${i.look.border};color:${i.look.text}`;
        if (i.flight) chip.innerHTML = PLANE;
        chip.append(i.name);
        what.appendChild(chip);
      });
      if (items.length > SHOWN) what.appendChild(el('span', 'cv-more', `+${items.length - SHOWN}`));
      said = `${items.length} ${items.length === 1 ? 'plan' : 'plans'}: ${items.map(i => `${i.flight ? 'flight ' : ''}${i.name}${i.time ? ` at ${i.time}` : ''}${i.done ? ', done' : ''}`).join('; ')}`;
    }
    go.setAttribute('aria-label', `${t === 'today' ? 'Today, ' : ''}${day.name}, ${day.date}. ${wish ? `${wish.text} ` : ''}${said}. Opens the day.`);
    go.append(date, what);
    li.appendChild(go);

    if (open) {
      const add = el('button', 'cv-add', '+');
      add.type = 'button';
      add.setAttribute('aria-label', `Add a plan to ${day.name}, ${day.date}`);
      add.onclick = () => { ui.curDay = day.id; syncFab(); openSheet(); };
      li.appendChild(add);
    } else {
      const next = el('span', 'cv-next', '›');
      next.setAttribute('aria-hidden', 'true');
      go.appendChild(next);
    }
    return { li, open, away };
  }

  function drawTrip(grid) {
    grid.style.display = 'block';
    grid.style.minWidth = 'unset';
    const box = el('div', 'cv-trip');
    const rows = DAYS.map(row);
    const openDays = rows.filter(r => r.open).length;
    const head = el('div', 'cv-head');
    head.appendChild(el('h3', '', DAYS.length > 1 ? `${DAYS[0].date} to ${DAYS[DAYS.length - 1].date}` : DAYS[0].date));
    if (openDays) head.appendChild(el('span', 'cv-count', `${openDays} open ${openDays === 1 ? 'day' : 'days'}`));
    const list = el('ul', 'cv-list');
    rows.forEach((r, i) => {
      if (r.away === 'left' && (!i || rows[i - 1].away !== 'left')) list.appendChild(el('li', 'cv-split', 'After you head home'));
      list.appendChild(r.li);
    });
    box.append(head, list);
    grid.appendChild(box);
  }

  w.BeachViews = { start, set, isTrip, syncBar, drawTrip, when, plansFor };
})(window);
