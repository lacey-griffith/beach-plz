// Three-way merge for trip records.
//
// A trip is one JSON file and a save replaces all of it, so two people saving
// close together used to mean the second save put back its own older copy of
// everything the first person had just changed: Mom saving a day note wiped
// the flight Lacey added a moment before.
//
// The fix is the one version control uses. Each page remembers the record as
// the server last gave it (`base`). To save, it takes the server's copy as it
// is now (`theirs`), works out what it changed itself since `base` (`mine`),
// and applies only those changes on top of `theirs`.
//
//   merge3(base, mine, theirs)
//     - I didn't touch it      -> theirs
//     - they didn't touch it   -> mine
//     - objects                -> merged key by key
//     - lists                  -> merged item by item, matched on `id` where
//                                 the items have one and on value otherwise
//     - both changed one plain value (the same note, the same checkbox)
//                              -> mine, as the newer of the two
//     - one side edited what the other deleted -> the edit is kept
//
// Loaded by the planner and the Lists page with a plain <script>, and by
// tools/merge3.test.mjs under node.
(function (root) {
  'use strict';

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function deepEqual(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    const aArr = Array.isArray(a), bArr = Array.isArray(b);
    if (aArr !== bArr) return false;
    if (aArr) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    // A key holding undefined is the same as no key: that is how it travels
    // as JSON, and one side has always been through JSON.
    const ak = Object.keys(a).filter(k => a[k] !== undefined);
    const bk = Object.keys(b).filter(k => b[k] !== undefined);
    if (ak.length !== bk.length) return false;
    for (const k of ak) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }

  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

  // Key order must not make two equal items look different.
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (isObj(v)) {
      return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }

  function keyOf(el) {
    if (isObj(el) && (typeof el.id === 'string' || typeof el.id === 'number')) return 'id:' + el.id;
    return 'v:' + stable(el);
  }

  // Returns a Map of key -> item, or null when two items share a key and the
  // list cannot be treated as a set.
  function index(arr) {
    const m = new Map();
    for (const el of arr) {
      const k = keyOf(el);
      if (m.has(k)) return null;
      m.set(k, el);
    }
    return m;
  }

  function mergeArrays(base, mine, theirs) {
    const b = index(base), m = index(mine), t = index(theirs);
    if (!b || !m || !t) return clone(mine); // repeated items: no way to pair them up
    const out = [];
    // Their order is kept, so the list does not reshuffle under anyone.
    for (const el of theirs) {
      const k = keyOf(el);
      if (m.has(k)) { out.push(merge3(b.get(k), m.get(k), el)); continue; }
      if (b.has(k)) {
        // I removed it. That stands unless they changed it in the meantime.
        if (!deepEqual(el, b.get(k))) out.push(clone(el));
        continue;
      }
      out.push(clone(el)); // they added it
    }
    for (const el of mine) {
      const k = keyOf(el);
      if (t.has(k)) continue;
      if (b.has(k)) {
        // They removed it. That stands unless I changed it in the meantime.
        if (!deepEqual(el, b.get(k))) out.push(clone(el));
        continue;
      }
      out.push(clone(el)); // I added it
    }
    return out;
  }

  function mergeObjects(base, mine, theirs) {
    const out = {};
    const keys = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
    for (const k of keys) {
      const inB = Object.prototype.hasOwnProperty.call(base, k) && base[k] !== undefined;
      const inM = Object.prototype.hasOwnProperty.call(mine, k) && mine[k] !== undefined;
      const inT = Object.prototype.hasOwnProperty.call(theirs, k) && theirs[k] !== undefined;
      if (inM && inT) { out[k] = merge3(inB ? base[k] : undefined, mine[k], theirs[k]); continue; }
      if (inM) {
        // Not in theirs: new from me, or removed by them.
        if (!inB || !deepEqual(mine[k], base[k])) out[k] = clone(mine[k]);
        continue;
      }
      if (inT) {
        // Not in mine: new from them, or removed by me.
        if (!inB || !deepEqual(theirs[k], base[k])) out[k] = clone(theirs[k]);
      }
    }
    return out;
  }

  function merge3(base, mine, theirs) {
    if (deepEqual(mine, theirs)) return clone(mine);
    if (deepEqual(mine, base)) return clone(theirs);
    if (deepEqual(theirs, base)) return clone(mine);
    if (isObj(mine) && isObj(theirs)) return mergeObjects(isObj(base) ? base : {}, mine, theirs);
    if (Array.isArray(mine) && Array.isArray(theirs)) return mergeArrays(Array.isArray(base) ? base : [], mine, theirs);
    return clone(mine);
  }

  const api = { merge3, deepEqual, clone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachMerge = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
