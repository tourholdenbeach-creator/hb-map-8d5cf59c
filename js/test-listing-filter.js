/* Test listing #100 "Holden Beach Family Map" (Dec 16, 2026 audit, D1): hidden from the public map and trip planner,
   including its Premium listing and TEST DEAL that come from the Worker. The listing stays in data/businesses.geojson
   and in the Worker for internal testing: open the page with ?test=1 (kept for this browser tab) to see it.
   Filtering happens on the businesses.geojson response, so every feature that reads that file sees the same list. */
(function () {
  "use strict";
  var KEY = "hb-show-test-listing";
  var show = false;
  try {
    var q = new URLSearchParams(location.search);
    if (q.has("test")) {
      show = q.get("test") === "1";
      try { if (show) sessionStorage.setItem(KEY, "1"); else sessionStorage.removeItem(KEY); } catch (e) {}
    } else {
      try { show = sessionStorage.getItem(KEY) === "1"; } catch (e) {}
    }
  } catch (e) {}
  window.HBShowTestListing = show;
  if (show || typeof window.fetch !== "function") return;
  var TEST_ID = "biz-100-holden-beach-family-map";
  function isTest(f) {
    var p = (f && f.properties) || {};
    return p.id === TEST_ID || Number(p.pin) === 100;
  }
  var orig = window.fetch;
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var p = orig.call(this, input, init);
    if (!/(^|\/)data\/businesses\.geojson(?:[?#]|$)/.test(url)) return p;
    return p.then(function (res) {
      if (!res || !res.ok) return res;
      return res.clone().json().then(function (fc) {
        if (!fc || !Array.isArray(fc.features)) return res;
        var kept = fc.features.filter(function (f) { return !isTest(f); });
        if (kept.length === fc.features.length) return res;
        var out = {};
        for (var k in fc) if (Object.prototype.hasOwnProperty.call(fc, k)) out[k] = fc[k];
        out.features = kept;
        return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/geo+json" } });
      }).catch(function () { return res; });
    });
  };
})();
