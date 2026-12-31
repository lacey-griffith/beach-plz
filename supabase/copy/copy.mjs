// Copies trips from the old files into the new tables, and checks the result.
//
//   node supabase/copy/copy.mjs sql   <folder of old .json files>  > copy.sql
//   node supabase/copy/copy.mjs check <folder> <snapshots.json>
//   node supabase/copy/copy.mjs back  <snapshots.json> <folder to write>
//   node supabase/copy/copy.mjs late  <the copied folder> <the same files, fetched again>
//
// `sql` prints one transaction. Running it again replaces the trips' contents
// with the files as they are now, and keeps the people who have joined, so it
// can be run as often as needed until the switch-over, and refuses after it.
// `check` compares every trip in the new tables with its old file, piece by
// piece, and lists anything that differs. `back` turns the new tables into old
// files again. `late` lists old files that changed after the copy, for a page
// that was left open across the switch. SNAPSHOT_SQL is the query that gives check and back their input.
//
// Old files hold family details: keep the folder, the SQL and the snapshots
// out of the repo.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const D = require('../../assets/beach-data.js'), M = require('../../assets/merge3.js');

export const SNAPSHOT_SQL = `select coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'snap', public.trip_snapshot(t.id),
  'own', (select coalesce(jsonb_object_agg(x.member_key, x.items), '{}') from (select p.member_key, jsonb_agg(jsonb_build_object('id', p.id, 'list', p.list, 'section', p.section, 'body', p.body, 'checked', p.checked, 'position', p.position, 'extra', p.extra) order by p.list, p.position, p.id) as items
          from public.private_items p where p.trip_id = t.id and p.deleted_at is null group by p.member_key) x)) order by t.slug), '[]') from public.trips t`;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const KEY = /^[A-Za-z0-9_.:-]{1,80}$/;
const slugKey = v => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '') || 'guest';
const lit = v => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const jlit = v => lit(JSON.stringify(v).replace(/\\u0000/g, '')) + '::jsonb';

export function readFolder(dir) {
  const files = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
    const raw = readFileSync(join(dir, f), 'utf8'), body = JSON.parse(raw);
    return { path: f, sha: createHash('sha1').update(raw).digest('hex'), record: body && body.record && body.sha ? body.record : body };
  });
  const own = files.filter(f => f.path.includes('--private-')), rest = files.filter(f => !own.includes(f));
  return {
    all: files,
    trips: rest.filter(f => isObj(f.record) && (f.record.trip || f.record.placed)).map(f => ({ ...f, slug: f.path.replace(/\.json$/, ''),
      own: own.filter(o => o.path.startsWith(f.path.replace(/\.json$/, '') + '--private-')).map(o => ({ ...o, key: /--private-(.+)\.json$/.exec(o.path)[1] })) })),
    // Private lists of a trip that has no file here: nowhere to put them.
    orphans: own.filter(o => !rest.some(f => o.path.startsWith(f.path.replace(/\.json$/, '') + '--private-'))).map(f => f.path),
    skipped: rest.filter(f => !(isObj(f.record) && (f.record.trip || f.record.placed))).map(f => f.path),
  };
}

// The first trip predates the details a trip now carries about itself.
const PORT_A = { id: 'port-a-2026', name: 'Port Aransas 2026', emoji: '🌊', theme: 'ocean', startDate: '2026-07-22', endDate: '2026-07-26', location: 'Port Aransas, TX', actsKey: 'port-a' };

// Files from before a trip carried its own details name only their days, as in
// sun9 to sat15. The file's name is when it was made, so the first run of dates
// after that with those very names is the trip.
export function datesFrom(slug, days) {
  const made = Number((/^trip-(\d{13})$/.exec(slug) || [])[1]); if (!made || !days.length) return null;
  for (let i = -1; i < 400; i++) {
    const at = n => new Date(made + (i + n) * 864e5).toISOString().slice(0, 10), t = { start_date: at(0), end_date: at(days.length - 1) }, ids = D.daysOf(t).map(d => d.id);
    if (ids.length === new Set(days).size && ids.every(d => days.includes(d))) return t;
  }
  return null;
}

const loose = r => Object.entries(isObj(r.anytime) ? r.anytime : {}).filter(([, e]) => isObj(e) && e.actId);

// Puts an old record in the shape the pages give it once they have loaded it:
// the same small repairs, and an id on everything that needs one.
export function tidy(file) {
  const r = M.clone(file.record), notes = [], lost = [];   // lost: left out, and what `check` counts against the raw file
  if (!isObj(r.trip) || !r.trip.startDate) {
    if (file.slug === 'port-a-2026') r.trip = { ...PORT_A, ...(r.trip || {}) };
    else {
      const was = datesFrom(file.slug, Object.keys(r.placed || {}));
      if (!was) throw new Error(`${file.path}: no dates, and none can be worked out`);
      r.trip = { id: file.slug, name: `Trip starting ${D.daysOf(was)[0].date}, ${was.start_date.slice(0, 4)}`, ...(r.trip || {}), startDate: was.start_date, endDate: was.end_date };
      notes.push(`the file has no name or dates (those were only ever on a phone): dates worked out from its days, ${was.start_date} to ${was.end_date}, and it is called "${r.trip.name}" for now`);
    }
  }
  const t = { start_date: r.trip.startDate, end_date: r.trip.endDate, day_ids: null };
  const days = Array.isArray(r.trip.days) ? r.trip.days.map(d => d && d.id) : null;
  const used = Object.keys(r.placed || {});
  if (days && days.some((d, i) => d !== D.daysOf(t)[i]?.id)) t.day_ids = days;
  else if (!days && used.some(d => /^[a-z]{3}$/.test(d))) t.day_ids = D.daysOf(t).map(d => d.id.replace(/\d+$/, ''));

  const seen = new Set();
  const idFor = (x, prefix) => { let id = KEY.test(String(x.id ?? '')) ? String(x.id) : `${prefix}-${createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 10)}`; const first = id; for (let n = 2; seen.has(id); n++) id = `${first}.${n}`; seen.add(id); return id; };
  const items = (arr, prefix, field) => (Array.isArray(arr) ? arr : []).map(x => (typeof x === 'string' ? { [field]: x } : x)).filter(x => {
    if (isObj(x) && String(x[field] ?? '').trim()) return true;
    lost.push(prefix); if (isObj(x) && Object.keys(x).some(k => !['id', field, 'checked', 'done', 'column', 'who', 'section'].includes(k))) notes.push(`an item with no text but other details (${Object.keys(x).join(', ')}) stays in the kept file only`);
    return false;
  }).map(x => ({ ...x, id: idFor(x, prefix) }));

  r.masterChecklist = items(r.masterChecklist, 'mc', 'text').map(x => ({ ...x, column: !x.column || x.column === 'buythere' ? 'all' : x.column }));
  Object.keys(r.takeWith || {}).forEach(d => { r.takeWith[d] = items(r.takeWith[d], 'tw', 'text'); });
  Object.keys(r.meals || {}).forEach(d => {
    const day = r.meals[d] || {}, out = {};
    ['breakfast', 'lunch', 'dinner', 'snacks'].forEach(m => {
      const slot = day[m] || {}, into = m === 'snacks' ? 'dinner' : m;
      out[into] = out[into] || { items: [] };
      out[into].items.push(...items(slot.items, 'mi', 'text'));
      const old = [slot.plan, slot.venue && slot.venue.name, slot.venue && slot.venue.notes].filter(v => String(v || '').trim());
      if (old.length) notes.push(`${d} ${m}: an old meal plan the app no longer shows stays in the kept file only`);
    });
    r.meals[d] = out;
  });
  // An idea with no id, or one the tables can't hold, gets one, and everything
  // that points at it follows.
  const moved = new Map();
  r.customActs = (Array.isArray(r.customActs) ? r.customActs : []).filter(a => { if (isObj(a)) return true; lost.push('idea'); notes.push('an idea that is not readable stays in the kept file only'); return false; }).map(a => {
    if (KEY.test(String(a.id ?? ''))) return a;
    const id = idFor(a, 'custom-old'); if (a.id !== undefined && a.id !== null) moved.set(String(a.id), id);
    notes.push(`an idea had an id the new storage can't hold: it was given a new one`); return { ...a, id };
  });
  if (moved.size) {
    Object.values(r.placed || {}).forEach(day => Object.values(day || {}).forEach(e => { if (e && moved.has(String(e.actId))) e.actId = moved.get(String(e.actId)); }));
    loose(r).forEach(([, e]) => { if (moved.has(String(e.actId))) e.actId = moved.get(String(e.actId)); });
    ['enrichment', 'ratings', 'shelved'].forEach(k => moved.forEach((to, from) => { if (isObj(r[k]) && r[k][from] !== undefined) { r[k][to] = r[k][from]; delete r[k][from]; } }));
  }
  r.flights = (Array.isArray(r.flights) ? r.flights : []).filter(isObj).map(f => ({ ...f, id: KEY.test(String(f.id ?? '')) ? f.id : idFor(f, 'fl') }));

  // Everyone a stop, flight or list names gets a seat, even if they are no
  // longer on the crew list, so no plan loses its people.
  const people = new Map();
  (Array.isArray(r.people) ? r.people : []).concat(Array.isArray(r.members) ? r.members : []).forEach(p => { if (p && KEY.test(p.id || '')) people.set(p.id, { ...(people.get(p.id) || {}), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null && v !== undefined)) }); });
  if (!people.size) (r.trip.crew || []).forEach(n => { if (String(n || '').trim()) people.set(slugKey(n), { id: slugKey(n), name: String(n).trim() }); });
  // The planner adds anyone on the crew list who is not on the roster yet.
  if (file.slug !== 'port-a-2026') (Array.isArray(r.trip.crew) ? r.trip.crew : []).forEach(n => {
    const name = String(n || '').trim(), id = slugKey(name);
    if (name && !people.has(id) && ![...people.values()].some(p => String(p.name || '').trim().toLowerCase() === name.toLowerCase())) people.set(id, { id, name });
  });
  else (r.trip.crew || []).forEach(n => { if (![...people.values()].some(p => String(p.name || '').toLowerCase() === String(n).trim().toLowerCase())) notes.push('a name on the old crew list is not on the roster by that name, so it stays in the kept file only'); });
  const roster = new Set(people.keys()), named = new Set();
  // Stops with no time sit beside the calendar, one entry each, and get the same care.
  loose(r).forEach(([, e]) => [e.who, ...(Array.isArray(e.attendees) ? e.attendees : [])].forEach(k => named.add(k)));
  Object.values(r.placed || {}).forEach(day => Object.values(day || {}).forEach(e => { if (e && e.isStart) [e.who, ...(Array.isArray(e.attendees) ? e.attendees : [])].forEach(k => named.add(k)); }));
  r.flights.forEach(f => (Array.isArray(f.who) ? f.who : []).forEach(k => named.add(k)));
  (r.chat || []).forEach(c => named.add(c && c.who));
  Object.values(isObj(r.starred) ? r.starred : {}).forEach(by => Object.keys(isObj(by) ? by : {}).forEach(k => { if (by[k] === true) named.add(k); }));
  file.own.forEach(o => named.add(o.key));
  Object.keys(r.personalLists || {}).forEach(k => named.add(k));
  named.forEach(k => { if (KEY.test(k || '') && !people.has(k)) people.set(k, { id: k, name: k[0].toUpperCase() + k.slice(1), off: true }); });

  // A stop whose idea was deleted shows nowhere in the app today, though it
  // still holds its time. It is left in the kept file rather than brought back.
  const ideas = new Set([...r.customActs.map(a => a.id), ...builtInNames().keys(), 'pool-am', 'pool-pm', 'pool-eve', 'sunrise', 'nightwalk']);
  Object.keys(r.placed || {}).forEach(d => Object.keys(r.placed[d] || {}).forEach(k => {
    const e = r.placed[d][k]; if (!e || ideas.has(e.actId)) return;
    if (e.isStart) lost.push('stop');
    if (e.isStart) notes.push(`${d}: a stop whose idea had been deleted, already invisible in the app, stays in the kept file only`);
    delete r.placed[d][k];
  }));

  loose(r).forEach(([id, e]) => {
    if (ideas.has(e.actId)) return;
    lost.push('stop');
    notes.push(`${e.day}: a stop whose idea had been deleted, already invisible in the app, stays in the kept file only`);
    delete r.anytime[id];
  });

  // A stop's own people, the way the planner repairs them when it opens a trip.
  Object.values(r.placed || {}).forEach(day => Object.values(day || {}).forEach(e => {
    if (!e || !e.isStart) return;
    const a = (Array.isArray(e.attendees) ? e.attendees : []).filter(k => KEY.test(k || ''));
    e.attendees = e.who && a.length <= 1 ? [e.who] : [...new Set(a)];
  }));
  loose(r).forEach(([, e]) => {
    const a = (Array.isArray(e.attendees) ? e.attendees : []).filter(k => KEY.test(k || ''));
    e.attendees = e.who && a.length <= 1 ? [e.who] : [...new Set(a)];
  });

  const own = {};
  file.own.forEach(o => { if (!people.has(o.key)) lost.push(`private lists of "${o.key}"`); });
  people.forEach((p, k) => {
    const f = file.own.find(o => o.key === k), rec = f ? f.record : {}, shared = (r.personalLists || {})[k];
    const lists = { items: rec.items, souvenirs: rec.souvenirs, packing: Array.isArray(rec.packing) ? rec.packing : shared };
    if (Array.isArray(rec.packing) && shared && Object.keys(shared).length) notes.push(`${k}: an old shared packing list (${Object.keys(shared).length} things) stays in the kept file only, because they have one of their own now`);
    const mine = new Set(), out = {};
    Object.keys(lists).forEach(l => { out[l] = (Array.isArray(lists[l]) ? lists[l] : []).filter(x => isObj(x) && String(x.html ?? x.text ?? '').trim()).map((x, i) => {
      let id = KEY.test(String(x.id ?? '')) ? String(x.id) : `own-${l}-${i}`; const first = id; for (let n = 2; mine.has(l + id); n++) id = `${first}.${n}`; mine.add(l + id);
      const { text, ...rest } = x; return { ...rest, id, html: x.html ?? text, checked: !!x.checked }; }); });
    if (Object.values(out).some(a => a.length)) own[k] = out;
  });
  return { record: r, trip: t, people, roster, own, notes, lost };
}

// How much there is, counted straight from the file as it came, by nothing that
// tidying touches. So a thing that tidying drops without saying so shows up.
export function count(file) {
  const r = file.record, n = a => (Array.isArray(a) ? a.length : 0), vals = o => Object.values(o || {});
  const own = file.own.reduce((t, o) => t + n(o.record.items) + n(o.record.souvenirs) + n(o.record.packing), 0);
  return { stops: vals(r.placed).reduce((t, d) => t + vals(d).filter(e => e && e.isStart).length, 0) + loose(r).length, ideas: n(r.customActs), flights: n(r.flights), 'private items': own,
    'list items': n(r.masterChecklist) + vals(r.takeWith).reduce((t, d) => t + n(d), 0) + vals(r.meals).reduce((t, d) => t + vals(d).reduce((u, m) => u + n(m && m.items), 0), 0),
    stars: vals(r.starred).reduce((t, by) => t + vals(by).filter(v => v === true).length, 0),
    messages: new Set((r.chat || []).map(c => `${c && c.who}|${c && c.ts}|${c && c.text}`)).size };
}

// The net under all of it: every piece of writing in the file, wherever it sits,
// has to be somewhere in the copy. Knows nothing about what fields mean, so it
// also finds what nobody thought of. Gives places, not the words themselves.
export function leftovers(record, copy) {
  const have = new Set(), flat = v => { if (typeof v === 'string') { have.add(v.trim()); have.add(D.clean(v).trim()); } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { have.add(k); flat(x); }); };
  flat(copy); const out = [];
  const walk = (v, path) => {
    if (typeof v === 'string') { const t = v.trim(); if (t.length < 3 || SPENT.test(path)) return; if (![t, D.clean(t), D.cleanItem(t).trim(), D.linkToSave(t), t.slice(0, 200).trim(), t.slice(0, 60).trim()].some(x => have.has(x))) out.push(path); }
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, path ? `${path}.${k}` : k));
  };
  walk(record, ''); return out;
}
// Worked out afresh, or of no use any more.
const SPENT = /^(_|trip\.(days|dataPath|slug|createdAt)\b|inviteToken$|tokenVersion$|(people|members)\.\d+\.(role|userId|createdAt|claimedAt|color|phone)$|masterChecklist\.\d+\.column$|anytime\.[^.]+\.(was\.)?day$|.*\.(id|actId|type)$)/;

export function builtInNames() {
  const html = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8'), out = new Map();
  for (const m of html.matchAll(/\{id:'([\w-]+)',e:'[^']*',name:'((?:[^'\\]|\\.)*)'/g)) out.set(m[1], m[2].replace(/\\'/g, "'"));
  return out;
}

const EMPTY = trip => D.toRecord({ trip: { ...trip, slug: 'x', name: 'x', extra: {} } });
export function toSql(folder, admin = 'lacey') {
  const names = builtInNames(), out = [];
  out.push('begin;', `do $$ begin if exists (select 1 from private.settings where name = 'live_since') then raise exception 'the new storage is live: the copy would replace it'; end if; end $$;`);
  folder.all.forEach(f => out.push(`insert into private.legacy_files (path, sha, record) values (${lit(f.path)}, ${lit(f.sha)}, ${jlit(f.record)}) on conflict do nothing;`));
  folder.trips.forEach(file => {
    const { record: r, trip, people, roster, own } = tidy(file), m = r.trip, T = `(select id from public.trips where slug = ${lit(file.slug)})`;
    const extra = Object.fromEntries(Object.entries(m).filter(([k]) => !['id', 'name', 'emoji', 'theme', 'startDate', 'endDate', 'location', 'address', 'crew', 'days', 'actsKey', 'dataPath', 'slug', 'createdAt'].includes(k)));
    const cols = { legacy_id: lit(m.id || null), name: lit(String(m.name || file.slug).slice(0, 120)), emoji: lit(m.emoji || ''), theme: lit(m.theme || 'ocean'), location: lit(m.location || ''), address: lit(m.address || ''),
      start_date: lit(trip.start_date), end_date: lit(trip.end_date), acts_key: lit(m.actsKey || null), day_ids: trip.day_ids ? jlit(trip.day_ids) : 'null', extra: jlit(extra) };
    out.push(`insert into public.trips (slug, ${Object.keys(cols).join(', ')}) values (${lit(file.slug)}, ${Object.values(cols).join(', ')})
      on conflict (slug) do update set ${Object.keys(cols).map(c => `${c} = excluded.${c}`).join(', ')};`);
    ['photos', 'idea_stars', 'stop_people', 'stops', 'ideas', 'idea_state', 'flight_people', 'flights', 'list_items', 'private_items', 'stays', 'stay_secrets', 'day_notes', 'chat_messages', 'page_data'].forEach(t => out.push(`delete from public.${t} where trip_id = ${T};`));
    let n = 0;
    people.forEach((p, k) => {
      const phone = /^[0-9+(). -]{7,24}$/.test(p.phone || '') ? p.phone : null, color = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(p.color || '') ? p.color : null;
      const role = k === admin || k === m.organiser ? 'trip_admin' : 'crew', x = Object.fromEntries(Object.entries(p).filter(([f]) => !['id', 'name', 'color', 'phone', 'role', 'joinDate', 'leaveDate', 'claimedAt', 'createdAt', 'userId', 'off'].includes(f)));
      // Someone who has joined already keeps their own name, colour and number.
      out.push(`insert into public.trip_members (trip_id, key, name, color, phone, role, join_date, leave_date, position, extra, removed_at)
        values (${T}, ${lit(k)}, ${lit(String(p.name || k).trim().slice(0, 60))}, ${lit(color)}, ${lit(phone)}, ${lit(role)}, ${lit(p.joinDate || null)}, ${lit(p.leaveDate || null)}, ${n++}, ${jlit(x)}, ${roster.has(k) || !roster.size ? 'null' : 'now()'})
        on conflict (trip_id, key) do update set name = excluded.name, color = excluded.color, phone = excluded.phone, join_date = excluded.join_date, leave_date = excluded.leave_date, position = excluded.position, extra = excluded.extra
        where public.trip_members.user_id is null;`);
    });
    // The same change list a page would send, laid over an empty trip.
    let c = 0;
    const ops = D.changes({ base: EMPTY(trip), sent: { ...r, trip: undefined, people: undefined, members: undefined }, snap: { trip }, nameOf: id => names.get(id) || '', newId: p => `${p}${createHash('sha1').update(file.slug + ++c).digest('hex').slice(0, 14)}` });
    const chat = new Map(); (r.chat || []).forEach(x => chat.set(`${x && x.who}|${x && x.ts}|${x && x.text}`, x));
    ops.forEach(op => out.push(`select private.apply_op(${T}, ${jlit(op)});`));
    Object.entries(own).forEach(([k, lists]) => [['items', 'shopping'], ['souvenirs', 'souvenirs'], ['packing', 'packing']].forEach(([l, list]) => (lists[l] || []).forEach((x, i) => {
      const { id, html, section, checked, ...rest } = x;
      out.push(`insert into public.private_items (trip_id, member_key, id, owner_id, list, section, body, checked, position, extra)
        values (${T}, ${lit(k)}, ${lit(id)}, (select user_id from public.trip_members where trip_id = ${T} and key = ${lit(k)}), ${lit(list)}, ${lit(section ?? null)}, ${lit(html)}, ${!!checked}, ${i + 1}, ${jlit(rest)});`);
    })));
    // For someone who has joined already, the same mark joining would have left.
    out.push(`update public.private_items p set handed = jsonb_build_object('section', p.section, 'body', p.body, 'checked', p.checked, 'position', p.position, 'extra', p.extra) where p.trip_id = ${T} and p.owner_id is not null;`);
    out.push(`delete from private.history where trip_id = ${T} and by_user is null;`);
  });
  out.push('commit;');
  return out.join('\n');
}

// ── Checking ────────────────────────────────────────────────────────────────
// Both sides are put in one plain form, and every difference is listed.
const s = v => (v === null || v === undefined ? '' : String(v));
export function plain(rec, trip) {
  const c = D.clean, o = {}, put = (k, v) => { o[k] = v; };
  const strip = x => Object.fromEntries(Object.entries(x || {}).filter(([k, v]) => k !== 'sid' && v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, typeof v === 'string' ? c(v) : v]));
  const deep = v => (typeof v === 'string' ? c(v) : Array.isArray(v) ? v.map(deep) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, deep(x)])) : v);
  const each = (d, slot, e) => {
    const { isStart, attendees, override, done, meal, drive, who, actId, span, sid, _shifted, ...x } = e, ov = override ? strip({ ...override, url: D.linkToSave(override.url), ...('cost' in override ? { cost: Number(override.cost) || 0 } : {}) }) : {};
    put(`stop ${D.dayIso(d, trip) || d} ${slot} ${actId}`, { span: span || 1, who: s(who), people: [...(attendees || [])].sort(), done: !!done, meal: s(meal), drive: typeof drive === 'boolean' ? drive : '', override: ov, more: strip(x) });
  };
  Object.keys(rec.placed || {}).forEach(d => Object.keys(rec.placed[d] || {}).forEach(slot => { const e = rec.placed[d][slot]; if (e && e.isStart) each(d, slot, e); }));
  loose(rec).forEach(([id, { day, ...e }]) => each(day, `no time, ${id},`, e));
  (rec.customActs || []).forEach(a => put(`idea ${a.id}`, strip({ ...a, url: D.linkToSave(a.url), e: a.e, cost: Number(a.cost) || 0, isCustom: true, n: a.n, dur: Number(a.dur) || 2, type: a.type || 'custom' })));
  put('hidden ideas', [...(rec.hiddenBase || [])].sort());
  ['enrichment', 'ratings', 'shelved'].forEach(k => Object.entries(rec[k] || {}).forEach(([id, v]) => put(`${k} ${id}`, deep(v))));
  Object.entries(rec.starred || {}).forEach(([id, by]) => Object.keys(isObj(by) ? by : {}).forEach(k => { if (by[k] === true) put(`star ${id} ${k}`, true); }));
  const list = (name, arr, f) => { (arr || []).forEach((x, i) => put(`${name} ${x.id}`, f(x))); put(`${name} order`, (arr || []).map(x => x.id)); };
  list('shopping', rec.masterChecklist, x => strip({ ...x, text: D.cleanItem(x.text), column: x.column || 'all', checked: !!x.checked, section: s(x.section).replace(/"/g, '\u201d') }));
  Object.keys(rec.takeWith || {}).forEach(d => { if (rec.takeWith[d].length) list(`take with ${D.dayIso(d, trip) || d}`, rec.takeWith[d], x => strip({ ...x, done: !!x.done })); });
  Object.keys(rec.meals || {}).forEach(d => ['breakfast', 'lunch', 'dinner'].forEach(m => { const it = ((rec.meals[d] || {})[m] || {}).items || []; if (it.length) list(`${m} ${D.dayIso(d, trip) || d}`, it, strip); }));
  Object.entries(rec.condoInfo || {}).forEach(([k, v]) => { if (k !== 'stayCount' && s(v) !== '') put(`house ${k}`, /^link/.test(k) ? D.linkToSave(v) : D.EXACT.test(k) ? s(v) : c(s(v))); });
  Object.entries(rec.dayNotes || {}).forEach(([d, v]) => { if (s(v) !== '') put(`note ${D.dayIso(d, trip) || d}`, c(v)); });
  (rec.flights || []).forEach(f => put(`flight ${f.id}`, strip({ ...f, nextDay: !!f.nextDay, who: [...(f.who || [])].sort() })));
  (rec.chat || []).forEach((x, i) => put(`chat ${x.ts} ${x.who} ${c(x.text)}`, 1));
  return o;
}
const BASIC = ['trip', 'people', 'members', 'placed', 'anytime', 'customActs', 'hiddenBase', 'enrichment', 'ratings', 'shelved', 'starred', 'masterChecklist', 'takeWith', 'meals', 'condoInfo', 'dayNotes', 'flights', 'chat', 'inviteToken', 'inviteEnabled', 'tokenVersion', 'personalLists'];

export function check(folder, snaps) {
  const report = [];
  folder.trips.forEach(file => {
    const got = snaps.find(x => x.slug === file.slug), wrong = [];
    if (!got) { report.push({ slug: file.slug, wrong: ['the trip is missing'], pieces: 0, notes: [] }); return; }
    const { record, trip, people, own, notes, lost } = tidy(file), now = D.toRecord(got.snap, true);
    const a = plain(record, trip), b = plain(now, got.snap.trip);
    new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (!M.deepEqual(a[k], b[k])) wrong.push(`${k}: ${a[k] === undefined ? 'extra in the copy' : b[k] === undefined ? 'missing from the copy' : `differs in ${isObj(a[k]) && isObj(b[k]) ? [...new Set([...Object.keys(a[k]), ...Object.keys(b[k])])].filter(f => !M.deepEqual(a[k][f], b[k][f])).join(', ') : 'its value'}`}`); });
    [['name', 'name'], ['start_date', 'startDate'], ['end_date', 'endDate'], ['location', 'location'], ['address', 'address'], ['theme', 'theme'], ['emoji', 'emoji'], ['acts_key', 'actsKey']].forEach(([c, k]) => { if (s(got.snap.trip[c]) !== s(record.trip[k] || (c === 'theme' ? 'ocean' : ''))) wrong.push(`trip ${k}: differs`); });
    const seats = new Map(got.snap.members.map(m => [m.key, m]));
    people.forEach((p, k) => { if (p.off) return; const m = seats.get(k); if (!m) wrong.push(`person ${k}: missing`); else if (!m.joined) [['name', String(p.name).trim(), m.name], ['phone', p.phone, m.phone], ['color', p.color, m.color], ['first day', p.joinDate, m.join_date], ['last day', p.leaveDate, m.leave_date]].forEach(([f, a, b]) => { if (s(a) !== s(b)) wrong.push(`person ${k}: ${f} differs`); }); });
    const names = builtInNames();
    (got.snap.stops || []).forEach(x => { if (names.has(x.act_id) && x.title !== names.get(x.act_id)) wrong.push(`stop ${x.id}: its name is missing`); });
    (folder.orphans || []).forEach(o => { if (!wrong.length || !wrong.includes(`${o}: its trip is missing`)) wrong.push(`${o}: its trip is missing`); });
    // Explained already in a note, or never shown any more: said, not failed.
    const told = p => (file.slug === 'port-a-2026' && /^trip\.crew\./.test(p)) || /^meals\..*\.(plan|venue)\b/.test(p) || (/^personalLists\./.test(p) && notes.some(n => n.includes('packing list'))) || (/^(placed|anytime)\./.test(p) && lost.includes('stop'));
    const all = { ...got, names: [...names.values(), ...[...people].filter(([k]) => (seats.get(k) || {}).joined).map(([, p]) => p.name)] };
    [['', file.record], ...file.own.map(o => [`${o.path}: `, o.record])].forEach(([w, rec]) => leftovers(rec, all).forEach(p => { if (!told(p)) wrong.push(`${w}${p}: this text is nowhere in the copy`); else if (/^(placed|anytime)/.test(p)) notes.push(`${p}: went with a stop that was left out`); }));
    // And the plain count, raw file against tables.
    const raw = count(file), out = n => lost.filter(l => n.includes(l)).length, S = got.snap, sum = Object.values(got.own || {}).reduce((t, a) => t + a.length, 0);
    lost.filter(l => l.startsWith('private lists')).forEach(l => wrong.push(`${l}: nobody on the trip has that name`));
    const shared = Object.entries(own).reduce((t, [k, v]) => t + (file.own.some(o => o.key === k && Array.isArray(o.record.packing)) ? 0 : (v.packing || []).length), 0);
    [['stops', S.stops.length, out(['stop'])], ['ideas', S.ideas.length, out(['idea'])], ['flights', S.flights.length, 0], ['list items', S.list_items.length, out(['mc', 'tw', 'mi'])], ['stars', (S.idea_stars || []).filter(x => x.on).length, 0], ['messages', S.chat.length, 0], ['private items', sum - shared, 0]]
      .forEach(([k, there, gone]) => { if (raw[k] !== there + gone) wrong.push(`${k}: ${raw[k]} in the file, ${there} in the copy${gone ? `, ${gone} left out on purpose` : ''}`); });
    Object.keys(record).forEach(k => { if (!BASIC.includes(k) && k[0] !== '_' && !M.deepEqual(JSON.parse(JSON.stringify(record[k])), (got.snap.page_data || {})[k])) wrong.push(`${k}: differs`); });
    let mine = 0;
    new Set([...Object.keys(own), ...Object.keys(got.own || {})]).forEach(k => {
      const w = own[k] || { items: [], souvenirs: [], packing: [] }, h = D.toPrivate((got.own || {})[k] || []);
      ['items', 'souvenirs', 'packing'].forEach(l => { mine += (w[l] || []).length;
        const f = x => ({ id: x.id, html: D.cleanItem(x.html), checked: !!x.checked, section: s(x.section).replace(/"/g, '\u201d') });
        if (!M.deepEqual((w[l] || []).map(f), h[l].map(f))) wrong.push(`a private ${l} list of ${k}: differs`); });
    });
    report.push({ slug: file.slug, pieces: Object.keys(a).length + people.size + mine, wrong, notes });
  });
  // A file that is neither a trip nor a party plan is not something to skip quietly.
  (folder.skipped || []).filter(f => !/^party-/.test(f)).forEach(f => report.push({ slug: f, pieces: 0, wrong: ['not a trip, so it was not copied'], notes: [] }));
  return report;
}

// The old files again, from the tables. The old calendar has one box per half
// hour, so stops that share a time can't all go back: those are listed.
export function back(snaps, notes = []) {
  const out = {};
  snaps.forEach(({ slug, snap, own }) => {
    const rec = D.toRecord(snap, true); out[`${slug}.json`] = JSON.parse(JSON.stringify(rec));
    rec._shifted.forEach(x => notes.push(`${slug}, ${x.day}: "${x.name}" ${x.slot === null ? 'has no room in the old calendar and is NOT in the file' : 'shares its time with another plan, so it is later in the file'}`));
    Object.entries(own || {}).forEach(([k, items]) => { out[`${slug}--private-${k}.json`] = D.toPrivate(items); });
  });
  return out;
}

if (process.argv[1] && basename(process.argv[1]) === 'copy.mjs') {
  const [, , cmd, a, b] = process.argv;
  if (cmd === 'sql') { const f = readFolder(a); if (f.skipped.length) console.error('Not trips, kept as files only: ' + f.skipped.join(', ')); process.stdout.write(toSql(f)); }
  else if (cmd === 'query') console.log(SNAPSHOT_SQL);
  else if (cmd === 'check') {
    const r = check(readFolder(a), JSON.parse(readFileSync(b, 'utf8')));
    r.forEach(t => { console.log(`${t.slug}: ${t.pieces} pieces checked, ${t.wrong.length} different`); t.wrong.forEach(w => console.log('  ✗ ' + w)); t.notes.forEach(n => console.log('  · ' + n)); });
    process.exit(r.some(t => t.wrong.length) ? 1 : 0);
  } else if (cmd === 'back') { const notes = []; mkdirSync(b, { recursive: true }); Object.entries(back(JSON.parse(readFileSync(a, 'utf8')), notes)).forEach(([f, v]) => writeFileSync(join(b, f), JSON.stringify(v, null, 2)));
    notes.forEach(n => console.log('  ! ' + n)); if (notes.length) process.exitCode = 1; }
  // After the switch: which old files somebody's open page still saved to.
  else if (cmd === 'late') { const was = new Map(readFolder(a).all.map(f => [f.path, f.sha])); const late = readFolder(b).all.filter(f => was.get(f.path) !== f.sha); late.forEach(f => console.log(`${f.path}: changed after the copy`)); console.log(`${late.length} files changed after the copy`); process.exitCode = late.length ? 1 : 0; }
  else { console.error('sql <folder> | query | check <folder> <snapshots.json> | back <snapshots.json> <folder> | late <copied folder> <folder now>'); process.exit(2); }
}
