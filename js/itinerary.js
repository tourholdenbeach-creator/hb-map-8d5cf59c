/* "My itinerary" list shared by /plan/ and the map (Keith, Dec 14 2026).
   Items are places/businesses (b:<business id>), beach accesses (a:<access id>) and events (e:<event id>),
   each with an optional day. Saved in localStorage hb-plan-itinerary-v1. A shared trip link (?itin=...)
   is shown for that view only and never overwrites the viewer's own list unless they change something. */
(function () {
  "use strict";
  if (window.HBItinerary) return;
  var KEY = "hb-plan-itinerary-v1";
  var MAX = 60;
  var listeners = [];
  var sharedItems = null; /* array when this view shows a shared link's itinerary */
  /* "Plan together with family" (Keith, Dec 15 2026): on /plan/?trip=<id> the list is the live shared trip,
     kept by js/plan-together.js through setRemote(). The visitor's own saved list is never read or changed there. */
  var remote = null;

  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 120); }
  function validKey(k) { return /^[bea]:[A-Za-z0-9_.:-]{1,80}$/.test(k || ""); }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ""); }
  function norm(it) {
    if (!it || typeof it !== "object" || !validKey(it.k)) return null;
    var o = { k: it.k, n: clean(it.n, 120), t: clean(it.t, 40) };
    /* Older items added from the map's Near My Beach House list were saved as "PW220". Show them like the planner does. */
    if (o.k.charAt(0) === "a" && /^PW\s*\d+[A-Za-z]?$/i.test(o.n)) o.n = "Beach Access " + o.n.toUpperCase().replace(/\s+/g, "");
    if (isDay(it.d)) o.d = it.d;
    if (it.lat != null && it.lng != null && isFinite(Number(it.lat)) && isFinite(Number(it.lng))) { o.lat = Number(it.lat); o.lng = Number(it.lng); }
    if (it.ad) o.ad = clean(it.ad, 120);
    if (isDay(it.ed)) o.ed = it.ed;
    return o;
  }
  function readLocal() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a.map(norm).filter(Boolean).slice(0, MAX) : []; } catch (e) { return []; }
  }
  function writeLocal(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* private mode */ } }
  function decode(s) {
    return String(s || "").split("~").map(function (part) {
      var at = part.indexOf("@"), day = "";
      if (at >= 0) { day = part.slice(at + 1); part = part.slice(0, at); }
      var k;
      try { k = decodeURIComponent(part); } catch (e) { return null; }
      if (!validKey(k)) return null;
      var o = { k: k, n: "", t: "" };
      if (isDay(day)) o.d = day;
      return o;
    }).filter(Boolean).slice(0, MAX);
  }
  function encode(list) {
    return list.map(function (it) { return it.k + (it.d ? "@" + it.d : ""); }).join("~");
  }
  try {
    var q = new URLSearchParams(location.search);
    if (/\/plan\/?$/.test(location.pathname) && q.has("itin")) sharedItems = decode(q.get("itin"));
    if (/\/plan\/?$/.test(location.pathname) && /^[A-Za-z0-9_-]{20,32}$/.test(q.get("trip") || "")) {
      sharedItems = null;
      remote = { pending: true, items: function () { return []; } }; /* replaced once the trip loads */
    }
  } catch (e) { /* ignore */ }

  function list() { if (remote) return remote.items().map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; return o; }); return (sharedItems || readLocal()).map(function (x) { var o = {}; for (var k in x) o[k] = x[k]; return o; }); }
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); }
  function save(next) {
    if (sharedItems) sharedItems = null; /* the viewer edited a shared plan: it becomes their own list */
    writeLocal(next);
    emit();
  }
  function indexOf(l, k) { for (var i = 0; i < l.length; i++) if (l[i].k === k) return i; return -1; }

  window.HBItinerary = {
    KEY: KEY,
    list: list,
    isShared: function () { return !!sharedItems; },
    has: function (k) { return indexOf(list(), k) >= 0; },
    /* item: {k, n, t, lat, lng, ad, ed, d}. Returns true if now in the list. */
    isTogether: function () { return !!remote; },
    setRemote: function (r) { remote = r; emit(); },
    changed: function () { emit(); },
    toggle: function (item) {
      var o = norm(item); if (!o) return false;
      if (remote) {
        if (remote.pending) return false;
        if (indexOf(list(), o.k) >= 0) { remote.remove(o.k); return false; }
        return remote.add(o) !== false;
      }
      var l = list(), i = indexOf(l, o.k);
      if (i >= 0) { l.splice(i, 1); save(l); return false; }
      if (l.length >= MAX) return false;
      l.push(o); save(l); return true;
    },
    add: function (item) { if (!this.has(item && item.k)) this.toggle(item); },
    remove: function (k) { if (remote) { if (!remote.pending) remote.remove(k); return; } var l = list(), i = indexOf(l, k); if (i >= 0) { l.splice(i, 1); save(l); } },
    /* Clear all (Keith, Dec 14 2026): empties only the itinerary list in localStorage. */
    clear: function () { if (remote) return; save([]); },
    setDay: function (k, d) {
      if (remote) { if (!remote.pending && remote.setDay) remote.setDay(k, isDay(d) ? d : ""); return; }
      var l = list(), i = indexOf(l, k); if (i < 0) return;
      if (isDay(d)) l[i].d = d; else delete l[i].d;
      save(l);
    },
    /* fill in names/locations for items that came from a shared link (ids only) */
    fill: function (k, info) {
      if (remote) return remote.fill ? remote.fill(k, info) : false;
      var target = sharedItems || readLocal(), i = indexOf(target, k);
      if (i < 0) return;
      var o = target[i], ch = false;
      ["n", "t", "ad", "ed"].forEach(function (f) { if (!o[f] && info[f]) { o[f] = info[f]; ch = true; } });
      ["lat", "lng"].forEach(function (f) { if (o[f] == null && info[f] != null) { o[f] = Number(info[f]); ch = true; } });
      if (ch && !sharedItems) writeLocal(target);
      return ch;
    },
    param: function () { return encode(list()); },
    onChange: function (f) { if (typeof f === "function") listeners.push(f); }
  };
  window.addEventListener("storage", function (e) { if (e.key === KEY && !sharedItems && !remote) emit(); });
})();
