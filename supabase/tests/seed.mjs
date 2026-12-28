// Fills the local stack with copies of a made-up trip, one per browser test, so
// the tests can run side by side. Each copy waits for Ana's first link.
import { sql, signUp, rpc } from './lib.mjs';
import './make-old-files.mjs';
import { readFolder, toSql } from '../copy/copy.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const OUT = process.env.SHOTS || '/tmp/shots', BASE_SLUG = 'trip-test-2027', N = Number(process.env.COPIES) || 10;
mkdirSync(OUT, { recursive: true });
sql(`delete from auth.users; delete from public.trips; delete from private.settings; delete from private.legacy_files`);
const folder = readFolder(new URL('./old-files/', import.meta.url).pathname), first = [], ben = [];
for (let i = 0; i < N; i++) {
  const slug = `${BASE_SLUG}-${i}`, one = JSON.parse(JSON.stringify(folder.trips.find(t => t.slug === BASE_SLUG)));
  one.slug = slug; one.record.trip.id = `t${i}`; one.record.trip.dataPath = `${slug}.json`;
  sql(toSql({ all: [], trips: [one], skipped: [] }, 'ana'));
  first.push(sql(`select private.first_invite('${slug}', 'ana')`)); ben.push(sql(`select private.first_invite('${slug}', 'ben')`));
}
// Someone who runs the whole thing, on the last copy.
const boss = await signUp('boss@example.com', 'correct horse', first[N - 1], 'Ana'); await rpc(boss, 'redeem_invite', { p_token: first[N - 1] });
sql(`select private.make_system_admin('boss@example.com')`);
writeFileSync(`${OUT}/seed.json`, JSON.stringify({ first, ben }));
