/* "Who's coming?" traveling groups on /plan/ (Keith, Dec 14 2026).
   Several family groups, each with an optional name and a city/state or ZIP (pop-up suggestions like the rental list).
   For each group: approximate drive to the rental (or Holden Beach if no rental): straight-line x 1.2 miles,
   about 55 mph, rounded. No routing service. A Directions button opens Google Maps directions (no API key).
   Saved locally (hb-plan-groups-v1) and in the share link (?g=...). Group names are never sent to analytics. */
(function () {
  "use strict";
  var MAX = 10;
  var KEY = "hb-plan-groups-v1";
  var HB = { lat: 33.9126, lng: -78.2636 };
  var sec = document.getElementById("plan-groups");
  if (!sec) return;
  var listEl = document.getElementById("plan-groups-list");
  var addBtn = document.getElementById("plan-group-add");
  var noteEl = document.getElementById("plan-groups-note");
  var PIN = '<svg class="sg-pin" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
  var ST = { alabama:"AL",alaska:"AK",arizona:"AZ",arkansas:"AR",california:"CA",colorado:"CO",connecticut:"CT",delaware:"DE","district of columbia":"DC",florida:"FL",georgia:"GA",hawaii:"HI",idaho:"ID",illinois:"IL",indiana:"IN",iowa:"IA",kansas:"KS",kentucky:"KY",louisiana:"LA",maine:"ME",maryland:"MD",massachusetts:"MA",michigan:"MI",minnesota:"MN",mississippi:"MS",missouri:"MO",montana:"MT",nebraska:"NE",nevada:"NV","new hampshire":"NH","new jersey":"NJ","new mexico":"NM","new york":"NY","north carolina":"NC","north dakota":"ND",ohio:"OH",oklahoma:"OK",oregon:"OR",pennsylvania:"PA","rhode island":"RI","south carolina":"SC","south dakota":"SD",tennessee:"TN",texas:"TX",utah:"UT",vermont:"VT",virginia:"VA",washington:"WA","west virginia":"WV",wisconsin:"WI",wyoming:"WY" };
  function abbr(s) { s = String(s || "").trim(); if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase(); return ST[s.toLowerCase()] || s; }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 60); }

  /* ---------- state ---------- */
  var groups = [];
  var shared = false; /* groups came from someone else's shared link: kept for this view until the viewer changes them */
  function blank() { return { n: "", q: "", label: "", city: "", state: "", lat: null, lng: null }; }
  function norm(g) {
    var o = blank();
    if (!g || typeof g !== "object") return o;
    o.n = clean(g.n, 40); o.q = clean(g.q, 60); o.label = clean(g.label, 60); o.city = clean(g.city, 60); o.state = clean(g.state, 20);
    if (g.lat != null && g.lng != null && isFinite(Number(g.lat)) && isFinite(Number(g.lng))) { o.lat = Number(g.lat); o.lng = Number(g.lng); }
    return o;
  }
  function encodeParam(gs) {
    return gs.filter(function (g) { return g.n || g.q; }).map(function (g) {
      var place = g.label || g.q;
      var ll = g.lat != null ? "@" + g.lat.toFixed(4) + "," + g.lng.toFixed(4) : "";
      var cs = g.city || g.state ? "@" + (g.city || "") + "|" + (g.state || "") : "";
      return encodeURIComponent(g.n) + "~" + encodeURIComponent(place) + ll.replace(/,/g, "%2C") + (cs ? "~" + encodeURIComponent(g.city || "") + "~" + encodeURIComponent(g.state || "") : "");
    }).join("_");
  }
  function decodeParam(s) {
    return String(s || "").split("_").slice(0, MAX).map(function (part) {
      var f = part.split("~"), o = blank();
      try { o.n = clean(decodeURIComponent(f[0] || ""), 40); } catch (e) { o.n = ""; }
      var p = f[1] || "", at = p.indexOf("@");
      var ll = at >= 0 ? p.slice(at + 1) : "";
      if (at >= 0) p = p.slice(0, at);
      try { o.q = clean(decodeURIComponent(p), 60); } catch (e) { o.q = ""; }
      o.label = o.q;
      var m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(ll);
      if (m) { o.lat = Number(m[1]); o.lng = Number(m[2]); }
      try { o.city = clean(decodeURIComponent(f[2] || ""), 60); o.state = clean(decodeURIComponent(f[3] || ""), 20); } catch (e) { /* ignore */ }
      return o;
    }).filter(function (g) { return g.n || g.q; });
  }
  function load() {
    try {
      var q = new URLSearchParams(location.search);
      if (q.has("g")) { shared = true; return decodeParam(q.get("g")); }
    } catch (e) { /* ignore */ }
    try {
      var a = JSON.parse(localStorage.getItem(KEY) || "null");
      if (Array.isArray(a) && a.length) return a.slice(0, MAX).map(norm);
    } catch (e) { /* ignore */ }
    /* Carry over the old single "Where are you traveling from?" answer from this session. */
    try { var old = sessionStorage.getItem("hb-plan-origin"); if (old) { var o = blank(); o.q = clean(old, 60); return [o]; } } catch (e) { /* ignore */ }
    return [];
  }
  function save() {
    if (!shared) { try { localStorage.setItem(KEY, JSON.stringify(groups)); } catch (e) { /* private mode */ } }
    try {
      var url = new URL(location.href);
      var enc = encodeParam(groups);
      if (enc) url.searchParams.set("g", enc); else url.searchParams.delete("g");
      history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    } catch (e) { /* ignore */ }
    if (window.HBPlan && window.HBPlan.refreshShare) window.HBPlan.refreshShare();
  }
  function changed() { shared = false; save(); scheduleBeacon(); }

  /* ---------- destination ---------- */
  function rental() {
    try { if (window.HBPlan && window.HBPlan.rental) return window.HBPlan.rental(); } catch (e) { /* ignore */ }
    return null;
  }
  function dest() {
    var r = rental();
    if (r && isFinite(Number(r.lat)) && isFinite(Number(r.lng))) return { lat: Number(r.lat), lng: Number(r.lng), rental: r.source !== "gps", text: r.address || r.label || "" };
    return { lat: HB.lat, lng: HB.lng, rental: false, text: "" };
  }
  function milesBetween(a, b) {
    var R = 3958.8, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 1.2;
  }
  function driveText(mi) {
    var m = Math.round(mi);
    var mins = Math.round(mi / 55 * 60 / 5) * 5;
    var hr = Math.floor(mins / 60), mm = mins % 60, t;
    if (mins < 60) t = Math.max(5, mins) + " min";
    else t = hr + " hr" + (mm ? " " + mm + " min" : "");
    return "about " + t + ", ~" + m + " mi";
  }
  function dirUrl(g) {
    var d = dest();
    var origin = g.label || g.q;
    var zm = /^(\d{5})\b/.exec(origin); if (zm) origin = zm[1];
    var destination = d.rental && d.text ? d.text + (/holden beach/i.test(d.text) ? "" : ", Holden Beach, NC") : (d.rental ? d.lat.toFixed(5) + "," + d.lng.toFixed(5) : "Holden Beach, NC");
    return "https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent(origin) + "&destination=" + encodeURIComponent(destination) + "&travelmode=driving";
  }

  /* ---------- geocoding (free public lookups, same sources the site's Worker uses) ---------- */
  var geoCache = {};
  function zipLookup(z) {
    return fetch("https://api.zippopotam.us/us/" + z).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var p = j && j.places && j.places[0];
      if (!p) return [];
      var city = p["place name"] || "", st = p["state abbreviation"] || "";
      return [{ label: z + " (" + city + ", " + st + ")", main: z, sub: city + ", " + st, city: city, state: st, lat: Number(p.latitude), lng: Number(p.longitude) }];
    }).catch(function () { return []; });
  }
  function photon(q, limit) {
    return fetch("https://photon.komoot.io/api/?limit=" + (limit || 8) + "&lang=en&layer=city&layer=district&q=" + encodeURIComponent(q))
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        var out = [], seen = {};
        ((j && j.features) || []).forEach(function (f) {
          var p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
          if (!c || (p.countrycode && p.countrycode !== "US")) return;
          if (["city", "town", "village", "hamlet", "municipality", "borough"].indexOf(p.osm_value || "") < 0) return;
          var city = p.name || p.city || "", st = abbr(p.state || "");
          if (!city) return;
          var k = city.toLowerCase() + "|" + st;
          if (seen[k]) return; seen[k] = 1;
          out.push({ type: p.type || "", label: city + (st ? ", " + st : ""), main: city, sub: [p.county && p.county !== city + " County" ? p.county : "", st].filter(Boolean).join(", ") || st, city: city, state: st, lat: Number(c[1]), lng: Number(c[0]) });
        });
        out.sort(function (a, b) { return (a.type === "city" ? 0 : 1) - (b.type === "city" ? 0 : 1); });
        return out;
      }).catch(function () { return []; });
  }
  function lookup(q) {
    q = clean(q, 60);
    if (!q) return Promise.resolve([]);
    if (geoCache[q.toLowerCase()]) return Promise.resolve(geoCache[q.toLowerCase()]);
    var z = /^(\d{5})(?:-\d{4})?$/.exec(q);
    var pr = z ? zipLookup(z[1]) : (/\d{3,}/.test(q) ? Promise.resolve([]) : photon(q, 8));
    return pr.then(function (res) { if (res.length) geoCache[q.toLowerCase()] = res; return res; });
  }

  /* ---------- rendering ---------- */
  function render() {
    if (!groups.length) groups.push(blank());
    listEl.innerHTML = groups.map(function (g, i) {
      return '<div class="pg-group" data-i="' + i + '">' +
        '<div class="pg-head"><span class="pg-num">Group ' + (i + 1) + '</span>' + (groups.length > 1 || g.n || g.q ? '<button type="button" class="pg-remove" data-act="remove" aria-label="Remove group ' + (i + 1) + '">Remove</button>' : "") + '</div>' +
        '<label class="pg-label" for="pg-name-' + i + '">Group name <span class="plan-opt">(optional)</span></label>' +
        '<input class="pg-input" id="pg-name-' + i + '" data-f="n" type="text" maxlength="40" autocomplete="off" placeholder="e.g. Grandma &amp; Grandpa" value="' + esc(g.n) + '">' +
        '<label class="pg-label" for="pg-from-' + i + '">Traveling from (city and state, or ZIP)</label>' +
        '<input class="pg-input" id="pg-from-' + i + '" data-f="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="words" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pg-sug-' + i + '" placeholder="e.g. Atlanta, GA or 27601" value="' + esc(g.label || g.q) + '">' +
        '<ul class="rental-suggest pg-suggest" id="pg-sug-' + i + '" role="listbox" hidden></ul>' +
        '<div class="pg-result" id="pg-res-' + i + '"></div>' +
        '</div>';
    }).join("");
    addBtn.hidden = groups.length >= MAX;
    updateResults();
  }
  function updateResults() {
    var d = dest();
    var to = d.rental ? "to your rental" : "to Holden Beach";
    groups.forEach(function (g, i) {
      var box = document.getElementById("pg-res-" + i);
      if (!box) return;
      if (!(g.label || g.q)) { box.innerHTML = ""; return; }
      var h = "";
      if (g.lat != null && g.lng != null) {
        var mi = milesBetween({ lat: g.lat, lng: g.lng }, d);
        h += '<p class="pg-drive"><b>' + esc(driveText(mi)) + '</b> ' + to + ' <span class="pg-approx">(approximate drive)</span></p>';
      } else if (g.looking) {
        h += '<p class="pg-drive pg-muted">Looking up the drive&hellip;</p>';
      } else {
        h += '<p class="pg-drive pg-muted">Pick your city or ZIP from the list to see the drive.</p>';
      }
      h += '<a class="pg-dir" href="' + esc(dirUrl(g)) + '" target="_blank" rel="noopener">Directions</a>';
      box.innerHTML = h;
    });
    if (noteEl) noteEl.textContent = "Drive times and miles are approximate (estimated from straight-line distance, about 55 mph), " + to + ".";
  }
  function resolveMissing() {
    groups.forEach(function (g, i) {
      if ((g.q || g.label) && (g.lat == null || g.lng == null) && !g.looking && !g.tried) {
        g.looking = true; g.tried = true;
        lookup(g.label || g.q).then(function (res) {
          g.looking = false;
          if (res.length) { var s = res[0]; g.lat = s.lat; g.lng = s.lng; g.city = s.city; g.state = s.state; if (!g.label) g.label = s.label; if (!shared) { try { localStorage.setItem(KEY, JSON.stringify(groups)); } catch (e) {} } }
          updateResults(); scheduleBeacon();
        });
      }
    });
    updateResults();
  }

  /* ---------- suggestions ---------- */
  var timers = {};
  function showSug(i, items, q) {
    var ul = document.getElementById("pg-sug-" + i), inp = document.getElementById("pg-from-" + i);
    if (!ul) return;
    if (!items.length) { ul.hidden = true; ul.innerHTML = ""; if (inp) inp.setAttribute("aria-expanded", "false"); return; }
    ul.innerHTML = items.map(function (s, k) {
      return '<li role="option"><button type="button" data-k="' + k + '">' + PIN + '<span class="sg-text"><span class="sg-main">' + esc(s.main) + '</span><span class="sg-sub">' + esc(s.sub || "") + '</span></span></button></li>';
    }).join("");
    ul._items = items;
    ul.hidden = false;
    if (inp) inp.setAttribute("aria-expanded", "true");
  }
  function hideSug(i) { var ul = document.getElementById("pg-sug-" + i); if (ul) { ul.hidden = true; } var inp = document.getElementById("pg-from-" + i); if (inp) inp.setAttribute("aria-expanded", "false"); }
  function choose(i, s) {
    var g = groups[i]; if (!g) return;
    g.q = s.label; g.label = s.label; g.city = s.city; g.state = s.state; g.lat = s.lat; g.lng = s.lng; g.tried = true; g.looking = false;
    var inp = document.getElementById("pg-from-" + i); if (inp) inp.value = s.label;
    hideSug(i);
    changed(); render();
  }
  listEl.addEventListener("input", function (e) {
    var inp = e.target, row = inp.closest(".pg-group");
    if (!row || !inp.dataset.f) return;
    var i = Number(row.dataset.i), g = groups[i]; if (!g) return;
    if (inp.dataset.f === "n") { g.n = clean(inp.value, 40); changed(); return; }
    var v = clean(inp.value, 60);
    g.q = v; g.label = ""; g.city = ""; g.state = ""; g.lat = null; g.lng = null; g.tried = false;
    changed(); updateResults();
    clearTimeout(timers[i]);
    if (v.length < 2) { hideSug(i); return; }
    timers[i] = setTimeout(function () {
      lookup(v).then(function (res) { var cur = document.getElementById("pg-from-" + i); if (cur && clean(cur.value, 60) === v) showSug(i, res.slice(0, 6), v); });
    }, 300);
  });
  listEl.addEventListener("change", function (e) {
    var inp = e.target, row = inp.closest(".pg-group");
    if (!row || inp.dataset.f !== "q") return;
    var i = Number(row.dataset.i), g = groups[i]; if (!g) return;
    setTimeout(function () { hideSug(i); }, 200);
    if (g.lat == null && g.q) { g.tried = false; resolveMissing(); }
  });
  listEl.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var row = b.closest(".pg-group"); if (!row) return;
    var i = Number(row.dataset.i);
    if (b.dataset.act === "remove") {
      groups.splice(i, 1); if (!groups.length) groups.push(blank());
      changed(); render(); return;
    }
    var ul = b.closest(".pg-suggest");
    if (ul && ul._items && b.dataset.k != null) choose(i, ul._items[Number(b.dataset.k)]);
  });
  listEl.addEventListener("keydown", function (e) {
    var inp = e.target; if (inp.dataset.f !== "q") return;
    var row = inp.closest(".pg-group"), i = Number(row.dataset.i), ul = document.getElementById("pg-sug-" + i);
    if (e.key === "Enter") {
      e.preventDefault();
      if (ul && !ul.hidden && ul._items && ul._items.length) choose(i, ul._items[0]);
      else { hideSug(i); var g = groups[i]; if (g && g.lat == null) { g.tried = false; resolveMissing(); } inp.blur(); }
    } else if (e.key === "Escape") hideSug(i);
  });
  addBtn.addEventListener("click", function () {
    if (groups.length >= MAX) return;
    groups.push(blank()); render();
    var inp = document.getElementById("pg-name-" + (groups.length - 1)); if (inp) inp.focus();
  });

  /* ---------- analytics (no group names) ---------- */
  var beaconTimer = null, lastBeacon = "";
  function beaconGroups() {
    return groups.filter(function (g) { return (g.label || g.q) && g.city; }).map(function (g) {
      var o = { c: g.city, s: g.state || "" };
      if (g.lat != null) o.m = Math.round(milesBetween({ lat: g.lat, lng: g.lng }, HB));
      return o;
    }).slice(0, MAX);
  }
  function sendBeacon(now) {
    clearTimeout(beaconTimer); beaconTimer = null;
    var gs = beaconGroups();
    if (!gs.length || !window.HBPlanData || !window.HBPlanData.groups) return;
    var key = JSON.stringify(gs);
    if (key === lastBeacon) return;
    lastBeacon = key;
    window.HBPlanData.groups(gs, !!now);
  }
  function scheduleBeacon() { clearTimeout(beaconTimer); beaconTimer = setTimeout(function () { sendBeacon(false); }, 4000); }
  window.addEventListener("pagehide", function () { sendBeacon(true); });

  groups = load();
  render();
  resolveMissing();
  if (!shared && groups.some(function (g) { return g.q; })) scheduleBeacon();
  window.HBPlanGroups = {
    param: function () { return encodeParam(groups); },
    refresh: function () { updateResults(); },
    count: function () { return groups.filter(function (g) { return g.n || g.q; }).length; },
    /* Start a new trip (Keith, Dec 15 2026): replaces the groups on this device. list null/[] = empty. */
    reset: function (list) {
      shared = false;
      groups = Array.isArray(list) && list.length ? list.slice(0, MAX).map(norm) : [];
      try { if (groups.length) localStorage.setItem(KEY, JSON.stringify(groups)); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ }
      try { sessionStorage.removeItem("hb-plan-origin"); } catch (e) { /* ignore */ }
      render(); resolveMissing();
    },
    snapshot: function () { try { return JSON.parse(JSON.stringify(groups)); } catch (e) { return []; } },
  };
})();
