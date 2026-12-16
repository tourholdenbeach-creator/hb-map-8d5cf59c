/* "It's raining today!" pop-up (Keith, Dec 14 2026; headline wording Keith, Dec 16 2026: "it's raining today. Are you looking for
   activities for your family?"). Loaded on demand by js/rain-boot.js; see that file for the forecast source, the rainy rule and when
   it is allowed to show.
   The list is built ONLY from the businesses on the map (data/businesses.geojson) that carry "rainy": true (an explicit tag set by hand
   from each business's name and category; "rainy_kind" is the short label shown on the row). Order: same as the ride pop-up and Near Me:
   Featured (Premium counts as Featured here), Basic, Free, nearest first within a level, then a Premium business moves first only among
   its own category (js/premium-order.js, Keith Dec 15 2026).
   NEAR: measured from the selected beach house if there is one, else from the Near Me GPS point, else from the island center.
   ROAD DISTANCE: measure() uses window.HBRoad (js/road-dist.js: HBRoad.from(origin).to(place), road metres) whenever it is on the page
   and loaded; otherwise it falls back to the straight-line distance.
   HEADER ART: Keith's real illustrated family (assets/rain-family.webp, a resized copy of sales-kit/assets/family.png, the art postcard B
   uses) with a beach umbrella, cloud and rain drawn in code (SVG below). The people are never redrawn.
   The smaller, shorter header is the default (the list matters more); PREVIEW ONLY: ?rainhdr=big shows the larger header. */
(function () {
  "use strict";
  var LEVELS = ["free", "basic", "featured", "premium"];
  var CENTER = { lat: 33.914, lng: -78.272 }; /* island center (same point Near My Beach House biases to) */
  var FAR_M = 15000; /* a saved point farther than this from the island (testing from home) counts as no point */
  var PAGE = 6;
  var box = null, api = null, ctx = null, shown = 0, opts = null;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function ga(name, params) { try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (e) { /* ignore */ } }
  function lvl(p) { if (window.HBPremium) return window.HBPremium.level(p); var n = LEVELS.indexOf(p && p.level); return n >= 0 ? n : (p && p.paid === true ? 2 : 0); }
  function baseLvl(p) { return window.HBPremium ? window.HBPremium.baseLevel(p) : Math.min(lvl(p), 2); }
  function straight(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLon = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function miles(m) { var mi = m / 1609.344; return (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi"; }
  function telHref(phone) { var d = String(phone || "").replace(/[^0-9]/g, ""); if (d.length === 10) d = "1" + d; return "tel:+" + d; }

  /* Where distances start: { lat, lng, kind: "house" | "gps" | "center" } */
  function origin() {
    var o = null;
    try { o = window.HBRental && window.HBRental.origin ? window.HBRental.origin() : null; } catch (e) { o = null; }
    if (o && isFinite(o.lat) && isFinite(o.lng) && straight(o, CENTER) < FAR_M) return { lat: o.lat, lng: o.lng, kind: o.source === "gps" ? "gps" : "house" };
    return { lat: CENTER.lat, lng: CENTER.lng, kind: "center" };
  }

  /* Road distance. Returns { meters, road: true when every place was measured by road }. */
  function measure(from, places) {
    var solver = null;
    try { if (window.HBRoad && window.HBRoad.ready && window.HBRoad.ready()) solver = window.HBRoad.from(from); } catch (e) { solver = null; }
    var byRoad = !!solver, out = [];
    places.forEach(function (ll) {
      var d = null;
      if (solver) { try { d = solver.to(ll); } catch (e) { d = null; } }
      if (d == null || !isFinite(d)) { d = straight(from, ll); byRoad = false; }
      out.push(d);
    });
    return { meters: out, road: byRoad };
  }

  function spots() {
    var feats = (api && api.state && api.state.features) || [], seen = {}, out = [];
    feats.forEach(function (it) {
      if (!it || it.kind !== "business" || !it.latlng || !it.props || it.props.rainy !== true) return;
      var id = it.props.id || it.props.name;
      if (seen[id]) return;
      seen[id] = true;
      out.push({ item: it, p: it.props, level: lvl(it.props) });
    });
    return out;
  }

  function rows() {
    var from = ctx.from, list = spots(), m = measure(from, list.map(function (r) { return r.item.latlng; }));
    list.forEach(function (r, i) { r.m = m.meters[i]; });
    list.sort(function (a, b) { return baseLvl(b.p) - baseLvl(a.p) || a.m - b.m || String(a.p.name || "").localeCompare(String(b.p.name || "")); });
    if (window.HBPremium) list = window.HBPremium.withinCategory(list, function (x) { return x.p; });
    ctx.road = m.road;
    return list;
  }

  function dirUrl(p, ll) {
    var tp = p.true_point || [ll.lng, ll.lat];
    var u = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(tp[1] + "," + tp[0]);
    if (ctx.from.kind !== "center") u += "&origin=" + encodeURIComponent(ctx.from.lat + "," + ctx.from.lng); /* start from the house / Near Me point */
    return u;
  }

  /* ---- Header art (all drawn in code) ---- */
  /* Beach umbrella seen from the front: domed canopy, 8 panels (teal / cream / gold), scalloped lower edge, pole and a little finial. */
  function umbrellaSvg(cls) {
    var L = 4, Rr = 196, n = 8, w = (Rr - L) / n, cols = ["#0a7080", "#fffbf4", "#d6b03e", "#fffbf4"];
    var d = "M" + L + " 72 C 8 34, 44 6, 100 6 C 156 6, 192 34, 196 72";
    for (var k = n - 1; k >= 0; k--) { var x0 = L + w * k; d += " Q" + (x0 + w / 2).toFixed(1) + " 86 " + x0.toFixed(1) + " 72"; }
    d += " Z";
    var s = '<svg class="' + cls + '" viewBox="0 -9 200 160" aria-hidden="true" focusable="false">';
    s += '<path d="M100 74 V232" stroke="#8a6a3a" stroke-width="4.5" stroke-linecap="round"/>';
    s += '<path d="M100 74 V232" stroke="#c9a36a" stroke-width="1.6" stroke-linecap="round"/>';
    s += '<clipPath id="rain-umb-' + cls + '"><path d="' + d + '"/></clipPath>';
    s += '<g clip-path="url(#rain-umb-' + cls + ')">';
    for (var i = 0; i < n; i++) {
      var xa = L + w * i - 3, xb = xa + w + 6;
      var bend = (i < 4 ? -1 : 1) * Math.abs(i - 3.5) * 3;
      s += '<path d="M100 6 Q' + ((100 + xa) / 2 + bend).toFixed(1) + ' 40 ' + xa.toFixed(1) + ' 92 L' + xb.toFixed(1) + ' 92 Q' + ((100 + xb) / 2 + bend).toFixed(1) + ' 40 100 6 Z" fill="' + cols[i % 4] + '"/>';
    }
    s += "</g>";
    s += '<path d="' + d + '" fill="none" stroke="#064e5c" stroke-width="2.6" stroke-linejoin="round"/>';
    s += '<path d="M100 6 V-2" stroke="#064e5c" stroke-width="2.4" stroke-linecap="round"/>';
    s += '<circle cx="100" cy="-3" r="3.6" fill="#d6b03e" stroke="#064e5c" stroke-width="1.6"/>';
    s += "</svg>";
    return s;
  }
  function cloudSvg(cls) {
    return '<svg class="' + cls + '" viewBox="0 0 160 70" aria-hidden="true" focusable="false">' +
      '<path d="M30 62 C12 62 6 46 18 38 C16 24 32 14 44 22 C50 6 76 4 84 20 C96 12 114 20 112 32 C130 30 140 46 128 56 C124 61 118 62 112 62 Z" fill="#b9c3cf" stroke="#8d99a8" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M40 30 C44 22 54 20 60 24" fill="none" stroke="#d6dde5" stroke-width="3" stroke-linecap="round"/></svg>';
  }
  function dropsHtml() {
    var h = '<div class="rain-drops" aria-hidden="true">', seed = [4, 17, 29, 41, 53, 66, 78, 90, 11, 35, 60, 84, 23, 47, 72, 96, 8, 55];
    for (var i = 0; i < seed.length; i++) {
      h += '<i style="left:' + seed[i] + '%;animation-delay:-' + ((i * 0.37) % 1.6).toFixed(2) + 's;animation-duration:' + (1.3 + (i % 4) * 0.2).toFixed(1) + 's"></i>';
    }
    return h + "</div>";
  }
  function heroHtml(alt) {
    return '<div class="rain-hero' + (alt ? " rain-hero-alt" : "") + '" aria-hidden="true">' +
      cloudSvg("rain-cloud c1") + (alt ? "" : cloudSvg("rain-cloud c2")) + dropsHtml() +
      '<img class="rain-fam" src="assets/rain-family.webp" alt="" width="640" height="565" decoding="async">' +
      umbrellaSvg("rain-umb") + "</div>";
  }

  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "bbs-overlay rain-overlay"; box.hidden = true;
    box.innerHTML = '<div class="bbs-card rain-card" role="dialog" aria-modal="true" aria-labelledby="rain-title">' +
      '<button type="button" class="bbs-x" aria-label="Close" data-rain-close>\u00d7</button><div class="rain-body"></div></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target === box) { close("backdrop"); return; }
      var t = e.target.closest("[data-rain-close], [data-rain-open], [data-rain-more], a[data-rain-act]");
      if (!t) return;
      if (t.hasAttribute("data-rain-close")) { close(t.getAttribute("data-rain-close") || "x"); return; }
      if (t.hasAttribute("data-rain-more")) { shown += PAGE; ga("rain_prompt_tap", { action: "more" }); render(); return; }
      if (t.hasAttribute("data-rain-open")) { tap("card", t.getAttribute("data-rain-open")); openBiz(t.getAttribute("data-rain-open")); return; }
      tap(t.getAttribute("data-rain-act"), t.getAttribute("data-rain-id")); /* Call / Directions links follow their href */
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) close("escape"); });
    return box;
  }

  function mark(a) {
    if (opts && opts.forced) return;
    try {
      var d = JSON.parse(localStorage.getItem("hb-rain-v1") || "null") || {};
      if (d.a === "shown" || a === "tap") { d.a = a; localStorage.setItem("hb-rain-v1", JSON.stringify(d)); }
    } catch (e) { /* ignore */ }
  }
  function tap(action, id) { ga("rain_prompt_tap", { action: action, business_id: id || "", test: opts && opts.forced ? 1 : 0 }); mark("tap"); }
  function close(how) {
    if (!box || box.hidden) return;
    box.hidden = true;
    document.body.classList.remove("hb-rain-on");
    ga("rain_prompt_dismiss", { how: how, test: opts && opts.forced ? 1 : 0 });
    mark("dismiss");
  }

  function sub() {
    var k = ctx.from.kind, how = ctx.road ? " by road" : "";
    var where = k === "house" ? "from your beach house" : k === "gps" ? "from you" : "from the island center";
    return "Indoor-friendly spots on the map, nearest first, " + where + how + ".";
  }

  function rowHtml(r) {
    var p = r.p, n = r.level;
    var h = '<li class="rain-biz lvl-' + LEVELS[n] + (n >= 3 ? " premium" : "") + '">';
    h += '<button type="button" class="rain-name" data-rain-open="' + esc(p.id) + '"><b>' + esc(p.name) + '</b>' + (n >= 3 ? ' <span class="biz-premium">Premium</span>' : "") + '</button>';
    h += '<span class="rain-meta">' + (p.rainy_kind ? esc(p.rainy_kind) + " \u2022 " : "") + (p.pin != null ? "Pin " + esc(String(p.pin)) + " \u2022 " : "") + esc(miles(r.m)) + (ctx.road ? " by road" : "") + '</span>';
    if (n >= 2 && p.description) h += '<p class="rain-desc">' + esc(p.description) + '</p>';
    h += '<div class="rain-actions">';
    if (p.phone) h += '<a class="rain-btn call" data-rain-act="call" data-rain-id="' + esc(p.id) + '" href="' + telHref(p.phone) + '" aria-label="Call ' + esc(p.name) + '">Call</a>';
    h += '<a class="rain-btn dirs" data-rain-act="directions" data-rain-id="' + esc(p.id) + '" href="' + esc(dirUrl(p, r.item.latlng)) + '" target="_blank" rel="noopener noreferrer" aria-label="Directions to ' + esc(p.name) + '">Directions</a>';
    h += '</div></li>';
    return h;
  }

  function render() {
    var list = rows();
    var dry = !!(opts && opts.dry); /* opened from an always-on entry on a day that is not rainy: neutral header */
    var h = heroHtml(!(opts && opts.alt === false)) + (dry
      ? '<h2 id="rain-title">Planning for a rainy day?</h2><p class="rain-ask">Indoor and rainy-day ideas for your family</p>'
      : '<h2 id="rain-title">It\u2019s raining today!</h2><p class="rain-ask">Looking for activities for your family?</p>');
    if (opts && opts.forecast && !dry) h += '<p class="rain-fc">Today\u2019s forecast: ' + esc(opts.forecast) + '</p>';
    if (list.length) {
      h += '<p class="bbs-sub">' + esc(sub()) + ' Tap a name to see it on the map.</p><ul class="rain-list">' + list.slice(0, shown).map(rowHtml).join("") + '</ul>';
      if (list.length > shown) h += '<button type="button" class="bbs-btn alt rain-more" data-rain-more>Show more (' + (list.length - shown) + ')</button>';
    } else {
      h += '<p class="bbs-sub">No indoor spots are tagged on the map yet.</p>';
    }
    h += '<button type="button" class="bbs-btn rain-no" data-rain-close="no_thanks">No thanks</button>';
    var body = box.querySelector(".rain-body"), top = box.querySelector(".rain-card").scrollTop;
    body.innerHTML = h;
    box.querySelector(".rain-card").scrollTop = top;
    return list.length;
  }

  function openBiz(id) {
    var feats = (api && api.state && api.state.features) || [], f = null;
    for (var i = 0; i < feats.length; i++) { if (feats[i].kind === "business" && feats[i].props && feats[i].props.id === id) { f = feats[i]; break; } }
    if (!f) return;
    box.hidden = true; document.body.classList.remove("hb-rain-on"); mark("tap");
    try { if (window.HBRental && window.HBRental.close) window.HBRental.close(); } catch (e) { /* ignore */ }
    var cb = document.getElementById("ly-business"); if (cb) cb.checked = true;
    if (api.applyOverlayVisibility) api.applyOverlayVisibility();
    if (api.goTo) api.goTo(f.latlng, 17, f.layer, true);
  }

  function show(o) {
    api = window.HBMap; opts = o || {};
    if (!api || !api.state) return;
    ctx = { from: origin(), road: false };
    ensureBox();
    shown = PAGE;
    if (!render()) { box.hidden = true; return; } /* nothing tagged: do not show an empty pop-up */
    box.hidden = false;
    document.body.classList.add("hb-rain-on");
    ga("rain_prompt_shown", { origin: ctx.from.kind, road: ctx.road ? 1 : 0, test: opts.forced ? 1 : 0 });
    /* when the road graph arrives after the pop-up is up, re-sort by road distance */
    try {
      if (window.HBRoad && !window.HBRoad.ready()) {
        if (window.HBRoad.onReady) window.HBRoad.onReady(function () { if (box && !box.hidden) render(); });
        if (window.HBRoad.load) window.HBRoad.load();
      }
    } catch (e) { /* ignore */ }
    var c = box.querySelector(".rain-card"); if (c) c.scrollTop = 0;
  }
  window.HBRain = { show: show, spots: function () { api = window.HBMap; return spots(); } };
})();
