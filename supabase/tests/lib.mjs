// Helpers for the account tests. They talk to the local stack
// (supabase/dev/stack.sh up) the way a browser or a stranger with curl would.
// Every name and value here is made up.
import { execFileSync } from 'node:child_process';
export const BASE = process.env.BASE || 'http://127.0.0.1:54321';
export const KEY = 'sb_publishable_local';

export function sql(q) {
  return execFileSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=localpass', 'bp-db', 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA', '-f', '-'], { input: q, encoding: 'utf8' }).trim();
}
async function call(path, { token, method = 'GET', body, headers = {} } = {}) {
  const r = await fetch(BASE + path, { method, headers: { apikey: KEY, authorization: `Bearer ${token || KEY}`, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let data = text; try { data = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, data };
}
export const rest = (who, table, opt) => call(`/rest/v1/${table}`, { token: who && who.token, ...opt });
export const rpc = (who, fn, args = {}) => call(`/rest/v1/rpc/${fn}`, { token: who && who.token, method: 'POST', body: args });
export const auth = (path, body, opt = {}) => call(`/auth/v1/${path}`, { method: 'POST', body, ...opt });
export async function signUp(email, password, invite, name) {
  const r = await auth('signup', { email, password, data: { invite, name } });
  if (!r.ok) return { error: r };
  return { email, password, token: r.data.access_token, id: r.data.user.id, user: r.data.user };
}
export async function signIn(email, password) {
  const r = await auth('token?grant_type=password', { email, password });
  return r.ok ? { email, password, token: r.data.access_token, id: r.data.user.id } : { error: r };
}
let passed = 0; const failed = [];
export function ok(cond, name, detail) {
  if (cond) passed++; else { failed.push(name); console.log('  ✗ ' + name + (detail === undefined ? '' : '  → ' + JSON.stringify(detail).slice(0, 400))); }
}
export function section(t) { console.log(t); }
export function done() { console.log(`${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0); }

export const uniq = () => Math.random().toString(36).slice(2, 8);
// A trip with people in every role, all signed up through real invites.
export async function crewTrip(label = uniq()) {
  const slug = `trip-${label}`;
  sql(`insert into public.trips (slug, name, start_date, end_date) values ('${slug}', 'Test trip ${label}', '2027-03-01', '2027-03-07');
    insert into public.trip_members (trip_id, key, name, color, role, position)
    select id, k, initcap(k), '#C9798A', r::public.trip_role, n from public.trips,
      (values ('ana','trip_admin',0),('ben','crew',1),('cora','read_only',2),('dev','crew',3),('eli','crew',4)) v(k, r, n) where slug = '${slug}';`);
  const id = sql(`select id from public.trips where slug = '${slug}'`);
  const first = sql(`select private.first_invite('${slug}', 'ana')`);
  const ana = await signUp(`ana-${label}@example.com`, 'correct horse', first, 'Ana');
  if (ana.error) throw new Error('first sign-up failed: ' + JSON.stringify(ana.error));
  await rpc(ana, 'redeem_invite', { p_token: first });
  const people = { ana };
  for (const k of ['ben', 'cora']) {
    const inv = (await rpc(ana, 'create_invite', { p_trip: id, p_key: k })).data.token;
    people[k] = await signUp(`${k}-${label}@example.com`, 'correct horse', inv, k);
    const r = await rpc(people[k], 'redeem_invite', { p_token: inv });
    if (!r.ok) throw new Error('redeem failed: ' + JSON.stringify(r));
  }
  return { id, slug, label, ...people };
}
export const apply = async (who, trip, ops) => { const r = await rpc(who, 'apply_changes', { p_trip: trip, p_ops: ops }); return r.ok ? r.data.results : r; };
