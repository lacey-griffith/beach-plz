// Draws a screen of the made-up trip at iPhone size, for when no browser is at hand.
//   node <repo>/tools/theme-screens/draw.mjs <theme> <screen> <out.html> [--empty] [--width=1300] [--css="extra styles"]
//   python3 <repo>/tools/theme-screens/draw.py <out.html> <out.png>
// It is the page's own markup and styles through a print engine, not a screenshot:
// good for colour, type and balance, not for exact spacing or movement. Say so
// under any picture that is made with it.
import { writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { open, SCREENS, REPO, EMPTY, FULL, sleep } from './trip.mjs';
import { Page, sheets, media } from './styles.mjs';
const [theme, screen = 'day', out = 'screen.html'] = process.argv.slice(2).filter(a => a[0] !== '-'), W = +(process.argv.find(a => a.startsWith('--width=')) || '=390').split('=')[1], H = 844;
const day = process.argv.includes('--empty') ? EMPTY : FULL, page = await open(theme, { day, width: W }), { d } = page;
if (!(screen in SCREENS)) { console.error('Screens: ' + Object.keys(SCREENS).join(' ')); process.exit(2); }
if (SCREENS[screen]) { page.run(SCREENS[screen]); await sleep(350); }
const T = JSON.parse(page.run(`JSON.stringify(THEMES['${theme}'])`)), raw = sheets(d), P = new Page(d, raw, W);
d.querySelectorAll('.cc-wrap .cc-col').forEach(c => { if (c.dataset.dayId !== day) c.remove(); });
// The print engine knows no currentColor in svg, no form controls and no media sizes, so those are settled here.
const css = c => `rgba(${c.slice(0, 3).map(Math.round)},${c[3]})`;
d.querySelectorAll('svg').forEach(v => {
  const ink = css(P.color(v)), set = (k, x) => x && !v.getAttribute(k) && v.setAttribute(k, /current/i.test(x) ? ink : x);
  for (const e of [v, ...v.querySelectorAll('*')]) {
    for (const k of ['stroke', 'fill']) if (/currentcolor/i.test(e.getAttribute(k) || '')) e.setAttribute(k, ink);
    const f = (e.getAttribute('style') || '').match(/fill:\s*(var\([^)]*\))/); if (f) { e.setAttribute('fill', P.sub(f[1], e)); e.removeAttribute('style'); }
  }
  for (const k of ['stroke', 'fill', 'stroke-width']) set(k, P.get(v, k));
});
const text = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const swap = (el, tag, html) => { const n = d.createElement(tag); for (const a of el.attributes) n.setAttribute(a.name, a.value); if (html === undefined) while (el.firstChild) n.appendChild(el.firstChild); else n.innerHTML = html; el.replaceWith(n); };
d.querySelectorAll('.cc-day-jump, .cv-wish, .day-wish').forEach(e => e.remove());
d.querySelectorAll('input:not([type=checkbox]):not([type=color]), textarea').forEach(i => swap(i, i.tagName === 'TEXTAREA' ? 'x-area' : 'x-input', i.value ? text(i.value) : `<span style="color:${P.sub(P.own(i, 'placeholder').color || 'var(--muted)', i)}">${text(i.placeholder)}</span>`));
d.querySelectorAll('select').forEach(i => swap(i, 'x-select', `<span style="flex:1">${text(i.selectedOptions[0]?.textContent || '')}</span><svg width="10" height="7" viewBox="0 0 10 7"><path d="M1 1l4 5 4-5" fill="none" stroke="${css(P.color(i))}" stroke-width="2"/></svg>`));
d.querySelectorAll('button').forEach(b => swap(b, 'x-button'));
d.querySelectorAll('input[type=checkbox]').forEach(i => { const n = d.createElement('div'); n.className = 'x-tick' + (i.checked ? ' on' : ''); n.textContent = i.checked ? '✓' : ''; i.replaceWith(n); });
d.querySelectorAll('.cc-card').forEach(c => { const m = c.querySelector('.cc-menu-btn'); if (m) c.querySelector('.cc-body').appendChild(m); });
d.querySelectorAll('.cc-who').forEach(w => w.setAttribute('style', '--n:' + w.children.length));
d.querySelectorAll('img').forEach(i => i.removeAttribute('loading'));
d.querySelectorAll('style, link, script, meta[name=viewport]').forEach(e => e.remove());

const fits = media(W);
const flat = s => { let o = '', i = 0; for (;;) { const k = s.indexOf('@media', i); if (k < 0) return o + s.slice(i); o += s.slice(i, k); const b = s.indexOf('{', k); let n = 1, e = b + 1; while (n) { const c = s[e++]; if (c === '{') n++; if (c === '}') n--; } const q = s.slice(k + 6, b).trim(); if (fits(q) && !/no-preference/.test(q)) o += flat(s.slice(b + 1, e - 1)); i = e; } };
let style = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import url\('[^']*'\);/g, '').replace(/env\([^)]*\)/g, '0px').replace(/100vh/g, H + 'px')
  .replace(/(\d+)vh/g, (_, n) => n * H / 100 + 'px').replace(/(\d+)vw/g, (_, n) => n * W / 100 + 'px')
  .replace(/inset: *([^;}]+)/g, (_, v) => { const [t, r = t, b = t, l = r] = v.trim().split(/\s+/); return `top:${t};right:${r};bottom:${b};left:${l}`; });
style = flat(style).split('input:not([type=checkbox]):not([type=radio]):not([type=color])').join('x-input').replace(/min-height: *(36|40|44)px/g, 'height:$1px');
for (const [tag, x] of [['button', 'x-button'], ['input', 'x-input'], ['textarea', 'x-area'], ['select', 'x-select']]) style = style.replace(new RegExp(`(?<![-.\\w#])${tag}(?![-\\w]${tag === 'input' ? '|[:\\[]' : ''})`, 'g'), x);
style = style.replace(/::placeholder/g, '.x-none').replace(/x-select[^{}]*\{[^{}]*appearance: none;[^{}]*\}/g, '');
// The theme's own fonts, from @fontsource in the folder this runs in.
const fonts = [...(T.fontImport + '&').matchAll(/family=([^:&]+)(?::([^&]*))?&/g)].map(([, f, axes = '']) => [f.replace(/\+/g, ' '), [...new Set(axes.match(/\b[1-9]00\b/g) || ['400'])]]);
const faces = fonts.flatMap(([f, ws]) => ws.map(w => {
  const slug = f.toLowerCase().replace(/ /g, '-'), file = path.join(process.cwd(), `node_modules/@fontsource/${slug}/files/${slug}-latin-${w}-normal.woff2`);
  if (!existsSync(file)) { console.error(`No ${f} ${w} here. Get it with: npm install @fontsource/${slug}`); return ''; }
  return `@font-face{font-family:'${f}';font-weight:${w};src:url('${pathToFileURL(file)}')}`;
})).join('');
const tag = d.createElement('style');
tag.textContent = 'x-button{display:inline-flex;align-items:center;justify-content:center;text-align:center}x-input,x-select{display:flex;align-items:center;white-space:nowrap;overflow:hidden;min-width:0}x-area{display:block}' + faces + style + `
@page{size:${W}px 3000px;margin:0} [hidden]{display:none!important}
html{background-color:${T.bodyBgColor};background-image:${T.bodyBg};background-size:100% ${H}px;background-repeat:no-repeat} body{display:block!important;background:none!important}
[class^="ambient-layer"]{position:static!important;overflow:visible!important} [class^="ambient-layer"]>*{z-index:-1!important}
.modal-overlay,.tpicker,.sheet-overlay,.cl-sheet-overlay,.trips-home,.login-gate,.tmap{bottom:auto!important;height:${H}px!important} .sheet{top:${H - 560}px!important;height:560px;bottom:auto!important}
.bar{position:absolute!important;top:${H - 58}px!important;bottom:auto!important} .fab{display:none!important}
.av{flex:none}.cc-who{width:calc(24px + 20px * (var(--n,1) - 1))!important}.ideas-below .ac-left{flex:none!important;width:190px!important}
.x-tick{flex:none;width:20px;height:20px;box-sizing:border-box;border:1.5px solid ${T.scheme === 'dark' ? '#8a8a8e' : '#767676'};border-radius:4px;background:${T.scheme === 'dark' ? '#2a2a2c' : '#fff'};color:#fff;font-size:14px;line-height:17px;text-align:center}.x-tick.on{background:var(--teal);border-color:var(--line)}
${(process.argv.find(a => a.startsWith('--css=')) || '').slice(6)}`;
d.head.appendChild(tag);
writeFileSync(out, '<!DOCTYPE html>' + d.documentElement.outerHTML.replace(/(src=|url\(['"]?)"?assets\//g, m => m.replace('assets/', pathToFileURL(path.join(REPO, 'assets')) + '/')));
process.exit(0);
