// assets/safe.js: what people type is shown as text, and never run as code.
//
// The pages build a lot of their markup as strings. Anything typed by a person,
// or sent back by a look-up, goes through here on its way into one:
//
//   escHtml(v)          text, for between tags and inside "quoted" attributes
//   BeachSafe.link(v)   a web address for an href, or '' when it isn't http(s)
//   BeachSafe.linked(v) text like escHtml's, with the web addresses typed in it
//                       made into links that open in a new tab
//   BeachSafe.color(v)  a #rrggbb colour for a style, or the one given instead
//   BeachSafe.rich(v)   a list item as it is stored: already escaped, and maybe
//                       with the few tags the built-in packing list uses. A web
//                       address in it is a link, as with linked
//   BeachSafe.plain(v)  the same item as plain words, for an edit box
//   does('fn', a, b)    what a button does when it is tapped
//   picks('fn', a, b)   the same for a tick box or a list, when it changes
//
// tools/safe-text.test.mjs fails when something goes into markup without one.
//
// Buttons: the security policy at the top of every page turns off onclick="…",
// because that is exactly what hidden code would use. Write
//   <button data-tap="closeSheet">   or   `<button ${does('nudgeStop', day, 1)}>`
// and name the function once, in the page's BeachTap.allow(...). data-tap-self
// is for a backdrop: it only counts a tap on the element itself.
//
// Load it before every other script.
(function (root) {
  'use strict';
  const SWAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => (v === undefined || v === null ? '' : String(v)).replace(/[&<>"']/g, c => SWAP[c]);

  const color = (v, or) => (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v)) ? String(v) : or || '#6E949E');

  // Read the way a browser would: it drops tabs and line breaks inside an
  // address, so "java\nscript:" is still javascript.
  function link(v) {
    const t = String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0020]+/g, ' ').trim();
    return /^https?:\/\/[^\s"'<>`]+$/i.test(t) ? t : '';
  }

  // Words somebody typed, with any web address in them made into a link. What
  // ends a sentence is not part of the address, and a bracket only is when it was
  // opened inside it. It looks like the words around it, so every theme can be
  // read, with a line under it.
  const WEB = /\b(?:https?:\/\/|www\.)[^\s"'<>`]+/gi;
  function linked(v) {
    const t = String(v === undefined || v === null ? '' : v);
    let out = '', from = 0;
    t.replace(WEB, (hit, at) => {
      let end = hit.replace(/[.,;:!?…*_]+$/, '');
      while (/[)\]}]$/.test(end) && end.split(/[([{]/).length < end.split(/[)\]}]/).length) end = end.slice(0, -1).replace(/[.,;:!?…*_]+$/, '');
      const to = link(/^www\./i.test(end) ? `https://${end}` : end);
      if (!/^https?:\/\/[^/?#]*[^/?#.]\.[^/?#.]/i.test(to)) return hit;   // "https://" alone, or no dot in it
      out += esc(t.slice(from, at)) + `<a href="${esc(to)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;overflow-wrap:anywhere">${esc(end)}</a>`;
      from = at + end.length;
      return hit;
    });
    return out + esc(t.slice(from));
  }

  // ── List items ───────────────────────────────────────────────────────────
  // They have always been stored as markup: what was typed, escaped, and for
  // the built-in packing list a few tags around it.
  const TAG = /(<\/?(?:strong|b|em|i)>|<span class="note">|<\/span>)/;
  const BACK = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#039': "'", apos: "'", nbsp: '\u00a0' };
  const unesc = s => s.replace(/&(amp|lt|gt|quot|#0?39|apos|nbsp);/g, (m, k) => BACK[k]);
  const parts = v => (v === undefined || v === null ? '' : String(v)).split(TAG);
  const plain = v => parts(v).map((x, i) => (i % 2 ? '' : unesc(x))).join('');
  function rich(v) {
    const open = [];
    const out = parts(v).map((x, i) => {
      if (!(i % 2)) return linked(unesc(x));
      const name = /^<\/?([a-z]+)/.exec(x)[1];
      if (x[1] !== '/') { open.push(name); return x; }
      if (open[open.length - 1] !== name) return '';   // closes nothing that is open
      open.pop();
      return x;
    }).join('');
    return out + open.reverse().map(n => `</${n}>`).join('');
  }

  // ── Buttons ──────────────────────────────────────────────────────────────
  const says = on => (name, ...args) => `${on}="${esc(name)}"${args.length ? ` data-args="${esc(JSON.stringify(args))}"` : ''}`;
  const does = says('data-tap'), picks = says('data-pick');
  const known = new Map();
  // Names of the page's own functions, or { name: function }. A name is looked
  // up at the tap, so a function replaced later is the one that runs.
  function allow(...names) {
    names.forEach(n => {
      if (typeof n === 'string') known.set(n, null);
      else Object.keys(n).forEach(k => known.set(k, n[k]));
    });
  }
  function run(el, name, event) {
    const fn = known.has(name) ? known.get(name) || root[name] : null;
    if (typeof fn !== 'function') { console.error(`Nothing called "${name}" is listed for a button (assets/safe.js)`); return; }
    let args = [];
    try { args = JSON.parse(el.getAttribute('data-args') || '[]'); } catch (e) { /* none */ }
    if (el.hasAttribute('data-event')) args.push(event);
    fn.apply(el, args);
  }
  // Each element gets its own listener, as onclick gave it. One listener on the
  // whole page would miss taps on an iPhone: Safari sends none up from a plain
  // div.
  const wired = new WeakSet();
  const WIRE = '[data-tap],[data-tap-self],[data-pick],[data-select]';
  function wire(el) {
    if (wired.has(el)) return;
    wired.add(el);
    if (el.hasAttribute('data-pick')) el.addEventListener('change', e => run(el, el.getAttribute('data-pick'), e));
    else el.addEventListener('click', e => {
      if (el.hasAttribute('data-select')) { el.select(); return; }
      if (el.hasAttribute('data-tap')) { run(el, el.getAttribute('data-tap'), e); return; }
      if (e.target === el) run(el, el.getAttribute('data-tap-self'), e);
    });
  }
  function wireAll(node) {
    if (node.nodeType !== 1 && node.nodeType !== 9) return;
    if (node.nodeType === 1 && node.matches(WIRE)) wire(node);
    node.querySelectorAll(WIRE).forEach(wire);
  }
  if (root.document && root.MutationObserver) {
    wireAll(document);
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(wireAll))).observe(document, { childList: true, subtree: true });

    // ── Closing the last gap ───────────────────────────────────────────────
    // The pages' own scripts sit inside them and run because the policy names
    // them (nonce="beach"). Anyone can read that name, so once those scripts
    // have run it stops counting: from then on only the files in this site can.
    const seal = () => {
      const m = document.createElement('meta');
      m.httpEquiv = 'Content-Security-Policy';
      m.content = "script-src 'self'";
      document.head.appendChild(m);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', seal); else seal();
  }

  const api = { esc, color, link, linked, rich, plain, does, picks };
  root.BeachSafe = api;
  root.BeachTap = { allow };
  root.escHtml = esc;
  root.escAttr = esc;
  root.does = does;
  root.picks = picks;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
