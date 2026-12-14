/* Anonymous "trip dates searched" beacon for Plan my visit (/events) and Plan My Beach Vacation (/plan/).
   Sends only: from date, to date, nights, and whether a rental address is set (yes/no). No address, no ID.
   One per unique date range per browser session (shared by both pages), so one search isn't counted twice. */
(function () {
  "use strict";
  var API = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev";
  window.HBVisitBeacon = function (from, to) {
    try {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "")) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(to || "")) to = from;
      if (to < from) { var x = from; from = to; to = x; }
      var key = "hb-visit-sent:" + from + "|" + to;
      try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch (e) { /* private mode: still send once per page */ }
      var nights = Math.max(0, Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000));
      var rental = false;
      try { var o = JSON.parse(localStorage.getItem("hb-rental-v1") || "null"); rental = !!(o && typeof o.lat === "number"); } catch (e) { rental = false; }
      if (!rental) { try { rental = !!(new URLSearchParams(location.search).get("r")); } catch (e) { /* ignore */ } }
      var body = JSON.stringify({ from: from, to: to, nights: nights, rental: rental });
      if (navigator.sendBeacon) {
        try { if (navigator.sendBeacon(API + "/api/visit-search", new Blob([body], { type: "text/plain" }))) return; } catch (e) { /* fall through */ }
      }
      fetch(API + "/api/visit-search", { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(function () {});
    } catch (e) { /* never break the page */ }
  };
})();
