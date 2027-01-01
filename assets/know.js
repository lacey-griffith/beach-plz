// What to know before going to a place, for its details window.
//
// Public places only, in our own words, read on Jan 1, 2027 from the page named
// on each row: the place's own website, the park's, or a news or guide page
// where those say nothing. Nothing here comes from Google's listings, which an
// app may not keep. A fee or a closure changes, so each says when it was read.
//
//   phone   its own number, for "call first"
//   addr    where it is, for a copy of the place that has no address
//   fee     said in place of Free
//   hours   said when it keeps no set hours
//   notes   the need-to-knows, one line each
//   at      the street, when the name alone could be another branch
//
// Loaded by the planner with a plain <script> after places.js, and by
// tools/know.test.mjs under node.
(function (root) {
  'use strict';
  const P = root.BeachPlaces || (typeof require === 'function' ? require('./places.js') : null);
  const KEAAU = { phone: '808-731-4880', addr: '16-586 Old Volcano Rd, Keaʻau, HI 96749' };

  const KNOW = [
    // Big Island
    // dlnr.hawaii.gov/dsp/parks/hawaii/wailuku-river-state-park/
    [['Rainbow Falls', 'Rainbow Falls, Hilo'], { addr: 'Rainbow Drive, Hilo', fee: '$5 each, $10 to park', notes: [
      'Cards only, no cash.',
      "$5 a person plus $10 a car. Free with a Hawaii ID, and for kids 3 and under.",
      'The gate is locked at 6pm.',
      'The same fee covers Boiling Pots.'] }],
    // nps.gov/havo/planyourvisit/hike_day_puuloa.htm and fees.htm
    [['Puʻuloa Petroglyphs', 'Puʻu Loa Petroglyphs'], { addr: 'Chain of Craters Road, Hawaiʻi Volcanoes National Park', fee: 'Park entry', notes: [
      "It's inside the volcano park: $30 a car, cards only.",
      'The walk is 1.4 miles there and back, about 1 to 1.5 hours, over uneven lava.',
      'Bring water, a hat, sunscreen and rain gear.',
      'Stay on the boardwalk at the carvings.'] }],
    // westhawaiitoday.com, Dec 14, 2026; lovebigisland.com, updated Dec 24, 2026
    [['Punaluʻu Black Sand Beach', 'Punaluʻu Beach', 'Punaluʻu Black Sand Beach Park', 'Punaluʻu Beach Park'], { addr: 'Ninole Loop Road, off Highway 11 before mile marker 56', notes: [
      'No lifeguard, and strong currents. Better for looking than swimming.',
      'The restrooms were closed in late December, with a few portable toilets.',
      'A guide listed $20 to park by the pavilions. The free lot at the north end holds a few cars.',
      'Stay at least 10 feet from the turtles.'] }],
    // wildcraftedhawaii.com
    [['Wild Crafted Hawaii', 'Wild Crafted'], { notes: [
      'Its website lists market stalls, not a shop: Hilo Farmers Market on Wed and Sat, Makuʻu Market on Sun.'] }],
    // hilofarmersmarket.com
    [['Hilo Farmers Market', "Hilo Farmer's Market"], { notes: ['The big days are Wed and Sat. Other days have fewer stalls.'] }],
    // hilocoffeecorner.com, perfectharmonyhawaii.com
    [['Hilo Coffee Corner'], { phone: '808-896-9811', addr: '101 Aupuni St, Hilo, HI 96720', notes: ["It's in the front lobby of the building."] }],
    [['Perfect Harmony Boutique & Tea Room', 'Perfect Harmony'], { phone: '808-934-0333' }],
    // its ordering page on toast.app
    [['Countryside Cafe Keaʻau', 'Countryside Cafe - Keaʻau'], KEAAU],
    [['Countryside Cafe'], { ...KEAAU, at: '16-586 old volcano rd' }],
    // Oahu
    // laakeahealing.com
    [['Laʻakea Healing & Apothecary', 'Laʻakea Healing'], { phone: '808-285-8818', hours: 'By appointment only', notes: ['Book before you go.'] }],
    // The market's own page
    [["KCC Farmers' Market"], { notes: ['Park in Lot C or Lot E.', "There's an ATM at the market."] }],
    // hawaiicatcafe.org/faqs
    [['Hawaii Cat Cafe'], { at: '415 kapahulu ave', phone: '808-744-3192', notes: [
      'The cat lounge has limited room, so the cafe suggests booking.',
      'Ages 15 and under need an adult, with at most two kids under 12 per adult.'] }],
    // plantoem.com
    [['Plantoem Cafe', 'Plantoem'], { phone: '808-807-7826', addr: '3457 Waialae Ave, Unit 203, Honolulu, HI 96816' }],
  ];

  const BY = new Map();
  KNOW.forEach(([names, x]) => names.forEach(n => BY.set(P.plain(n), x)));

  // What is known of one place on a Hawaii trip, and {} when nothing is.
  function about(place, trip) {
    if (!place || !P.inHawaii(trip)) return {};
    const hit = BY.get(P.plain(place.name)), line = P.street(place.addr);
    return hit && (!hit.at || line === hit.at || line.startsWith(hit.at + ' ')) ? hit : {};
  }

  const api = { about, all: KNOW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BeachKnow = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
