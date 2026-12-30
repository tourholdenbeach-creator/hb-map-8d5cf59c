/* Holden Beach Map service worker.
   Bump CACHE_VERSION whenever the app shell changes so updates deploy. */
var CACHE_VERSION = "20261230a";
var SHELL = "hb-shell-" + CACHE_VERSION;
/* Dec 16, 2026 (audit P1): map tiles live in one stable cache that does not change with CACHE_VERSION, so map areas a
   visitor has already seen stay available offline after every site update. Bump TILE_CACHE_VERSION only when the tile
   art itself is replaced and old tiles must be thrown away. */
var TILE_CACHE_VERSION = "1";
var TILES = "hb-tiles-v" + TILE_CACHE_VERSION;

/* Install-time cache is kept lean on purpose: the big app icons and addresses.json are not fetched here
   (they are cached the first time something asks for them), which keeps a first visit light. */
var PRECACHE = [
  "./",
  "./index.html",
  "./css/map.css",
  "./css/directions.css",
  "./js/config.js",
  "./js/premium-order.js",
  "./js/loc-track.js",
  "./js/directions.js",
  "./js/click-track.js",
  "./js/deals.js",
  "./css/deals.css",
  "./js/parking.js",
  "./js/name-tile-index.js",
  "./js/wide-tile-index.js",
  "./js/lightbox.js",
  "./js/map.js",
  "./js/map-colors.js",
  "./js/rental.js",
  "./js/rental-suggest.js",
  "./js/brief.js",
  "./js/brief-share.js",
  "./assets/brief/mom.webp",
  "./assets/brief/dad.webp",
  "./assets/brief/kids.webp",
  "./assets/brief/grandpa.webp",
  "./assets/brief/grandma.webp",
  "./assets/brief/family.webp",
  "./assets/brief/suitcase.webp",
  "./assets/brief/umbrella.webp",
  "./fonts/nunito-700.woff2",
  "./fonts/nunito-800.woff2",
  "./js/pwa.js",
  "./js/refresh-map.js",
  "./js/share-spot.js",
  "./js/dismiss.js",
  "./js/tour-boot.js",
  "./js/rain-boot.js",
  "./js/test-listing-filter.js",
  "./assets/rain-umbrella-keith.webp",
  "./assets/rain-umbrella-keith.png",
  "./css/share-spot.css",
  "./manifest.json",
  "./favicon.ico",
  "./assets/family-mark-80.png",
  "./assets/share-qr.png",
  "./assets/plan-trip-96.webp",
  "./assets/plan-trip-192.webp",
  "./assets/plan-trip-192.png",
  "./fonts/lilita-one.woff",
  "./fonts/josefin-sans-400.woff",
  "./fonts/josefin-sans-700.woff",
  "./claim.html",
  "./assets/hbtwp-logo.png",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet.markercluster/leaflet.markercluster.js",
  "./vendor/leaflet.markercluster/MarkerCluster.css",
  "./vendor/leaflet.markercluster/MarkerCluster.Default.css",
  "./data/parks.geojson",
  "./data/landmarks.geojson",
  "./data/beach-accesses.geojson",
  "./data/restrooms.geojson",
  "./data/businesses.geojson",
  "./data/parking.geojson",
  "./data/turtle_nests.geojson",
  "./data/safety_stations.geojson",
  "./tiles/clear.png",
  "./tiles/empty.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL).then(function (cache) {
      return cache.addAll(PRECACHE);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      /* Move tiles saved under the old versioned tile caches (hb-tiles-<CACHE_VERSION>) into the stable tile cache
         before those old caches are removed, so areas saved before this change are kept too. */
      var oldTiles = keys.filter(function (key) { return key !== TILES && key.indexOf("hb-tiles-") === 0; });
      /* Tiles re-saved with transparency on Dec 16, 2026 (audit M1): drop any older saved copy so the fixed tile is fetched. */
      /* Tiles re-saved with transparency on Dec 19, 2026: illustrated 12/1157/1637 (default + 3 palettes) had an opaque black strip at the east edge. */
      var replacedTiles = /\/tiles\/(?:palettes\/[^/]+\/)?illustrated\/(?:11\/578\/818|12\/1157\/1637)\.webp(?:\?|$)/;
      return oldTiles.reduce(function (chain, key) {
        return chain.then(function () {
          return Promise.all([caches.open(key), caches.open(TILES)]).then(function (cs) {
            return cs[0].keys().then(function (reqs) {
              return Promise.all(reqs.map(function (req) {
                return cs[1].match(req).then(function (have) {
                  if (have) return;
                  return cs[0].match(req).then(function (res) { if (res) return cs[1].put(req, res); });
                });
              }));
            });
          });
        }).catch(function () {});
      }, Promise.resolve()).then(function () {
        return caches.open(TILES).then(function (c) {
          return c.keys().then(function (reqs) {
            return Promise.all(reqs.filter(function (req) { return replacedTiles.test(new URL(req.url).pathname); }).map(function (req) { return c.delete(req); }));
          });
        }).catch(function () {});
      }).then(function () {
        return Promise.all(keys.map(function (key) {
          if (key !== SHELL && key !== TILES) return caches.delete(key);
        }));
      });
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isSameOrigin(url) {
  return new URL(url, self.location.href).origin === self.location.origin;
}

function isTile(url) {
  return /\/tiles\//.test(url);
}

/* "Refresh map" button: a waiting worker takes over right away when asked. */
self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = req.url;
  // Never cache the Seashell Spots API (or any *.workers.dev response).
  // Never cache the shared family trip API (Plan together) either.
  if (/\.workers\.dev(?:[:/?#]|$)/.test(url) || /\/api\/seashells/.test(url) || /\/api\/trip(?:[/?#]|$)/.test(url)) return;
  if (!isSameOrigin(url)) return;

  var path = new URL(url, self.location.href).pathname;
  /* /admin/ is its own installable app (Map Admin). Don't intercept or cache anything under
     /admin/, so the admin pages, its manifest and icons always load fresh from the network. */
  /* Dec 15, 2026: GitHub Pages lets browsers keep files for 10 minutes (max-age=600), so a normal
     reload of Map Admin could still run an old admin script. Answer /admin/ requests network-first
     and bypass the browser's HTTP cache, so each reload gets the newest admin files. Not cached here. */
  if (/^\/admin(?:\/|$)/.test(path)) {
    /* Dec 27, 2026: /admin (no trailing slash) is a 301 to /admin/ on GitHub Pages. fetch() follows that
       redirect, and Chrome refuses a redirected response for a navigation, which showed ERR_FAILED.
       Let the browser handle the /admin navigation itself, and turn any other redirected admin
       navigation (for example /admin/heatmap) into a real redirect the browser can follow. */
    if (req.mode === "navigate" && path === "/admin") return;
    event.respondWith(
      fetch(req.url, { cache: "no-store", credentials: "same-origin" }).then(function (res) {
        if (req.mode === "navigate" && res.redirected) {
          return Response.redirect(res.url, 302);
        }
        return res;
      }).catch(function () { return fetch(req); })
    );
    return;
  }
  /* Business owners' listing editor: always fresh from the network, never cached. */
  if (/^\/business(?:\/|$)/.test(path)) return;
  var isHtml = req.mode === "navigate" || (req.headers.get("accept") || "").indexOf("text/html") >= 0;
  var isScriptOrStyle = /\.(?:js|css)(?:\?|$)/.test(path);
  /* Network-first for HTML/JS/CSS so phones pick up map updates on the next visit,
     not a visit later after a stale cache-first shell. Offline still falls back to cache. */
  if (isHtml || isScriptOrStyle) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          caches.open(SHELL).then(function (c) { c.put(req, res.clone()); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (cached) {
          return cached || (isHtml ? caches.match("./index.html") : undefined);
        });
      })
    );
    return;
  }

  // Nest and safety-station files change in the field — prefer a fresh file, fall back to cache offline.
  if (/\/data\/(turtle_nests|safety_stations)\.geojson(?:\?|$)/.test(new URL(url, self.location.href).pathname)) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          caches.open(SHELL).then(function (c) { c.put(req, res.clone()); });
        }
        return res;
      }).catch(function () {
        return caches.match(req);
      })
    );
    return;
  }

  if (isTile(url)) {
    event.respondWith(
      caches.open(TILES).then(function (cache) {
        return cache.match(req).then(function (cached) {
          if (cached) return cached;
          return fetch(req).then(function (res) {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (cached) {
      var fetched = fetch(req).then(function (res) {
        if (res && res.ok) {
          caches.open(SHELL).then(function (c) { c.put(req, res.clone()); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || fetched;
    })
  );
});
