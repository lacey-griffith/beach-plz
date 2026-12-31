// Every word and icon, on every screen, against everything that can be behind it.
// Run from a folder that has jsdom:  node <repo>/tools/theme-screens/check.mjs <theme> [width] [--forced] [--only=screen]
//   --forced  also counts hover, focus and pressed styles
// tools/themes.test.mjs is the quick one and runs with the other checks. This one
// sees what that cannot: words sitting straight on the page, and stacked layers.
import { open, SCREENS, sleep } from './trip.mjs';
import { Page, sheets, color, over, ratio } from './styles.mjs';
const [theme = 'ocean', w] = process.argv.slice(2).filter(a => a[0] !== '-'), width = +(w || 390);
const flag = n => process.argv.find(a => a.startsWith('--' + n)), only = (flag('only') || '').split('=')[1];
const ART = [[0, 0, 0, .5], [255, 255, 255, .5]];   // whatever artwork may drift behind
const found = new Map(); let tried = 0, low = { r: 99 };
const pictures = new Set();
const label = e => { const c = (typeof e.className === 'string' ? e.className : e.getAttribute('class') || '').trim(), p = e.parentElement; return (e.id && '#' + e.id) + e.tagName.toLowerCase() + (c ? '.' + c.split(/\s+/).join('.') : ` in .${(p?.className || p?.tagName || '').toString().trim().split(/\s+/).join('.')}`); };
for (const [name, js] of Object.entries(SCREENS)) {
  if (only && name !== only) continue;
  const page = await open(theme, { width });
  try { if (js) { page.run(js); await sleep(300); } } catch (e) { console.log(`could not open ${name}: ${e.message}`); }
  if (page.errors.length) console.log(`${name}: ${page.errors[0]}`);
  const P = new Page(page.d, sheets(page.d), width, { force: flag('forced') ? /:(hover|active|focus)/ : null });
  for (const e of page.d.querySelectorAll('*')) { const o = P.own(e), v = P.sub([o.background, o['background-image']].join(' '), e); if (/url\((?!['"]?data:)/.test(v)) pictures.add(label(e)); }
  const test = (e, ink, kind, need, words) => {
    if (!ink || !ink[3]) return; tried++;
    let worst = 99; const o = P.opacity(e);
    for (const b of P.behind(e, ART).cols) { const B = over(b, [0, 0, 0, 1]); worst = Math.min(worst, ratio(over([ink[0], ink[1], ink[2], ink[3] * o], B), B)); }
    if (worst - need < low.r - low.need || low.r === 99) low = { r: worst, need, what: label(e), words: words.slice(0, 30), name };
    if (worst >= need) return;
    const k = `${label(e)} ${kind}`, f = found.get(k) || { worst: 99, on: new Set() }; f.on.add(name); f.worst = Math.min(f.worst, worst); f.need = need; f.words = words.slice(0, 30); found.set(k, f);
  };
  for (const e of page.d.body.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|OPTION|DEFS)$/.test(e.tagName) || (e.closest('svg') && e.tagName !== 'svg') || e.closest('[disabled],.locked,.taken') || P.hidden(e)) continue;
    const words = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim()).join(' ').trim();
    if (words && e.tagName !== 'TEXTAREA' && words !== ':' && !/^[\p{Extended_Pictographic}\uFE0F\s]+$/u.test(words)) { const px = parseFloat(P.get(e, 'font-size')) || 13, big = px >= 24 || (px >= 18.66 && +P.get(e, 'font-weight') >= 700); test(e, P.color(e), 'words', big ? 3 : 4.5, words); }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !/checkbox|color|radio|hidden|file/.test(e.type) && !e.classList.contains('cc-day-jump')) {
      test(e, P.color(e), 'typed words', 4.5, e.value || '');
      if (e.placeholder) { const c = P.own(e, 'placeholder').color; test(e, c ? color(P.sub(c, e)) : P.color(e), 'hint', 4.5, e.placeholder); }
    }
    if (e.tagName === 'svg' && /currentcolor/i.test(['stroke', 'fill'].flatMap(k => [e.getAttribute(k), P.get(e, k)]).join(' '))) test(e, P.color(e), 'icon', 3, '');
  }
  page.close();
}
for (const [k, f] of [...found].sort((a, b) => a[1].worst - b[1].worst)) console.log(`${f.worst.toFixed(2)} (needs ${f.need})  ${k}  "${f.words}"  on ${[...f.on].slice(0, 4).join(', ')}`);
if (pictures.size) console.log(`Look at these yourself, a picture is behind them: ${[...pictures].join(', ')}`);
console.log(`Closest to its limit: ${low.r.toFixed(2)} (needs ${low.need})  ${low.what}  "${low.words}"  on ${low.name}`);
console.log(`${theme} at ${width}: ${tried} looked at, ${found.size} kinds too faint`);
process.exit(found.size ? 1 : 0);
