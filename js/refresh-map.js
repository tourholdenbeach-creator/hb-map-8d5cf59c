/* "Refresh map" button (Dec 15 2026, Keith: "How can I refresh the map. Maybe put a button on the lower part").
   One tap: asks the service worker to look for a new version, lets a waiting worker take over, empties this site's
   Cache Storage, re-downloads the page and its scripts/styles past the browser's HTTP cache, then reloads the same
   URL (the current map view is kept in the #zoom/lat/lng hash). Saved data in localStorage (itineraries, favorites,
   settings) is never touched. Also shows a small nudge when a new service worker is found. */
(function () {
  "use strict";

  var btn = document.getElementById("btn-refresh-map");
  var label = document.getElementById("refresh-map-label");
  var nudge = document.getElementById("refresh-nudge");
  if (!btn || !label) return;

  var busy = false;
  var hadController = ("serviceWorker" in navigator) && !!navigator.serviceWorker.controller;

  function withTimeout(p, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(); } }, ms);
      Promise.resolve(p).then(function () { if (!done) { done = true; clearTimeout(t); resolve(); } },
        function () { if (!done) { done = true; clearTimeout(t); resolve(); } });
    });
  }

  function waitForWorker(worker, ms) {
    return new Promise(function (resolve) {
      if (!worker) return resolve();
      if (worker.state === "installed" || worker.state === "activated" || worker.state === "redundant") return resolve();
      var t = setTimeout(resolve, ms);
      worker.addEventListener("statechange", function () {
        if (worker.state === "installed" || worker.state === "activated" || worker.state === "redundant") {
          clearTimeout(t); resolve();
        }
      });
    });
  }

  function updateServiceWorker() {
    if (!("serviceWorker" in navigator)) return Promise.resolve();
    return withTimeout(navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return;
      return reg.update().catch(function () {}).then(function () {
        return waitForWorker(reg.installing, 6000);
      }).then(function () {
        var w = reg.waiting;
        if (w) { try { w.postMessage({ type: "SKIP_WAITING" }); } catch (e) {} }
        if (reg.installing) { try { reg.installing.postMessage({ type: "SKIP_WAITING" }); } catch (e) {} }
      });
    }), 8000);
  }

  function clearSiteCaches() {
    if (!window.caches || !caches.keys) return Promise.resolve();
    /* Offline: keep the saved copies so the map still opens. */
    if (navigator.onLine === false) return Promise.resolve();
    return withTimeout(caches.keys().then(function (keys) {
      /* Keep the saved map tiles (stable hb-tiles-v cache) so offline areas survive a refresh (audit P1). */
      return Promise.all(keys.map(function (k) { return k.indexOf("hb-tiles-v") === 0 ? undefined : caches.delete(k); }));
    }), 4000);
  }

  function freshDownload() {
    if (!window.fetch || navigator.onLine === false) return Promise.resolve();
    var urls = [location.href.split("#")[0], "sw.js"];
    document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(function (el) {
      var u = el.src || el.href;
      try { if (u && new URL(u, location.href).origin === location.origin) urls.push(u); } catch (e) {}
    });
    /* cache: "reload" skips the browser HTTP cache and stores the fresh copy, so the reload gets the new files. */
    return withTimeout(Promise.all(urls.map(function (u) {
      return fetch(u, { cache: "reload", credentials: "same-origin" }).catch(function () {});
    })), 8000);
  }

  function keepView() {
    try {
      var map = window.HBMap && window.HBMap.map;
      if (!map || !window.history || !history.replaceState) return;
      var q = location.search || "";
      /* Links that set their own view keep their URL exactly as it is. */
      if (/[?&](event|elat|elng|q|layers|view|pin|spot)=/.test(q)) return;
      var h = location.hash || "";
      if (h && !/^#\d{1,2}\/-?\d+\.\d+\/-?\d+\.\d+$/.test(h)) return;
      var c = map.getCenter();
      var hash = "#" + map.getZoom() + "/" + c.lat.toFixed(5) + "/" + c.lng.toFixed(5);
      history.replaceState(history.state, "", location.pathname + location.search + hash);
    } catch (e) { /* keep the URL as it is */ }
  }

  function refresh() {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    btn.classList.add("is-updating");
    btn.setAttribute("aria-busy", "true");
    label.textContent = "Updating…";
    if (nudge) nudge.hidden = true;
    keepView();
    updateServiceWorker()
      .then(clearSiteCaches)
      .then(freshDownload)
      .then(function () { location.reload(); }, function () { location.reload(); });
    /* Safety net: if something hangs, still reload. */
    setTimeout(function () { location.reload(); }, 15000);
  }

  btn.addEventListener("click", refresh);

  function showNudge() {
    if (!nudge || busy) return;
    nudge.hidden = false;
  }
  if (nudge) nudge.addEventListener("click", refresh);

  function watchUpdates() {
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return;
      if (reg.waiting && navigator.serviceWorker.controller) showNudge();
      reg.addEventListener("updatefound", function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", function () {
          if (nw.state === "installed" && (hadController || navigator.serviceWorker.controller)) showNudge();
        });
      });
    }).catch(function () {});
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hadController) showNudge();
      hadController = true;
    });
  }
  if ("serviceWorker" in navigator) {
    /* pwa.js registers the service worker on window load, so start watching after that. */
    if (document.readyState === "complete") setTimeout(watchUpdates, 0);
    else window.addEventListener("load", function () { setTimeout(watchUpdates, 1500); });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      navigator.serviceWorker.getRegistration().then(function (reg) { if (reg) reg.update().catch(function () {}); }).catch(function () {});
    });
  }
})();
