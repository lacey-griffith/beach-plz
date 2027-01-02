// Outdoor places near a day's stops: beaches, trails, lookouts and waterfalls
// nobody has added to the trip yet. The day map offers them (assets/tripmap.js),
// and nothing lands on a day or in Ideas until someone taps to put it there.
//
// A dot on a map is not permission, and it is not proof that a place is safe. So
// this is not a live search of everything the map knows. It is a list that was
// put together from official records, and a place is only in it when those
// records say the public may go there: a state, county or national park, a trail
// the state runs, or a public way to the shore. What is closed, on private land
// or needs a permit is named as left out, with the reason, and never gets a pin.
//
// Where it comes from, read on the date in CHECKED:
//   State of Hawaii GIS (geodata.hawaii.gov): the state's trails with their
//     difficulty and hazards, state parks, county parks, Oahu's public ways to
//     the shore, and place names from the US Geological Survey.
//   State Parks' notices, trail news and hiking pages (dlnr.hawaii.gov): what is
//     closed, and the lengths of the trails inside the parks.
//   The Department of Health's ocean safety site (oceansafety.hawaii.gov): which
//     beaches have lifeguards. And its advice to travellers on fresh water.
//
// What it can't know: a closure after CHECKED, today's surf, rain or brown
// water. Every card says when closures were last looked at and links to the page
// that has today's. Going through the notices again means changing CHECKED,
// `first` and OUT below; `stale` makes the map say so when nobody has.
//
// It covers Oahu and the Hilo side of Hawaii Island. Anywhere else there is
// nothing to offer, and the button stays away.
//
// Nothing leaves the phone: the list is in this file, so it also works with no
// signal. A place is only ever compared with the day's public stops, never with
// where anyone is staying.
//
// Loaded by the planner with a plain <script>, and by tools/nature.test.mjs.
(function (root) {
  'use strict';

  const CHECKED = '2027-01-01';
  const NEAR = 8000;    // about 5 miles in a straight line
  const MOST = 24;
  const OLD_DAYS = 21;

  // Who says the public may go there, and where today's closures are.
  const BY = {
    state: { says: 'State park', page: 'Park notices', url: 'https://dlnr.hawaii.gov/dsp/important-park-notices/' },
    trail: { says: 'State trail', page: 'Trail alerts', url: 'https://dlnr.hawaii.gov/recreation/nah/' },
    shore: { says: 'Public beach', page: 'Beach safety', url: 'https://oceansafety.hawaii.gov/list-of-lifeguarded-beaches/' },
    county: { says: 'County park', page: 'Park news', url: 'https://www.parks.hawaiicounty.gov/office-of-the-director/news-updates/-sortn-EDate/-sortd-desc' },
    national: { says: 'National park', page: 'Park alerts', url: 'https://home.nps.gov/havo/planyourvisit/conditions.htm' },
    valley: { says: 'Paid garden', page: 'Swim rules', url: 'https://www.waimeavalley.net/waterfall' },
  };
  const KINDS = {
    beach: { one: 'Beach', many: 'Beaches' },
    trail: { one: 'Trail', many: 'Trails' },
    look: { one: 'Lookout or sight', many: 'Sights' },
    falls: { one: 'Waterfall', many: 'Waterfalls' },
  };

  const WINTER = 'Winter surf here can be huge, roughly October to April.';
  const LOOK_ONLY = 'To look at, not to swim: the state health department says to stay out of streams and ponds, and the water can rise fast.';
  const HAZARD = { cliff: 'cliffs', foot: 'slippery footing', flood: 'flash floods', hunt: 'hunters', slide: 'landslides', narrow: 'narrow path', high: 'high elevation', sun: 'strong sun', surf: 'rough shore' };

  const SPOTS = [], OUT = [];
  const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f\u2018\u2019\u02bb'`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // guard: 'daily', 'weekends' or none on the state's list. first: something to
  // settle before going. closed: days of the week, as the planner writes them.
  const put = (kind, by, rows) => rows.forEach(([name, town, lat, lng, x = {}]) =>
    SPOTS.push(Object.assign({ id: `nat-${plain(name).replace(/ /g, '-')}`, kind, by, name, town, lat, lng }, x)));

  // ── Oahu ─────────────────────────────────────────────────────────────
  put('beach', 'shore', [
    ['Ala Moana Beach Park', 'Honolulu', 21.2875, -157.8450, { guard: 'daily' }],
    ['Kapiʻolani Park Beach', 'Honolulu', 21.2702, -157.8223, { guard: 'daily' }],
    ['Kaimana Beach', 'Honolulu', 21.2640, -157.8214, { guard: 'daily' }],
    ['Diamond Head Beach Park', 'Honolulu', 21.2560, -157.8110],
    ['Waiʻalae Beach Park', 'Honolulu', 21.2700, -157.7774],
    ['Hanauma Bay', 'Honolulu', 21.2752, -157.6937, { guard: 'daily', closed: ['mon', 'tue'], first: 'You need to book ahead, and it closes on some holidays.' }],
    ['Sandy Beach', 'Honolulu', 21.2871, -157.6692, { guard: 'daily', note: 'Waves break hard right on the sand. Good to watch, risky to swim.' }],
    ['Makapuʻu Beach Park', 'Waimānalo', 21.3133, -157.6608, { guard: 'daily', note: 'Often strong waves and currents.' }],
    ['Kaiona Beach Park', 'Waimānalo', 21.3256, -157.6822],
    ['Waimānalo Beach Park', 'Waimānalo', 21.3325, -157.6936, { guard: 'daily' }],
    ['Waimānalo Bay Beach Park', 'Waimānalo', 21.3443, -157.7023, { guard: 'daily' }],
    ['Bellows Field Beach Park', 'Waimānalo', 21.3456, -157.7101, { guard: 'weekends', first: "It's on a military base, so check that it's open to the public that day." }],
    ['Kailua Beach Park', 'Kailua', 21.3964, -157.7260, { guard: 'daily' }],
    ['Kalama Beach Park', 'Kailua', 21.4042, -157.7404],
    ['Kualoa Regional Park', 'Kāneʻohe', 21.5169, -157.8376, { guard: 'weekends' }],
    ['Kokololio Beach Park', 'Hauʻula', 21.6229, -157.9182],
    ['Mālaekahana Beach, Kalanai side', 'Lāʻie', 21.6600, -157.9290],
    ['Sunset Beach', 'Haleʻiwa', 21.6742, -158.0402, { guard: 'daily', winter: true }],
    ['ʻEhukai Beach Park', 'Haleʻiwa', 21.6649, -158.0507, { aka: ['pipeline'], guard: 'daily', winter: true }],
    ['Pūpūkea Beach Park', 'Haleʻiwa', 21.6481, -158.0628, { aka: ['sharks cove'], winter: true }],
    ['Waimea Bay Beach Park', 'Haleʻiwa', 21.6396, -158.0605, { guard: 'daily', winter: true }],
    ["Chun's Reef", 'Haleʻiwa', 21.6213, -158.0822, { guard: 'daily', winter: true }],
    ['Laniākea Beach', 'Haleʻiwa', 21.6179, -158.0859, { guard: 'daily', winter: true }],
    ['Haleʻiwa Beach Park', 'Haleʻiwa', 21.5986, -158.1034, { winter: true }],
    ['Haleʻiwa Aliʻi Beach Park', 'Haleʻiwa', 21.5906, -158.1103, { guard: 'daily', winter: true }],
    ['Mokulēʻia Beach Park', 'Waialua', 21.5814, -158.1934, { winter: true }],
    ['Pōkaʻī Bay Beach Park', 'Waiʻanae', 21.4416, -158.1900, { guard: 'daily' }],
    ['Mākaha Beach Park', 'Waiʻanae', 21.4787, -158.2220, { guard: 'daily', winter: true }],
    ['Keaʻau Beach Park', 'Waiʻanae', 21.4883, -158.2295, { winter: true }],
    ['White Plains Beach', 'Kapolei', 21.3041, -158.0454],
  ]);
  put('trail', 'trail', [
    ['Judd Trail', 'Honolulu', 21.3469, -157.8208, { mi: 0.75, level: 'Easy', risks: ['flood', 'foot', 'hunt'] }],
    ['Kanealole Trail', 'Honolulu', 21.3171, -157.8264, { mi: 0.7, level: 'Easy', risks: ['foot', 'slide', 'hunt'] }],
    ['Maunalaha Trail', 'Honolulu', 21.3165, -157.8276, { mi: 0.7, level: 'Easy', risks: ['cliff', 'foot'] }],
    ['Makiki Valley Trail', 'Honolulu', 21.3258, -157.8250, { mi: 1.1, level: 'Easy', risks: ['foot', 'slide', 'narrow'] }],
    ['Moleka Trail', 'Honolulu', 21.3262, -157.8126, { mi: 0.75, level: 'Easy', risks: ['cliff', 'foot'] }],
    ['Mānoa Cliff Trail', 'Honolulu', 21.3265, -157.8129, { mi: 2.3, level: 'Easy', risks: ['cliff', 'foot', 'slide', 'narrow'] }],
    ['Nahuina Trail', 'Honolulu', 21.3261, -157.8238, { mi: 0.75, level: 'Easy', risks: ['cliff', 'foot'] }],
    ['Kalāwahine Trail', 'Honolulu', 21.3306, -157.8213, { mi: 1.5, level: 'Easy', risks: ['cliff', 'foot', 'slide', 'narrow'] }],
    ['Puʻu ʻŌhiʻa Trail', 'Honolulu', 21.3309, -157.8146, { mi: 0.75, level: 'Easy', risks: ['cliff', 'foot'] }],
    ['Kolowalu Trail', 'Honolulu', 21.3218, -157.7983, { mi: 1, level: 'Moderate', risks: ['foot', 'narrow', 'hunt'] }],
    ['Kuliʻouʻou Valley Trail', 'Honolulu', 21.3035, -157.7243, { mi: 1.5, level: 'Easy', risks: ['flood', 'foot', 'hunt'] }],
    ['Kuliʻouʻou Ridge Trail', 'Honolulu', 21.3037, -157.7244, { mi: 2.5, level: 'Difficult', risks: ['cliff', 'foot', 'sun'] }],
    ['Waimano Trail', 'Pearl City', 21.4170, -157.9510, { mi: 7.2, level: 'Difficult', risks: ['cliff', 'flood', 'foot'] }],
    ['Lower Waimano Trail', 'Pearl City', 21.4196, -157.9468, { mi: 1, level: 'Easy', risks: ['flood', 'foot', 'hunt'] }],
    ['Hauʻula Loop Trail', 'Hauʻula', 21.6098, -157.9147, { mi: 2.5, level: 'Easy', risks: ['flood', 'foot', 'narrow'] }],
    ['Maʻakua Ridge Trail', 'Hauʻula', 21.6058, -157.9170, { mi: 2.5, level: 'Moderate', risks: ['foot', 'hunt'] }],
    ['Kaunala Trail', 'Pūpūkea', 21.6388, -158.0183, { mi: 2.5, level: 'Moderate', risks: ['foot', 'narrow', 'hunt'], first: "It's only open at set times, so look them up first." }],
  ]);
  put('trail', 'state', [
    ['Diamond Head Summit Trail', 'Honolulu', 21.2637, -157.8060, { mi: 1.6, around: true, level: 'Moderate', risks: ['sun'], first: 'Visitors need to book ahead, and it closes on some holidays.' }],
    ['Makapuʻu Point Lighthouse Trail', 'Waimānalo', 21.3050, -157.6553, { mi: 2, around: true, level: 'Moderate', risks: ['sun'] }],
    ['Waʻahila Ridge Trail', 'Honolulu', 21.3073, -157.7972, { mi: 2.4, level: 'Moderate', risks: ['cliff', 'foot', 'narrow'], first: 'The park road closed for repairs in December. Check that it reopened.' }],
    ['ʻAiea Loop Trail', 'ʻAiea', 21.3985, -157.9000, { mi: 4.8, around: true, level: 'Easy to moderate', risks: ['foot'] }],
    ['Kapaʻeleʻele Trail', 'Kaʻaʻawa', 21.5560, -157.8750, { risks: ['foot', 'hunt'] }],
    ['Kaʻena Point Trail, Mokulēʻia side', 'Waialua', 21.5797, -158.2372, { risks: ['sun', 'surf'], first: 'Only the Mokulēʻia side. The Waiʻanae side is closed.' }],
  ]);
  put('look', 'state', [
    ['Nuʻuanu Pali Lookout', 'Honolulu', 21.3665, -157.7935],
    ['Puʻu ʻUalakaʻa Lookout', 'Honolulu', 21.3135, -157.8220],
    ['Lāʻie Point', 'Lāʻie', 21.6485, -157.9145, { note: 'Waves can wash over the rocks, so stay well back from the edge.' }],
    ['Heʻeia State Park', 'Kāneʻohe', 21.4400, -157.8095],
  ]);
  put('look', 'shore', [
    ['Lānaʻi Lookout', 'Honolulu', 21.2764, -157.6857, { note: 'Steep sea cliffs, so stay well back from the edge.' }],
  ]);
  put('falls', 'trail', [
    ['Mānoa Falls', 'Honolulu', 21.3324, -157.8004, { mi: 0.8, level: 'Easy', risks: ['flood', 'foot', 'slide'], fresh: true }],
  ]);
  put('falls', 'valley', [
    ['Waimea Falls', 'Haleʻiwa', 21.6308, -158.0438, { aka: ['waimea valley'], swim: 'You can swim here when the lifeguards open it. They decide at 9 each morning, and everyone wears a life jacket.', first: 'Call first to ask if swimming is open. There is an entry fee.' }],
  ]);

  // ── Hawaii Island, the Hilo side ─────────────────────────────────────
  put('beach', 'county', [
    ['Richardson Ocean Park', 'Hilo', 19.7355, -155.0130, { guard: 'daily' }],
    ['Waiʻuli Beach Park', 'Hilo', 19.7365, -155.0140],
    ['Waiʻolena Beach Park', 'Hilo', 19.7333, -155.0175, { first: 'Surf closed it in late November. Check that it reopened.' }],
    ['Carlsmith Beach Park', 'Hilo', 19.7343, -155.0262, { guard: 'daily' }],
    ['Leleiwi Beach Park', 'Hilo', 19.7342, -155.0287, { guard: 'daily' }],
    ['James Kealoha Beach Park', 'Hilo', 19.7340, -155.0303],
    ['Onekahakaha Beach Park', 'Hilo', 19.7365, -155.0400, { guard: 'daily', first: 'Surf closed it in late November. Check that it reopened.' }],
    ['Reeds Bay Beach Park', 'Hilo', 19.7265, -155.0630],
    ['Honoliʻi Beach Park', 'Hilo', 19.7558, -155.0913, { guard: 'daily', note: 'A surfing beach at a river mouth, so better to watch than swim.' }],
    ['Lehia Beach Park', 'Hilo', 19.7360, -155.0085],
    ['Isaac Hale Beach Park', 'Pāhoa', 19.4590, -154.8413],
    ['Punaluʻu Black Sand Beach', 'Pāhala', 19.1359, -155.5045, { guard: 'daily', note: 'Keep back from resting turtles.' }],
  ]);
  put('look', 'county', [
    ['Kaūmana Caves', 'Hilo', 19.6877, -155.1310, { note: 'A lava tube with a rough, wet floor. Bring a light and sturdy shoes.' }],
    ['Liliʻuokalani Gardens', 'Hilo', 19.7265, -155.0693],
    ['Mokuʻola (Coconut Island)', 'Hilo', 19.7295, -155.0685, { aka: ['mokuola', 'coconut island'] }],
  ]);
  put('look', 'state', [
    ['Boiling Pots', 'Hilo', 19.7153, -155.1306, { fresh: true, note: 'People have drowned in this river. Stay behind the railings.' }],
    ['Wailoa River State Recreation Area', 'Hilo', 19.7190, -155.0755],
    ['MacKenzie State Recreation Area', 'Pāhoa', 19.4383, -154.8645, { first: "Not confirmed open. Check the park notices.", note: 'Sea cliffs with no railing, so stay well back.' }],
  ]);
  put('look', 'national', [
    ['Kīlauea Iki Crater', 'Volcano', 19.4145, -155.2524, { first: 'Parts of the park close at short notice. Check its alerts.' }],
  ]);
  put('falls', 'state', [
    ['Rainbow Falls', 'Hilo', 19.7196, -155.1098, { fresh: true, note: 'Visitors pay to park and to enter. The gates lock at 6 PM.' }],
    ['ʻAkaka Falls', 'Honomū', 19.8532, -155.1562, { fresh: true, first: 'Fallen trees closed part of the path.' }],
  ]);
  put('trail', 'trail', [
    ['Kaūmana Trail', 'Hilo', 19.6760, -155.3282, { mi: 1.5, level: 'Easy', risks: ['foot'] }],
    ['Puʻu ʻŌʻō Trail', 'Hilo', 19.6770, -155.3845, { mi: 3.7, level: 'Moderate', risks: ['hunt', 'foot'] }],
    ['Puʻu Huluhulu Trail', 'Hilo', 19.6865, -155.4647, { mi: 1, level: 'Easy', risks: ['high', 'sun', 'cliff'] }],
  ]);
  put('trail', 'state', [
    ['Kalōpā Nature Trail', 'Honokaʻa', 20.0390, -155.4380, { risks: ['foot'] }],
  ]);

  // ── Left out, and why ────────────────────────────────────────────────
  // So nobody thinks the map missed one. Where they are is only for working out
  // which day they are near: roughly right, never shown and never given away.
  const no = (why, rows) => rows.forEach(([name, lat, lng]) => OUT.push({ name, why, lat, lng }));
  no('closed since a deadly rockslide', [['Sacred Falls', 21.58, -157.91]]);
  no('closed', [['Haʻikū Stairs', 21.41, -157.82], ['Kēalia Trail', 21.57, -158.21], ['Pali Puka Trail', 21.37, -157.79],
    ['Keawaʻula Beach', 21.55, -158.24], ['Lava Tree State Monument', 19.48, -154.90], ['Kīpukapuaulu Trail', 19.44, -155.30]]);
  no('the state lists it as closed', [['Puna Trail', 19.63, -154.97]]);
  no("can't confirm it reopened", [['Maunawili Falls', 21.35, -157.77]]);
  no('no public way in', [['Waipuhia Falls', 21.36, -157.81]]);
  no('private road or permit needed', [['Kaiwa Ridge (Lanikai Pillbox)', 21.39, -157.72], ['Wiliwilinui Ridge', 21.30, -157.76], ['Hawaiʻiloa Ridge', 21.30, -157.75],
    ['Kulanaʻahane Trail', 21.39, -157.85], ['Poamoho Trail', 21.53, -157.95], ['Kuaokalā Trail', 21.55, -158.22], ['Onomea Trail', 19.81, -155.09]]);
  no('no record of a public way in', [['14 named waterfalls above Hilo', 19.72, -155.14]]);
  no('off limits, says the state', [['The “Narnia” waterfalls', 19.72, -155.14]]);

  // ── Near a day ───────────────────────────────────────────────────────
  function metres(a, b) {
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // The trip has it already, perhaps by another name: one name inside the other a
  // short way off ("Carlsmith Beach"), or a telling word in common right beside it
  // ("Richardson's Beach"). Being next door is not enough: a cafe is not the beach.
  const USUAL = /^(beach|ocean|trail|falls|state|point|lookout|valley|county|black|white|garden|gardens|recreation|regional|summit|ridge|plantation|center|centre|coffee|hawaii|hawaiian|island|honolulu|kailua|haleiwa|waikiki)$/;
  const telling = s => plain(s).split(' ').filter(w => w.length > 4 && !USUAL.test(w)).map(w => w.slice(0, 7));
  function had(s, have) {
    const mine = [plain(s.name)].concat(s.aka || []), words = telling(s.name);
    return have.some(x => {
      if (x.id === s.id) return true;
      const it = plain(x.name), same = it.length > 4 && mine.some(m => m.includes(it) || it.includes(m));
      if (typeof x.lat !== 'number' || typeof x.lng !== 'number') return same;
      const far = metres(s, x);
      return (same && far < 3000) || (far < 600 && telling(x.name).some(w => words.includes(w)));
    });
  }
  // stops: the day's public places. have: everything the trip knows already.
  function near(stops, have) {
    const from = (stops || []).filter(s => s && isFinite(s.lat) && isFinite(s.lng));
    const reach = list => list.map(s => {
      const best = from.map(p => ({ p, far: metres(s, p) })).sort((a, b) => a.far - b.far)[0];
      return best && best.far <= NEAR ? Object.assign({}, s, { far: best.far }) : null;
    }).filter(Boolean).sort((a, b) => a.far - b.far);
    return { spots: reach(SPOTS).filter(s => !had(s, have || [])).slice(0, MOST), out: reach(OUT) };
  }

  // ── In words ─────────────────────────────────────────────────────────
  const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function facts(s) {
    const out = [];
    if (s.mi) out.push(`${s.mi} mi ${s.around ? 'round trip' : 'one way'}`);
    if (s.level) out.push(s.level);
    if (s.guard) out.push(s.guard === 'daily' ? 'Lifeguards' : 'Lifeguards on weekends');
    else if (s.kind === 'beach') out.push('No lifeguard listed');
    return out;
  }
  // What to be careful of. Always something for a beach, a trail or fresh water.
  function care(s) {
    const out = [];
    if (s.swim) out.push(s.swim);
    if (s.note) out.push(s.note);
    if (s.winter) out.push(WINTER);
    if (s.kind === 'beach') out.push(s.guard ? 'Ask the lifeguard before you swim. A tower can be empty some days.' : 'Nobody is watching the water here, so swim at a beach with lifeguards.');
    if (s.fresh) out.push(LOOK_ONLY);
    if (s.risks && s.risks.length) out.push(`${cap(and(s.risks.map(r => HAZARD[r])))}. Stay on the marked path.`);
    return out;
  }
  const date = iso => { const [y, m, d] = iso.split('-').map(Number); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${d}, ${y}`; };
  const stale = now => ((now || Date.now()) - Date.parse(`${CHECKED}T12:00:00-10:00`)) / 86400000 > OLD_DAYS;
  // Half hours. State Parks reckons on 1.5 miles an hour for a trail.
  const takes = s => (s.mi ? Math.max(2, Math.ceil(s.mi * (s.around ? 1 : 2) / 1.5 * 2)) : { beach: 4, trail: 4, falls: 2, look: 1 }[s.kind]);

  // As an idea of the trip's own. The cautions go along in its note, so whoever
  // opens it on the day reads them too.
  function toAct(s) {
    return { id: s.id, e: '', name: s.name, type: 'nature', dur: takes(s), cost: 0, cl: (s.closed || []).slice(),
      n: [s.first ? `Check first: ${s.first}` : '', ...care(s), `Closures last checked ${date(CHECKED)}.`].filter(Boolean).join(' ').replace(/'/g, '\u2019'),
      isCustom: true, addr: `${s.name.replace(/'/g, '\u2019')}, ${s.town}, HI`, lat: s.lat, lng: s.lng, url: BY[s.by].url };
  }

  const api = { near, facts, care, toAct, takes, stale, metres, CHECKED, checked: date(CHECKED), BY, KINDS, SPOTS, OUT, NEAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachNature = api;
})(typeof window !== 'undefined' ? window : globalThis);
