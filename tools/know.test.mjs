// The need-to-knows for a place. Run: node tools/know.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), K = require('../assets/know.js');
const HI = { location: 'Oahu, HI' };
let pass = 0, all = 0;
const check = (name, f) => { all++; try { f(); pass++; console.log(`  ok  ${name}`); } catch (e) { console.log(`  FAIL ${name}: ${e.message}`); process.exitCode = 1; } };

check('found however the name is spelled', () => {
  ['Pu\u02bbuloa Petroglyphs', 'Pu\u2019uloa Petroglyphs', "pu'uloa petroglyphs"].forEach(name => assert.match(K.about({ name }, HI).notes[0], /volcano park/, name));
});
check('nothing for a place it does not know, or on a trip somewhere else', () => {
  assert.deepEqual(K.about({ name: 'Lunch truck' }, HI), {}); assert.deepEqual(K.about(null, HI), {});
  assert.deepEqual(K.about({ name: 'Rainbow Falls' }, { location: 'Denver, CO' }), {});
});
check('never another branch', () => {
  assert.deepEqual(K.about({ name: 'Countryside Cafe', addr: '87-1 Farrington Hwy, Wai\u02bbanae, HI' }, HI), {});
  assert.deepEqual(K.about({ name: 'Countryside Cafe' }, HI), {});
  assert.equal(K.about({ name: 'Countryside Cafe', addr: "16-586 Old Volcano Road, Kea'au, HI" }, HI).phone, '808-731-4880');
});
check('every row is whole: real phone numbers, short lines, no links', () => K.all.forEach(([names, x]) => {
  if (x.phone) assert.match(x.phone, /^\d{3}-\d{3}-\d{4}$/, names[0]);
  (x.notes || []).forEach(n => { assert.ok(n.length < 130, n); assert.doesNotMatch(n, /https?:|[<>\u2013\u2014]/, n); });
}));
console.log(`\n${pass} of ${all} passed`);
