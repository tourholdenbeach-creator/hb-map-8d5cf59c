/* Guided tour starter (Keith, Dec 14 2026). Tiny on purpose: it wires the "?" button and the "Take the tour" item in the
   Business Directory, honours ?tour=1, and decides whether to offer the tour to a first-time visitor. The tour itself
   (js/tour.js + css/tour.css) is loaded only when it is needed, so returning visitors who are done with it never fetch it.
   localStorage "hb-tour-v1": "started" | "done" | "skipped" | "declined" means the offer is never shown again. */
(function () {
  "use strict";
  var KEY = "hb-tour-v1";
  var loading = null;
  function $(id) { return document.getElementById(id); }
  function seen() { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } }

  function load() {
    if (window.HBTour) return Promise.resolve(window.HBTour);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var left = 2, failed = false;
      function one() { if (--left === 0) { if (window.HBTour) res(window.HBTour); else rej(new Error("tour missing")); } }
      function bad() { if (!failed) { failed = true; loading = null; rej(new Error("tour did not load")); } }
      var l = document.createElement("link");
      l.rel = "stylesheet"; l.href = "css/tour.css?v=20261227o";
      l.onload = one; l.onerror = bad;
      document.head.appendChild(l);
      var s = document.createElement("script");
      s.src = "js/tour.js?v=20261227o"; s.async = true;
      s.onload = one; s.onerror = bad;
      document.head.appendChild(s);
    });
    return loading;
  }

  function start(source) {
    load().then(function (t) { t.start(source); }, function () { /* the tour is optional */ });
  }
  window.HBTourStart = start;

  /* A shared link (search list, brief, a business, a view) goes straight to what was shared: no offer on top of it. */
  function isDeepLink() {
    var p = new URLSearchParams(location.search), deep = false;
    p.forEach(function (v, k) {
      if (/^(utm_.*|fbclid|gclid|ref|n|tour)$/i.test(k)) return;
      deep = true;
    });
    var h = location.hash || "";
    if (h.length > 1 && !/^#\d{1,2}\/-?\d+\.\d+\/-?\d+\.\d+$/.test(h)) deep = true;
    return deep;
  }

  /* Wait until the map has drawn its pins (or a few seconds pass), then give it a moment to settle. */
  function whenMapReady(cb) {
    var t0 = Date.now();
    (function poll() {
      if (document.querySelector(".leaflet-marker-icon") || Date.now() - t0 > 6000) setTimeout(cb, 1200);
      else setTimeout(poll, 250);
    })();
  }

  function setup() {
    var btn = $("btn-tour");
    if (btn) btn.addEventListener("click", function () { start("button"); });
    var item = $("dir-tour");
    if (item) item.addEventListener("click", function () {
      var c = $("btn-dir-close");
      if (c && $("dir-panel") && !$("dir-panel").hidden) c.click();
      start("menu");
    });

    var force = /[?&]tour=1(?:&|$)/.test(location.search);
    if (force) {
      try {
        var u = new URL(location.href);
        u.searchParams.delete("tour");
        history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
      } catch (e) { /* ignore */ }
    }
    if (!force && (seen() || isDeepLink())) return;
    function go() {
      whenMapReady(function () {
        if (force) start("url");
        else load().then(function (t) { t.offer(); }, function () { /* optional */ });
      });
    }
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
