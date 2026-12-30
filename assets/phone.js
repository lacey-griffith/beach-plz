// assets/phone.js: the bar at the bottom of the planner, Lists and Crew pages
// on a phone, and the two rows that open the stay and safety cards.
//
// Goes at the end of <body>, after the page's own script. assets/phone.css
// decides when any of it shows, so on a wide screen this changes nothing.
(function () {
  'use strict';
  var page = (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '');
  var onPlanner = page === 'index' && typeof renderAll === 'function';

  var line = function (d) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  };
  var ITEMS = [
    { id: 'plan', page: 'index', href: 'index.html', label: 'Plan',
      icon: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/>' },
    { id: 'lists', page: 'lists', href: 'lists.html', label: 'Lists',
      icon: '<path d="M4 6.5l1.5 1.5L8.5 5M4 13l1.5 1.5 3-3M4 19.5L5.5 21l3-3M12 7h8M12 13.5h8M12 20h8"/>' },
    { id: 'crew', page: 'profile', href: 'profile.html', label: 'Crew',
      icon: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M15.5 5.3a3.5 3.5 0 010 6.4M18 14.6c2.1.8 3.5 2.7 3.5 5.4"/>' },
    { id: 'add', href: 'index.html#add', label: 'Add plan', icon: '<path d="M12 5v14M5 12h14"/>' }
  ];

  // The crew album comes with sign-ins, once it is switched on.
  var album = !!(window.BeachAccounts && window.BeachAccounts.album), onAlbum = page === 'album';
  if (album) {
    ITEMS.splice(2, 0, { id: 'album', page: 'album', href: 'album.html', label: 'Album',
      icon: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="8.8" cy="9.8" r="1.6"/><path d="M4.5 17.5l4.8-4.7 3 2.9 3.3-3.7 4.4 4.5"/>' });
    if (onAlbum) ITEMS[4] = { id: 'add', href: '#add', label: 'Add photos', icon: ITEMS[4].icon };
    var lists = document.getElementById('listsLink');
    if (lists) {
      var link = document.createElement('a');
      link.id = 'albumLink'; link.className = lists.className; link.href = 'album.html'; link.title = 'Everyone\u2019s photos'; link.textContent = 'Album';
      lists.after(link);
    }
  }

  var bar = document.createElement('nav');
  bar.className = album ? 'bar bar-five' : 'bar';
  bar.setAttribute('aria-label', 'Pages');
  bar.innerHTML = ITEMS.map(function (it) {
    return '<a class="bar-item bar-' + it.id + '" href="' + it.href + '"' + (it.page === page ? ' aria-current="page"' : '') + '>'
      + '<span class="bar-ico">' + line(it.icon) + '</span>' + it.label + '</a>';
  }).join('');
  document.body.appendChild(bar);
  document.body.classList.add('has-bar');

  function toTop() {
    var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  }

  // ── Stay and safety: shut until asked for, one open at a time ──
  // Always shut when the page opens, so the door code is not on the first
  // screen of the page for anyone looking over a shoulder.
  var FOLDS = [
    { cls: 'stay', card: document.querySelector('.condo-banner'), label: 'Stay details' },
    { cls: 'safety', card: document.querySelector('.safety-banner'), label: 'Beach safety' }
  ];
  function setFold(which) {
    FOLDS.forEach(function (f) {
      var open = f.cls === which;
      f.card.classList.toggle('open', open);
      f.btn.setAttribute('aria-expanded', String(open));
    });
  }
  if (onPlanner && FOLDS[0].card && FOLDS[1].card) {
    var row = document.createElement('div');
    row.className = 'fold-row';
    FOLDS.forEach(function (f) {
      if (!f.card.id) f.card.id = f.cls + 'Card';
      f.btn = document.createElement('button');
      f.btn.type = 'button';
      f.btn.className = 'fold-btn fold-' + f.cls;
      f.btn.setAttribute('aria-controls', f.card.id);
      f.btn.innerHTML = f.label + line('<path d="M5 9l7 7 7-7"/>');
      f.btn.addEventListener('click', function () { setFold(f.card.classList.contains('open') ? '' : f.cls); });
      row.appendChild(f.btn);
    });
    setFold('');
    FOLDS[0].card.parentNode.insertBefore(row, FOLDS[0].card);
  }

  // ── What a tap does when the page is already the right one ──
  // Plan brings back today. Before or after the trip there is no today, so it
  // leaves the day being looked at alone.
  function showToday() {
    var now = new Date(), two = function (n) { return String(n).padStart(2, '0'); };
    var iso = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
    var i = DAYS.findIndex(function (d, n) { return dayIso(n) === iso; });
    if (i !== -1 && ui.curDay !== DAYS[i].id) { ui.curDay = DAYS[i].id; renderAll(); }
    if (row) setFold('');
    toTop();
  }
  bar.addEventListener('click', function (e) {
    var a = e.target.closest('.bar-item');
    if (!a || e.metaKey || e.ctrlKey) return;
    if (a.classList.contains('bar-add')) {
      if (onAlbum) { e.preventDefault(); window.albumAdd(); return; }
      if (!onPlanner) return;            // the link opens the planner's sheet
      e.preventDefault();
      openSheet();
    } else if (a.getAttribute('aria-current')) {
      e.preventDefault();
      if (onPlanner) showToday(); else toTop();
    }
  });

  // Arrived from another page's Add plan. The mark comes off the address, or a
  // refresh would open the sheet again. The "who are you" card covers the
  // sheet, so anyone who still has to answer that does so first.
  if (onPlanner && location.hash === '#add') {
    history.replaceState(null, '', location.pathname + location.search);
    if (window.innerWidth < 768) openSheet();
  }
})();
