/* Plan My Beach Vacation (/plan/): trip dates in the URL (?from=YYYY-MM-DD&to=YYYY-MM-DD), events during those dates,
   optional rental address for distances. Client-side, using the same /events data the Events page loads. */
(function () {
  "use strict";
  var API = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var $ = function (id) { return document.getElementById(id); };
  var published = [];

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
    return '<article class="event-card">' + img + biz + "<h3>" + esc(ev.title || "Event") + "</h3>" + when + loc + blurb + map + fb + distLine(ev) + "</article>";
  }


  /* ---------- trip summary: closest beach access, restaurants, rainy-day ideas (existing site data only) ---------- */
  var places = { access: null, biz: null };
  function loadPlaces() {
    if (places.access) return Promise.resolve(places);
    return Promise.all([
      fetch("../data/beach-accesses.geojson").then(function (r) { return r.json(); }).catch(function () { return { features: [] }; }),
      fetch("../data/businesses.geojson").then(function (r) { return r.json(); }).catch(function () { return { features: [] }; })
    ]).then(function (all) { places.access = all[0].features || []; places.biz = all[1].features || []; return places; });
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
  function lvl(p) { var L = ["free", "basic", "featured", "premium"], n = L.indexOf(p && p.level); return n >= 0 ? n : (p && p.paid === true ? 2 : 0); }
  function row(title, sub, dist, acts) {
    return "<li><div class=\"plan-row-top\"><span class=\"plan-row-title\">" + esc(title) + "</span>" + (dist ? "<span class=\"plan-row-dist\">" + esc(dist) + "</span>" : "") + "</div>" +
      (sub ? "<span class=\"plan-row-sub\">" + esc(sub) + "</span>" : "") + (acts ? "<div class=\"plan-row-acts\">" + acts + "</div>" : "") + "</li>";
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
          '<a href="' + esc("../#17/" + Number(x.ll.lat).toFixed(6) + "/" + Number(x.ll.lng).toFixed(6)) + '">Show on the map</a><a href="' + esc(dirHref(x.ll, from)) + '" target="_blank" rel="noopener">Directions</a>');
      }).join("");
      $("plan-access-sec").hidden = !acc.length;

      function ranked(filter, n) {
        var seen = {};
        return pl.biz.filter(function (f) { var p = f.properties || {}; if (!pt(f) || !filter(p)) return false; var k = p.id || p.name; if (seen[k]) return false; seen[k] = true; return true; })
          .map(function (f) { return { f: f, p: f.properties || {}, ll: pt(f), m: meters(from, pt(f)) }; })
          .sort(function (a, b) { return a.m - b.m; }).slice(0, Math.max(10, n * 2))
          .map(function (x) { x.d = distOf(from, x.ll); return x; })
          .sort(function (a, b) { var d = lvl(b.p) - lvl(a.p); if (d) return d; return a.d.m - b.d.m; }).slice(0, n);
      }
      var food = ranked(function (p) { return p.category === "Restaurants"; }, 5);
      $("plan-food").innerHTML = food.map(function (x) {
        return row(x.p.name || "Restaurant", x.p.address || "", distText(x.d), bizActs(x.p, x.ll, from));
      }).join("");
      $("plan-food-sec").hidden = !food.length;

      /* Rainy-day ideas: the same businesses the "Rainy day on Holden Beach?" pop-up lists (rainy: true), same level-then-nearest order. */
      var rainy = ranked(function (p) { return p.rainy === true; }, 6);
      $("plan-rain").innerHTML = rainy.map(function (x) {
        return row(x.p.name || "", [x.p.rainy_kind || "", x.p.address || ""].filter(Boolean).join(" \u00b7 "), distText(x.d), bizActs(x.p, x.ll, from));
      }).join("");
      $("plan-rain-sec").hidden = !rainy.length;
    });
  }

  /* ---------- share link (everything in the URL, nothing stored on a server) ---------- */
  function includeRental() { var c = $("plan-include"); return !c || c.checked; }
  function shareUrl() {
    var url = new URL(location.href);
    url.searchParams.delete("r"); url.searchParams.delete("rn");
    var r = savedRental();
    if (r && includeRental()) {
      url.searchParams.set("r", Number(r.lat).toFixed(5) + "," + Number(r.lng).toFixed(5));
      var name = r.address || r.label || "";
      if (name) url.searchParams.set("rn", name);
    }
    return url.toString();
  }
  function showShareUrl() { $("plan-share-url").textContent = shareUrl(); }
  function copyLink() {
    var url = shareUrl(), msg = $("plan-share-msg");
    showShareUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { msg.textContent = "Link copied."; }, function () { msg.textContent = "Copy the link below."; });
    else msg.textContent = "Copy the link below.";
  }
  $("plan-share-main").addEventListener("click", function () {
    var url = shareUrl();
    if (navigator.share) { navigator.share({ title: "Our Holden Beach trip", text: "Our Holden Beach trip plan", url: url }).catch(function () {}); return; }
    copyLink();
  });
  $("plan-copy").addEventListener("click", copyLink);
  $("plan-print").addEventListener("click", function () { window.print(); });
  $("plan-include").addEventListener("change", function () { $("plan-share-msg").textContent = ""; if ($("plan-share-url").textContent) showShareUrl(); });

  function render() {
    renderPlaces();
    var trip = tripDates();
    var active = $("plan-active");
    active.hidden = !trip;
    $("plan-clear").hidden = !trip;
    if (trip) {
      $("plan-active-text").textContent = "Your trip: " + (trip.from === trip.to ? dayLabel(trip.from) : dayLabel(trip.from) + " \u2013 " + dayLabel(trip.to));
      $("plan-from").value = trip.from; $("plan-to").value = trip.to;
    }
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
  roadStart(function () { render(); });
  window.addEventListener("storage", function (e) {
    if (e.key === "hb-rental-v1" && pageRental === undefined) render();
  });

  fetch(API + "/events", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : { events: [] }; })
    .then(function (data) {
      published = (data.events || []).filter(function (ev) { return ev.status === "published" && !eventIsPast(ev); });
      published.sort(function (a, b) { return String(a.start || "").localeCompare(String(b.start || "")); });
      render();
    })
    .catch(function () { render(); });

  /* A shared trip link that is opened counts as a date search too (same session debounce as applying dates). */
  var t0 = tripDates();
  render();
  if (t0 && window.HBVisitBeacon) window.HBVisitBeacon(t0.from, t0.to);
})();
