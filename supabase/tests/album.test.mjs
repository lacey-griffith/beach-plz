// Who can see, add, hide and delete photos, asked of the data API directly, the
// way the album's Worker asks it. Needs the local stack (../dev/stack.sh up).
import { sql, rest, rpc, ok, section, done, crewTrip } from './lib.mjs';
import { albumRules } from './album-rules.mjs';
const T = await crewTrip(), U = await crewTrip();
section('The table itself');
for (const who of [null, T.ana, T.ben, T.cora, U.ana]) {
  ok(!(await rest(who, 'photos?select=*')).ok, 'nobody reads the photos table by hand');
  ok(!(await rest(who, 'photos', { method: 'POST', body: { trip_id: T.id, id: 'a'.repeat(32) } })).ok, 'or writes to it');
}
await albumRules({ sql, rpc, ok, section, trip: T.id, other: U.id, admin: T.ana, crew: T.ben, crew2: null, look: T.cora, stranger: U.ana });
done();
