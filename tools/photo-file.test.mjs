// Takes made-up photos apart the way the album does before one leaves a phone.
// Run: node tools/photo-file.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { plainJpeg } from '../album/src/index.js';
const P = createRequire(import.meta.url)('../assets/photo-file.js');
let passed = 0, failed = 0;
const ok = (c, n, d) => { if (c) passed++; else { failed++; console.log('✗ ' + n + (d === undefined ? '' : ' ' + JSON.stringify(d))); } };
const read = n => new Uint8Array(readFileSync(new URL(`./photos/${n}.jpg`, import.meta.url)));
const has = (b, s) => Buffer.from(b).includes(s);

const raw = read('phone'), one = P.clean(raw);
ok(has(raw, 'SECRETXMP') && (has(raw, Buffer.from([0x25, 0x88])) || has(raw, Buffer.from([0x88, 0x25]))) && !plainJpeg(raw), 'the test photo really holds a place');
ok(one && one.taken === '2026-12-28T17:42:10' && one.turn === 6, 'reads when it was taken and which way up', one && [one.taken, one.turn]);
ok(!/SECRET|Madeup|Phone 9|GPS/.test(Buffer.from(one.bytes).toString('latin1')), 'no place, device, comment or second picture is left');
ok(!has(one.bytes, Buffer.from([0x25, 0x88, 4, 0])) && !has(one.bytes, Buffer.from([0x88, 0x25, 0, 4])), 'nor the tag for a place');
ok(has(one.bytes, 'ICC_PROFILE') && has(one.bytes, '2026:12:28 17:42:10') && has(one.bytes, '-10:00'), 'its colours and its date stay');
ok(plainJpeg(one.bytes), 'and the server takes it');
{ const scan = b => { const i = Buffer.from(b).indexOf(Buffer.from([0xff, 0xda])); return Buffer.from(b).subarray(i); };
  ok(scan(raw).subarray(0, scan(one.bytes).length).equals(scan(one.bytes)), 'the picture itself is the same, bit for bit'); }
const two = P.clean(one.bytes); ok(two.taken === one.taken && two.turn === 6 && Buffer.from(two.bytes).equals(Buffer.from(one.bytes)), 'cleaning twice changes nothing');

for (const n of ['plain', 'passes']) { const c = P.clean(read(n)); ok(c && c.taken === null && c.turn === 1 && plainJpeg(c.bytes) && c.bytes.length === read(n).length, `${n}: nothing to take out, nothing lost`); }
ok(P.clean(raw.subarray(0, 900)) === null && P.clean(read('plain').subarray(0, -40)) === null, 'half a photo is not a photo');
ok(P.clean(new Uint8Array(500)) === null && P.clean(new TextEncoder().encode('<svg onload=x>')) === null && P.clean(new Uint8Array(0)) === null, 'nor is something else');
// Any damage at all ends in an answer, never a page that hangs or throws.
for (let i = 0; i < 4000; i++) { const b = raw.slice(); for (let k = 0; k < 4; k++) b[Math.floor((i * 7919 + k * 104729) % 1400)] = (i * 31 + k * 17) & 255; try { P.clean(b); } catch (e) { ok(false, 'throws on a damaged photo', String(e)); break; } }

ok(P.date('2026:02:30 10:00:00') === null && P.date('0000:00:00 00:00:00') === null && P.date('2026:12:28 24:00:00') === null && P.date('') === null, 'a date that cannot be is no date');
ok(P.crc(raw) === crc32(raw) && P.crc(new Uint8Array(0)) === 0, 'the checksum matches');

const put = (b, at, seg) => { const o = new Uint8Array(b.length + seg.length); o.set(b.subarray(0, at)); o.set(seg, at); o.set(b.subarray(at), at + seg.length); return o; };
const seg = (m, s) => { const d = Buffer.from(s, 'latin1'); return new Uint8Array([0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d]); };
const plain = read('plain');
ok([['an XMP note', seg(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x/>')], ['a long note', seg(0xe1, 'Exif\0\0' + 'x'.repeat(300))], ['a place', seg(0xe1, 'Exif\0\0II*\0\x25\x88')], ['a comment', seg(0xfe, 'hi')], ['a second picture', seg(0xe2, 'MPF\0')], ['Photoshop notes', seg(0xed, 'Photoshop 3.0\0')]].every(([, s]) => !plainJpeg(put(plain, 2, s))) && plainJpeg(plain), 'the server refuses what should have been taken out');
// The places in a photo where a note can sit besides its header.
{ const pic = read('passes'), marks = []; for (let i = 2; i < pic.length - 1; i++) if (pic[i] === 0xff && pic[i + 1] === 0xda) marks.push(i);
  const same = b => { const c = P.clean(b); return c && Buffer.from(c.bytes).equals(Buffer.from(P.clean(pic).bytes)); };
  ok(marks.length > 1 && same(put(pic, marks[1], seg(0xe1, 'Exif\0\0SECRET'))) && same(put(pic, marks[1], seg(0xfe, 'SECRET'))) && same(put(pic, pic.length - 2, seg(0xe1, 'Exif\0\0SECRET'))), 'a note between two passes over the picture, or just before its end, goes too'); }
{ const bare = put(plain, 2, new Uint8Array(0)), old = plain[2] === 0xff && plain[3] === 0xe0 ? 4 + ((plain[4] << 8) | plain[5]) : 2, b = new Uint8Array([...bare.subarray(0, 2), ...seg(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02' + 'SECRETSECRET'), ...bare.subarray(old)]), c = P.clean(b);
  ok(!plainJpeg(b) && c && !has(c.bytes, 'SECRET') && plainJpeg(c.bytes), 'a small second picture in the opening mark goes'); }
{ const c = P.clean(put(plain, 2, seg(0xee, 'SECRET words'))), adobe = put(plain, 2, seg(0xee, 'Adobe\0d\0\0\0\0\x01')); ok(!plainJpeg(put(plain, 2, seg(0xee, 'SECRET words'))) && !has(c.bytes, 'SECRET') && has(P.clean(adobe).bytes, 'Adobe') && plainJpeg(P.clean(adobe).bytes), 'the mark about colours stays only when it is just that'); }
console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
