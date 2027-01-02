// Call buttons dial what was typed, and outside links open in a new tab.
//
//   node tools/links.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { tel, inHawaii } = require('../assets/places.js');
const { linked, rich } = require('../assets/safe.js');
const HI = { location: 'Oahu, Hawaii' }, TX = { location: 'Port Aransas, TX' };
assert.ok(inHawaii(HI) && !inHawaii(TX));

// ── Phone numbers, as people type them ───────────────────────────────────
const SAME = 'tel:+18085550123';
for (const t of ['(808) 555-0123', '808-555-0123', '808.555.0123', '808 555 0123', '8085550123', '1-808-555-0123', '+1 808 555 0123', '+1 (808) 555-0123', '+18085550123',
  ' 808–555–0123 ', '808‑555‑0123', 'tel:+1-808-555-0123', 'Call 808-555-0123', '808-555-0123 (ask for the back room)', '808-555-0123 or 808-555-0199', '808-555-0123 / 808-555-0199', '８０８-555-0123']) assert.equal(tel(t, TX), SAME, t);
for (const t of ['808-555-0123 ext. 45', '808-555-0123 x45', '(808) 555-0123, extension 45', '808-555-0123 #45']) assert.equal(tel(t, TX), `${SAME},45`, t);
assert.equal(tel('808-555-POKE', TX), 'tel:+18085557653');
assert.equal(tel('1-800-FLOWERS', TX), 'tel:+18003569377');
// Hawaii has one area code, so there a number can do without it.
assert.equal(tel('555-0123', HI), SAME);
assert.equal(tel('555-0123', TX), '');
// Other countries.
assert.equal(tel('+81 3-1234-5678', TX), 'tel:+81312345678');
assert.equal(tel('+44 20 7946 0123', HI), 'tel:+442079460123');
assert.equal(tel('011 81 3 1234 5678', HI), 'tel:+81312345678');
// Not a number anyone can call: no button.
for (const t of ['', ' ', null, undefined, 'n/a', 'none', 'ask Mom', '808', '808-555-012', '808-555-01234', '000-000-0000', '123-456-7890', '12', '+', '+1 555', '$20', '11:00-22:00', '2027-01-01', 'https://example.com',
  'javascript:alert(1)', '"><img src=x>', {}, []]) assert.equal(tel(t, HI), '', String(t));
for (const t of ['808-555-0123"><b>', "808-555-0123' onclick='x"]) assert.match(tel(t, HI), /^tel:\+\d+(,\d+)?$/);

// ── Web addresses in what people write ───────────────────────────────────
const to = html => [...html.matchAll(/<a href="([^"]*)" target="_blank" rel="noopener"[^>]*>([^<]*)<\/a>/g)].map(m => m[1]);
const words = html => html.replace(/<[^>]*>/g, '');
for (const [t, want] of [
  ['Book at https://example.com/a?b=1&c=2.', ['https://example.com/a?b=1&amp;c=2']],
  ['See www.example.com, then eat', ['https://www.example.com']],
  ['(https://example.com/x_(y)) and http://b.example', ['https://example.com/x_(y)', 'http://b.example']],
  ['https://example.com/a\nhttps://example.com/b', ['https://example.com/a', 'https://example.com/b']],
  ['no links here: 5.30 pm, a.m. and e.g. this', []],
  ['https:// nothing', []], ['javascript:alert(1)', []], ['mail me@www.', []], ['', []], [null, []],
]) {
  assert.deepEqual(to(linked(t)), want, String(t));
  assert.equal(words(linked(t)), String(t ?? '').replace(/&/g, '&amp;'), `the words stay as written: ${t}`);
}
const nasty = linked('<img src=x onerror=alert(1)> https://e.com/"onmouseover="alert(1) <b>https://e.com/<i>');
assert.ok(!/<(?!\/?a\b)/.test(nasty) && !/"\s*onmouseover/.test(nasty), nasty);
// The same in a list item, with the tags the packing list uses left alone.
assert.equal(rich('<strong>Sunscreen</strong> &amp; hats'), '<strong>Sunscreen</strong> &amp; hats');
assert.deepEqual(to(rich('<b>Tickets</b> https://example.com/a?b=1&amp;c=2')), ['https://example.com/a?b=1&amp;c=2']);

// ── Every outside link opens in a new tab ────────────────────────────────
// The app's own pages open in place, and a phone number or a mail has no tab.
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const scripts = fs.readdirSync(path.join(ROOT, 'assets')).filter(f => f.endsWith('.js')).map(f => `assets/${f}`);
const PLAIN = /^(?:#|tel:|sms:|mailto:|[\w-]+\.html(?:[?#]|$)|\$\{escAttr\(flightsHref\(\)\)\}|\$\{escAttr\(eff\.tel\)\}|tel:\$\{|' \+ it\.href \+ ')/;   // the last is the bar at the bottom (assets/phone.js)
let seen = 0;
for (const f of [...pages, ...scripts]) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const code = src.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const [tag, attrs] of code.matchAll(/<a\s((?:\$\{(?:[^{}]|\{[^{}]*\})*\}|"(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^"])*"|[^">])*)>/g)) {
    const href = (/\bhref="((?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^"])*)"/.exec(attrs) || [])[1];
    const tab = /\btarget="_blank"/.test(attrs);
    if (tab) { seen++; assert.match(attrs, /\brel="noopener( noreferrer)?"/, `${f}: a new tab without rel="noopener": ${tag.slice(0, 140)}`); }
    if (href !== undefined && !tab) assert.match(href, PLAIN, `${f}: does this go outside the app? Give it target="_blank" rel="noopener": ${tag.slice(0, 140)}`);
  }
  // Made in code: a target goes with a rel.
  const targets = (code.match(/\.target = '_blank'/g) || []).length, rels = (code.match(/\.rel = 'noopener'/g) || []).length;
  assert.equal(targets, rels, `${f}: .target = '_blank' needs .rel = 'noopener' beside it`);
  assert.ok(!/window\.open\(/.test(code), `${f}: window.open is stopped by pop-up blockers; use a link`);
  // The map library puts a link to itself on every map, which opens in place.
  const maps = (code.match(/\bL\.map\(/g) || []).length, credits = (code.match(/attributionControl\.setPrefix\(/g) || []).length;
  assert.equal(maps, credits, `${f}: give each map its own attributionControl.setPrefix`);
}
assert.ok(seen > 10);
console.log('links: all good');
