// Can every theme be read? Run: node tools/themes.test.mjs [theme]
//
// Reads the themes and the styles out of index.html and the stylesheets it
// links, with nothing to install. The Witchy theme once shipped with dark red
// words on dark purple: its "-d" shades were made darker, as they are in Ocean,
// when on a dark page the readable shade is the light one. This stops that.
//
//   1. a theme sets every colour, so none is left over from a light theme
//   2. words reach 4.5 to 1 on every surface, white does on every fill, and
//      lines reach 3 to 1 (WCAG AA). A see-through surface is measured over
//      the page's own colours and over pure black and white, because any
//      artwork can drift behind it
//   3. the styles keep to the jobs in the note above THEMES
import { readFileSync } from 'node:fs';
const ROOT = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, ROOT), 'utf8');
const only = process.argv.slice(2).find(a => a[0] !== '-');
let pass = 0, fail = 0;
const check = (ok, words) => { if (ok) pass++; else { fail++; process.exitCode = 1; console.log('  FAIL ' + words); } };

// ── reading ──────────────────────────────────────────────────────
const html = read('index.html');
const from = html.indexOf('const THEMES = {'), THEMES = new Function(html.slice(from, html.indexOf('const DEFAULT_THEME', from)) + 'return THEMES')();
const style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
const linked = [...html.matchAll(/<link rel="stylesheet" href="(assets\/[^"]+)"/g)].map(m => m[1]);
const plain = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const props = body => {
  const out = []; let cur = '', deep = 0;
  for (const c of body + ';') { if (c === '(') deep++; if (c === ')') deep--; if (c === ';' && !deep) { const k = cur.indexOf(':'); if (k > 0) out.push([cur.slice(0, k).trim(), cur.slice(k + 1).trim()]); cur = ''; } else cur += c; }
  return out;
};
const rules = css => [...plain(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].split(';').pop().trim().replace(/\s+/g, ' '), body: props(m[2]) }));
const page = rules(style).filter(r => !/^(from|to|[\d.%, ]+)$/.test(r.sel));
const base = Object.fromEntries(page.find(r => r.sel === ':root').body);
const DEFAULT = html.match(/const DEFAULT_THEME = '(\w+)'/)[1];

// ── colour ───────────────────────────────────────────────────────
const parse = s => {
  if (s[0] === '#') { const h = s.length < 6 ? [...s.slice(1)].map(c => c + c).join('') : s.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6), 16) / 255 : 1); }
  const n = s.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n[3] ?? 1];
};
const colours = v => (String(v).match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) || []).map(parse);
const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
const light = c => c.slice(0, 3).reduce((t, v, i) => { v /= 255; return t + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
const ratio = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const WHITE = [255, 255, 255, 1], BLACK = [0, 0, 0, 1];

// ── 1 and 2: each theme ──────────────────────────────────────────
const WORDS = ['--text', '--muted', '--ocean-d', '--coral-d', '--amber-d', '--berry-d', '--green-d', '--blue-d', '--slate-d'];
const FILLS = ['--ocean', '--ocean-l', '--fill-d', '--teal', '--teal-hover'];
const SURFACES = ['--white', '--sand', '--sand-d', '--sky-l', '--mint-l', '--btn-white', '--card', '--surface', '--surface-strong', '--card-glass-grad', '--col-body-grad', '--modal-bg', '--safety-bg'];
const INSETS = ['--input-glass', '--pick-glass'];   // lie on a surface, never on the page itself
const TINTS = ['coral', 'amber', 'berry', 'green', 'blue', 'slate'];
const NOT_THEMED = /^--(font-|sidebar-w|active-c|lacey-|nicole-|bar-)/;
// Ocean's own weak spots, as they were when this check was written: its glass is
// thin, and its lightest green is a shade too light for white. Each number is the
// contrast it had. It may get better and never worse. Add nothing for a new theme.
const KNOWN = { ocean: {
    '--text on --surface': 4.44, '--text on --col-body-grad': 1.74, '--muted on --sand-d': 4.34, '--muted on --card': 4.18, '--muted on --surface': 1.86,
    '--muted on --surface-strong': 3.72, '--muted on --card-glass-grad': 3.3, '--muted on --col-body-grad': 1.36, '--muted on --modal-bg': 2.31,
    '--muted on --pick-glass': 4.41, '--ocean-d on --surface': 2.47, '--ocean-d on --card-glass-grad': 4.4, '--ocean-d on --col-body-grad': 1.02,
    '--ocean-d on --modal-bg': 3.07, '--coral-d on --card': 4.42, '--coral-d on --surface': 1.96, '--coral-d on --surface-strong': 3.94,
    '--coral-d on --card-glass-grad': 3.5, '--coral-d on --col-body-grad': 1.29, '--coral-d on --modal-bg': 2.44, '--amber-d on --card': 4.41,
    '--amber-d on --surface': 1.96, '--amber-d on --surface-strong': 3.92, '--amber-d on --card-glass-grad': 3.48, '--amber-d on --col-body-grad': 1.3,
    '--amber-d on --modal-bg': 2.43, '--berry-d on --surface': 2.14, '--berry-d on --surface-strong': 4.3, '--berry-d on --card-glass-grad': 3.81,
    '--berry-d on --col-body-grad': 1.18, '--berry-d on --modal-bg': 2.66, '--green-d on --surface': 2.13, '--green-d on --surface-strong': 4.26,
    '--green-d on --card-glass-grad': 3.78, '--green-d on --col-body-grad': 1.19, '--green-d on --modal-bg': 2.64, '--blue-d on --card': 4.49,
    '--blue-d on --surface': 1.99, '--blue-d on --surface-strong': 4, '--blue-d on --card-glass-grad': 3.55, '--blue-d on --col-body-grad': 1.27,
    '--blue-d on --modal-bg': 2.48, '--slate-d on --surface': 3.27, '--slate-d on --col-body-grad': 1.28, '--slate-d on --modal-bg': 4.06,
    'white on a chip on --ocean': 3.8, 'white on --ocean-l': 4.36, 'white on a chip on --ocean-l': 3.32, '--pop on --ocean-l': 3.77, 'white on a chip on --teal': 3.79,
    'white on a chip on --teal-hover': 4.47, '--hdr-ink on --hdr-bg': 4.36, '--hdr-ink on a chip on --hdr-bg': 3.32, '--line on --modal-bg': 2.15,
  },
};

const all = { ...base, ...THEMES[DEFAULT].colors };
const HEADER = ['--hdr-bg', '--hdr-ink'];
const needed = Object.keys(all).filter(k => !NOT_THEMED.test(k));
check([...WORDS, ...FILLS, ...SURFACES, ...INSETS, ...HEADER, '--line', '--pop'].every(k => k in all), 'the page\'s own :root is missing a colour the note above THEMES names');
const seen = {};
for (const t of Object.values(THEMES)) {
  if (only && t.id !== only) continue;
  const c = { ...all, ...t.colors }, known = KNOWN[t.id] || {}, mine = (seen[t.id] = {});
  if (t.id !== DEFAULT) check(needed.every(k => k in t.colors), `${t.id} leaves out ${needed.filter(k => !(k in t.colors)).join(' ')}`);
  check(Object.keys(t.colors).every(k => k in all), `${t.id} sets a colour nothing uses: ${Object.keys(t.colors).filter(k => !(k in all)).join(' ')}`);
  check(['light', 'dark'].includes(t.scheme) && t.bodyBg && t.bodyBgColor && t.fontHeading && t.fontBody && t.fontImport, `${t.id} needs scheme, bodyBg, bodyBgColor, fontHeading, fontBody and fontImport`);
  check((light(colours(c['--white'])[0]) < .18) === (t.scheme === 'dark'), `${t.id}: scheme says ${t.scheme}, and its --white is not`);
  const need = (what, fg, bgs, min) => {
    const worst = Math.min(...bgs.map(b => ratio(over(fg, b), b)));
    if (worst < min) mine[what] = Math.floor(worst * 100) / 100;
    check(worst >= min || known[what] !== undefined && worst >= known[what], `${t.id}: ${what} is ${worst.toFixed(2)} to 1, and needs ${min}`);
  };
  const behind = [...colours(t.bodyBg + t.bodyBgColor).filter(x => x[3] === 1), WHITE, BLACK];
  const on = name => colours(c[name]).flatMap(x => x[3] === 1 ? [x] : behind.map(b => over(x, b)));
  if ([...WORDS, ...FILLS, ...SURFACES, ...INSETS, '--line', '--pop'].some(k => !colours(c[k]).length)) continue;   // said above
  const solid = ['--white', '--modal-bg'].flatMap(on);
  const inset = name => colours(c[name]).flatMap(x => solid.map(b => over(x, b)));
  for (const w of WORDS) {
    const fg = colours(c[w])[0];
    for (const s of SURFACES) need(`${w} on ${s}`, fg, on(s), 4.5);
    for (const s of INSETS) need(`${w} on ${s}`, fg, inset(s), 4.5);
  }
  for (const n of TINTS) for (const w of ['--text', `--${n}-d`]) need(`${w} on --${n}-bg`, colours(c[w])[0], on(`--${n}-bg`), 4.5);
  for (const f of FILLS) {
    need(`white on ${f}`, WHITE, on(f), 4.5);
    need(`white on a chip on ${f}`, WHITE, on(f).map(b => over([255, 255, 255, .17], b)), 4.5);
    need(`--pop on ${f}`, colours(c['--pop'])[0], on(f), 4.5);
  }
  // The header may be a theme's own colour with dark words. A chip in it is a touch lighter.
  const ink = colours(c['--hdr-ink'])[0], hdr = colours(c['--hdr-bg'].replace(/var\((--[\w-]+)\)/g, (_, k) => c[k])).flatMap(x => x[3] === 1 ? [x] : behind.map(b => over(x, b)));
  check(ink && hdr.length, `${t.id}: --hdr-bg and --hdr-ink need colours`);
  if (ink && hdr.length) { need('--hdr-ink on --hdr-bg', ink, hdr, 4.5); need('--hdr-ink on a chip on --hdr-bg', ink, hdr.map(b => over([255, 255, 255, .17], b)), 4.5); }
  for (const s of ['--white', '--btn-white', '--sky-l', '--mint-l', '--card', '--modal-bg', '--card-glass-grad']) need(`--line on ${s}`, colours(c['--line'])[0], on(s), 3);
}
if (process.argv.includes('--weak')) console.log(JSON.stringify(seen, null, 1));

// ── 3: the styles ────────────────────────────────────────────────
// White words whose fill is set further up, or by a person's own colour.
const ON_A_FILL = ['.hdr', '.cd-num', '.cc-col-hdr .dc', '.day-wish', '.toast', '.toast-action', '.toast-e', '.cb-copy', '.st-btn', '.st-grow textarea', '.st-grow textarea::placeholder', '.cc-nav', '.trips-toggle-btn', '.hdr .refresh-btn span', '.ch-close',
  '.pa-avatars .av-dot', '.cc-who .av', '.dm-badge.owner', '.login-opt', '.checklist-col-hdr', '.acct-swatch.on'];
// The map stays a daylight map in every theme, so what is drawn on it does too.
const ON_THE_MAP = /^\.(tpin|tmap-mark|tmap-box|tmap-aim|tmap \.leaflet|tmap-tab)/;
// Boxes with their own fixed colours, on purpose: a warning, an emergency number, a flag.
const FIXED = /^\.(unsaved-bar|sb-call-911|fl-|toast-e|jelly-cap\.(del|share))/;
// Drawn behind or beside things, never behind words.
const MAY_STAY = /^(body|\.pa-resize::after|\.refresh-btn span)$/;
// What may fade: things being dragged, switched off or drawn, never words to read.
const MAY_FADE = /drag|:disabled|:active|\.used|\.locked|\.taken|\.busy|confetti|jelly-tentacles|jelly-person-dot|amb-|\.w-|sheet-overlay|cc-day-jump|cc-rail|pa-resize|st-ico|st-name|tmap-head::before|cd-sep|\.hdr \.sub|\.wx|\.dd|dn-caret|cb-kicker|check-item|checklist-section-hdr\.sub|refresh-msg|\.sp-|daySparkle/;
const word = v => /^var\((--text|--muted|--[a-z]+-d)[,)]/.test(v) && !/^var\(--(fill|sand|tan|nicole|lacey)-d/.test(v);
const fixed = v => colours(v.replace(/var\([^()]*\)/g, '').replace(/\bwhite\b/g, '#fff')).some(x => x[3] > .5);
const lint = (where, list) => {
  for (const { sel, body } of list) {
    if (ON_THE_MAP.test(sel) || FIXED.test(sel) || sel === ':root' || sel[0] === '@') continue;
    const get = n => body.filter(([k]) => n.includes(k)).map(([, v]) => v).pop() || '';
    const bg = get(['background', 'background-color']), fg = get(['color']), op = get(['opacity']);
    const onFill = FILLS.some(f => bg.includes(`var(${f}`));
    if (fg && !/^(inherit|transparent|currentcolor)/i.test(fg)) check(word(fg) || (onFill && /^(#fff|white)$/.test(fg)) || (fg === 'var(--white)' && word(bg)) || ON_A_FILL.includes(sel), `${where}: ${sel} writes in ${fg}. Words use --text, --muted or a name ending in -d`);
    if (bg) {
      check(!word(bg) || fg === 'var(--white)' || /handle|::before/.test(sel), `${where}: ${sel} fills with ${bg}, which is a colour for words`);
      check(!fixed(bg) || MAY_STAY.test(sel), `${where}: ${sel} has its own fixed background ${bg.slice(0, 60)}. Use a surface, or it stays light in a dark theme`);
      check(!/var\(--(tan-d|line|border)\b/.test(bg) || !fg, `${where}: ${sel} writes on ${bg}, which is a colour for lines`);
      check(!(onFill && word(fg)), `${where}: ${sel} puts ${fg} on a fill. White goes there`);
    }
    if (op && +op < 1 && +op > 0) check(MAY_FADE.test(sel), `${where}: ${sel} fades to ${op}, and its words with it. Use --muted`);
  }
};
lint('index.html', page);
for (const f of linked) lint(f, rules(read(f)));
// Styles written on an element, in the page or built by its script.
const inline = [...html.matchAll(/style="([^"]*)"/g)].map(m => ({ sel: 'style="' + m[1].slice(0, 50) + '"', body: props(m[1].replace(/\$\{[^}]*\}/g, 'inherit')) }));
lint('index.html', inline);
for (const m of html.matchAll(/\.style\.color = '([^']+)'/g)) check(word(m[1]), `index.html: a script writes in ${m[1]}`);

console.log(`${pass} passed, ${fail} failed`);
