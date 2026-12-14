/* Anonymous "Plan My Vacation data" beacon for /plan/ and the map's Near My Beach House (Keith, Dec 14 2026).
   Sends only: trip dates, add-on choices, luggage help, grocery picks, the rental address checked, and an optional
   "Where are you traveling from?" city/ZIP, plus a random id for this trip in this browser session.
   Never notes, names, emails or phones. Debounced 4 s after the last change, or right away on share / leaving the page.
   One row per trip per session; later sends update that row. */
(function () {
  "use strict";
  if (window.HBPlanData) return;
  var API = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var timer = null, pending = {}, lastSent = {};
  function rnd() {
    var a = new Uint8Array(12);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function sidFor(trip) {
    var key = "hb-pv-sid:" + (trip || "nodates");
    try {
      var s = sessionStorage.getItem(key);
      if (!s) {
        /* A rental checked before dates were picked joins the dated trip instead of making a second row. */
        if (trip) { s = sessionStorage.getItem("hb-pv-sid:nodates"); if (s) { sessionStorage.setItem(key, s); sessionStorage.removeItem("hb-pv-sid:nodates"); } }
        if (!s) { s = rnd(); sessionStorage.setItem(key, s); }
        if (trip) sessionStorage.setItem("hb-pv-trip", trip);
      }
      return s;
    } catch (e) { return rnd(); }
  }
  function latestTrip() {
    try { return sessionStorage.getItem("hb-pv-trip") || ""; } catch (e) { return ""; }
  }
  function post(body) {
    if (navigator.sendBeacon) {
      try { if (navigator.sendBeacon(API + "/api/plan-vacation", new Blob([body], { type: "text/plain" }))) return; } catch (e) { /* fall through */ }
    }
    try { fetch(API + "/api/plan-vacation", { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(function () {}); } catch (e) { /* ignore */ }
  }
  function flush() {
    clearTimeout(timer); timer = null;
    var p = pending; pending = {};
    var keys = Object.keys(p);
    if (!keys.length) return;
    var trip = p.from ? p.from + "|" + (p.to || p.from) : latestTrip();
    var sid = sidFor(trip);
    var out = { sid: sid };
    keys.forEach(function (k) { out[k] = p[k]; });
    var body = JSON.stringify(out);
    if (lastSent[sid] === body) return;
    lastSent[sid] = body;
    post(body);
  }
  function queue(fields, now) {
    Object.keys(fields).forEach(function (k) { if (fields[k] !== undefined) pending[k] = fields[k]; });
    clearTimeout(timer);
    if (now) flush(); else timer = setTimeout(flush, 4000);
  }
  window.HBPlanData = {
    /* state: { a, lg, gr, from, to, rental, origin } */
    choices: function (state, now) {
      try {
        var f = { a: state.a || "", lg: state.lg || "", gr: state.gr || "" };
        if (state.from && /^\d{4}-\d{2}-\d{2}$/.test(state.from)) { f.from = state.from; f.to = /^\d{4}-\d{2}-\d{2}$/.test(state.to || "") ? state.to : state.from; }
        if (state.rental) f.rental = String(state.rental).slice(0, 120);
        if (state.origin) f.origin = String(state.origin).slice(0, 60);
        queue(f, now);
      } catch (e) { /* never break the page */ }
    },
    rental: function (address) {
      try { if (address) queue({ rental: String(address).slice(0, 120) }, false); } catch (e) { /* ignore */ }
    },
    origin: function (text) {
      try { queue({ origin: String(text || "").slice(0, 60) }, false); } catch (e) { /* ignore */ }
    },
    /* groups: [{c: city, s: state, m: approx miles to Holden Beach}] - never group names */
    groups: function (list, now) {
      try {
        var gs = (list || []).slice(0, 10).map(function (g) {
          var o = { c: String(g.c || "").slice(0, 60), s: String(g.s || "").slice(0, 20) };
          if (g.m != null && isFinite(Number(g.m))) o.m = Math.round(Number(g.m));
          return o;
        }).filter(function (g) { return g.c; });
        if (gs.length) queue({ gs: gs }, now);
      } catch (e) { /* never break the page */ }
    },
    flush: flush
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
})();
