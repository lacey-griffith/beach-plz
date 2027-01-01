// Which stops a first look around has, and what is remembered afterwards.
// Run: node tools/tour.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
createRequire(import.meta.url)('../assets/tour.js');
const T = globalThis.BeachTour;
let passed = 0; const failed = [];
const is = (got, want, name) => { if (JSON.stringify(got) === JSON.stringify(want)) passed++; else { failed.push(name); console.log(`  ✗ ${name}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); } };

is(T.stops('crew', []), ['plan', 'add', 'lists'], 'Crew');
is(T.stops('read_only', []), ['plan', 'map', 'lists'], 'Read Only gets the map, with nothing to add');
is(T.stops('trip_admin', []), ['plan', 'add', 'invite', 'lists'], 'someone who runs a trip also gets inviting people');
is(T.stops('system_admin', []), ['plan', 'add', 'invite', 'lists'], 'and so does the System Admin');
is(T.stops('crew', ['basics']), [], 'once is enough');
is(T.stops('read_only', ['basics']), [], 'for Read Only too');
is(T.stops('trip_admin', ['basics']), ['invite'], 'joined first, runs a trip later: only what is new');
is(T.stops('trip_admin', ['basics', 'invite']), [], 'and that once as well');
is(T.stops('crew', ['basics'], true), ['plan', 'add', 'lists'], 'asked for again: all of it');
is(T.marks(['plan', 'add', 'lists']), ['basics'], 'Crew has not seen inviting');
is(T.marks(['plan', 'add', 'invite', 'lists']), ['basics', 'invite'], 'someone who runs a trip has');
is(T.marks(['invite']), ['invite'], 'the stop on its own');

// The page has to live with this file not arriving, and the account with its words.
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), sql = fs.readFileSync(new URL('../supabase/migrations/20270101000001_tour.sql', import.meta.url), 'utf8');
is((page.match(/BeachTour\.\w+\(/g) || []).length, (page.match(/window\.BeachTour\b/g) || []).length, 'the planner looks before it calls');
['basics', 'invite'].forEach(w => is(sql.includes(`'${w}'`), true, `the account can remember ${w}`));
console.log(`${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
