/* Plan My Beach Vacation (/plan/): trip dates in the URL (?from=YYYY-MM-DD&to=YYYY-MM-DD), events during those dates,
   optional rental address for distances. Client-side, using the same /events data the Events page loads. */
(function () {
  "use strict";
  var API = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var $ = function (id) { return document.getElementById(id); };
  var published = [];
  var eventsP = Promise.resolve();

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s + "T12:00:00Z")); }
  function nyDay(iso) {
    var s = String(iso || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var t = Date.parse(s);
    if (isNaN(t)) return "";
    try {
      var p = {};
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
      return p.year + "-" + p.month + "-" + p.day;
    } catch (e) { return s.slice(0, 10); }
  }
  function eventIsPast(ev) {
    var end = ev.end || ev.start;
    if (!end) return false;
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end + "T23:59:59-05:00" : end;
    var t = Date.parse(iso);
    return !isNaN(t) && t < Date.now();
  }
  function tripDates() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    var from = q.get("from") || "", to = q.get("to") || "";
    if (!isDay(from) && !isDay(to)) return null;
    if (!isDay(from)) from = to;
    if (!isDay(to)) to = from;
    if (to < from) { var x = from; from = to; to = x; }
    return { from: from, to: to };
  }
  function overlaps(ev, trip) {
    var s = nyDay(ev.start), e = nyDay(ev.end || ev.start) || s;
    if (!s) return false;
    if (e < s) e = s;
    return s <= trip.to && e >= trip.from;
  }
  function dayLabel(d) {
    try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }); } catch (e) { return d; }
  }
  function hasLL(ev) {
    return ev.lat !== null && ev.lat !== undefined && ev.lat !== "" && ev.lng !== null && ev.lng !== undefined && ev.lng !== "" && isFinite(Number(ev.lat)) && isFinite(Number(ev.lng));
  }
  /* A shared link can carry the rental as r=<lat>,<lng> and rn=<address>. It is used for this page only
     and never overwrites the visitor's own saved rental. */
  function urlRental() {
    try {
      var q = new URLSearchParams(location.search), r = (q.get("r") || "").split(",");
      if (r.length === 2 && isFinite(Number(r[0])) && isFinite(Number(r[1])) && r[0] !== "" && r[1] !== "") {
        return { lat: Number(r[0]), lng: Number(r[1]), address: q.get("rn") || "", source: "shared", shared: true };
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  /* Rental auto-fill (Dec 14 2026): the input shows the saved rental from the map (hb-rental-v1).
     On a shared link the link's address is shown for this view only. If the visitor then changes or
     clears it on a shared link, that choice stays in this page view (pageRental) and never touches
     their own saved rental. */
  var pageRental; /* undefined = follow the link / saved rental; null = cleared for this view */
  function savedRental() {
    if (pageRental !== undefined) return pageRental;
    var u = urlRental();
    if (u) return u;
    try {
      var o = JSON.parse(localStorage.getItem("hb-rental-v1") || "null");
      if (o && typeof o.lat === "number" && typeof o.lng === "number") return o;
    } catch (e) { /* ignore */ }
    return null;
  }
  function distLine(ev) {
    var r = savedRental();
    if (!r || !hasLL(ev)) return "";
    var d = distOf(r, { lat: Number(ev.lat), lng: Number(ev.lng) });
    return '<p class="event-dist">' + distText(d) + (r.source === "gps" ? " from your location" : " from your rental") + "</p>";
  }
  function cardHtml(ev) {
    var img = ev.imageUrl ? '<img class="card-img" src="' + esc(ev.imageUrl) + '" alt="" loading="lazy">'
      : (ev.imageKind && /^[a-z]+$/.test(ev.imageKind) ? '<img class="card-img card-img-default" src="../assets/event-defaults/' + ev.imageKind + '.svg" alt="" loading="lazy">' : "");
    var when = ev.whenLabel ? '<p class="when"><span>' + esc(ev.whenLabel) + "</span></p>" : "";
    var loc = ev.location ? '<p class="where">' + esc(ev.location) + "</p>" : "";
    var blurb = ev.description ? '<p class="blurb">' + esc(ev.description) + "</p>" : "";
    var fb = ev.facebookUrl ? '<a class="fb-link" href="' + esc(ev.facebookUrl) + '" target="_blank" rel="noopener">View on Facebook</a>' : "";
    var map = hasLL(ev) ? '<a class="map-link" href="../?layers=events&amp;event=' + encodeURIComponent(ev.id || "") + "&elat=" + encodeURIComponent(ev.lat) + "&elng=" + encodeURIComponent(ev.lng) + '">Show on the map</a>' : "";
    var biz = ev.business && ev.business !== ev.title ? '<p class="biz">' + esc(ev.business) + "</p>" : "";
    /* Event cards also get "Add to my itinerary" (Keith, Dec 14 2026). */
    var add = ev.id ? itinBtn(eventItem(ev)) : "";
    return '<article class="event-card">' + img + biz + "<h3>" + esc(ev.title || "Event") + "</h3>" + (window.HBSignup ? window.HBSignup.badgeHtml(ev) : "") + when + loc + blurb + map + fb + distLine(ev) + (add ? '<div class="plan-row-acts itin-acts">' + add + "</div>" : "") + "</article>";
  }


  /* ---------- trip summary: closest beach access, restaurants, rainy-day ideas (existing site data only) ---------- */
  var places = { access: null, biz: null };
  var placesP = null;
  function loadPlaces() {
    if (places.access) return Promise.resolve(places);
    if (placesP) return placesP;
    return placesP = Promise.all([
      fetch("../data/beach-accesses.geojson").then(function (r) { return r.json(); }).catch(function () { return { features: [] }; }),
      fetch("../data/businesses.geojson").then(function (r) { return r.json(); }).catch(function () { return { features: [] }; })
      ,fetch("../data/parks.geojson").then(function (r) { return r.json(); }).catch(function () { return { features: [] }; })
      /* Listing levels (Premium etc.) come from the same /api/map-data "listings" the map uses; waits at most 4 s. */
      ,Promise.race([
        fetch(API + "/api/map-data").then(function (r) { return r.json(); }).then(function (d) { return (d && d.listings) || []; }).catch(function () { return []; }),
        new Promise(function (res) { setTimeout(function () { res([]); }, 4000); })
      ])
    ]).then(function (all) {
      places.access = all[0].features || []; places.biz = withListingLevels(all[1].features || [], all[3]); places.parks = (all[2] && all[2].features) || []; return places;
    });
  }
  function withListingLevels(features, listings) {
    if (!Array.isArray(listings) || !listings.length) return features;
    var by = {}, L = ["free", "basic", "featured", "premium"];
    listings.forEach(function (l) { if (l && l.business_id) by[l.business_id] = l; });
    return features.map(function (f) {
      var p = f.properties || {}, l = by[p.id];
      if (!l) return f;
      var n = L.indexOf(l.level);
      if (n < 0) n = l.featured ? 2 : 0;
      var q = Object.assign({}, p, { level: L[n], paid: n >= 2 });
      return { type: f.type, geometry: f.geometry, properties: q };
    });
  }
  function pt(f) { var c = f.geometry && f.geometry.coordinates; return c ? { lat: c[1], lng: c[0] } : null; }
  function meters(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* Road (street) distances, reusing the map's offline street graph (js/road-dist.js, data/road-graph.json).
     No routing service and no Worker calls. Falls back to straight line, labelled "about X mi". */
  var roadSolver = null, roadKey = "", roadAsked = false;
  function roadFor(r) {
    if (!r || !window.HBRoad) return null;
    var k = Number(r.lat).toFixed(5) + "," + Number(r.lng).toFixed(5);
    if (k !== roadKey) { roadKey = k; roadSolver = null; }
    if (!roadSolver && window.HBRoad.ready()) { try { roadSolver = window.HBRoad.from({ lat: Number(r.lat), lng: Number(r.lng) }); } catch (e) { roadSolver = null; } }
    return roadSolver;
  }
  function roadStart(rerender) {
    if (roadAsked || !window.HBRoad) return;
    roadAsked = true;
    window.HBRoad.onReady(function () { rerender(); });
    window.HBRoad.load();
  }
  function distOf(r, ll) {
    var straight = meters(r, ll);
    var sv = roadFor(r);
    if (sv) { var m = sv.to(ll); if (m != null && isFinite(m)) return { m: Math.max(m, straight), road: true }; }
    return { m: straight, road: false };
  }
  function distText(d) {
    var mi = d.m / 1609.344;
    var t = mi < 0.1 ? "under 0.1 mi" : (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi";
    return d.road ? t + " by road" : "about " + t;
  }
  function miLabel(m) { var mi = m / 1609.344; return mi < 0.1 ? "under 0.1 mi" : (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi"; }
  function telHref(phone) { var d = String(phone || "").replace(/[^0-9]/g, ""); if (d.length === 10) d = "1" + d; return d ? "tel:+" + d : ""; }
  function dirHref(ll, from) {
    var u = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(ll.lat + "," + ll.lng);
    if (from) u += "&origin=" + encodeURIComponent(from.lat + "," + from.lng);
    return u;
  }
  function mapHref(lat, lng, layers) { return "../?layers=" + layers + "#17/" + Number(lat).toFixed(6) + "/" + Number(lng).toFixed(6); }
  function lvl(p) { if (window.HBPremium) return window.HBPremium.level(p); var L = ["free", "basic", "featured", "premium"], n = L.indexOf(p && p.level); return n >= 0 ? n : (p && p.paid === true ? 2 : 0); }
  /* Level order with Premium counted as Featured, so Premium gets no boost across categories (js/premium-order.js). */
  function baseLvl(p) { return window.HBPremium ? window.HBPremium.baseLevel(p) : Math.min(lvl(p), 2); }
  /* Premium first only among its own category; mixed lists keep every other business's relative order. */
  function premiumInCategory(list, propsOf) { return window.HBPremium ? window.HBPremium.withinCategory(list, propsOf) : list; }

  /* ---------- My itinerary (Keith, Dec 14 2026) ---------- */
  function itinBtn(item) {
    if (!window.HBItinerary || !item || !item.k) return "";
    var on = window.HBItinerary.has(item.k);
    var data = ' data-itin="' + esc(item.k) + '" data-n="' + esc(item.n || "") + '" data-t="' + esc(item.t || "") + '"' +
      (item.lat != null ? ' data-lat="' + Number(item.lat) + '" data-lng="' + Number(item.lng) + '"' : "") +
      (item.ad ? ' data-ad="' + esc(item.ad) + '"' : "") + (item.ed ? ' data-ed="' + esc(item.ed) + '"' : "");
    return '<button type="button" class="itin-add' + (on ? " is-in" : "") + '"' + data + ' aria-pressed="' + (on ? "true" : "false") + '">' + (on ? "\u2713 In itinerary" : "Add to my itinerary") + "</button>";
  }
  function bizItem(p, ll) {
    var o = { k: "b:" + (p.id || ""), n: p.name || "", t: p.category || "Business", ad: p.address || "" };
    if (ll) { o.lat = ll.lat; o.lng = ll.lng; }
    return p.id ? o : null;
  }
  function accessItem(f, ll) {
    var p = f.properties || {}, id = p.id || "";
    var label = String(p.map_label || id).toUpperCase().match(/PW\s*(\d+)/);
    var o = { k: "a:" + id, n: "Beach Access " + (label ? "PW" + label[1] : (p.name || "")), t: "Beach access", ad: p.address || "" };
    if (ll) { o.lat = ll.lat; o.lng = ll.lng; }
    return id ? o : null;
  }
  function eventItem(ev) {
    var o = { k: "e:" + ev.id, n: ev.title || "Event", t: "Event", ad: ev.location || "" };
    if (hasLL(ev)) { o.lat = Number(ev.lat); o.lng = Number(ev.lng); }
    var d = nyDay(ev.start); if (d) o.ed = d;
    return o;
  }
  function bizTitle(p) {
    if (!p.id) return esc(p.name || "");
    return '<a class="plan-biz-link" href="../?biz=' + encodeURIComponent(p.id) + '&amp;from=plan">' + esc(p.name || "") + "</a>";
  }
  function refreshItinButtons() {
    if (!window.HBItinerary) return;
    Array.prototype.forEach.call(document.querySelectorAll(".itin-add[data-itin]"), function (b) {
      var on = window.HBItinerary.has(b.getAttribute("data-itin"));
      b.classList.toggle("is-in", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "\u2713 In itinerary" : "Add to my itinerary";
    });
  }
  function itinFromButton(b) {
    var o = { k: b.getAttribute("data-itin"), n: b.getAttribute("data-n") || "", t: b.getAttribute("data-t") || "" };
    if (b.getAttribute("data-lat") != null) { o.lat = Number(b.getAttribute("data-lat")); o.lng = Number(b.getAttribute("data-lng")); }
    if (b.getAttribute("data-ad")) o.ad = b.getAttribute("data-ad");
    if (b.getAttribute("data-ed")) o.ed = b.getAttribute("data-ed");
    return o;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".itin-add[data-itin]");
    if (!b || !window.HBItinerary) return;
    var item = itinFromButton(b);
    var added = window.HBItinerary.toggle(item);
  });
  function row(title, sub, dist, acts, titleHtml) {
    return "<li><div class=\"plan-row-top\"><span class=\"plan-row-title\">" + (titleHtml || esc(title)) + "</span>" + (dist ? "<span class=\"plan-row-dist\">" + esc(dist) + "</span>" : "") + "</div>" +
      (sub ? "<span class=\"plan-row-sub\">" + esc(sub) + "</span>" : "") + (acts ? "<div class=\"plan-row-acts itin-acts\">" + acts + "</div>" : "") + "</li>";
  }
  function bizActs(p, ll, from) {
    var h = "";
    var tel = telHref(p.phone);
    if (tel) h += '<a href="' + tel + '">Call</a>';
    h += '<a href="' + esc(dirHref(ll, from)) + '" target="_blank" rel="noopener">Directions</a>';
    if (p.id) h += '<a href="../?biz=' + encodeURIComponent(p.id) + '">Show on the map</a>';
    return h;
  }
  function renderPlaces() {
    var r = savedRental();
    var ids = ["plan-access-sec", "plan-food-sec", "plan-rain-sec"];
    if (!r) { ids.forEach(function (id) { $(id).hidden = true; }); return; }
    loadPlaces().then(function (pl) {
      var from = { lat: r.lat, lng: r.lng };
      var acc = pl.access.map(function (f) { return { f: f, ll: pt(f) }; }).filter(function (x) { return x.ll; })
        .map(function (x) { x.m = meters(from, x.ll); return x; }).sort(function (a, b) { return a.m - b.m; }).slice(0, 10)
        .map(function (x) { x.d = distOf(from, x.ll); return x; }).sort(function (a, b) { return a.d.m - b.d.m; }).slice(0, 2);
      $("plan-access").innerHTML = acc.map(function (x) {
        var p = x.f.properties || {}, label = String(p.map_label || p.id || "").toUpperCase().match(/PW\s*(\d+)/);
        var bits = [];
        var pc = p.parking_count || (p.amenities && p.amenities.parking_count);
        if (pc) bits.push(pc + " parking spaces");
        if (p.restroom) bits.push("restroom");
        if (p.ada) bits.push("ADA");
        return row("Beach Access " + (label ? "PW" + label[1] : (p.name || "")), [p.address || ""].concat(bits).filter(Boolean).join(" \u00b7 "), distText(x.d),
          '<a href="' + esc("../#17/" + Number(x.ll.lat).toFixed(6) + "/" + Number(x.ll.lng).toFixed(6)) + '">Show on the map</a><a href="' + esc(dirHref(x.ll, from)) + '" target="_blank" rel="noopener">Directions</a>' + itinBtn(accessItem(x.f, x.ll)));
      }).join("");
      $("plan-access-sec").hidden = !acc.length;

      function ranked(filter, n, mixed) {
        var seen = {};
        var list = pl.biz.filter(function (f) { var p = f.properties || {}; if (!pt(f) || !filter(p)) return false; var k = p.id || p.name; if (seen[k]) return false; seen[k] = true; return true; })
          .map(function (f) { return { f: f, p: f.properties || {}, ll: pt(f), m: meters(from, pt(f)) }; })
          .sort(function (a, b) { return a.m - b.m; }).slice(0, Math.max(10, n * 2))
          .map(function (x) { x.d = distOf(from, x.ll); return x; })
          .sort(function (a, b) { var d = (mixed ? baseLvl(b.p) - baseLvl(a.p) : lvl(b.p) - lvl(a.p)); if (d) return d; return a.d.m - b.d.m; });
        if (mixed) list = premiumInCategory(list, function (x) { return x.p; });
        return list.slice(0, n);
      }
      var food = ranked(function (p) { return p.category === "Restaurants"; }, 5);
      $("plan-food").innerHTML = food.map(function (x) {
        return row(x.p.name || "Restaurant", x.p.address || "", distText(x.d), bizActs(x.p, x.ll, from) + itinBtn(bizItem(x.p, x.ll)), bizTitle(x.p));
      }).join("");
      $("plan-food-sec").hidden = !food.length;

      /* Rainy-day ideas: the same businesses the "Rainy day on Holden Beach?" pop-up lists (rainy: true), same level-then-nearest order. */
      var rainy = ranked(function (p) { return p.rainy === true; }, 6, true);
      $("plan-rain").innerHTML = rainy.map(function (x) {
        return row(x.p.name || "", [x.p.rainy_kind || "", x.p.address || ""].filter(Boolean).join(" \u00b7 "), distText(x.d), bizActs(x.p, x.ll, from) + itinBtn(bizItem(x.p, x.ll)), bizTitle(x.p));
      }).join("");
      $("plan-rain-sec").hidden = !rainy.length;
    });
  }

  /* ---------- Name your trip (Keith, Dec 15 2026) ----------
     Saved in localStorage with the trip, carried in the share link as tn= (60 characters at most), shown as the
     title of the shared view, the print sheet and the share text. Always escaped when shown.
     Keith, Dec 15 2026: the name box is never filled in for them. "2027 Family Beach Trip" is only the gray
     placeholder. With no name saved, Share / Print / Preview first ask "Do you want to name your family
     beach trip?" in a small in-page panel, and an unnamed trip goes out without a name. */
  var NAME_KEY = "hb-plan-name-v1", NAME_MAX = 60;
  function cleanName(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX); }
  function savedTripName() { try { return cleanName(localStorage.getItem(NAME_KEY) || ""); } catch (e) { return ""; } }
  function urlTripName() { try { return cleanName(new URLSearchParams(location.search).get("tn") || ""); } catch (e) { return ""; } }
  function tripName() {
    if (window.HBTogether && window.HBTogether.active()) return cleanName(window.HBTogether.name()); /* Plan together: the shared trip's name */
    if (document.body.classList.contains("sv-on")) return urlTripName(); /* a shared view shows the sender's name */
    return savedTripName();
  }
  function syncTripNameField() {
    var f = $("plan-trip-name"); if (!f || document.activeElement === f) return;
    f.value = window.HBTogether && window.HBTogether.active() ? cleanName(window.HBTogether.name()) : savedTripName();
  }
  (function () {
    var f = $("plan-trip-name"); if (!f) return;
    f.value = savedTripName();
    f.addEventListener("input", function () {
      var v = cleanName(f.value);
      if (window.HBTogether && window.HBTogether.active()) { window.HBTogether.nameInput(v); return; } /* shared trip: never touches this device's own trip name */
      try { if (v) localStorage.setItem(NAME_KEY, v); else localStorage.removeItem(NAME_KEY); } catch (e) { /* private mode */ }
      if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl();
    });
    f.addEventListener("blur", function () { f.value = cleanName(f.value); if (!f.value) syncTripNameField(); });
  })();

  /* ---------- share link (everything in the URL, nothing stored on a server) ---------- */
  /* Privacy (Keith, Dec 16 2026): the beach house address (r=, rn=) stays off the shared trip link unless
     "Include our beach house address" is checked in the "Who is this for?" sheet. Unchecked by default; remembered. */
  var ADDR_KEY = "hb-plan-share-address-v1";
  function includeRental() { try { return localStorage.getItem(ADDR_KEY) === "1"; } catch (e) { return false; } }
  function setIncludeRental(on) { try { if (on) localStorage.setItem(ADDR_KEY, "1"); else localStorage.removeItem(ADDR_KEY); } catch (e) { /* private mode */ } }
  function shareUrl() {
    var url = new URL(location.href);
    url.searchParams.delete("r"); url.searchParams.delete("rn");
    url.searchParams.delete("preview");
    url.searchParams.set("v", "1"); /* shared links open the read-only Trip itinerary view */
    url.searchParams.delete("palette");
    if (window.HBColors && window.HBColors.id() !== "current") url.searchParams.set("palette", window.HBColors.id()); /* Map colors */
    var r = savedRental();
    if (r && includeRental()) {
      url.searchParams.set("r", Number(r.lat).toFixed(5) + "," + Number(r.lng).toFixed(5));
      var name = r.address || r.label || "";
      if (name) url.searchParams.set("rn", name);
    }
    var ip = window.HBItinerary ? window.HBItinerary.param() : "";
    if (ip) url.searchParams.set("itin", ip); else url.searchParams.delete("itin");
    var gp = window.HBPlanGroups ? window.HBPlanGroups.param() : "";
    if (gp) url.searchParams.set("g", gp); else url.searchParams.delete("g");
    var tn = tripName();
    if (tn) url.searchParams.set("tn", tn); else url.searchParams.delete("tn");
    var a = encodeChoices(planChoices);
    [["a", a], ["lg", planChoices.lg], ["gr", planChoices.gr], ["nt", planChoices.nt]].forEach(function (kv) {
      if (kv[1]) url.searchParams.set(kv[0], kv[1]); else url.searchParams.delete(kv[0]);
    });
    /* Compact, still readable by the same URLSearchParams parsing: keep : , ~ @ and / as-is, and don't
       encode the groups value a second time (it is already encoded). Old links keep working. */
    var out = [];
    url.searchParams.forEach(function (v, k) {
      var e = encodeURIComponent(v).replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%7E/gi, "~").replace(/%40/g, "@").replace(/%2F/gi, "/");
      if (k === "g") e = v.replace(/&/g, "%26").replace(/#/g, "%23").replace(/\+/g, "%2B");
      out.push(encodeURIComponent(k) + "=" + e);
    });
    return url.origin + url.pathname + (out.length ? "?" + out.join("&") : "") + url.hash;
  }
  /* Short trip links (Dec 15 2026): the shared trip link is long, so sharing asks the helper Worker for a
     short code and shares https://holdenbeachfamilymap.com/plan/?t=CODE. If that fails, the long link is shared. */
  var shortLinks = {}, shortPending = {};
  function shortKey(u) { try { var x = new URL(u); return x.search.replace(/^\?/, ""); } catch (e) { return ""; } }
  /* Link previews (Keith, Dec 16 2026): the short link is https://trip.holdenbeachfamilymap.com/CODE, a Worker page
     with the trip name, dates and a postcard-style picture for Facebook, Messenger and texts, which sends people on
     to /plan/?t=CODE. The picture is drawn here (postcard style B, name and dates only) and sent with the link. */
  var TRIP_LINK_RE = /^https:\/\/trip\.holdenbeachfamilymap\.com\/[0-9A-Za-z]{6,7}$/;
  function shortUrl(code) { return "https://holdenbeachfamilymap.com/plan/?t=" + code; }
  function cachedShort(u) { var k = shortKey(u); return k && shortLinks[k] ? shortLinks[k] : ""; }
  function previewImg(k) {
    try {
      if (!window.HBPostcard || !window.HBPostcard.ogImage) return Promise.resolve("");
      return Promise.race([
        window.HBPostcard.ogImage(k).then(function (v) { return v || ""; }, function () { return ""; }),
        new Promise(function (res) { setTimeout(function () { res(""); }, 3500); })
      ]);
    } catch (e) { return Promise.resolve(""); }
  }
  function makeShort(u) {
    var k = shortKey(u);
    if (!k) return Promise.resolve("");
    if (shortLinks[k]) return Promise.resolve(shortLinks[k]);
    if (shortPending[k]) return shortPending[k];
    shortPending[k] = previewImg(k).then(function (img) {
      var ctrl = null, timer = null;
      try { ctrl = new AbortController(); timer = setTimeout(function () { ctrl.abort(); }, 6000); } catch (e) { ctrl = null; }
      var body = { qs: k }; if (img) body.img = img;
      var opts = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
      if (ctrl) opts.signal = ctrl.signal;
      return fetch(API.replace(/\/+$/, "") + "/api/short-trip", opts).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (timer) clearTimeout(timer);
        if (j && j.ok && /^[0-9A-Za-z]{6,7}$/.test(j.code || "")) {
          shortLinks[k] = TRIP_LINK_RE.test(j.link || "") ? j.link : shortUrl(j.code);
          return shortLinks[k];
        }
        return "";
      }, function () { if (timer) clearTimeout(timer); return ""; });
    }).then(function (v) { delete shortPending[k]; return v; }, function () { delete shortPending[k]; return ""; });
    return shortPending[k];
  }
  function prefetchShort() { try { makeShort(shareUrl()); } catch (e) { /* long link is the fallback */ } }
  function showShareUrl() {
    var u = shareUrl(), el = $("plan-share-url");
    el.textContent = cachedShort(u) || u;
    if (!cachedShort(u)) makeShort(u).then(function (su) { if (su && el.textContent && shareUrl() === u) el.textContent = su; });
  }
  function shareTextWithLink() { return sharedShareText() + "\n" + shareUrl(); }
  function copyLink() {
    var url = shareUrl(), msg = $("plan-share-msg");
    showShareUrl();
    if (!(navigator.clipboard && navigator.clipboard.writeText)) { msg.textContent = "Copy the link below."; return; }
    var text = function (link) { return sharedShareText() + "\n" + link; };
    var done = function () { msg.textContent = "Link copied"; }, fail = function () { msg.textContent = "Copy the link below."; };
    var ready = cachedShort(url);
    if (ready) { navigator.clipboard.writeText(text(ready)).then(done, fail); return; }
    /* Safari only allows copying straight from the tap, so hand it a promise for the short link. */
    if (window.ClipboardItem && navigator.clipboard.write && window.Blob) {
      try {
        var blobP = makeShort(url).then(function (su) { return new Blob([text(su || url)], { type: "text/plain" }); });
        navigator.clipboard.write([new ClipboardItem({ "text/plain": blobP })]).then(done, function () {
          makeShort(url).then(function (su) { navigator.clipboard.writeText(text(su || url)).then(done, fail); });
        });
        return;
      } catch (e) { /* fall through */ }
    }
    makeShort(url).then(function (su) { navigator.clipboard.writeText(text(su || url)).then(done, fail); });
  }
  function doShare() {
    var url = shareUrl();
    if (!navigator.share) { copyLink(); return; }
    var send = function (link) { navigator.share({ title: tripName() || sharedShareText(), text: sharedShareText(), url: link }).catch(function () {}); };
    var ready = cachedShort(url);
    if (ready) { send(ready); return; } /* short link already made: share straight from the tap */
    makeShort(url).then(function (su) { send(su || url); }, function () { send(url); });
  }
  $("plan-share-main").addEventListener("click", function () { beaconChoices(true); prefetchShort();
    if (window.HBShareSheet) window.HBShareSheet.open(); else askTripName($("plan-share-main"), doShare);
  });
  /* One "Share my trip" sheet (Keith, Dec 15 2026): the sheet reuses the existing share, print and name prompt. */
  window.HBPlanShare = {
    viewOnly: function () { beaconChoices(true); askTripName($("plan-share-main"), doShare); },
    print: function () { askTripName($("plan-print"), printItinerary); },
    url: function () { return shareUrl(); }, /* trip postcard: the same link Share my trip sends */
    prefetch: prefetchShort,
    includeAddress: includeRental,
    setIncludeAddress: setIncludeRental,
    sharePostcard: function () { try { if (window.HBPostcard && window.HBPostcard.share) window.HBPostcard.share(); } catch (e) { /* ignore */ } },
    preview: function () { askTripName($("plan-preview"), function () { var u = new URL(shareUrl()); u.searchParams.set("preview", "1"); window.open(u.toString(), "_blank", "noopener"); }); }
  };
  $("plan-print").addEventListener("click", function () { askTripName($("plan-print"), printItinerary); });
  $("plan-include").addEventListener("change", function () { $("plan-share-msg").textContent = ""; if ($("plan-share-url").textContent) showShareUrl(); });
  if ($("plan-preview")) $("plan-preview").addEventListener("click", function () {
    askTripName($("plan-preview"), function () {
      var u = new URL(shareUrl()); u.searchParams.set("preview", "1");
      window.open(u.toString(), "_blank", "noopener");
    });
  });

  /* ---------- "Do you want to name your family beach trip?" (Keith, Dec 15 2026) ----------
     Shown only in the planner when no trip name is saved. An in-page panel, never window.prompt (the Facebook
     in-app browser handles prompts badly). The chosen button's click is the user gesture, so navigator.share and
     window.print still work when the action continues from it. */
  function setTripName(v) {
    v = cleanName(v);
    try { if (v) localStorage.setItem(NAME_KEY, v); else localStorage.removeItem(NAME_KEY); } catch (e) { /* private mode */ }
    var f = $("plan-trip-name"); if (f) f.value = v;
    if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl();
  }
  function askTripName(fromBtn, next) {
    var inShared = document.body.classList.contains("sv-on");
    if (inShared || tripName() || $("plan-name-ask")) { next(); return; }
    var d = document.createElement("div");
    d.id = "plan-name-ask"; d.className = "pna"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "pna-title");
    d.innerHTML = '<form class="pna-card" novalidate>' +
      '<h2 id="pna-title">Do you want to name your family beach trip?</h2>' +
      '<label class="sr-only" for="pna-input">Trip name</label>' +
      '<textarea id="pna-input" class="plan-name-input" rows="1" maxlength="60" autocomplete="off" enterkeyhint="done" placeholder="2027 Family Beach Trip"></textarea>' +
      '<button type="submit" class="plan-show pna-btn" id="pna-save">Save name &amp; share</button>' +
      '<button type="button" class="plan-cancel pna-btn" id="pna-skip">Share without a name</button>' +
      '<button type="button" class="plan-textlink pna-cancel" id="pna-cancel">Cancel</button></form>';
    document.body.appendChild(d);
    var inp = $("pna-input");
    function close() { d.remove(); }
    function finish(save) {
      if (save) { var v = cleanName(inp.value); if (v) setTripName(v); }
      close();
      next();
    }
    d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); finish(true); });
    $("pna-skip").addEventListener("click", function () { finish(false); });
    function cancel() { close(); if (fromBtn && fromBtn.focus) fromBtn.focus(); }
    $("pna-cancel").addEventListener("click", cancel);
    d.addEventListener("click", function (e) { if (e.target === d) cancel(); });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); cancel(); } });
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
  }

  function render() {
    syncTripNameField();
    renderPlaces();
    renderAddons();
    if (window.HBPlanGroups) window.HBPlanGroups.refresh();
    var trip = tripDates();
    var active = $("plan-active");
    active.hidden = !trip;
    $("plan-clear").hidden = !trip && !$("plan-from").value;
    if (trip) {
      $("plan-active-text").textContent = "Your trip: " + (trip.from === trip.to ? dayLabel(trip.from) : dayLabel(trip.from) + " \u2013 " + dayLabel(trip.to));
      $("plan-from").value = trip.from; $("plan-to").value = trip.to;
    }
    if (window.__planCal && trip) window.__planCal.set(trip.from, trip.to);
    else if (window.__planCal && !trip && !$("plan-from").value) window.__planCal.set("", "");
    var r = savedRental(), saved = $("plan-saved");
    syncRentalInput(r);
    var clr = $("plan-rental-clear");
    if (clr) clr.hidden = !r;
    if (r) { saved.hidden = false; saved.textContent = (r.source === "gps" ? "Using your saved location" : "Distances from: " + (r.address || r.label || "your saved rental")); }
    else saved.hidden = true;

    var host = $("event-list"), empty = $("event-list-empty"), lead = $("plan-events-lead");
    var link = $("plan-events-link");
    link.href = trip ? "../events/?from=" + trip.from + "&to=" + trip.to : "../events/";
    if (!trip) {
      host.hidden = true; host.innerHTML = ""; empty.hidden = true;
      lead.textContent = "Pick your dates above to see events during your trip.";
      return;
    }
    var list = published.filter(function (ev) { return overlaps(ev, trip); });
    lead.textContent = "Community events and local specials on and around the island.";
    if (!list.length) {
      host.hidden = true; host.innerHTML = "";
      empty.hidden = false; empty.textContent = "No events listed for these dates yet \u2014 check back closer to your trip.";
      return;
    }
    empty.hidden = true;
    host.hidden = false;
    host.innerHTML = list.map(cardHtml).join("");
  }

  function setTrip(from, to, sendBeacon) {
    var url = new URL(location.href);
    if (from) { url.searchParams.set("from", from); url.searchParams.set("to", to || from); }
    else { url.searchParams.delete("from"); url.searchParams.delete("to"); }
    history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    render();
    if (from && sendBeacon && window.HBVisitBeacon) window.HBVisitBeacon(from, to || from);
    if (from && sendBeacon) beaconChoices(false);
  }

  $("plan-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var from = $("plan-from").value, to = $("plan-to").value || from;
    if (!isDay(from)) { $("plan-err").textContent = "Please pick the first day of your trip."; return; }
    if (to < from) { $("plan-err").textContent = "The last day can\u2019t be before the first day."; return; }
    $("plan-err").textContent = "";
    setTrip(from, to, true);
    $("plan-events-heading").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("plan-from").addEventListener("change", function () {
    var to = $("plan-to");
    if (!to.value || to.value < this.value) to.value = this.value;
    to.min = this.value;
  });
  $("plan-clear").addEventListener("click", function () { $("plan-from").value = ""; $("plan-to").value = ""; setTrip("", ""); });
  (function () {
    var mount = $("plan-range-cal");
    if (!mount) return;
    mount.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-d]");
      if (b) $("plan-clear").hidden = !tripDates() && !$("plan-from").value;
    });
  })();
  if (window.HBRangeCal) {
    window.__planCal = window.HBRangeCal.attach({
      mount: "plan-range-cal", from: "plan-from", to: "plan-to",
      noDone: true,
      noClear: true, /* one Clear only: the "Clear dates" button below (Keith, Dec 14 2026) */
      onDone: function (f, t) {
        /* Apply the range automatically (no Done / Show my trip buttons), without scrolling away from the calendar. */
        if (!isDay(f)) return;
        t = t || f;
        if (t < f) return;
        $("plan-err").textContent = "";
        setTrip(f, t, true);
      },
      onClear: function () { $("plan-from").value = ""; $("plan-to").value = ""; setTrip("", ""); }
    });
    var t0c = tripDates();
    if (t0c && window.__planCal) window.__planCal.set(t0c.from, t0c.to);
  }

  function rentalText(r) {
    if (!r) return "";
    if (r.source === "gps") return r.address || r.label || "My current location";
    return r.address || r.label || "";
  }
  function syncRentalInput(r) {
    var inp = $("plan-rental");
    if (!inp || document.activeElement === inp) return;
    var t = rentalText(r);
    if (inp.value !== t) inp.value = t;
  }
  function saveRental(h, label) {
    var obj = { lat: Number(h.lat), lng: Number(h.lng), address: label || h.label || "", label: label || h.label || "", source: "address" };
    if (urlRental()) {
      pageRental = obj; /* someone else's shared link: this view only */
    } else {
      pageRental = undefined;
      try { localStorage.setItem("hb-rental-v1", JSON.stringify(obj)); } catch (e) { /* private mode */ }
    }
    var inp = $("plan-rental"); if (inp) inp.value = rentalText(obj);
    if (!urlRental() && window.HBPlanData) window.HBPlanData.rental(obj.address);
    $("plan-rental-msg").textContent = "";
    render();
  }
  if (window.HBAddressSuggest && typeof window.HBAddressSuggest.attach === "function") {
    window.HBAddressSuggest.attach({
      input: "plan-rental", list: "plan-rental-suggest", form: "plan-rental-form", dataUrl: "../data/addresses.json",
      onPick: function (h, label) { saveRental(h, label || (h.label + (h.sub ? ", " + h.sub : ""))); }
    });
  }
  $("plan-rental-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var q = $("plan-rental").value.trim();
    if (!q) { $("plan-rental-msg").textContent = "Type your rental address, then pick it from the list."; return; }
    if (!(window.HBAddressSuggest && window.HBAddressSuggest.searchLocal)) return;
    Promise.resolve(window.HBAddressSuggest.load("../data/addresses.json")).then(function () { return window.HBAddressSuggest.searchLocal(q); }).then(function (hits) {
      if (hits && hits.length) saveRental(hits[0], hits[0].label + (hits[0].sub ? ", " + hits[0].sub : ""));
      else $("plan-rental-msg").textContent = "We couldn\u2019t find that address. Try the house number and street, then pick it from the list.";
    }).catch(function () { $("plan-rental-msg").textContent = "Address lookup isn\u2019t available right now."; });
  });

  var clearBtn = $("plan-rental-clear");
  if (clearBtn) clearBtn.addEventListener("click", function () {
    if (urlRental()) pageRental = null;
    else { pageRental = undefined; try { localStorage.removeItem("hb-rental-v1"); } catch (e) { /* ignore */ } }
    $("plan-rental").value = "";
    $("plan-rental-msg").textContent = "";
    render();
  });
  /* ---------- Rental add-ons, arrival help, notes (Keith, Dec 14 2026). Saved locally and in the share link. ---------- */
  var ADDONS = [
    { id: "linens", code: "l", name: "Linens & towels", match: function (p, t) { return /linen/.test(t); } },
    { id: "bikes", code: "b", name: "Bikes", match: function (p) { return (p.rents || []).indexOf("bike") >= 0; } },
    { id: "grill", code: "g", name: "Grill", match: function (p, t) { return /grill rental|rentals?.*grill/.test(t) && p.category === "Rentals & Water Sports"; } },
    { id: "kayaks", code: "k", name: "Kayaks/paddleboards", match: function (p, t) { return p.category === "Rentals & Water Sports" && /watercraft|water sports|kayak|paddle/.test(t); } },
    { id: "chairs", code: "c", name: "Beach chairs and umbrellas", match: function (p, t) { return /beach chair|umbrella/.test(t); } },
    { id: "cart", code: "t", name: "Beach cart", match: function (p) { return (p.rents || []).indexOf("beachcart") >= 0; } },
    { id: "crib", code: "r", name: "Crib/high chair", match: function (p, t) { return /\bcrib|high chair|baby equipment/.test(t); } },
    { id: "golf", code: "o", name: "Golf cart", match: function (p, t) { return /golf cart/.test(t); } }
  ];
  var CHOICES = [["i", "Included with rental"], ["n", "Need to rent"], ["o", "Bringing my own"]];
  var GROCERY = { f: { name: "Food Lion", url: "https://www.foodlion.com/" }, w: { name: "Walmart", url: "https://www.walmart.com/cp/grocery/1735450" } };
  var ADDON_KEY = "hb-plan-addons-v1";
  var planChoices = { a: {}, lg: "", gr: "", nt: "" };

  function encodeChoices(c) {
    var s = "";
    ADDONS.forEach(function (it) { if (c.a[it.id]) s += it.code + c.a[it.id]; });
    return s;
  }
  function decodeChoices(s, c) {
    s = String(s || "");
    for (var i = 0; i + 1 < s.length + 1 && i < s.length; i += 2) {
      var code = s.charAt(i), v = s.charAt(i + 1);
      ADDONS.forEach(function (it) { if (it.code === code && /^[ino]$/.test(v)) c.a[it.id] = v; });
    }
  }
  function loadChoices() {
    var c = { a: {}, lg: "", gr: "", nt: "" };
    try {
      var o = JSON.parse(localStorage.getItem(ADDON_KEY) || "null");
      if (o && typeof o === "object") { c.a = o.a || {}; c.lg = o.lg || ""; c.gr = o.gr || ""; c.nt = o.nt || ""; }
    } catch (e) { /* ignore */ }
    try {
      var q = new URLSearchParams(location.search);
      if (q.has("a") || q.has("lg") || q.has("gr") || q.has("nt")) {
        c = { a: {}, lg: "", gr: "", nt: "" };
        decodeChoices(q.get("a"), c);
        var lg = q.get("lg") || ""; if (/^[yn]$/.test(lg)) c.lg = lg;
        var gr = q.get("gr") || ""; if (/^[fwb]$/.test(gr)) c.gr = gr;
        c.nt = String(q.get("nt") || "").slice(0, 240);
      }
    } catch (e) { /* ignore */ }
    return c;
  }
  function beaconChoices(now) {
    if (window.HBPlanData) {
      var t = tripDates(), r = savedRental();
      var rental = r && !r.shared && r.source !== "gps" ? (r.address || r.label || "") : "";
      window.HBPlanData.choices({ a: encodeChoices(planChoices), lg: planChoices.lg, gr: planChoices.gr, from: t ? t.from : "", to: t ? t.to : "", rental: rental }, !!now);
    }
  }
  function saveChoices() {
    /* A shared link's choices are saved on this device only once the viewer changes something. */
    try { localStorage.setItem(ADDON_KEY, JSON.stringify(planChoices)); } catch (e) { /* private mode */ }
    try {
      var url = new URL(location.href);
      var a = encodeChoices(planChoices);
      [["a", a], ["lg", planChoices.lg], ["gr", planChoices.gr], ["nt", planChoices.nt]].forEach(function (kv) {
        if (kv[1]) url.searchParams.set(kv[0], kv[1]); else url.searchParams.delete(kv[0]);
      });
      history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    } catch (e) { /* ignore */ }
    if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl();
  }
  function choiceButtons(host, opts, current, onPick) {
    host.innerHTML = "";
    opts.forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "plan-choice"; b.textContent = o[1];
      b.setAttribute("data-v", o[0]);
      b.setAttribute(o[2] === "check" ? "aria-pressed" : "aria-checked", "false");
      b.setAttribute("role", o[2] === "check" ? "checkbox" : "radio");
      b.addEventListener("click", function () { onPick(o[0]); });
      host.appendChild(b);
    });
    markChoices(host, current);
  }
  function markChoices(host, current) {
    Array.prototype.forEach.call(host.querySelectorAll(".plan-choice"), function (b) {
      var v = b.getAttribute("data-v");
      var on = Array.isArray(current) ? current.indexOf(v) >= 0 : current === v;
      b.setAttribute(b.getAttribute("role") === "checkbox" ? "aria-pressed" : "aria-checked", on ? "true" : "false");
    });
  }
  function providerRows(list, from) {
    if (!list.length) return '<p class="plan-none">No local providers listed yet</p>';
    return '<ul class="plan-rows">' + list.map(function (x) {
      var p = x.p, acts = "";
      var tel = telHref(p.phone);
      if (tel) acts += '<a href="' + tel + '">Call</a>';
      if (lvl(p) >= 1 && /^https?:\/\//i.test(p.website || "")) acts += '<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Website</a>';
      if (x.ll) acts += '<a href="' + esc(dirHref(x.ll, from)) + '" target="_blank" rel="noopener">Directions</a>';
      if (p.id) acts += '<a href="../?biz=' + encodeURIComponent(p.id) + '">Show on the map</a>';
      acts += itinBtn(bizItem(p, x.ll));
      var dist = x.d ? distText(x.d) : "";
      return row(p.name || "", p.address || "", dist, acts, bizTitle(p));
    }).join("") + "</ul>";
  }
  function findProviders(match, biz, from) {
    var seen = {};
    var list = biz.filter(function (f) {
      var p = f.properties || {}, t = String(p.name || "").toLowerCase();
      var k = p.id || p.name;
      if (seen[k]) return false;
      if (!match(p, t)) return false;
      seen[k] = true; return true;
    }).map(function (f) { var ll = pt(f); return { p: f.properties || {}, ll: ll, m: from && ll ? meters(from, ll) : 0 }; });
    if (from) {
      list.sort(function (a, b) { return a.m - b.m; });
      list = list.slice(0, 10);
      list.forEach(function (x) { x.d = x.ll ? distOf(from, x.ll) : null; });
    }
    list.sort(function (a, b) { var d = baseLvl(b.p) - baseLvl(a.p); if (d) return d; return (a.d ? a.d.m : a.m) - (b.d ? b.d.m : b.m); });
    list = premiumInCategory(list, function (x) { return x.p; });
    return list.slice(0, 5);
  }
  function renderAddons() {
    var host = $("plan-addons");
    if (!host) return;
    if (!host.children.length) {
      ADDONS.forEach(function (it) {
        var d = document.createElement("div");
        d.className = "plan-addon";
        d.innerHTML = '<p class="plan-addon-name" id="plan-addon-' + it.id + '-label">' + esc(it.name) + '</p><div class="plan-choices" role="radiogroup" aria-labelledby="plan-addon-' + it.id + '-label" id="plan-addon-' + it.id + '"></div><div class="plan-providers" id="plan-addon-' + it.id + '-providers" hidden></div>';
        host.appendChild(d);
        choiceButtons($("plan-addon-" + it.id), CHOICES, planChoices.a[it.id] || "", function (v) {
          if (planChoices.a[it.id] === v) delete planChoices.a[it.id]; else planChoices.a[it.id] = v;
          saveChoices(); renderAddons(); beaconChoices(false);
        });
      });
      choiceButtons($("plan-luggage"), [["y", "Yes"], ["n", "No"]], planChoices.lg, function (v) {
        planChoices.lg = planChoices.lg === v ? "" : v; saveChoices(); renderAddons(); beaconChoices(false);
      });
      choiceButtons($("plan-grocery"), [["f", "Food Lion", "check"], ["w", "Walmart", "check"]], groceryList(), function (v) {
        var g = groceryList(), i = g.indexOf(v);
        if (i >= 0) g.splice(i, 1); else g.push(v);
        planChoices.gr = g.length === 2 ? "b" : (g[0] || "");
        saveChoices(); renderAddons(); beaconChoices(false);
      });
      var notes = $("plan-notes");
      notes.value = planChoices.nt;
      notes.addEventListener("input", function () { planChoices.nt = notes.value.slice(0, 240); saveChoices(); });
    }
    ADDONS.forEach(function (it) { markChoices($("plan-addon-" + it.id), planChoices.a[it.id] || ""); });
    markChoices($("plan-luggage"), planChoices.lg);
    markChoices($("plan-grocery"), groceryList());
    var r = savedRental();
    var from = r ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
    loadPlaces().then(function (pl) {
      ADDONS.forEach(function (it) {
        var box = $("plan-addon-" + it.id + "-providers");
        if (planChoices.a[it.id] === "n") { box.hidden = false; box.innerHTML = providerRows(findProviders(it.match, pl.biz, from), from); }
        else { box.hidden = true; box.innerHTML = ""; }
      });
      var lb = $("plan-luggage-providers");
      if (planChoices.lg === "y") {
        lb.hidden = false;
        lb.innerHTML = providerRows(findProviders(function (p, t) { return /concierge|luggage|porter|bell ?hop/.test(t); }, pl.biz, from), from);
      } else { lb.hidden = true; lb.innerHTML = ""; }
      var gb = $("plan-grocery-links"), gl = groceryList();
      if (gl.length) {
        gb.hidden = false;
        var h = '<div class="plan-groc">' + gl.map(function (g) { return '<a href="' + GROCERY[g].url + '" target="_blank" rel="noopener">' + GROCERY[g].name + ' grocery pickup &amp; delivery</a>'; }).join("") + "</div>";
        var stores = pl.biz.filter(function (f) { var n = String((f.properties || {}).name || ""); return gl.some(function (g) { return n.toLowerCase() === GROCERY[g].name.toLowerCase(); }); })
          .map(function (f) { var ll = pt(f); return { p: f.properties || {}, ll: ll, m: from && ll ? meters(from, ll) : 0, d: from && ll ? distOf(from, ll) : null }; });
        if (from) stores.sort(function (a, b) { return (a.d ? a.d.m : a.m) - (b.d ? b.d.m : b.m); });
        if (stores.length) h += '<p class="plan-row-sub" style="margin-top:8px">Nearest store' + (stores.length > 1 ? "s" : "") + ' on the map:</p>' + providerRows(stores, from);
        gb.innerHTML = h;
      } else { gb.hidden = true; gb.innerHTML = ""; }
    });
  }
  function groceryList() { return planChoices.gr === "b" ? ["f", "w"] : (planChoices.gr ? [planChoices.gr] : []); }
  planChoices = loadChoices();
  renderAddons();

  /* ---------- My itinerary section: short list with name, type and Remove ---------- */
  function itinShareText() {
    var l = window.HBItinerary ? window.HBItinerary.list() : [];
    if (!l.length) return "Our Holden Beach trip plan";
    return "Our Holden Beach trip plan\n\nMy itinerary:\n" + l.map(function (it) { return "\u2022 " + (it.n || "Item") + (it.t ? " (" + it.t + ")" : ""); }).join("\n");
  }
  function fillItinDetails(list) {
    var need = list.some(function (it) { return !it.n; });
    if (!need) return;
    loadPlaces().then(function (pl) {
      list.forEach(function (it) {
        if (it.n) return;
        var kind = it.k.charAt(0), id = it.k.slice(2), info = null;
        if (kind === "b") pl.biz.forEach(function (f) { var p = f.properties || {}; if (p.id === id) info = { n: p.name || "", t: p.category || "Business" }; });
        if (kind === "b" && id.indexOf("park.") === 0) (pl.parks || []).forEach(function (f) { var q = f.properties || {}; if ("park." + q.id === id) info = { n: q.name || "", t: "Park" }; });
        if (kind === "a") pl.access.forEach(function (f) {
          var p = f.properties || {};
          if (p.id === id) { var m = String(p.map_label || id).toUpperCase().match(/PW\s*(\d+)/); info = { n: "Beach Access " + (m ? "PW" + m[1] : (p.name || "")), t: "Beach access" }; }
        });
        if (kind === "e") published.forEach(function (ev) { if (ev.id === id) info = { n: ev.title || "Event", t: "Event" }; });
        if (info) window.HBItinerary.fill(it.k, info);
      });
      renderItinerary(true);
    });
  }
  var itinFilling = false;
  function renderItinerary(filled) {
    var ul = $("plan-itin-list"), empty = $("plan-itin-empty");
    if (!ul || !window.HBItinerary) return;
    var l = window.HBItinerary.list();
    var tg = !!(window.HBItinerary.isTogether && window.HBItinerary.isTogether());
    var tgOrg = tg && window.HBTogether && window.HBTogether.isOrganizer();
    ul.innerHTML = l.map(function (it, i) {
      var type = it.t || ({ b: "Place", a: "Beach access", e: "Event" })[it.k.charAt(0)] || "";
      var rm = '<button type="button" class="itin-remove" data-itin-remove="' + esc(it.k) + '" aria-label="Remove ' + esc(it.n || "item") + ' from my itinerary">\u00d7</button>';
      if (!tg) return '<li><span class="itin-name">' + esc(it.n || "Loading\u2026") + '</span><span class="itin-type">' + esc(type) + '</span>' + rm + '</li>';
      /* Plan together: who added it; remove only for your own items (organizer: any), organizer can move items up/down. */
      var mv = tgOrg && l.length > 1 ? '<span class="tg-move"><button type="button" data-tg-move="' + esc(it.k) + '" data-dir="-1" aria-label="Move ' + esc(it.n || "item") + ' up"' + (i === 0 ? " disabled" : "") + '>\u2191</button><button type="button" data-tg-move="' + esc(it.k) + '" data-dir="1" aria-label="Move ' + esc(it.n || "item") + ' down"' + (i === l.length - 1 ? " disabled" : "") + '>\u2193</button></span>' : "";
      return '<li class="tg-li"><span class="itin-name">' + esc(it.n || "Loading\u2026") + '<span class="tg-by">Added by ' + esc(it.by || "someone") + (it.unsaved ? ' <span class="tg-unsaved">&middot; not saved yet</span>' : "") + '</span></span><span class="itin-type">' + esc(type) + '</span>' + mv + (it.canRemove === false ? "" : rm) + '</li>';
    }).join("");
    empty.hidden = l.length > 0;
    var he = $("plan-share-empty"); if (he) he.hidden = l.length > 0 || (window.HBItinerary.isShared && window.HBItinerary.isShared());
    var clr = $("plan-itin-clear");
    if (clr) {
      clr.hidden = !(l.length > 0) || window.HBItinerary.isShared() || tg;
      if (clr.hidden) hideClearConfirm();
      else { var q = $("plan-itin-clear-q"); if (q && !$("plan-itin-clear-confirm").hidden) q.textContent = clearQ(l.length); }
    }
    if (!filled) fillItinDetails(l);
    refreshItinButtons();
  }
  function clearQ(n) { return "Clear all " + n + (n === 1 ? " item" : " items") + " from your itinerary?"; }
  function hideClearConfirm() { var c = $("plan-itin-clear-confirm"); if (c) c.hidden = true; }
  (function () {
    var btn = $("plan-itin-clear"), c = $("plan-itin-clear-confirm");
    if (!btn || !c) return;
    btn.addEventListener("click", function () {
      var n = window.HBItinerary ? window.HBItinerary.list().length : 0;
      if (!n || window.HBItinerary.isShared()) return;
      $("plan-itin-clear-q").textContent = clearQ(n);
      c.hidden = false;
      $("plan-itin-clear-yes").focus();
    });
    $("plan-itin-clear-no").addEventListener("click", function () { hideClearConfirm(); btn.focus(); });
    $("plan-itin-clear-yes").addEventListener("click", function () {
      hideClearConfirm();
      if (!window.HBItinerary || window.HBItinerary.isShared()) return;
      window.HBItinerary.clear(); /* onChange re-renders the list, picker checkmarks, chip counts and the URL */
      if ($("plan-print-sheet")) buildPrintSheet();
      var o = $("plan-itin-open"); if (o) o.focus();
    });
  })();
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-itin-remove]");
    if (b && window.HBItinerary) window.HBItinerary.remove(b.getAttribute("data-itin-remove"));
  });
  if (window.HBItinerary) window.HBItinerary.onChange(function () {
    renderItinerary();
    try {
      var url = new URL(location.href), ip = window.HBItinerary.param();
      if (window.HBItinerary.isShared() || (window.HBItinerary.isTogether && window.HBItinerary.isTogether())) return;
      if (ip) url.searchParams.set("itin", ip); else url.searchParams.delete("itin");
      history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    } catch (e) { /* ignore */ }
    if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl();
    if (window.HBPlanReturnSave) window.HBPlanReturnSave();
  });
  renderItinerary();

  /* ---------- "+ Add to itinerary" picker: suggestions from existing map data, grouped, searchable ---------- */
  function pickerGroups() {
    return loadPlaces().then(function (pl) {
      var r = savedRental();
      var from = r ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
      function dist(ll) { return from && ll ? distText(distOf(from, ll)) : ""; }
      function near(a, b) {
        if (!from) return 0;
        return (a.ll ? distOf(from, a.ll).m : 1e12) - (b.ll ? distOf(from, b.ll).m : 1e12);
      }
      var groups = [];
      var trip = tripDates();
      if (trip) {
        var evs = published.filter(function (ev) { return overlaps(ev, trip) && ev.id; }).map(function (ev) {
          var it = eventItem(ev);
          return { item: it, name: it.n, sub: ev.whenLabel || "", ll: hasLL(ev) ? { lat: Number(ev.lat), lng: Number(ev.lng) } : null };
        });
        if (evs.length) groups.push({ title: "Events during your dates", rows: evs });
      }
      var biz = pl.biz.map(function (f) { var p = f.properties || {}; return { p: p, ll: pt(f) }; }).filter(function (x) { return x.p.id && x.p.name; });
      function bizRows(filter) {
        var seen = {};
        return biz.filter(function (x) { if (seen[x.p.id] || !filter(x.p)) return false; seen[x.p.id] = 1; return true; })
          .map(function (x) { return { item: bizItem(x.p, x.ll), name: x.p.name, sub: x.p.address || "", ll: x.ll, p: x.p }; }).sort(near);
      }
      var ALSO_THINGS_TO_DO = ["biz-34-fantasy-isle-ice-cream-mini-golf", "biz-44-flamingo-snowballs-mini-golf"];
      var cats = [
        ["Restaurants", function (p) { return p.category === "Restaurants"; }],
        ["Ice cream / coffee / treats", function (p) { return p.category === "Coffee, Sweets & Treats" || p.category === "Candy & Ice Cream"; }],
        /* Picker-only second category (Keith, Dec 14 2026): these two are ice cream/snowballs AND mini golf. Map data has no secondary category. */
        ["Things to do & mini golf", function (p) { return p.category === "Fun & Attractions" || p.rainy === true || ALSO_THINGS_TO_DO.indexOf(p.id) >= 0; }],
        ["Rentals and water sports", function (p) { return p.category === "Rentals & Water Sports"; }],
        ["Shops and groceries", function (p) { return p.category === "Shopping & Groceries" || p.category === "Seafood Markets"; }],
        ["Services", function (p) { return p.category === "Services & Lodging"; }]
      ];
      var used = {};
      cats.forEach(function (c) {
        /* Nearest first (original order when no location), then Premium ahead only within its own category. */
        var rows = premiumInCategory(bizRows(function (p) { return (!used[p.id] || ALSO_THINGS_TO_DO.indexOf(p.id) >= 0) && c[1](p); }), function (x) { return x.p; });
        rows.forEach(function (x) { used[x.item.k.slice(2)] = 1; });
        if (rows.length) groups.push({ title: c[0], rows: rows });
      });
      var parks = (pl.parks || []).filter(function (f) { return f.properties && f.properties.id && f.properties.name; }).map(function (f) {
        var q = f.properties, ll = pt(f);
        return { item: { k: "b:park." + q.id, n: q.name, t: "Park", lat: ll ? ll.lat : null, lng: ll ? ll.lng : null }, name: q.name, sub: "Park", ll: ll };
      }).sort(near);
      if (parks.length) groups.push({ title: "Parks and the Fit Trail", rows: parks });
      var acc = pl.access.map(function (f) { var ll = pt(f); var it = accessItem(f, ll); return it ? { item: it, name: it.n, sub: (f.properties || {}).address || "", ll: ll } : null; }).filter(Boolean).sort(near);
      if (acc.length) groups.push({ title: "Beach accesses", rows: acc });
      groups.forEach(function (g) { g.rows.forEach(function (x) { x.dist = dist(x.ll); }); });
      return groups;
    });
  }
  /* Category dropdowns (Keith, Dec 14 2026): collapsed <details> headings; search shows matches across categories. */
  var pickerOpen = {};
  function pickerRowHtml(x) {
    var on = window.HBItinerary && window.HBItinerary.has(x.item.k);
    var it = x.item;
    var data = ' data-itin="' + esc(it.k) + '" data-n="' + esc(it.n || "") + '" data-t="' + esc(it.t || "") + '"' +
      (it.lat != null ? ' data-lat="' + Number(it.lat) + '" data-lng="' + Number(it.lng) + '"' : "") + (it.ad ? ' data-ad="' + esc(it.ad) + '"' : "");
    return '<li><button type="button" class="itin-opt' + (on ? " is-in" : "") + '"' + data + ' aria-pressed="' + (on ? "true" : "false") + '"><span class="sg-text"><span class="sg-main">' + esc(x.name) + '</span>' +
      (x.sub || x.dist ? '<span class="sg-sub">' + esc([x.sub, x.dist].filter(Boolean).join(" \u00b7 ")) + '</span>' : "") + '</span><span class="itin-opt-mark" aria-hidden="true">' + (on ? "\u2713" : "+") + '</span></button></li>';
  }
  function addedCount(rows) {
    if (!window.HBItinerary) return 0;
    return rows.filter(function (x) { return window.HBItinerary.has(x.item.k); }).length;
  }
  /* Category chips (Keith, Dec 14 2026): one row of chips; tapping one shows only that category's list. */
  var CHIP_LABELS = {
    "Events during your dates": "Events", "Restaurants": "Restaurants", "Ice cream / coffee / treats": "Treats",
    "Things to do & mini golf": "Mini golf & fun", "Shops and groceries": "Shops", "Rentals and water sports": "Water sports & rentals",
    "Parks and the Fit Trail": "Parks", "Beach accesses": "Beaches", "Services": "Services"
  };
  var chipActive = null, chipShowAll = false, CHIP_LIMIT = 8;
  function chipLabel(t) { return CHIP_LABELS[t] || t; }
  function renderPicker() {
    var box = $("plan-itin-options");
    if (!box) return;
    var q = ($("plan-itin-search").value || "").trim().toLowerCase();
    pickerGroups().then(function (groups) {
      groups = groups.filter(function (g) { return g.rows.length; });
      var y = window.scrollY;
      var focusKey = null, focusChip = null;
      var ae = document.activeElement;
      if (ae && box.contains(ae) && ae.getAttribute) { focusKey = ae.getAttribute("data-itin"); focusChip = ae.getAttribute("data-chip"); }
      var h = "", total = 0;
      if (q) {
        groups.forEach(function (g) {
          var rows = g.rows.filter(function (x) { return (x.name + " " + x.sub + " " + g.title + " " + chipLabel(g.title)).toLowerCase().indexOf(q) >= 0; });
          if (!rows.length) return;
          total += rows.length;
          h += '<p class="itin-search-group">' + esc(chipLabel(g.title)) + '</p><ul class="rental-suggest itin-sug">' + rows.map(pickerRowHtml).join("") + "</ul>";
        });
        box.innerHTML = total ? h : '<p class="itin-empty">No matches.</p>';
      } else {
        if (chipActive && !groups.some(function (g) { return g.title === chipActive; })) chipActive = null;
        h = '<div class="itin-chips" role="group" aria-label="Categories">' + groups.map(function (g) {
          var n = addedCount(g.rows), on = g.title === chipActive;
          return '<button type="button" class="itin-chip' + (on ? " is-active" : "") + '" data-chip="' + esc(g.title) + '" aria-expanded="' + (on ? "true" : "false") + '" aria-controls="itin-chip-list">' +
            esc(chipLabel(g.title)) + (n ? ' <span class="itin-chip-n">\u2713 ' + n + '</span>' : "") + '</button>';
        }).join("") + "</div>";
        var g = groups.filter(function (x) { return x.title === chipActive; })[0];
        if (g) {
          var rows = chipShowAll ? g.rows : g.rows.slice(0, CHIP_LIMIT);
          h += '<div id="itin-chip-list" class="itin-chip-list"><p class="itin-chip-head">' + esc(chipLabel(g.title)) + ' <span>\u00b7 ' + g.rows.length + '</span></p>' +
            '<ul class="rental-suggest itin-sug">' + rows.map(pickerRowHtml).join("") + "</ul>" +
            (g.rows.length > CHIP_LIMIT ? '<button type="button" class="itin-chip-more" data-more="1">' + (chipShowAll ? "Show fewer" : "Show all " + g.rows.length) + "</button>" : "") + "</div>";
        } else {
          h += '<p class="itin-chip-hint">Tap a category to see its list.</p>';
        }
        box.innerHTML = h || '<p class="itin-empty">Nothing to show yet.</p>';
      }
      if (focusKey) {
        var f = box.querySelector('.itin-opt[data-itin="' + focusKey.replace(/"/g, "") + '"]');
        if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      } else if (focusChip) {
        var c = box.querySelector('.itin-chip[data-chip="' + focusChip.replace(/"/g, "") + '"]');
        if (c) { try { c.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      }
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    });
  }

  (function () {
    var open = $("plan-itin-open"), pick = $("plan-itin-picker");
    if (!open || !pick) return;
    open.addEventListener("click", function () {
      var show = pick.hidden;
      pick.hidden = !show;
      open.setAttribute("aria-expanded", show ? "true" : "false");
      if (show) { renderPicker(); try { $("plan-itin-search").focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    });
    $("plan-itin-search").addEventListener("input", renderPicker);
    pick.addEventListener("click", function (e) {
      var c = e.target.closest && e.target.closest(".itin-chip[data-chip]");
      if (c) { var t = c.getAttribute("data-chip"); chipActive = chipActive === t ? null : t; chipShowAll = false; renderPicker(); return; }
      var m = e.target.closest && e.target.closest(".itin-chip-more");
      if (m) { chipShowAll = !chipShowAll; renderPicker(); }
    });
    pick.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest(".itin-opt[data-itin]");
      if (!b || !window.HBItinerary) return;
      var item = itinFromButton(b);
      if (window.HBItinerary.has(item.k)) window.HBItinerary.remove(item.k); else window.HBItinerary.add(item);
    });
    if (window.HBItinerary) window.HBItinerary.onChange(function () { if (!pick.hidden) renderPicker(); });
  })();

  /* ---------- Five phases: "Next" links and the sticky phase chips (layout only; Keith, Dec 14 2026) ---------- */
  (function () {
    var topH = function () { var h = document.querySelector("header.top"); return h ? Math.round(h.getBoundingClientRect().height) : 0; };
    var setTop = function () { document.documentElement.style.setProperty("--plan-top-h", topH() + "px"); };
    setTop();
    var navH = function () { var n = $("plan-phase-nav"); return topH() + (n ? n.offsetHeight : 0) + 8; };
    function goTo(id) {
      var t = $(id); if (!t) return;
      var y = t.getBoundingClientRect().top + window.scrollY - navH();
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    }
    Array.prototype.forEach.call(document.querySelectorAll(".plan-phase-next, .plan-phase-chip"), function (a) {
      a.addEventListener("click", function (e) {
        var id = (a.getAttribute("href") || "").slice(1);
        if (!$(id)) return;
        e.preventDefault();
        goTo(id);
        if (a.classList.contains("plan-phase-chip")) { try { history.replaceState(null, "", location.pathname + location.search); } catch (x) { /* ignore */ } }
      });
    });
    var chips = Array.prototype.slice.call(document.querySelectorAll(".plan-phase-chip"));
    var phases = [1, 2, 3, 4, 5].map(function (n) { return $("plan-phase-" + n); });
    var current = 0;
    function mark(n) {
      if (n === current) return;
      current = n;
      chips.forEach(function (c) {
        var on = Number(c.getAttribute("data-phase")) === n;
        c.classList.toggle("is-current", on);
        if (on) c.setAttribute("aria-current", "true"); else c.removeAttribute("aria-current");
      });
    }
    function update() {
      var line = navH() + 12, best = 1;
      phases.forEach(function (p, i) { if (p && p.getBoundingClientRect().top <= line + 40) best = i + 1; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) best = 5;
      mark(best);
    }
    var ticking = false;
    function onScroll() { if (ticking) return; ticking = true; requestAnimationFrame(function () { ticking = false; update(); }); }
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(onScroll, { rootMargin: "-10% 0px -60% 0px", threshold: [0, 0.01, 0.5, 1] });
      phases.forEach(function (p) { if (p) io.observe(p); });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", function () { setTop(); onScroll(); });
    window.addEventListener("load", function () { setTop(); onScroll(); });
    update();
  })();

  /* ---------- Shared trip link: read-only "Trip itinerary" view (Keith, Dec 14 2026) ----------
     New share links carry v=1. Older shared links (from, r, itin, g, a, lg, gr, nt) open the same view,
     unless this tab is the planner that built them (hb-plan-editing, set when the visitor changes something here). */
  var sharedView = (function () {
    var q; try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    var KEYS = ["from", "to", "r", "rn", "itin", "g", "a", "lg", "gr", "nt", "tn"];
    /* Dates alone also come from the /events "Plan my visit" link, so older links count as shared only with another trip param. */
    var hasPlan = ["r", "rn", "itin", "g", "a", "lg", "gr", "nt"].some(function (k) { return q.has(k); });
    if (!hasPlan && !q.has("v")) return null;
    var sig = KEYS.map(function (k) { return k + "=" + (q.get(k) || ""); }).join("&");
    function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
    var open = q.get("v") === "1" || ss("hb-plan-editing") !== "1";
    if (ss("hb-plan-opened") === sig) open = false;
    if (q.get("v") === "1" && q.get("preview") === "1") open = true;
    return { q: q, sig: sig, open: open, ss: ss };
  })();
  function markEditing() { try { sessionStorage.setItem("hb-plan-editing", "1"); } catch (e) { /* ignore */ } }
  ["pointerdown", "keydown", "change"].forEach(function (t) {
    document.addEventListener(t, function (e) {
      if (document.body.classList.contains("sv-on")) return;
      if (e.target && e.target.closest && e.target.closest("main.plan-main")) markEditing();
    }, true);
  });
  function shortDay(d, withMonth) {
    var dt = new Date(d + "T12:00:00Z");
    return dt.toLocaleDateString("en-US", withMonth === false ? { day: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });
  }
  function tripRangeText(t) {
    if (!t) return "";
    if (t.from === t.to) return shortDay(t.from);
    var sameMonth = t.from.slice(0, 7) === t.to.slice(0, 7);
    return shortDay(t.from) + "\u2013" + shortDay(t.to, !sameMonth);
  }
  function sharedShareText() {
    var t = tripDates(), r = tripRangeText(t);
    var n = tripName();
    return (n ? n + " \u2013 our Holden Beach trip itinerary" : "Our Holden Beach trip itinerary") + (r ? ", " + r : "") + " \ud83c\udfd6\ufe0f";
  }
  function withView(u) { try { var x = new URL(u); x.searchParams.set("v", "1"); x.searchParams.delete("preview"); x.searchParams.delete("from_plan"); return x.toString(); } catch (e) { return u; } }
  function sharedGroups(q) {
    if (!q.has("g")) return [];
    return String(q.get("g") || "").split("_").slice(0, 10).map(function (part) {
      var f = part.split("~"), o = { n: "", place: "", lat: null, lng: null, city: "", state: "" };
      try { o.n = decodeURIComponent(f[0] || ""); } catch (e) { /* ignore */ }
      var p = f[1] || "", at = p.indexOf("@");
      if (at >= 0) {
        var ll = p.slice(at + 1);
        try { ll = decodeURIComponent(ll); } catch (e) { /* ignore */ }
        var m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(ll);
        if (m) { o.lat = Number(m[1]); o.lng = Number(m[2]); }
        p = p.slice(0, at);
      }
      try { o.place = decodeURIComponent(p); o.city = decodeURIComponent(f[2] || ""); o.state = decodeURIComponent(f[3] || ""); } catch (e) { /* ignore */ }
      return o;
    }).filter(function (g) { return g.n || g.place; });
  }
  function driveMiles(a, b) {
    var R = 3958.8, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 1.2;
  }
  function driveText(mi) {
    var m = Math.round(mi), mins = Math.round(mi / 55 * 60 / 5) * 5, hr = Math.floor(mins / 60), mm = mins % 60;
    return "about " + (mins < 60 ? Math.max(5, mins) + " min" : hr + " hr" + (mm ? " " + mm + " min" : "")) + ", ~" + m + " mi";
  }
  function renderSharedView() {
    if (!sharedView || !sharedView.open) return;
    var q = sharedView.q;
    var prev = $("plan-shared-view");
    if (prev) { prev.remove(); }
    document.body.classList.add("sv-on");
    var box = document.createElement("section");
    box.className = "sv"; box.id = "plan-shared-view"; box.setAttribute("aria-labelledby", "sv-title");
    var main = document.querySelector("main.plan-main");
    main.insertBefore(box, main.firstChild);
    if (prev && prev.hidden) box.hidden = true;
    var linkRental = urlRental();
    var t = tripDates();
    var h = '<div class="sv-card sv-head"><p class="sv-kicker">Shared with you</p><h2 id="sv-title">' + esc(urlTripName() || "Trip itinerary") + '</h2>';
    if (t) {
      var nights = Math.round((Date.parse(t.to + "T12:00:00Z") - Date.parse(t.from + "T12:00:00Z")) / 86400000);
      h += '<p class="sv-dates"><b>' + esc(dayLabel(t.from)) + (t.to !== t.from ? " \u2013 " + esc(dayLabel(t.to)) : "") + "</b>" + (nights > 0 ? " \u00b7 " + nights + (nights === 1 ? " night" : " nights") : "") + "</p>";
    }
    if (linkRental) h += '<p class="sv-rental"><span>Rental:</span> ' + esc(linkRental.address || (linkRental.lat.toFixed(5) + ", " + linkRental.lng.toFixed(5))) + "</p>";
    h += "</div>";
    var gs = sharedGroups(q);
    if (gs.length) {
      var dest = linkRental ? { lat: linkRental.lat, lng: linkRental.lng } : { lat: 33.9126, lng: -78.2636 };
      h += '<div class="sv-card" id="sv-groups"><h3>Who\u2019s coming</h3><ul class="sv-list">' + gs.map(function (g) {
        var where = [g.city, g.state].filter(Boolean).join(", ") || g.place;
        var drive = g.lat != null ? driveText(driveMiles({ lat: g.lat, lng: g.lng }, dest)) + (linkRental ? " to the rental" : " to Holden Beach") + " (approximate)" : "";
        return "<li><b>" + esc(g.n ? g.n + " \u2014 " + where : where) + "</b>" + (drive ? '<span class="sv-sub">' + esc(drive) + "</span>" : "") + "</li>";
      }).join("") + "</ul></div>";
    }
    h += '<div class="sv-card" id="sv-itin"><h3>Itinerary</h3><div id="sv-itin-body"><p class="sv-sub">Loading\u2026</p></div></div>';
    var need = ADDONS.filter(function (it) { return planChoices.a[it.id] === "n"; }).map(function (it) { return it.name; });
    var arr = [];
    if (planChoices.lg === "y") arr.push("Help unloading and carrying luggage");
    groceryList().forEach(function (g) { if (GROCERY[g]) arr.push("Groceries from " + GROCERY[g].name); });
    if (need.length || arr.length) {
      h += '<div class="sv-card" id="sv-addons"><h3>Getting settled</h3>';
      if (need.length) h += '<p class="sv-line"><b>Need to rent:</b> ' + esc(need.join(", ")) + "</p>";
      if (arr.length) h += '<p class="sv-line"><b>Arrival help:</b> ' + esc(arr.join(", ")) + "</p>";
      h += "</div>";
    }
    if (planChoices.nt) h += '<div class="sv-card" id="sv-notes"><h3>Notes for the family</h3><p class="sv-line sv-notes">' + esc(planChoices.nt) + "</p></div>";
    var preview = q.get("preview") === "1";
    h += '<div class="sv-actions"><button type="button" class="plan-show" id="sv-open">' + (preview ? "Back to the planner" : "Open the full planner to make your own changes") + '</button>' +
      '<button type="button" class="plan-cancel" id="sv-print">Print this itinerary</button></div>' +
      (preview ? "" : '<div class="sv-own"><p>Want to plan your own Holden Beach trip?</p><a class="sv-own-btn" id="sv-own" href="/plan/">Plan your own trip</a></div>') +
      '<p class="sv-foot">Made with <a href="./">Plan My Beach Vacation</a> on The Holden Beach Family Map.</p>';
    box.innerHTML = h;
    $("sv-open").addEventListener("click", function () {
      document.body.classList.remove("sv-on");
      sharedView.open = false;
      sharedView.ss("hb-plan-opened", sharedView.sig);
      markEditing();
      box.hidden = true;
      window.scrollTo(0, 0);
      var first = $("plan-phase-1"); if (first && !preview) { try { history.replaceState(null, "", location.href); } catch (e) { /* ignore */ } }
    });
    $("sv-print").addEventListener("click", printItinerary);
    Promise.all([loadPlaces(), new Promise(function (res) { if (window.HBRoad && !window.HBRoad.ready()) { window.HBRoad.onReady(res); setTimeout(res, 4000); } else res(); })]).then(function (all) {
      var pl = all[0];
      var l = window.HBItinerary ? window.HBItinerary.list() : [];
      var body = $("sv-itin-body");
      if (!l.length) { body.innerHTML = '<p class="sv-sub">No places were added to this itinerary.</p>'; return; }
      var from = linkRental ? { lat: linkRental.lat, lng: linkRental.lng } : null;
      var ALSO = ["biz-34-fantasy-isle-ice-cream-mini-golf", "biz-44-flamingo-snowballs-mini-golf"];
      var order = ["Events", "Restaurants", "Ice cream / coffee / treats", "Things to do & mini golf", "Rentals and water sports", "Shops and groceries", "Services", "Parks and the Fit Trail", "Beach accesses", "Other places"];
      var buckets = {};
      l.forEach(function (it) {
        var kind = it.k.charAt(0), id = it.k.slice(2), cat = "Other places", name = it.n, sub = "", ll = null, when = "";
        if (kind === "b" && id.indexOf("park.") === 0) {
          cat = "Parks and the Fit Trail";
          (pl.parks || []).forEach(function (f) { var p = f.properties || {}; if ("park." + p.id === id) { name = name || p.name; ll = pt(f); } });
        } else if (kind === "b") {
          pl.biz.forEach(function (f) {
            var p = f.properties || {}; if (p.id !== id) return;
            name = name || p.name; sub = p.address || ""; ll = pt(f);
            var c = p.category || "";
            if (ALSO.indexOf(id) >= 0 || c === "Fun & Attractions" || p.rainy === true) cat = "Things to do & mini golf";
            else if (c === "Restaurants") cat = "Restaurants";
            else if (c === "Coffee, Sweets & Treats" || c === "Candy & Ice Cream") cat = "Ice cream / coffee / treats";
            else if (c === "Rentals & Water Sports") cat = "Rentals and water sports";
            else if (c === "Shopping & Groceries" || c === "Seafood Markets") cat = "Shops and groceries";
            else if (c === "Services & Lodging") cat = "Services";
          });
        } else if (kind === "a") {
          cat = "Beach accesses";
          pl.access.forEach(function (f) { var it2 = accessItem(f, pt(f)); if (it2 && it2.k === it.k) { name = name || it2.n; sub = it2.ad || ""; ll = pt(f); } });
        } else if (kind === "e") {
          cat = "Events";
          published.forEach(function (ev) { if (ev.id === id) { name = name || ev.title; when = ev.whenLabel || ""; sub = ev.location || ""; if (hasLL(ev)) ll = { lat: Number(ev.lat), lng: Number(ev.lng) }; } });
          if (!when && it.ed) when = dayLabel(it.ed);
        }
        (buckets[cat] = buckets[cat] || []).push({ name: name || "Place", sub: sub, when: when, ll: ll, by: it.by || "" });
      });
      var out = "";
      order.forEach(function (c) {
        var rows = buckets[c]; if (!rows) return;
        out += '<h4 class="sv-cat">' + esc(c === "Events" ? "Events" : c) + '</h4><ul class="sv-list">' + rows.map(function (x) {
          var d = from && x.ll ? distText(distOf(from, x.ll)) : "";
          return '<li><div class="sv-row"><b>' + esc(x.name) + "</b>" + (d ? '<span class="sv-dist">' + esc(d) + "</span>" : "") + "</div>" +
            ((x.when || x.sub) ? '<span class="sv-sub">' + esc([x.when, x.sub].filter(Boolean).join(" \u00b7 ")) + "</span>" : "") +
            (x.ll ? '<a class="sv-dir" href="' + esc(dirHref(x.ll, from)) + '" target="_blank" rel="noopener">Directions</a>' : "") + "</li>";
        }).join("") + "</ul>";
      });
      body.innerHTML = out;
    });
  }

  /* ---------- Print sheet (Keith, Dec 14 2026): one clean itinerary page for both Print buttons ---------- */
  function buildPrintSheet() {
    var sheet = $("plan-print-sheet");
    if (!sheet) { sheet = document.createElement("section"); sheet.id = "plan-print-sheet"; sheet.className = "ps"; var m = document.querySelector("main.plan-main"); m.appendChild(sheet); }
    var q; try { q = new URLSearchParams(location.search); } catch (e) { q = new URLSearchParams(); }
    var inShared = document.body.classList.contains("sv-on");
    var r = savedRental();
    if (inShared && !urlRental()) r = null; /* shared link without the rental: don't print the viewer's own rental */
    var t = tripDates();
    var nm = tripName();
    var h = '<h1 class="ps-title">' + esc(nm || "Holden Beach trip itinerary") + "</h1>" + (nm ? '<p class="ps-line ps-subtitle">Holden Beach trip itinerary</p>' : "");
    if (t) {
      var nights = Math.round((Date.parse(t.to + "T12:00:00Z") - Date.parse(t.from + "T12:00:00Z")) / 86400000);
      h += '<p class="ps-line"><b>Dates:</b> ' + esc(dayLabel(t.from)) + (t.to !== t.from ? " \u2013 " + esc(dayLabel(t.to)) : "") + (nights > 0 ? " \u00b7 " + nights + (nights === 1 ? " night" : " nights") : "") + "</p>";
    }
    if (r) h += '<p class="ps-line"><b>Rental:</b> ' + esc(rentalText(r) || r.address || r.label || "") + "</p>";
    var gs = sharedGroups(q);
    if (!inShared || !q.has("g")) {
      /* planner: read the groups on screen */
      gs = Array.prototype.map.call(document.querySelectorAll("#plan-groups .pg-group, .pg-group"), function (row) {
        var n = row.querySelector('input[data-f="n"]'), f = row.querySelector('input[data-f="q"]');
        return { n: n ? n.value.trim() : "", place: f ? f.value.trim() : "", res: (row.querySelector(".pg-drive") || {}).textContent || "" };
      }).filter(function (g) { return g.n || g.place; });
    } else {
      var dest = urlRental() ? { lat: urlRental().lat, lng: urlRental().lng } : { lat: 33.9126, lng: -78.2636 };
      gs.forEach(function (g) { g.res = g.lat != null ? driveText(driveMiles({ lat: g.lat, lng: g.lng }, dest)) + " (approximate)" : ""; g.place = [g.city, g.state].filter(Boolean).join(", ") || g.place; });
    }
    if (gs.length) h += '<h2 class="ps-h">Who\u2019s coming</h2><ul class="ps-list">' + gs.map(function (g) {
      return "<li><b>" + esc(g.n ? g.n + " \u2014 " + g.place : g.place) + "</b>" + (g.res ? ' <span class="ps-sub">' + esc(g.res.replace(/\s+/g, " ").trim()) + "</span>" : "") + "</li>";
    }).join("") + "</ul>";
    var psReady = !!places.access; /* places already loaded: the itinerary is filled right now, in the same call (no "Loading" frame) */
    h += '<h2 class="ps-h">Itinerary</h2><div id="ps-itin">' + (psReady ? "" : "<p>Loading\u2026</p>") + "</div>";
    var need = ADDONS.filter(function (it) { return planChoices.a[it.id] === "n"; }).map(function (it) { return it.name; });
    var arr = [];
    if (planChoices.lg === "y") arr.push("Help unloading and carrying luggage");
    groceryList().forEach(function (g) { if (GROCERY[g]) arr.push("Groceries from " + GROCERY[g].name); });
    if (need.length) h += '<p class="ps-line"><b>Need to rent:</b> ' + esc(need.join(", ")) + "</p>";
    if (arr.length) h += '<p class="ps-line"><b>Arrival help:</b> ' + esc(arr.join(", ")) + "</p>";
    if (planChoices.nt) h += '<h2 class="ps-h">Notes for the family</h2><p class="ps-line ps-notes">' + esc(planChoices.nt) + "</p>";
    h += '<p class="ps-foot">holdenbeachfamilymap.com/plan</p>';
    /* Branded sheet with a QR code to the share link (Keith, Dec 14 2026). */
    var qrUrl = printShareUrl(inShared);
    h = '<div class="ps-brand"><img class="ps-logo" src="../assets/family-mark.png" width="64" height="64" alt="">' +
      '<div class="ps-brand-text"><p class="ps-brand-name">The Holden Beach Family Map</p><p class="ps-brand-tag">A Map for Every Generation</p></div></div>' + h;
    h = h.replace('<p class="ps-foot">holdenbeachfamilymap.com/plan</p>',
      '<div class="ps-qr"><div class="ps-qr-img">' + qrSvg(qrUrl) + '</div><div class="ps-qr-text"><p class="ps-qr-cap">Scan to open this itinerary on your phone</p><p class="ps-qr-site">holdenbeachfamilymap.com/plan</p></div></div>');
    sheet.innerHTML = h;
    sheet.setAttribute("data-qr-url", qrUrl);
    function fillItin(pl) {
      var l = window.HBItinerary ? window.HBItinerary.list() : [];
      var body = $("ps-itin"); if (!body) return;
      if (!l.length) { body.innerHTML = "<p>No places added to the itinerary.</p>"; return; }
      var from = r ? { lat: r.lat, lng: r.lng } : null;
      var ALSO = ["biz-34-fantasy-isle-ice-cream-mini-golf", "biz-44-flamingo-snowballs-mini-golf"];
      var order = ["Events", "Restaurants", "Ice cream / coffee / treats", "Things to do & mini golf", "Rentals and water sports", "Shops and groceries", "Services", "Parks and the Fit Trail", "Beach accesses", "Other places"];
      var buckets = {};
      l.forEach(function (it) {
        var kind = it.k.charAt(0), id = it.k.slice(2), cat = "Other places", name = it.n, sub = "", ll = null, when = "";
        if (kind === "b" && id.indexOf("park.") === 0) {
          cat = "Parks and the Fit Trail";
          (pl.parks || []).forEach(function (f) { var p = f.properties || {}; if ("park." + p.id === id) { name = name || p.name; ll = pt(f); } });
        } else if (kind === "b") {
          pl.biz.forEach(function (f) {
            var p = f.properties || {}; if (p.id !== id) return;
            name = name || p.name; sub = p.address || ""; ll = pt(f);
            var c = p.category || "";
            if (ALSO.indexOf(id) >= 0 || c === "Fun & Attractions" || p.rainy === true) cat = "Things to do & mini golf";
            else if (c === "Restaurants") cat = "Restaurants";
            else if (c === "Coffee, Sweets & Treats" || c === "Candy & Ice Cream") cat = "Ice cream / coffee / treats";
            else if (c === "Rentals & Water Sports") cat = "Rentals and water sports";
            else if (c === "Shopping & Groceries" || c === "Seafood Markets") cat = "Shops and groceries";
            else if (c === "Services & Lodging") cat = "Services";
          });
        } else if (kind === "a") {
          cat = "Beach accesses";
          pl.access.forEach(function (f) { var it2 = accessItem(f, pt(f)); if (it2 && it2.k === it.k) { name = name || it2.n; sub = it2.ad || ""; ll = pt(f); } });
        } else if (kind === "e") {
          cat = "Events";
          published.forEach(function (ev) { if (ev.id === id) { name = name || ev.title; when = ev.whenLabel || ""; sub = ev.location || ""; if (hasLL(ev)) ll = { lat: Number(ev.lat), lng: Number(ev.lng) }; } });
          if (!when && it.ed) when = dayLabel(it.ed);
        }
        (buckets[cat] = buckets[cat] || []).push({ name: name || "Place", sub: sub, when: when, ll: ll, by: it.by || "" });
      });
      var out = "";
      order.forEach(function (c) {
        var rows = buckets[c]; if (!rows) return;
        out += '<h3 class="ps-cat">' + esc(c) + '</h3><ul class="ps-list">' + rows.map(function (x) {
          var d = from && x.ll ? distText(distOf(from, x.ll)) : "";
          var sub = [x.when, x.sub, x.by ? "Added by " + x.by : ""].filter(Boolean).join(" \u00b7 ");
          return '<li><b>' + esc(x.name) + "</b>" + (d ? ' <span class="ps-dist">' + esc(d) + "</span>" : "") + (sub ? '<br><span class="ps-sub">' + esc(sub) + "</span>" : "") + "</li>";
        }).join("") + "</ul>";
      });
      body.innerHTML = out;
    }
    if (psReady) { fillItin(places); return Promise.resolve(); }
    return loadPlaces().then(fillItin);
  }
  /* The link the QR code opens: the planner uses the same link as Share trip (follows "Include my rental address");
     the shared view uses the link it was opened with, without preview flags. No utm tags. */
  function printShareUrl(inShared) {
    if (window.HBTogether && window.HBTogether.active()) return window.HBTogether.joinUrl(); /* shared trip: the QR opens the live trip */
    var u;
    if (inShared) {
      try { var x = new URL(location.href); x.searchParams.delete("preview"); x.searchParams.delete("from_plan"); x.searchParams.set("v", "1"); u = x.toString(); }
      catch (e) { u = location.href; }
    } else u = shareUrl();
    try { var y = new URL(u); Array.from(y.searchParams.keys()).forEach(function (k) { if (/^utm_/i.test(k)) y.searchParams.delete(k); }); u = y.origin + y.pathname + (y.search || ""); } catch (e) { /* keep */ }
    return u;
  }
  function qrSvg(text) {
    if (typeof window.qrcode !== "function") return "";
    try {
      window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs["UTF-8"];
      var qr = window.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      var svg = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
      return svg.replace("<svg ", '<svg role="img" aria-label="QR code that opens this itinerary" ');
    } catch (e) { return ""; }
  }
  /* Print: wait for the places and events data and for the sheet to be filled, then open the print dialog.
     Chrome fires beforeprint inside window.print() and draws the preview straight away, so the sheet must already be
     complete: with the data loaded, buildPrintSheet() fills it in the same call (also on beforeprint and matchMedia("print")). */
  function printItinerary() {
    var info = inAppInfo();
    var go = function () {
      /* In-app browsers (Facebook, Instagram, Messenger...) cannot print: window.print() does nothing there. */
      if (typeof window.print !== "function" || info.app) { showPrintHelp(info); return; }
      var fired = false;
      window.addEventListener("beforeprint", function () { fired = true; }, { once: true });
      setTimeout(function () {
        try { window.print(); } catch (e) { showPrintHelp(info); return; }
        if (info.webview) setTimeout(function () { if (!fired) showPrintHelp(info); }, 700); /* print silently did nothing */
      }, 50);
    };
    Promise.all([loadPlaces(), eventsP]).then(function () { return buildPrintSheet(); }).then(go, go);
  }
  function inAppInfo() {
    var ua = navigator.userAgent || "", app = "";
    if (/FB_IAB\/MESSENGER|Messenger/i.test(ua)) app = "Messenger";
    else if (/FBAN|FBAV|FB_IAB|FBIOS/.test(ua)) app = "Facebook";
    else if (/Instagram/i.test(ua)) app = "Instagram";
    else if (/Snapchat/i.test(ua)) app = "Snapchat";
    else if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) app = "TikTok";
    else if (/Line\//.test(ua)) app = "LINE";
    else if (/Twitter/i.test(ua)) app = "X";
    return { app: app, webview: !!app || /; wv\)/.test(ua), android: /Android/i.test(ua) };
  }
  function sheetModel() {
    var sheet = $("plan-print-sheet"); if (!sheet) return null;
    var t = sheet.querySelector(".ps-title"), sub = sheet.querySelector(".ps-subtitle"), blocks = [];
    sheet.querySelectorAll("h2.ps-h, h3.ps-cat, li, p.ps-line").forEach(function (el) {
      if (el.classList.contains("ps-subtitle")) return;
      var tag = el.tagName;
      if (tag === "H2") blocks.push({ k: "h", t: el.textContent });
      else if (tag === "H3") blocks.push({ k: "cat", t: el.textContent });
      else if (tag === "LI") {
        var b = el.querySelector("b"), d = el.querySelector(".ps-dist"), sb = el.querySelector(".ps-sub");
        blocks.push({ k: "item", name: b ? b.textContent : el.textContent, dist: d ? d.textContent : "", sub: sb ? sb.textContent.replace(/\s+/g, " ").trim() : "" });
      } else {
        var runs = [];
        Array.prototype.forEach.call(el.childNodes, function (n) { runs.push({ t: n.textContent, b: n.nodeName === "B" }); });
        blocks.push({ k: "line", runs: runs });
      }
    });
    return { title: t ? t.textContent : "Holden Beach trip itinerary", subtitle: sub ? sub.textContent : "", blocks: blocks, qrUrl: sheet.getAttribute("data-qr-url") || "" };
  }
  function makePdf() {
    return Promise.all([loadPlaces(), eventsP]).then(function () { return buildPrintSheet(); }).then(function () {
      return window.HBTripPdf ? window.HBTripPdf.build(sheetModel()) : null;
    });
  }
  function pdfName() {
    var n = (tripName() || "Holden Beach trip itinerary").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "Holden-Beach-itinerary";
    return n + ".pdf";
  }
  function showPrintHelp(info) {
    var old = $("plan-print-help"); if (old) old.remove();
    var link = printShareUrl(document.body.classList.contains("sv-on")), intent = "";
    try { var u = new URL(link); intent = "intent://" + u.host + u.pathname + u.search + "#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" + encodeURIComponent(link) + ";end"; } catch (e) { intent = ""; }
    var who = info.app ? info.app + "\u2019s built-in browser" : "this browser";
    var d = document.createElement("div");
    d.id = "plan-print-help"; d.className = "pph"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "pph-title");
    d.innerHTML = '<div class="pph-card"><h2 id="pph-title">Printing is not available in ' + esc(who) + '</h2>' +
      '<p>Open this page in your phone\u2019s browser to print it, or save it as a PDF right here.</p>' +
      (info.android && intent ? '<a class="plan-show pph-btn" id="pph-chrome" href="' + esc(intent) + '">Open in Chrome to print</a>' : "") +
      '<button type="button" class="plan-cancel pph-btn" id="pph-pdf">Download PDF</button>' +
      '<button type="button" class="plan-cancel pph-btn" id="pph-copy">Copy link</button>' +
      '<p class="pph-tip">' + (info.android ? "Or tap \u22ee (top right), then Open in browser." : "Or tap the \u2026 or share button, then Open in Safari.") + '</p>' +
      '<p class="pph-msg" id="pph-msg" role="status"></p>' +
      '<button type="button" class="plan-textlink" id="pph-close">Close</button></div>';
    document.body.appendChild(d);
    var msg = $("pph-msg");
    $("pph-close").addEventListener("click", function () { d.remove(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.remove(); });
    $("pph-copy").addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(function () { msg.textContent = "Link copied. Paste it into Chrome."; }, function () { msg.textContent = link; });
      else msg.textContent = link;
    });
    $("pph-pdf").addEventListener("click", function () {
      msg.textContent = "Making the PDF\u2026";
      makePdf().then(function (bytes) {
        if (!bytes) { msg.textContent = "The PDF could not be made here. Use Open in Chrome instead."; return; }
        var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        var a = document.createElement("a"); a.href = url; a.download = pdfName(); document.body.appendChild(a); a.click(); a.remove();
        msg.textContent = "PDF ready. If nothing downloads in this browser, use Open in Chrome.";
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 60000);
      }, function () { msg.textContent = "The PDF could not be made here. Use Open in Chrome instead."; });
    });
    var first = $("pph-chrome") || $("pph-pdf"); if (first) first.focus();
  }
  window.addEventListener("beforeprint", function () { buildPrintSheet(); });
  try {
    if (window.matchMedia) {
      var psMq = window.matchMedia("print"), psOn = function (e) { if (e.matches) buildPrintSheet(); };
      if (psMq.addEventListener) psMq.addEventListener("change", psOn); else if (psMq.addListener) psMq.addListener(psOn);
    }
  } catch (e) { /* ignore */ }

  window.HBPlan = {
    rental: function () { return savedRental(); },
    print: printItinerary, renderItinerary: function () { renderItinerary(); syncTripNameField(); },
    pdfBytes: makePdf, showPrintHelp: function () { showPrintHelp(inAppInfo()); },
    refreshShare: function () { if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl(); }
  };
  (function () {
    /* A saved rental shown on /plan/ counts as a rental checked (once per trip per session; updates the same row). */
    var r = savedRental();
    if (r && !r.shared && r.source !== "gps" && window.HBPlanData) window.HBPlanData.rental(r.address || r.label || "");
  })();

  roadStart(function () { render(); });
  window.addEventListener("storage", function (e) {
    if (e.key === "hb-rental-v1" && pageRental === undefined) render();
  });

  eventsP = fetch(API + "/events", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : { events: [] }; })
    .then(function (data) {
      published = (data.events || []).filter(function (ev) { return ev.status === "published" && !eventIsPast(ev); });
      published.sort(function (a, b) { return String(a.start || "").localeCompare(String(b.start || "")); });
      render();
      renderItinerary();
      renderSharedView();
    })
    .catch(function () { render(); })
    .then(function () { /* settled either way */ });

  /* Load the data ahead of time so a print started from the browser menu finds it ready too. */
  Promise.all([loadPlaces(), eventsP]).then(function () { buildPrintSheet(); });

  /* A shared trip link that is opened counts as a date search too (same session debounce as applying dates). */
  var t0 = tripDates();
  render();
  renderSharedView();
  if (t0 && window.HBVisitBeacon) window.HBVisitBeacon(t0.from, t0.to);

  /* ---------- Start a new trip + auto-clear of ended trips (Keith, Dec 15 2026) ----------
     Per-trip state on this device: dates (hb-plan-dates-v1, new), itinerary (hb-plan-itinerary-v1), trip name
     (hb-plan-name-v1), add-ons/notes (hb-plan-addons-v1), who's coming (hb-plan-groups-v1) and the trip params in the URL.
     The rental address (hb-rental-v1, also "My Beach House" on the map) and everything unrelated is left alone. */
  (function () {
    var DATES_KEY = "hb-plan-dates-v1";
    var TRIP_KEYS = ["hb-plan-itinerary-v1", "hb-plan-name-v1", "hb-plan-addons-v1", "hb-plan-groups-v1", DATES_KEY];
    var URL_KEYS = ["from", "to", "itin", "g", "a", "lg", "gr", "nt", "tn"];
    var btn = $("plan-newtrip-btn"), conf = $("plan-newtrip-confirm");
    if (!btn || !conf) return;
    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
    function isSharedNow() { return !!(sharedView && sharedView.open) || document.body.classList.contains("sv-on"); }
    function todayLocal() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    function readSavedDates() {
      try { var o = JSON.parse(lsGet(DATES_KEY) || "null"); if (o && isDay(o.from)) return { from: o.from, to: isDay(o.to) && o.to >= o.from ? o.to : o.from }; } catch (e) { /* ignore */ }
      return null;
    }
    function saveDates() {
      if (isSharedNow() || (window.HBTogether && window.HBTogether.active())) return;
      var t = tripDates();
      lsSet(DATES_KEY, t ? JSON.stringify({ from: t.from, to: t.to }) : null);
    }
    function stripUrl() {
      try { var u = new URL(location.href); URL_KEYS.forEach(function (k) { u.searchParams.delete(k); }); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); } catch (e) { /* ignore */ }
    }
    function refreshAll() {
      render();
      renderItinerary();
      if ($("plan-notes")) $("plan-notes").value = planChoices.nt || "";
      if ($("plan-print-sheet")) buildPrintSheet();
      if ($("plan-share-url") && $("plan-share-url").textContent) showShareUrl();
      if (window.HBPlanReturnSave) window.HBPlanReturnSave();
    }
    /* Clears the trip. Returns a snapshot for Undo. */
    function clearTrip() {
      var snap = { ls: {}, url: location.search, groups: (function () { try { var g = JSON.parse(lsGet("hb-plan-groups-v1") || "null"); return Array.isArray(g) ? g : []; } catch (e) { return []; } })(), itin: window.HBItinerary ? window.HBItinerary.list() : [], dates: tripDates() };
      TRIP_KEYS.forEach(function (k) { snap.ls[k] = lsGet(k); });
      if (window.HBItinerary) window.HBItinerary.clear();
      lsSet("hb-plan-name-v1", null);
      lsSet("hb-plan-addons-v1", null);
      lsSet(DATES_KEY, null);
      planChoices = { a: {}, lg: "", gr: "", nt: "" };
      if (window.HBPlanGroups && window.HBPlanGroups.reset) window.HBPlanGroups.reset([]);
      else { lsSet("hb-plan-groups-v1", null); try { sessionStorage.removeItem("hb-plan-origin"); } catch (e) { /* ignore */ } }
      $("plan-from").value = ""; $("plan-to").value = "";
      stripUrl();
      var f = $("plan-trip-name"); if (f) f.value = "";
      refreshAll();
      syncTripNameField();
      return snap;
    }
    function restoreTrip(snap) {
      TRIP_KEYS.forEach(function (k) { lsSet(k, snap.ls[k]); });
      if (window.HBItinerary) {
        window.HBItinerary.clear();
        (snap.itin || []).forEach(function (it) { window.HBItinerary.add(it); });
        (snap.itin || []).forEach(function (it) { if (it.d) window.HBItinerary.setDay(it.k, it.d); });
      }
      if (window.HBPlanGroups && window.HBPlanGroups.reset) window.HBPlanGroups.reset(snap.groups || []);
      planChoices = loadChoices();
      try { history.replaceState(null, "", location.pathname + (snap.url || "") + location.hash); } catch (e) { /* ignore */ }
      if (!tripDates() && snap.dates) setTrip(snap.dates.from, snap.dates.to, false);
      saveDates();
      var f = $("plan-trip-name"); if (f) f.value = "";
      refreshAll();
    }

    btn.addEventListener("click", function () { conf.hidden = false; $("plan-newtrip-yes").focus(); });
    $("plan-newtrip-no").addEventListener("click", function () { conf.hidden = true; btn.focus(); });
    $("plan-newtrip-yes").addEventListener("click", function () {
      conf.hidden = true;
      var note = $("plan-ended-note"); if (note) note.hidden = true;
      clearTrip();
      btn.focus();
    });

    /* Dates: remember the planner's own dates so a later visit (even without ?from=) knows the trip. */
    var origSetTrip = window.__nt ? setTrip : setTrip;
    setTrip = function (from, to, sendBeacon) { origSetTrip(from, to, sendBeacon); saveDates(); };

    if (!isSharedNow()) {
      var urlT = tripDates(), saved = readSavedDates();
      var q0; try { q0 = new URLSearchParams(location.search); } catch (e) { q0 = new URLSearchParams(); }
      /* Came back to the plain planner: bring back the saved dates. */
      if (!urlT && saved && !q0.has("from") && !q0.has("to")) { origSetTrip(saved.from, saved.to, false); urlT = tripDates(); }
      else if (urlT) saveDates();
      var t = tripDates();
      if (t && t.to < todayLocal()) {
        var label = tripRangeText(t);
        var snap = clearTrip();
        var note = $("plan-ended-note");
        $("plan-ended-text").textContent = "Your last trip (" + label + ") ended, so we started a fresh one.";
        note.hidden = false;
        $("plan-ended-undo").onclick = function () {
          note.hidden = true;
          restoreTrip(snap);
        };
      }
    }
  })();
})();
