// assets/photo-file.js: what happens to a photo before it leaves the phone.
//
// A phone writes a lot into a photo besides the picture: where it was taken, to
// the metre, the exact device, sometimes a second hidden picture. This keeps
// the picture itself bit for bit, so it stays full size and full quality, and
// leaves the rest behind. The one thing it writes back is the date, so the
// photo lands on the right day here and in whatever app it is saved to later.
//
// Works on bytes only, so tools/photo-file.test.mjs can run it without a page.
(function (root) {
  'use strict';
  const P = {};

  // ── Reading ──────────────────────────────────────────────────────────────
  // The pieces a picture is drawn with: its tables, its size, and how it is cut up.
  const DRAWS = m => (m >= 0xc0 && m <= 0xcf && m !== 0xc8) || m === 0xdb || m === 0xdd;
  // Splits a JPEG into its header pieces and the picture, and finds where the
  // picture really ends: phones add things after it.
  function split(b) {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    const head = []; let i = 2;
    for (;;) {
      while (b[i] === 0xff && b[i + 1] === 0xff) i++;
      if (i + 4 > b.length || b[i] !== 0xff) return null;
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xda) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd9) || len < 2 || i + 2 + len > b.length) return null;
      head.push({ m, at: i, end: i + 2 + len }); i += 2 + len;
    }
    // Inside the picture ff is followed by 00 or a restart mark; anything else
    // is a real mark: another pass over the picture, or the end. A note can sit
    // between two passes too, and is left out there as well.
    const picture = []; let from = i;
    while (i < b.length - 1) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd9) { picture.push(b.subarray(from, i + 2)); return { head, picture }; }
      if (m === 0x00 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) { i += m === 0xff ? 1 : 2; continue; }
      const next = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
      if (!(DRAWS(m) || m === 0xda || m === 0xdc)) { picture.push(b.subarray(from, i)); from = next; }
      i = next;
    }
    return null;                      // cut off: half a photo
  }
  const starts = (b, at, s) => { for (let k = 0; k < s.length; k++) if (b[at + k] !== s.charCodeAt(k)) return false; return true; };

  // The date, its time zone, and which way up the picture goes.
  function notes(b, seg) {
    const out = { turn: 1, taken: null, zone: null }, t = seg.at + 10, dv = new DataView(b.buffer, b.byteOffset, b.byteLength), end = seg.end;
    const le = b[t] === 0x49;
    if (t + 8 > end || !(starts(b, t, 'II') || starts(b, t, 'MM'))) return out;
    const u16 = o => (o + 2 <= end ? dv.getUint16(o, le) : 0), u32 = o => (o + 4 <= end ? dv.getUint32(o, le) : 0);
    const text = (e, n) => { const len = u32(e + 4), o = len <= 4 ? e + 8 : t + u32(e + 8); if (len > 64 || o + len > end) return ''; let s = ''; for (let k = 0; k < Math.min(len, n); k++) s += String.fromCharCode(b[o + k]); return s; };
    const dir = (o, see) => { const n = u16(o); if (n > 500) return; for (let k = 0; k < n; k++) { const e = o + 2 + k * 12; if (e + 12 > end) return; see(u16(e), e); } };
    let sub = 0, plain = '';
    dir(t + u32(t + 4), (tag, e) => { if (tag === 0x0112) out.turn = u16(e + 8); else if (tag === 0x8769) sub = u32(e + 8); else if (tag === 0x0132) plain = text(e, 19); });
    let own = '';
    if (sub) dir(t + sub, (tag, e) => { if (tag === 0x9003) own = text(e, 19); else if (tag === 0x9011) { const z = text(e, 6); if (/^[+-]\d\d:\d\d$/.test(z)) out.zone = z; } });
    if (!(out.turn >= 1 && out.turn <= 8)) out.turn = 1;
    out.taken = P.date(own) || P.date(plain);
    return out;
  }
  // '2026:12:28 17:42:10' to '2026-12-28T17:42:10', if it is a real date.
  P.date = function (s) {
    const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(s || ''); if (!m) return null;
    const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    if (+m[1] < 1990 || d.getUTCMonth() !== m[2] - 1 || d.getUTCDate() !== +m[3] || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return null;
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  };

  // ── Writing ──────────────────────────────────────────────────────────────
  function note({ turn, taken, zone }) {
    if (turn === 1 && !taken) return new Uint8Array(0);
    const when = taken ? taken.replace(/-/g, ':').replace('T', ' ') + '\0' : '', off = taken && zone ? zone + '\0' : '';
    const u16 = n => [n & 255, n >> 8], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24], txt = s => [...s].map(c => c.charCodeAt(0));
    const main = [[...u16(0x0112), ...u16(3), ...u32(1), ...u16(turn), 0, 0]], sub = [], n1 = when ? 2 : 1, subAt = 8 + 2 + n1 * 12 + 4, n2 = off ? 2 : 1, data = subAt + 2 + n2 * 12 + 4;
    if (when) { main.push([...u16(0x8769), ...u16(4), ...u32(1), ...u32(subAt)]); sub.push([...u16(0x9003), ...u16(2), ...u32(20), ...u32(data)]); }
    if (off) sub.push([...u16(0x9011), ...u16(2), ...u32(7), ...u32(data + 20)]);
    const body = [...txt('Exif\0\0'), ...txt('II'), 42, 0, ...u32(8), ...u16(main.length), ...main.flat(), 0, 0, 0, 0, ...(when ? [...u16(sub.length), ...sub.flat(), 0, 0, 0, 0, ...txt(when), ...txt(off)] : [])];
    return new Uint8Array([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
  }
  // Returns { bytes, turn, taken }, or null if this is not a whole JPEG.
  P.clean = function (b) {
    const s = split(b); if (!s) return null;
    let about = { turn: 1, taken: null, zone: null };
    const exif = s.head.find(h => h.m === 0xe1 && starts(b, h.at + 4, 'Exif\0\0'));
    if (exif) { try { about = notes(b, exif); } catch (e) { /* a broken note is no note */ } }
    // Kept: what the picture is drawn with, its colours (ICC), and the mark some
    // programs leave about how colours are stored. The common opening mark
    // (JFIF) is written again, since a small second picture can hide in it.
    const jfif = s.head.find(h => h.m === 0xe0 && h.end - h.at >= 18 && starts(b, h.at + 4, 'JFIF\0'));
    const keep = s.head.filter(h => DRAWS(h.m) || (h.m === 0xee && h.end - h.at === 16 && starts(b, h.at + 4, 'Adobe')) || (h.m === 0xe2 && starts(b, h.at + 4, 'ICC_PROFILE\0')));
    const pieces = [new Uint8Array([0xff, 0xd8]), jfif ? new Uint8Array([0xff, 0xe0, 0, 16, ...b.subarray(jfif.at + 4, jfif.at + 16), 0, 0]) : new Uint8Array(0), note(about), ...keep.map(h => b.subarray(h.at, h.end)), ...s.picture];
    const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0)); let at = 0;
    pieces.forEach(p => { out.set(p, at); at += p.length; });
    return { bytes: out, turn: about.turn, taken: about.taken };
  };

  let table = null;
  P.crc = function (b) {
    if (!table) table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n >>> 0; });
    let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  P.hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

  if (typeof module !== 'undefined' && module.exports) module.exports = P; else root.PhotoFile = P;
})(this);
