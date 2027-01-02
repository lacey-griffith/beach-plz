// What people type is shown as text, and never run as code.
//
//   node tools/safe-text.test.mjs
//
// Reads the pages and scripts as they are (no browser, nothing to install) and
// fails when:
//   1. something goes into markup without being escaped (assets/safe.js);
//   2. a page lost its security policy, or has one of its own;
//   3. a button uses onclick="…", which the policy turns off;
//   4. a button names a function the page has not listed, so it would do nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).sort();
const scripts = fs.readdirSync(path.join(ROOT, 'assets')).filter(f => f.endsWith('.js')).sort().map(f => `assets/${f}`);

let bad = 0, good = 0;
const fail = m => { bad++; console.log(`  ✗ ${m}`); };
const ok = (c, m) => { if (c) good++; else fail(m); };

// ── 1. Markup ─────────────────────────────────────────────────────────────
// Finds every `…<b>${x}</b>…` and looks at each x. It is fine when it is
//   escaped:            escHtml(x), esc(x), BeachSafe.rich(x), does('fn', x), …
//   made of the above:  a ? 'on' : '' / `<i>${escHtml(x)}</i>` / list.map(…).join('')
//   a plain number:     x.length, Number(x), x + 1
//   made here:          one of the names below, each looked at by hand
const ESCAPES = /^(?:escHtml|escAttr|esc|linkAttr|does|picks|BeachSafe\.(?:esc|rich|color))\(/;
// These build markup or short words out of parts that are escaped inside them,
// or hold nothing anybody typed. Before adding a name, check that is true.
const MADE_HERE = new Set(`
  starIconHtml ratingPillHtml ratingDetailHtml ideaStatusHtml starPillHtml dayWishHtml doneBtnHtml takeWithListHtml
  renderEnrichmentHTML hoursHtml callHtml needHtml addressHtml lookHtml placeLinksHtml stIcon showLink pinHtml syncHtml sheetHtml todoHtml dayHtml taskHtml qSection groupHtml LOCK line PLACE
  durLabel slotToTime ownerBg inkOn personColor colorOf checklistColColor mcColColor shade fmtDate fmtMin dayLabel
  box copyBtn go chip ray rays
`.split(/\s+/).filter(Boolean));
const WORDS = {
  'index.html': `mine t.id t.emoji t.label cls c on n rows how checked own cp badge closedText words towns it.lbl it.cls it.icon done t.h t.ap x secs
    SPARKLER CONFETTI avatarsHtml go look f i d ph label status.cls status.label k slotDef.label s.key s.label m.label driving day time
    timeParts[1] timeParts[2].toUpperCase() html empty PLANE ids`,
  'guest.html': 'f.ico f.lbl html',
  'home.html': 'sub',
  'profile.html': 'first you msg i n',
  'diag.html': 'cls sym b html',
  'lists.html': 'mySections sharedSections',
  'party.html': 'minDate title doneCt v.left countTxt pct done total status tight mustLeft todayOpen rows cls q.id q.pre body answered total h',
  'lacey_map.html': 'r.icon r.lbl bg emoji s.emoji s.name s.sub dist',
  'nicole_map.html': 'r.icon r.lbl bg emoji s.emoji s.name s.sub dist',
  'assets/tripmap.js': 'HOUSE PLANE kind mix',
};
// Whole expressions that are right as they stand.
const AS_IS = new Set([
  'categoryStyle(act.type).border',
  "CONFETTI_COLORS[i % 5]", "(i * 53) % 180", "a.isCustom ? 'Delete' : 'Remove from list'",
  "label.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()).replace(/^wiFi/, 'WiFi')", 'stIcon(ST_ICONS[f])', 'dayLabel(v.nextTask.due, v)[0]',
  "trip.startDate ? new Date(trip.startDate+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : ''",
]);

// Skips a string, comment, regex or template that starts at i.
function skip(s, i) {
  const c = s[i];
  if (c === "'" || c === '"') { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++; return i + 1; }
  if (c === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); return e === -1 ? s.length : e; }
  if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); return e === -1 ? s.length : e + 2; }
  if (c === '/') {
    // A slash after a value divides; anywhere else it opens a regex.
    let k = i - 1; while (k >= 0 && /\s/.test(s[k])) k--;
    const before = s.slice(Math.max(0, k - 9), k + 1);
    if (k >= 0 && /[\w$)\]}]/.test(s[k]) && !/\b(?:return|typeof|case|in|of)$/.test(before)) return i + 1;
    let set = false;
    for (i++; i < s.length && s[i] !== '\n'; i++) { if (s[i] === '\\') i++; else if (s[i] === '[') set = true; else if (s[i] === ']') set = false; else if (s[i] === '/' && !set) break; }
    return i + 1;
  }
  if (c === '`') return template(s, i).end;
  return i + 1;
}
// A template: its own text, and where each ${…} in it starts and ends.
function template(s, i) {
  const holes = []; let text = '', start = i;
  for (i++; i < s.length && s[i] !== '`';) {
    if (s[i] === '\\') { text += s.slice(i, i + 2); i += 2; continue; }
    if (s[i] === '$' && s[i + 1] === '{') {
      const from = i + 2; let depth = 1;
      for (i = from; i < s.length && depth;) {
        if (s[i] === '{') depth++; else if (s[i] === '}') { depth--; if (!depth) break; }
        i = /['"`/]/.test(s[i]) ? skip(s, i) : i + 1;
      }
      holes.push({ from, to: i }); text += '\u0001'; i++; continue;
    }
    text += s[i++];
  }
  return { start, end: i + 1, text, holes };
}
function templates(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    if (s[i] === '`') { const t = template(s, i); out.push(t); i = t.end; }
    else i = /['"/]/.test(s[i]) ? skip(s, i) : i + 1;
  }
  return out;
}
// Splits at an operator, outside brackets and strings.
function split(s, find) {
  const out = []; let depth = 0, from = 0;
  for (let i = 0; i < s.length;) {
    if (/[([{]/.test(s[i])) depth++; else if (/[)\]}]/.test(s[i])) depth--;
    const n = depth ? 0 : find(s, i);
    if (n) { out.push(s.slice(from, i)); i += n; from = i; continue; }
    i = /['"`/]/.test(s[i]) ? skip(s, i) : i + 1;
  }
  return out.concat(s.slice(from)).map(x => x.trim());
}
const at = (...ops) => (s, i) => { const o = ops.find(x => s.startsWith(x, i)); return o ? o.length : 0; };
const ternary = s => {
  // a ? b : c, with any more of them inside b or c. ?. and ?? are not it.
  let depth = 0, q = -1, more = 0;
  for (let i = 0; i < s.length;) {
    if (/[([{]/.test(s[i])) depth++; else if (/[)\]}]/.test(s[i])) depth--;
    else if (!depth && s[i] === '?' && !/[.?]/.test(s[i + 1]) && s[i - 1] !== '?') { if (q < 0) q = i; else more++; }
    else if (!depth && s[i] === ':' && q >= 0) { if (!more) return [s.slice(q + 1, i), s.slice(i + 1)]; more--; }
    i = /['"`/]/.test(s[i]) ? skip(s, i) : i + 1;
  }
  return null;
};
const whole = (s, open) => { // does the bracket at `open` close at the very end?
  let depth = 0;
  for (let i = open; i < s.length;) {
    if (/[([{]/.test(s[i])) depth++; else if (/[)\]}]/.test(s[i])) { depth--; if (!depth) return i === s.length - 1; }
    i = /['"`/]/.test(s[i]) ? skip(s, i) : i + 1;
  }
  return false;
};

function check(expr, file, words, markup = true) {
  const e = expr.trim();
  if (!e || AS_IS.has(e.replace(/\s+/g, ' ')) || words.has(e)) return [];
  const again = x => check(x, file, words, markup);
  const t = ternary(e);
  if (t) return [...again(t[0]), ...again(t[1])];
  for (const op of [['||', '??'], ['&&'], ['+', '-', '*', '%']]) {
    const parts = split(e, at(...op));
    if (parts.length > 1 && parts.every(Boolean)) return (op[0] === '&&' ? parts.slice(-1) : parts).flatMap(again);   // the test before && is not shown
  }
  if (split(e, at('===', '!==')).length > 1) return [];   // true or false
  if (e[0] === '(' && whole(e, 0)) return again(e.slice(1, -1));
  if (/^(['"])(?:\\.|(?!\1).)*\1$/s.test(e) || /^-?[\d.]+$/.test(e)) return [];
  if (e[0] === '`' && template(e, 0).end === e.length) return template(e, 0).holes.flatMap(h => again(e.slice(h.from, h.to)));
  const call = /^[\w$.]+\(/.exec(e);
  if (call && whole(e, call[0].length - 1)) {
    if (ESCAPES.test(e) || /^(?:Number|Math\.\w+)\($/.test(call[0]) || MADE_HERE.has(call[0].slice(0, -1))) return [];
  }
  if (/\.length$/.test(e) || /\.toFixed\(\d\)$/.test(e) || /^isEventDone\(\w+\)$/.test(e)) return [];
  // A list drawn item by item. The markup inside is looked at on its own.
  const list = /^([\s\S]*?)\.map\(([\s\S]*)\)\.join\((?:''|'·')\)$/.exec(e) || /^()Array\.from\(([\s\S]*)\)\.join\(''\)$/.exec(e);
  if (list) {
    const fn = list[2].trim(), arrow = fn.indexOf('=>');
    if (arrow === -1) return [e];
    const body = fn.slice(arrow + 2).trim();
    if (body[0] === '{') return templates(body).length ? [] : [e];   // its templates are checked where they stand
    return again(body);
  }
  return [e];
}

const isMarkup = t => /<\/?[a-z][\w-]*[\s>/\u0001]|<\/?[a-z]+$/i.test(t);
function code(f) {
  const src = read(f);
  if (!f.endsWith('.html')) return [[0, src]];
  return [...src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => [m.index + m[0].indexOf('>') + 1, m[1]]);
}
let holes = 0;
function look(js, file, words, where) {
  templates(js).forEach(t => {
    t.holes.forEach(h => {
      const expr = js.slice(h.from, h.to);
      look(expr, file, words, p => where(h.from + p));
      if (!isMarkup(t.text)) return;
      holes++;
      check(expr, file, words).forEach(x => fail(`${file}:${where(h.from)} puts this into markup unescaped: ${x.replace(/\s+/g, ' ').slice(0, 110)}`));
    });
  });
}
console.log('Typed text in markup');
[...pages, ...scripts].forEach(f => {
  const src = read(f), words = new Set((WORDS[f] || '').split(/\s+/).filter(Boolean));
  const lineAt = p => src.slice(0, p).split('\n').length;
  code(f).forEach(([off, js]) => look(js, f, words, p => lineAt(off + p)));
});
ok(holes > 400, `only ${holes} places were found, so this is not reading the pages properly`);
console.log(`  ${holes} places looked at`);

// Markup read back from a page element would undo all of the above.
[...pages, ...scripts].forEach(f => {
  const n = (read(f).match(/insertAdjacentHTML|document\.write\(|createContextualFragment|\beval\(|new Function\(/g) || []).filter(x => x !== 'insertAdjacentHTML');
  ok(!n.length, `${f} uses ${n.join(', ')}`);
});

// The checker itself: a made-up bad line has to be caught.
[['`<b>${p.name}</b>`', 1], ['`<b>${escHtml(p.name)}</b>`', 0], ['`<i class="${on ? "a" : p.x}">`', 1], ['`<b>${a.map(x => `<i>${x.t}</i>`).join("")}</b>`', 1],
  ["`<b>${n ? `<i>${escHtml(n)}</i>` : ''}</b>`", 0], ['`<b>${escHtml(a) + b.c}</b>`', 1], ['`${a} and ${b}`', 0]].forEach(([js, want]) => {
  let n = 0;
  templates(js).forEach(t => { const go = (s, t2) => t2.holes.forEach(h => { if (isMarkup(t2.text)) n += check(s.slice(h.from, h.to).replace(/"/g, "'"), 'x', new Set()).length; }); go(js, t); });
  ok((n > 0) === !!want, `the checker got ${js} wrong`);
});

// ── 2. The policy ─────────────────────────────────────────────────────────
console.log('The security policy');
const policy = f => (/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(read(f)) || [])[1] || '';
const same = policy('index.html');
pages.forEach(f => {
  const src = read(f), p = policy(f);
  ok(p, `${f} has no security policy`);
  ok(p.replace(' https://api.qrserver.com', '') === same, `${f} has a different policy from index.html`);
  const first = src.indexOf('<script');
  ok(src.indexOf('Content-Security-Policy') < first, `${f}: the policy has to come before the first script`);
  ok(src.startsWith('<script src="assets/safe.js"></script>', first), `${f}: assets/safe.js has to be the first script`);
  [...src.matchAll(/<script([^>]*)>/g)].forEach(m => {
    const own = /^ nonce="beach"$/.test(m[1]), file = /^ src="(?!https?:|\/\/)[^"]+"$/.test(m[1]);
    ok(own || file, `${f}: <script${m[1]}> will not run. Use nonce="beach", or a file in this repo`);
  });
});
ok(/script-src 'self' 'nonce-beach';/.test(same) && !/script-src[^;]*unsafe/.test(same), 'the policy lets other scripts run');
ok(/object-src 'none'/.test(same) && /base-uri 'none'/.test(same) && /frame-src 'none'/.test(same), 'the policy is missing object-src, base-uri or frame-src');
const host = /url: '(https:\/\/[^']+)'/.exec(read('assets/accounts-config.js'));
ok(host && same.includes(host[1]), 'the sign-in project in accounts-config.js is not in the policy, so sign-ins would fail');
// Every address the code talks to has to be allowed, or that part goes quiet.
[...pages, ...scripts].forEach(f => {
  [...read(f).matchAll(/(?:_BASE|_URL|HOST|PROXY|TILES|url)\s*=\s*[`'"](https:\/\/[\w.-]+)|fetch\([`'"](https:\/\/[\w.-]+)/g)].forEach(m => {
    const h = m[1] || m[2];
    ok(same.includes(h), `${f} talks to ${h}, which the policy does not allow`);
  });
});

// ── 3 and 4. Buttons ──────────────────────────────────────────────────────
console.log('Buttons');
[...pages, ...scripts].forEach(f => {
  const src = read(f), on = src.match(/\son(?:click|dblclick|change|input|submit|load|error|focus|blur|key\w+|mouse\w+|touch\w+|pointer\w+)\s*=\s*\\?["'](?!…)/gi) || [];
  ok(!on.length, `${f} has ${on.length} on…="…" on an element. Use data-tap (assets/safe.js)`);
  ok(!/(?:href|src)=["']javascript:/i.test(src), `${f} has a javascript: link`);
  const used = new Set([...src.matchAll(/(?<!\[)data-(?:tap|tap-self|pick)="([\w.]+)"/g), ...src.matchAll(/\b(?:does|picks)\('([\w.]+)'/g)].map(m => m[1]));
  if (!used.size || f === 'assets/safe.js') return;
  const list = (/BeachTap\.allow\(([\s\S]*?)\);\n/.exec(src) || [])[1] || '';
  used.forEach(n => ok(new RegExp(`'${n}'|\\b${n}:`).test(list), `${f}: a button calls ${n}, which is not in its BeachTap.allow(…)`));
});

// ── The functions themselves ──────────────────────────────────────────────
console.log('assets/safe.js');
const S = createRequire(import.meta.url)('../assets/safe.js');
const eq = (a, b, m) => ok(a === b, `${m}: got ${JSON.stringify(a)}`);
eq(S.esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;', 'esc');
eq(S.esc(null) + S.esc(undefined) + S.esc(0), '0', 'esc on nothing');
eq(S.link('javascript:alert(1)') + S.link('java\nscript:alert(1)') + S.link(' data:text/html,x') + S.link('//evil.example') + S.link('https://a.example/"onclick=x'), '', 'link');
eq(S.link(' https://a.example/b?c=d&e=f#g '), 'https://a.example/b?c=d&e=f#g', 'link keeps a good one');
eq(S.color('#C9798A'), '#C9798A', 'color'); eq(S.color('red;background:url(//x)'), '#6E949E', 'color on something else');
eq(S.rich('Mac &amp; cheese'), 'Mac &amp; cheese', 'rich on a stored item'); eq(S.plain('Mac &amp; cheese'), 'Mac & cheese', 'plain');
eq(S.rich('Tom & "Jerry" <3'), 'Tom &amp; &quot;Jerry&quot; &lt;3', 'rich on raw text');
eq(S.rich('<strong>Water shoes</strong> <span class="note">(jetty)</span>'), '<strong>Water shoes</strong> <span class="note">(jetty)</span>', 'rich keeps the built-in tags');
eq(S.rich('<b>open'), '<b>open</b>', 'rich closes a tag'); eq(S.rich('a</span></b>'), 'a', 'rich drops a stray end');
eq(S.rich('<b onclick="x()">a</b><img src=x onerror=x()><span class="note" style="x">'), '&lt;b onclick=&quot;x()&quot;&gt;a&lt;img src=x onerror=x()&gt;&lt;span class=&quot;note&quot; style=&quot;x&quot;&gt;', 'rich on hidden code');
eq(S.rich('Ann&#x27;s &#39;hat&#039; &#X2019;'), 'Ann&#39;s &#39;hat&#39; \u2019', 'rich reads an apostrophe however it was written'); eq(S.plain('Ann&#x27;s'), "Ann's", 'plain too');
eq(S.rich('&#60;img src=x onerror=x()&#x3e; &#0; &#xd800; &#x7fffff;'), '&lt;img src=x onerror=x()&gt; &amp;#0; &amp;#xd800; &amp;#x7fffff;', 'and a numbered < stays text');
eq(S.rich('&amp;lt;b&amp;gt;'), '&amp;lt;b&amp;gt;', 'rich undoes one layer, not two');
eq(S.does('go', `a'"b`, 1), 'data-tap="go" data-args="[&quot;a&#39;\\&quot;b&quot;,1]"', 'does');

console.log(bad ? `\n${bad} to fix, ${good} fine` : `\nAll ${good} checks pass`);
process.exit(bad ? 1 : 0);
