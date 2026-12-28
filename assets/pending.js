// Keeps a change on this phone until the server has it.
//
// A stop added with no signal used to live only in the open page: close it and
// the stop was gone, after the page had said "added". Now every change is also
// written to this phone's storage, and put back the next time the page opens.
//
// Only the parts that differ from the server's copy are kept (`base` as the
// server had it, `mine` as it is here), so they can be laid over whatever the
// server holds by then, the same way an ordinary save is.
(function (root) {
  'use strict';
  const M = root.BeachMerge;
  const KEY = 'bp_unsent:';
  const MAX_AGE = 7 * 864e5;   // older than this it is more likely to surprise than to help

  function keep(name, base, mine) {
    const b = {}, m = {};
    new Set([...Object.keys(base || {}), ...Object.keys(mine || {})]).forEach(k => {
      if (M.deepEqual((base || {})[k], (mine || {})[k])) return;
      if ((base || {})[k] !== undefined) b[k] = base[k];
      if ((mine || {})[k] !== undefined) m[k] = mine[k];
    });
    if (!Object.keys(b).length && !Object.keys(m).length) { clear(name); return; }
    try { localStorage.setItem(KEY + name, JSON.stringify({ at: Date.now(), base: b, mine: m })); } catch (e) { /* full or blocked: the open page still has it */ }
  }
  function read(name) {
    try {
      const p = JSON.parse(localStorage.getItem(KEY + name) || 'null');
      if (!p || !p.mine || !p.base) return null;
      if (Date.now() - p.at > MAX_AGE) { clear(name); return null; }
      return p;
    } catch (e) { return null; }
  }
  // Every kept change whose name starts this way, oldest first.
  function names(prefix) {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(KEY + prefix) === 0) out.push(k.slice(KEY.length));
      }
    } catch (e) { /* storage blocked: nothing kept */ }
    return out.sort();
  }
  function clear(name) { try { localStorage.removeItem(KEY + name); } catch (e) { /* nothing to do */ } }

  // The record `now` with the kept change laid over it.
  function apply(p, now) {
    const keys = [...new Set([...Object.keys(p.base), ...Object.keys(p.mine)])];
    const theirs = {};
    keys.forEach(k => { if (now[k] !== undefined) theirs[k] = now[k]; });
    const merged = M.merge3(p.base, p.mine, theirs);
    const out = Object.assign({}, now);
    keys.forEach(k => { if (merged[k] === undefined) delete out[k]; else out[k] = merged[k]; });
    return out;
  }

  root.BeachPending = { keep, read, names, clear, apply };
})(typeof globalThis !== 'undefined' ? globalThis : this);
