/* Privacy-safe location events for the Holden Beach Family Map.
   - Google Analytics 4 events (only when gtag exists).
   - A tiny anonymous tally on our own Worker (POST /api/loc-log) for a future heat map.
   Google Analytics only ever gets street NAMES (no house numbers) and coordinates rounded to 3 decimals (~100 m).
   For address lookups the full typed address goes ONLY to the private Worker log (admin-only). No IDs. Everything is fire-and-forget and can never break the map. */
(function () {
  "use strict";
  var ISLAND = { s: 33.8990, w: -78.4050, n: 33.9205, e: -78.2100 };
  var AREA = { s: 33.8, n: 34.1, w: -78.5, e: -78.1 };
  var MAX_SENDS = 10;

  function r3(n) { return Math.round(Number(n) * 1000) / 1000; }

  function inArea(lat, lng) {
    return isFinite(lat) && isFinite(lng) && lat >= AREA.s && lat <= AREA.n && lng >= AREA.w && lng <= AREA.e;
  }

  /* "123 Example St, Unit 4, Holden Beach" -> "Example St" */
  function streetOnly(text) {
    var s = String(text || "").split(",")[0];
    s = s.replace(/\b(apt|apartment|unit|ste|suite|bldg|building|lot)\b\.?\s*\S*/ig, " ").replace(/#\s*\S*/g, " ");
    s = s.replace(/\bholden beach\b.*$/i, " ");
    s = s.replace(/^[\s\d\-\/]+/, "");
    s = s.replace(/[^A-Za-z. ]+/g, " ").replace(/\s+/g, " ").trim();
    return s.slice(0, 60).trim();
  }

  function ga(name, params) {
    try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (e) { /* ignore */ }
  }

  function sentCount() {
    try { return Number(sessionStorage.getItem("hb-loc-n")) || 0; } catch (e) { return 0; }
  }
  function bump() {
    try { sessionStorage.setItem("hb-loc-n", String(sentCount() + 1)); } catch (e) { /* ignore */ }
  }

  function log(payload) {
    try {
      if (sentCount() >= MAX_SENDS) return;
      bump();
      var base = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "";
      if (!base) return;
      var url = base.replace(/\/+$/, "") + "/api/loc-log";
      var body = JSON.stringify(payload);
      var ok = false;
      if (navigator.sendBeacon) {
        try { ok = navigator.sendBeacon(url, new Blob([body], { type: "text/plain" })); } catch (e) { ok = false; }
      }
      if (!ok && window.fetch) {
        fetch(url, { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" })
          .catch(function () { /* ignore */ });
      }
    } catch (e) { /* never break the UI */ }
  }

  /* One rounded point per browser session, from any location fix the app already got. */
  function open(lat, lng) {
    try {
      lat = r3(lat); lng = r3(lng);
      if (!inArea(lat, lng)) return;
      if (sessionStorage.getItem("hb-open-loc")) return;
      sessionStorage.setItem("hb-open-loc", "1");
      ga("map_open_location", { lat3: lat, lng3: lng });
      log({ type: "open", lat3: lat, lng3: lng });
    } catch (e) { /* ignore */ }
  }

  window.HBTrack = {
    open: open,
    rental: function (hit, typed, count) {
      try {
        var lat = r3(hit.lat), lng = r3(hit.lng);
        var street = streetOnly(hit.label) || streetOnly(typed);
        ga("rental_lookup", { street: street, lat3: lat, lng3: lng, source: hit.source || "geocode", results_count: count || 1 });
        /* The full typed/geocoded address (with house number) goes ONLY to our private Worker log
           (admin-only, PIN-protected). It is never sent to Google Analytics. */
        if (inArea(lat, lng)) {
          log({ type: "rental", lat3: lat, lng3: lng, street: street,
            addr: String(typed || "").replace(/\s+/g, " ").trim().slice(0, 160),
            geo: String(hit.label || "").replace(/\s+/g, " ").trim().slice(0, 200),
            source: String(hit.source || "geocode").slice(0, 20) });
        }
        try { window.HBClicks && HBClicks.add("rental_lookup", inArea(lat, lng) ? "found" : "found_outside_area"); } catch (e) { /* ignore */ }
      } catch (e) { /* ignore */ }
    },
    rentalFail: function () {
      ga("rental_lookup_fail", {});
      try { window.HBClicks && HBClicks.add("rental_lookup", "not_found"); } catch (e) { /* ignore */ }
    },
    nearMe: function (lat, lng) {
      try {
        lat = r3(lat); lng = r3(lng);
        var on = lat >= ISLAND.s && lat <= ISLAND.n && lng >= ISLAND.w && lng <= ISLAND.e;
        ga("near_me_now", { lat3: lat, lng3: lng, on_island: on });
        if (inArea(lat, lng)) log({ type: "nearme", lat3: lat, lng3: lng });
        try { window.HBClicks && HBClicks.add("near_me", on ? "location_on_island" : "location_off_island"); } catch (e) { /* ignore */ }
        open(lat, lng);
      } catch (e) { /* ignore */ }
    },
    streetOnly: streetOnly,
    nearDenied: function (err) {
      ga("near_me_denied", { code: err && typeof err.code === "number" ? err.code : 0 });
    }
  };
})();
