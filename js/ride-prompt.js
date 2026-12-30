/* "Make Your Beach Trip Easier" rentals prompt (was "Need a ride to the beach?") (Keith, Dec 14 2026).
   js/rental.js shows this when a visitor's Near Me / Near My Beach House point is more than half a mile (804 m, straight line)
   from the nearest public beach access on the map. It asks: Golf cart, Bike or Beach cart (wagon), then lists the businesses
   that offer that service. The list is built only from businesses on the map that carry a "rents" tag in data/businesses.geojson
   (for example "rents": ["bike", "beachcart"]); nothing is guessed from names. Premium listings come first, then Featured,
   Basic and Free, nearest first within a level. When the ADA Parking layer is on, the same pop-up also offers the free beach
   wheelchair loaner (details from window.HB_CONFIG.beachWheelchair in js/config.js; hidden while name or phone is empty).
   Loaded on demand, so a normal map visit never fetches this file. */
(function () {
  "use strict";
  var SERVICES = [
    { id: "golfcart", label: "Golf cart", what: "golf cart rentals" },
    { id: "bike", label: "Bike", what: "bike rentals" },
    { id: "beachcart", label: "Beach cart (wagon)", what: "beach cart and wagon rentals" }
  ];
  var LEVELS = ["free", "basic", "featured", "premium"];
  var box = null, api = null, ctx = null;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function ga(name, params) { try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (e) { /* ignore */ } }
  function lvl(p) { if (window.HBPremium) return window.HBPremium.level(p); var n = LEVELS.indexOf(p && p.level); return n >= 0 ? n : (p && p.paid === true ? 2 : 0); }
  /* Level order with Premium counted as Featured, so Premium gets no boost across categories. */
  function baseLvl(p) { return window.HBPremium ? window.HBPremium.baseLevel(p) : Math.min(lvl(p), 2); }
  function dist(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLon = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function walkTime(m) { /* 3 mph */
    var mins = Math.round((m / 1609.344 / 3) * 60);
    return " \u00b7 " + (mins < 1 ? "under 1 min walk" : mins === 1 ? "1 min walk" : mins + " min walk");
  }
  function miles(m) { var mi = m / 1609.344; return (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi"; }
  function telHref(phone) { var d = String(phone || "").replace(/[^0-9]/g, ""); if (d.length === 10) d = "1" + d; return "tel:+" + d; }
  function dirUrl(p, latlng) {
    var tp = p.true_point || [latlng.lng, latlng.lat];
    return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(tp[1] + "," + tp[0])
      + (ctx && typeof ctx.lat === "number" && typeof ctx.lng === "number" ? "&origin=" + encodeURIComponent(ctx.lat + "," + ctx.lng) : ""); /* start from the house / Near Me point */
  }

  var solver = null;
  function providers(service) {
    var feats = (api && api.state && api.state.features) || [], seen = {}, out = [];
    feats.forEach(function (it) {
      if (!it || it.kind !== "business" || !it.latlng || !it.props) return;
      var r = it.props.rents;
      if (!Array.isArray(r) || r.indexOf(service) < 0) return;
      var id = it.props.id || it.props.name;
      if (seen[id]) return;
      seen[id] = true;
      var rm = null;
      if (!hasOrigin()) { out.push({ item: it, p: it.props, level: lvl(it.props), m: null, road: false }); return; }
      if (solver) { try { rm = solver.to(it.latlng); } catch (e) { rm = null; } }
      out.push({ item: it, p: it.props, level: lvl(it.props), m: rm != null ? rm : dist(ctx, it.latlng), road: rm != null });
    });
    out.sort(function (a, b) { return baseLvl(b.p) - baseLvl(a.p) || ((a.m || 0) - (b.m || 0)) || String(a.p.name || "").localeCompare(String(b.p.name || "")); });
    /* Premium first only among its own category. */
    if (window.HBPremium) out = window.HBPremium.withinCategory(out, function (x) { return x.p; });
    return out;
  }

  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "bbs-overlay ride-overlay"; box.hidden = true;
    box.innerHTML = '<div class="bbs-card ride-card" role="dialog" aria-modal="true" aria-labelledby="ride-title">' +
      '<button type="button" class="bbs-x" aria-label="Close" data-ride-close>\u00d7</button>' +
      '<div class="ride-body"></div></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target === box) { close(true); return; }
      var t = e.target.closest("[data-ride-close], [data-ride-svc], [data-ride-back], [data-ride-open], [data-ride-wheel], [data-ride-find], [data-ride-intro]");
      if (!t) return;
      if (t.hasAttribute("data-ride-close")) { close(true); return; }
      if (t.hasAttribute("data-ride-find")) { ga("ride_prompt_find", {}); renderChoices(); return; }
      if (t.hasAttribute("data-ride-intro")) { renderIntro(); return; }
      if (t.hasAttribute("data-ride-back")) { renderChoices(); return; }
      if (t.hasAttribute("data-ride-svc")) { var id = t.getAttribute("data-ride-svc"); ga("ride_prompt_choice", { service: id }); renderList(id); return; }
      if (t.hasAttribute("data-ride-wheel")) { ga("ride_prompt_choice", { service: "wheelchair" }); renderWheel(); return; }
      if (t.hasAttribute("data-ride-open")) openBiz(t.getAttribute("data-ride-open"));
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) close(true); });
    return box;
  }
  function body() { return box.querySelector(".ride-body"); }
  function close(dismissed) { if (box && !box.hidden) { box.hidden = true; if (dismissed) ga("ride_prompt_dismiss", {}); } }

  function wheelCfg() {
    var w = window.HB_CONFIG && window.HB_CONFIG.beachWheelchair;
    if (!w || !String(w.name || "").trim() || !String(w.phone || "").trim()) return null;
    return { name: String(w.name).trim(), phone: String(w.phone).trim(), note: String(w.note || "").trim() };
  }

  function hasOrigin() { return !!ctx && typeof ctx.lat === "number" && typeof ctx.lng === "number" && isFinite(ctx.lat) && isFinite(ctx.lng); }

  function nearestLine() {
    if (!ctx || ctx.meters == null) return "";
    return '<p class="ride-nearest">Nearest beach access: ' + esc(miles(ctx.meters)) + (ctx.road ? " by road" : " straight line") + esc(walkTime(ctx.meters)) + '</p>';
  }

  /* First view (Keith, Dec 14 2026): "Make Your Beach Trip Easier". "Find Local Rentals" reveals the rental choices. */
  function renderIntro() {
    var far = !!ctx.far, wheel = !!ctx.wheel && !!wheelCfg();
    if (!far) { renderChoices(); return; }
    var h = '<h2 id="ride-title">Make Your Beach Trip Easier</h2>' +
      '<p class="ride-lead">Need a little help getting to the beach?</p>' +
      nearestLine() +
      '<p class="ride-copy">Does your rental include everything you need? Find local rentals for beach carts, golf carts, bicycles, and more.</p>' +
      '<button type="button" class="bbs-btn ride-find" data-ride-find>Find Local Rentals</button>';
    if (wheel) h += '<button type="button" class="bbs-btn ride-choice ride-wheel" data-ride-wheel>Need a beach wheelchair? Free loaner, request ahead.</button>';
    h += '<button type="button" class="ride-later" data-ride-close>Not right now? Close</button>';
    body().innerHTML = h;
    box.hidden = false;
    var c = box.querySelector(".ride-card"); if (c) c.scrollTop = 0;
  }

  function renderChoices() {
    var far = !!ctx.far, wheel = !!ctx.wheel && !!wheelCfg();
    var h;
    if (far) {
      h = '<h2 id="ride-title">Make Your Beach Trip Easier</h2>' + nearestLine();
    } else {
      h = '<h2 id="ride-title">Need a beach wheelchair?</h2><p class="bbs-sub">Free loaner, request ahead.</p>';
    }
    if (far) h += SERVICES.map(function (s) { return '<button type="button" class="bbs-btn ride-choice" data-ride-svc="' + s.id + '">' + esc(s.label) + '</button>'; }).join("");
    if (wheel) h += '<button type="button" class="bbs-btn ride-choice ride-wheel" data-ride-wheel>' + (far ? "Need a beach wheelchair? Free loaner, request ahead." : "Beach wheelchair: free loaner") + '</button>';
    if (far) h += '<button type="button" class="bbs-btn alt ride-back" data-ride-intro>Back</button>';
    h += '<button type="button" class="ride-later" data-ride-close>' + (far ? "Not right now? Close" : "Close") + '</button>';
    body().innerHTML = h;
    box.hidden = false;
  }

  function renderWheel() {
    var w = wheelCfg();
    if (!w) { renderChoices(); return; }
    var h = '<h2 id="ride-title">Beach wheelchair</h2>' +
      '<p class="bbs-sub">Free loaner, request ahead. These wheelchairs roll on sand.</p>' +
      '<div class="ride-biz ride-wheelbox"><b>' + esc(w.name) + '</b>' +
      (w.note ? '<p class="ride-desc">' + esc(w.note) + '</p>' : '') +
      '<div class="biz-actions"><a class="biz-btn call ride-btn" href="' + telHref(w.phone) + '" aria-label="Call ' + esc(w.name) + '">Call ' + esc(w.phone) + '</a></div></div>';
    if (ctx.far) h += '<button type="button" class="bbs-btn alt ride-back" data-ride-back>Back</button>';
    else h += '<button type="button" class="bbs-btn alt ride-no" data-ride-close>Close</button>';
    body().innerHTML = h;
    var c = box.querySelector(".ride-card"); if (c) c.scrollTop = 0;
  }

  function rowHtml(r) {
    var p = r.p, n = r.level;
    var h = '<li class="biz-card ride-biz lvl-' + LEVELS[n] + (n >= 3 ? " premium" : "") + '"' + (p.id ? ' data-itin-key="b:' + esc(p.id) + '"' : "") + ">";
    h += '<button type="button" class="ride-name" data-ride-open="' + esc(p.id) + '"><b>' + esc(p.name) + '</b>' + (n >= 3 ? ' <span class="biz-premium">Premium</span>' : "") + '</button>';
    h += '<span class="ride-meta">' + (p.pin != null ? "Pin " + esc(String(p.pin)) + (r.m != null ? " \u2022 " : "") : "") + (r.m != null ? esc(miles(r.m)) + (r.road ? " by road" : " straight line") + " from you" : "") + '</span>';
    if (n >= 2 && p.description) h += '<p class="ride-desc">' + esc(p.description) + '</p>';
    h += '<div class="biz-actions">';
    if (p.phone) h += '<a class="biz-btn call ride-btn" href="' + telHref(p.phone) + '" aria-label="Call ' + esc(p.name) + '">Call ' + esc(p.phone) + '</a>';
    h += '<a class="biz-btn dirs ride-btn" href="' + esc(dirUrl(p, r.item.latlng)) + '" target="_blank" rel="noopener noreferrer" aria-label="Directions to ' + esc(p.name) + '">Directions</a>';
    h += '</div></li>';
    return h;
  }

  function renderList(id) {
    var s = SERVICES.filter(function (x) { return x.id === id; })[0] || SERVICES[0];
    var rows = providers(id);
    var h = '<h2 id="ride-title">' + esc(s.label) + ' rentals</h2>';
    if (rows.length) {
      h += '<p class="bbs-sub">Businesses on the map that rent this. Tap a name to see its card.</p><ul class="ride-list">' + rows.map(rowHtml).join("") + '</ul>';
    } else {
      h += '<p class="bbs-sub">No ' + esc(s.what) + ' are on the Family Map yet.</p>' +
        '<p class="ride-empty">Run a ' + esc(s.label.toLowerCase().replace(/ \(.*$/, "")) + ' business on Holden Beach? <a href="advertise/">See how to get listed</a>.</p>';
    }
    h += '<button type="button" class="bbs-btn alt ride-back" data-ride-back>Back</button>';
    body().innerHTML = h;
    var c = box.querySelector(".ride-card"); if (c) c.scrollTop = 0;
  }

  function openBiz(id) {
    var feats = (api && api.state && api.state.features) || [], f = null;
    for (var i = 0; i < feats.length; i++) { if (feats[i].kind === "business" && feats[i].props && feats[i].props.id === id) { f = feats[i]; break; } }
    if (!f) return;
    close(false);
    try { if (window.HBRental && window.HBRental.close) window.HBRental.close(); } catch (e) { /* ignore */ }
    var cb = document.getElementById("ly-business"); if (cb) cb.checked = true;
    if (api.applyOverlayVisibility) api.applyOverlayVisibility();
    if (api.goTo) api.goTo(f.latlng, 17, f.layer, true);
  }

  /* opts: { lat, lng, meters } = the visitor's point and the straight-line distance to the nearest public beach access */
  function show(opts) {
    api = window.HBMap; if (!api || !opts) return;
    ctx = { lat: opts.lat, lng: opts.lng, meters: opts.meters, road: !!opts.road, far: !!opts.far, wheel: !!opts.wheel };
    solver = null;
    try { if (window.HBRoad && window.HBRoad.ready()) solver = window.HBRoad.from(ctx); } catch (e) { solver = null; }
    if (!ctx.far && !(ctx.wheel && wheelCfg())) return;
    ensureBox();
    renderIntro();
    ga("ride_prompt_shown", { dist_band: !ctx.far ? "ada_layer" : opts.meters < 1609 ? "0.5-1mi" : opts.meters < 3219 ? "1-2mi" : "2mi+", wheelchair: ctx.wheel && !!wheelCfg() });
  }
  /* "Rentals" chip beside Deals in Near My Beach House (always available). Opens the same panel; uses the house / Near Me
     point and its road distance to the nearest beach access when there is one, otherwise just the provider lists. */
  function open(opts) {
    api = window.HBMap; if (!api) return;
    opts = opts || {};
    var has = typeof opts.lat === "number" && typeof opts.lng === "number" && isFinite(opts.lat) && isFinite(opts.lng);
    ctx = { lat: has ? opts.lat : null, lng: has ? opts.lng : null, meters: has && opts.meters != null ? opts.meters : null, road: !!opts.road, far: true, wheel: !!opts.wheel };
    solver = null;
    if (has) { try { if (window.HBRoad && window.HBRoad.ready()) solver = window.HBRoad.from(ctx); } catch (e) { solver = null; } }
    ensureBox();
    renderIntro();
    ga("ride_button_open", { has_origin: has, wheelchair: ctx.wheel && !!wheelCfg() });
  }
  window.HBRide = { show: show, open: open, providers: function (s, o) { api = window.HBMap; ctx = o; return providers(s); } };
})();
