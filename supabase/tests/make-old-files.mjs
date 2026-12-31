// Made-up trips in the old one-file shape, with every quirk the real files are
// known to have: slots, ghosts, old day names, items with no id, twins.
import { writeFileSync, mkdirSync } from 'node:fs';
const dir = new URL('./old-files/', import.meta.url).pathname; mkdirSync(dir, { recursive: true });
const w = (f, v) => writeFileSync(dir + f, JSON.stringify(v, null, 1));
const stop = (day, slot, span, actId, who, attendees, x = {}) => { for (let i = slot; i < slot + span; i++) day[i] = { actId, isStart: i === slot, span, who, attendees, ...x }; };

const days = ['mon1', 'tue2', 'wed3', 'thu4', 'fri5', 'sat6', 'sun7'], placed = Object.fromEntries(days.map(d => [d, {}]));
stop(placed.mon1, 4, 3, 'hi-luau', 'ana', ['ana', 'ben', 'cora'], { meal: 'dinner', drive: false });
stop(placed.mon1, 10, 2, 'custom-100', 'ben', ['ben'], { override: { name: 'Pier "walk" & talk', cost: 12, n: 'Bring\ntwo lines <b>', url: 'example.com/pier' }, done: true });
stop(placed.tue2, 0, 1, 'custom-100', 'ana', ['ana', 'gone-person']);
stop(placed.sun7, 28, 2, 'hi-beach', 'cora', ['ana']);              // one person, not the one who added it
placed.wed3[7] = { actId: 'custom-101', isStart: false, span: 3 };   // a ghost slot from an old bug
stop(placed.wed3, 12, 2, 'custom-deleted', 'ana', ['ana']);          // its idea is gone
w('trip-test-2027.json', {
  trip: { id: 'trip-1700000000001', name: "Ana's trip", emoji: '🌺', theme: 'ocean', location: 'Somewhere, HI', address: '1 Example Way', startDate: '2027-03-01', endDate: '2027-03-07', crew: ['Ana', 'Ben', 'Cora'], actsKey: 'hawaii', organiser: 'ana', datesAt: 1700000000500,
    days: days.map((id, i) => ({ id, name: 'x', date: 'y', label: String(i) })) },
  placed,
  customActs: [{ id: 'custom-100', e: '', name: 'Pier walk', type: 'custom', dur: 2, cost: 3.5, cl: ['tue'], n: 'Custom activity', createdBy: 'ben', isCustom: true, addr: '2 Example Way', url: 'https://example.com/a?b=c&d=e', lat: 21.1, lng: -157.2 }, { id: 'custom-101', e: '🎣', name: 'Fishing <3', type: 'custom', dur: 4, cost: 0, cl: [], n: '', createdBy: 'ana', isCustom: true }],
  // Stops with no time: one plain, one with edits that lost its time, one whose idea is gone.
  anytime: { 'any-1': { day: 'fri5', pos: 570, actId: 'hi-checkout', span: 3, who: 'ana', attendees: ['ana', 'cora'] },
    'any-2': { day: 'fri5', pos: 600, actId: 'custom-101', span: 2, who: 'ben', attendees: ['ben'], meal: 'lunch', done: true, override: { name: 'Shave ice' }, was: { day: 'fri5', slot: 8 } } },
  hiddenBase: ['hi-pcc'], enrichment: { 'custom-100': { menuUrl: null, hours: ['Mo-Fr 9-5'], tips: [{ label: 'Parking', snippet: '…free' }], driveMinutes: 12, fetchedAt: 1 } },
  ratings: { 'hi-luau': { checked: '2026-12-28', sites: [{ site: 'Example', score: 4.5, outOf: 5, count: 120 }] } },
  starred: { 'hi-luau': { ana: true, ben: true }, 'custom-101': { ben: true }, 'hi-pcc': {} },
  shelved: { 'custom-101': { span: 4, who: 'ana', attendees: ['ana', 'ben'], from: 'mon1', fromSlot: 20, meal: 'lunch' } },
  condoInfo: { address: '1 Example Way', doorCode: '0000#', wifi: 'example-net', wifiPw: 'example pw', checkIn: '4 PM', checkOut: '', notes: 'Gate 9999', lat: 21.5, lng: -158, name: 'House', stayCount: 2, name_2: 'Second place', address_2: '3 Example Way', wifi_2: 'net-2', link_2: 'https://example.com/listing/1?x=%20y' },
  chat: [{ who: 'ana', text: 'hi & bye', ts: 1700000001000 }, { who: 'ben', text: 'ok', ts: 1700000002000 }, { who: 'ben', text: 'ok', ts: 1700000003000 }],
  meals: { mon1: { breakfast: { out: false, plan: '', items: [{ id: 'mi1', text: 'Eggs' }, { text: 'No id' }] }, lunch: { items: [] }, dinner: { items: [{ id: 'mi2', text: 'Rice' }] }, snacks: { items: [{ id: 'mi3', text: 'Chips' }] } }, tue2: { dinner: { out: true, plan: 'Old plan', items: [] } } },
  people: [{ id: 'ana', name: 'Ana', color: '#C9798A', phone: '(555) 010-0001' }, { id: 'ben', name: 'Ben', color: '#6FCFC4' }, { id: 'cora', name: 'Cora', color: null }],
  members: [{ id: 'ana', name: 'Ana', role: 'editor', claimedAt: 5 }, { id: 'cora', name: 'Cora', leaveDate: '2027-03-05' }],
  masterChecklist: [{ id: 'mc1', text: 'Ice &amp; water', column: 'all', checked: true, section: 'Cold "stuff"' }, { id: 'mc2', text: 'Bread', column: 'buythere', checked: false }, { id: 'mc2', text: 'A twin id', column: 'ben' }, { id: 'mc3', text: '  ' }],
  dayNotes: { mon1: 'Line one\nLine two', tue2: '' }, takeWith: { tue2: [{ id: 'tw1', text: 'Towels', done: true }, { id: 'tw2', text: 'Hats', done: false }] },
  flights: [{ id: 'fl1', date: '2027-03-01', from: 'AAA', to: 'BBB', num: 'XX 12', dep: '8:55', arr: '13:05', nextDay: false, who: ['ana', 'ben'], note: 'Layover 2h' }, { id: 'fl2', date: '2027-03-07', from: 'BBB', to: 'AAA', num: '', dep: '', arr: '', nextDay: true, who: ['cora'] }],
  personalLists: { ben: [{ id: 'p1', section: 'Clothes', html: 'Old shared <strong>hat</strong>', checked: true }], cora: [{ id: 'z', section: null, html: 'Left behind', checked: false }] },
  inviteToken: 'abc', inviteEnabled: true, somethingNew: { from: 'a later version', list: [1, 2] },
});
w('trip-test-2027--private-ana.json', { items: [{ id: 'v1', html: 'Gift', checked: false }], souvenirs: [{ id: 's1', html: 'Shell &amp; sand', checked: true }], packing: [{ id: 'p1', section: 'Clothes', html: 'Swimsuits <span class="note">(2)</span>', checked: false }, { id: 'p2', section: null, html: 'Loose', checked: true }] });
w('trip-test-2027--private-ben.json', { items: [{ id: 'v1', html: 'Same id, other person', checked: false }] });
w('port-a-2026.json', { placed: { wed: Object.assign({}, (() => { const d = {}; stop(d, 0, 9, 'drive-there', 'ana', ['ana', 'ben']); return d; })()), thu: {}, fri: {}, sat: {}, sun: (() => { const d = {}; stop(d, 6, 2, 'checkout', null, [null]); return d; })() }, customActs: [], condoInfo: { address: '9 Example Way' }, people: [{ id: 'ana', name: 'Ana', color: '#C9798A' }, { id: 'ben', name: 'Ben', color: '#6FCFC4' }], masterChecklist: [], chat: [], meals: {} });
w('party-abc.json', { id: 'abc', cfg: { name: 'x' } });
