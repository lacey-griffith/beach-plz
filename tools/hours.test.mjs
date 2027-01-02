// Tests for assets/hours.js: when a place is open, and saying so when it is not known.
// Run: node tools/hours.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../assets/hours.js');
const TRIP = { actsKey: 'hawaii' }, on = (x, iso, trip = TRIP) => H.on(typeof x === 'string' ? { name: x } : x, iso, trip);
const FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03', MON = '2027-01-04';
let pass = 0, all = 0;
const check = (name, fn) => { all++; try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; } };

check('a market that is only there on Saturday', () => {
  assert.deepEqual(on("KCC Farmers' Market", SAT).open, [[450, 660]]);
  assert.equal(H.words(on("KCC Farmers' Market", SAT)), 'Open 7:30am to 11am');
  assert.deepEqual(on("KCC Farmers' Market", SUN).open, []);
  assert.equal(H.words(on("KCC Farmers' Market", SUN), 'Sun'), 'Closed Sun');
});
check('a place nobody knows the hours of says so', () => {
  ["Somebody's lunch truck", 'Hanauma Bay', "Somebody's hike"].forEach(n => { assert.equal(on(n, SAT).open, null); assert.equal(H.words(on(n, SAT)), 'Hours not known'); });
});
check('a beach has no hours to check, and hours somebody typed for it still win', () => {
  assert.equal(on('Lanikai Beach', SAT).open, null); assert.equal(H.words(on('Lanikai Beach', SAT)), 'Outdoors');
  assert.equal(H.words(on({ name: "Shark’s Cove", typed: { open: '07:00', close: '19:00' } }, SAT)), 'Open 7am to 7pm');
  assert.equal(H.words(on('Lanikai Beach', SAT, { location: 'Texas' })), 'Hours not known');
});
check('a day left out of the list is not known, which is not the same as closed', () => {
  assert.equal(on('Native Books', MON).open, null);
  assert.equal(on("The Bird's Nest Coffee", '2027-01-07').open, null);
});
check('a holiday: posted hours are used, otherwise they are only the usual ones', () => {
  assert.deepEqual(on({ name: "Leonard's Bakery", addr: '933 Kapahulu Ave, Honolulu, HI' }, FRI), { open: [[540, 1020]], about: false, holiday: '', from: 'known' });
  assert.deepEqual(on('Matsumoto Shave Ice', FRI).open, []);
  const u = on('Hilo Burger Joint', FRI);
  assert.equal(u.holiday, "New Year's Day"); assert.equal(H.words(u), 'Usually 11am to 10pm');
  assert.equal(on('Hilo Burger Joint', SAT).holiday, '');
  assert.equal(H.words(on('Volcano National Park', FRI)), 'Open all day');
  assert.equal(H.holiday('2026-11-26'), 'Thanksgiving'); assert.equal(H.holiday('2026-11-19'), '');
});
check('hours that are less certain say about', () => assert.equal(H.words(on('Hilo Farmers Market', SAT)), 'About 7am to 3pm'));
check('the right branch only, and only on a Hawaii trip', () => {
  assert.equal(on({ name: 'Hawaii Cat Cafe', addr: '226 Lewers St, Honolulu' }, SAT).open, null);
  assert.deepEqual(on({ name: 'Hawaiian Style Cafe', addr: '681 Manono St Ste 101, Hilo' }, SAT).open, [[420, 810], [1020, 1230]]);
  assert.equal(on('Hilo Burger Joint', SAT, { location: 'Port Aransas, TX' }).open, null);
});
check('what somebody typed wins, and closed days on the idea always count', () => {
  const typed = { open: '09:30', close: '14:00', closed: ['sun'] };
  assert.deepEqual(on({ name: 'Hilo Burger Joint', typed }, SAT).open, [[570, 840]]);
  assert.deepEqual(on({ name: 'Hilo Burger Joint', typed }, SUN).open, []);
  assert.deepEqual(on({ name: 'Hilo Burger Joint', closed: ['sat2'] }, SAT).open, []);
  assert.deepEqual(on({ name: 'X', typed: { open: '18:00', close: '02:00' } }, SAT).open, [[1080, 1560]]);
  assert.equal(on({ name: 'X', typed: { open: 'soon', close: '' } }, SAT).open, null);
});
check("a website's own hours, in either way of writing them", () => {
  const spec = [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['https://schema.org/Monday', 'Friday'], opens: '08:00', closes: '17:00' }, { dayOfWeek: 'Saturday', opens: '09:00', closes: '12:00' }];
  assert.deepEqual(on({ name: 'X', found: spec }, SAT).open, [[540, 720]]);
  assert.deepEqual(on({ name: 'X', found: spec }, SUN).open, []);
  assert.deepEqual(on({ name: 'X', found: 'Mo-Fr 08:00-17:00' }, MON).open, [[480, 1020]]);
  assert.deepEqual(on({ name: 'X', found: ['Sa,Su 10:00-16:00'] }, SUN).open, [[600, 960]]);
});
check('anything on a website that cannot be read is not known, never half a week', () => {
  ['Mon-Fri 8 to 5', ['Mo-Fr 08:00-17:00', 'weekends by appointment'], {}, [{}], [{ dayOfWeek: 'Monday', opens: 'dawn', closes: 'dusk' }], 7, [null], [{ validFrom: '2026-12-24', dayOfWeek: 'Monday', opens: '08:00', closes: '12:00' }]]
    .forEach(found => assert.equal(on({ name: 'X', found }, MON).open, null, JSON.stringify(found)));
});
check('every row in the list reads as real hours', () => {
  ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', FRI, SAT, SUN].forEach(d => ['Ken\u2019s House of Pancakes', 'Basically Books', 'Byodo-In Temple', 'Polynesian Cultural Center'].forEach(n => {
    const h = on(n, d).open; assert.ok(h && h.every(([a, b]) => a >= 0 && b > a && b <= 1560), `${n} ${d}`);
  }));
});
check('open or closed right now, where the trip is', () => {
  const st = (h, hhmm) => { const r = H.status(h, H.clock(hhmm)); return r && `${r.open} ${r.says}`; };
  const day = { open: [[420, 660]] }, split = { open: [[480, 810], [1020, 1200]] };
  assert.equal(st(day, '06:59'), 'false Closed now, opens at 7am');
  assert.equal(st(day, '07:00'), 'true Open now, until 11am');
  assert.equal(st(day, '11:00'), 'false Closed for the day');
  assert.equal(st(split, '14:00'), 'false Closed now, opens at 5pm');
  assert.equal(st({ open: [] }, '12:00'), 'false Closed today');
  assert.equal(st({ open: [[0, 1440]] }, '23:59'), 'true Open now');
  assert.equal(st({ open: null }, '12:00'), null);
  const late = new Date('2027-01-02T09:30:00Z');
  assert.deepEqual(H.nowAt(TRIP, late), { iso: '2027-01-01', min: 1410 });
  // Somewhere else: the phone's own clock until the zone is known, and then that one.
  const kept = {}, away = { id: 'x', location: 'Port Aransas, TX' };
  globalThis.localStorage = { getItem: k => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = v; } };
  assert.equal(H.zoneOf(TRIP), 'Pacific/Honolulu'); assert.equal(H.zoneOf(away), '');
  const own = new Date(late.getTime() - late.getTimezoneOffset() * 60000);
  assert.deepEqual(H.nowAt(away, late), { iso: own.toISOString().slice(0, 10), min: own.getUTCHours() * 60 + own.getUTCMinutes() });
  assert.equal(H.keepZone(away, 'Not/AZone'), false); assert.equal(H.zoneOf(away), '');
  assert.equal(H.keepZone(away, 'America/Chicago'), true);
  assert.deepEqual(H.nowAt(away, late), { iso: '2027-01-02', min: 210 });
  assert.deepEqual(H.nowAt(away, new Date('2027-07-02T05:00:00Z')), { iso: '2027-07-02', min: 0 });   // summer time, and midnight is 0
  assert.equal(H.zoneOf({ ...away, location: 'Paris' }), '');   // moved somewhere else: looked up again
});
check('today and Saturday: what was missing is in the list', () => {
  const w = (place, d) => H.words(on(place, d));
  assert.equal(w('Rainbow Falls', SAT), 'Open 7am to 5:30pm'); assert.equal(w('Rainbow Falls', FRI), 'Usually 7am to 5:30pm');
  assert.equal(w('Pu\u2019uloa Petroglyphs', FRI), 'Open all day'); assert.equal(w('Punalu\u02bbu Black Sand Beach', FRI), 'Outdoors');
  const cafe = '16-586 Old Volcano Rd, Kea\u02bbau, HI';
  assert.equal(w({ name: 'Countryside Cafe', addr: cafe }, SAT), 'Open 7am to 7:30pm'); assert.equal(w("Countryside Cafe (Kea'au)", SAT), 'Open 7am to 7:30pm');
  assert.equal(w({ name: 'Countryside Cafe', addr: '87-1 Farrington Hwy, Wai\u02bbanae, HI' }, SAT), 'Hours not known');
  assert.equal(w('Wild Crafted Hawaii', SAT), 'About 7am to 1:30pm'); assert.equal(w('Wild Crafted Hawaii', FRI), 'Hours not known');
});
console.log(`\n${pass} of ${all} passed`);
