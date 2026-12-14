/* Street ("by road") distances for the Holden Beach Family Map (Keith, Dec 14 2026: every distance on the map
   is a street distance, never a straight line, because people can't walk across water or canals).
   data/road-graph.json is a compact street graph built offline from OpenStreetMap roads and walkable paths
   (generator: hb-pages-private/tools/roadgraph/build_road_graph.py). It is lazy-loaded on the first distance lookup.
   Usage:
     HBRoad.load()                         -> Promise (starts the download once)
     HBRoad.ready()                        -> true once the graph is usable
     HBRoad.from(latlng)                   -> solver for one origin, or null if the graph isn't loaded or the
                                              origin is more than MAX_SNAP_M from any street.
     solver.to(latlng)                     -> road metres from the origin to that place (straight "last metres"
                                              from the street to the place included), or null if the place is
                                              far from the network / unreachable.
     solver.ms                             -> Dijkstra time in ms
     HBRoad.onReady(fn)                    -> called once when the graph has loaded (re-render / re-sort)
   One Dijkstra per origin is cached; each place is snapped once. */
(function () {
  "use strict";
  if (window.HBRoad) return;
  var MAX_SNAP_M = 300;   /* origin farther than this from any street: no road distance (caller falls back) */
  var MAX_PLACE_SNAP_M = 800;
  var CELL = 0.002;       /* ~200 m grid for nearest-segment lookup */
  var G = null, loading = null, failed = false, readyFns = [];
  var placeSnap = typeof WeakMap === "function" ? new WeakMap() : null;
  var originCache = {};

  function hav(a, b, c, d) {
    var R = 6371000, t = Math.PI / 180;
    var x = Math.sin((c - a) * t / 2) * Math.sin((c - a) * t / 2) + Math.cos(a * t) * Math.cos(c * t) * Math.sin((d - b) * t / 2) * Math.sin((d - b) * t / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function ll(p) {
    if (!p) return null;
    var lat = p.lat != null ? p.lat : p.latitude, lng = p.lng != null ? p.lng : (p.lon != null ? p.lon : p.longitude);
    lat = Number(lat); lng = Number(lng);
    return isFinite(lat) && isFinite(lng) ? { lat: lat, lng: lng } : null;
  }

  function decode(j) {
    var S = j.scale || 100000, n = j.lat.length, i;
    var lat = new Float64Array(n), lng = new Float64Array(n), a = 0, b = 0;
    for (i = 0; i < n; i++) { a += j.lat[i]; b += j.lng[i]; lat[i] = a / S; lng[i] = b / S; }
    var m = j.a.length, ea = new Int32Array(m), eb = new Int32Array(m), em = new Float64Array(m), p = 0;
    for (i = 0; i < m; i++) { p += j.a[i]; ea[i] = p; eb[i] = p + j.b[i]; em[i] = j.m[i]; }
    /* adjacency (CSR) */
    var deg = new Int32Array(n + 1);
    for (i = 0; i < m; i++) { deg[ea[i] + 1]++; deg[eb[i] + 1]++; }
    for (i = 0; i < n; i++) deg[i + 1] += deg[i];
    var head = new Int32Array(deg), to = new Int32Array(2 * m), w = new Float64Array(2 * m);
    for (i = 0; i < m; i++) {
      var u = ea[i], v = eb[i];
      to[head[u]] = v; w[head[u]] = em[i]; head[u]++;
      to[head[v]] = u; w[head[v]] = em[i]; head[v]++;
    }
    /* segment grid */
    var grid = {};
    for (i = 0; i < m; i++) {
      var u2 = ea[i], v2 = eb[i];
      var i0 = Math.floor(Math.min(lat[u2], lat[v2]) / CELL), i1 = Math.floor(Math.max(lat[u2], lat[v2]) / CELL);
      var j0 = Math.floor(Math.min(lng[u2], lng[v2]) / CELL), j1 = Math.floor(Math.max(lng[u2], lng[v2]) / CELL);
      for (var gi = i0; gi <= i1; gi++) for (var gj = j0; gj <= j1; gj++) {
        var k = gi + ":" + gj;
        (grid[k] || (grid[k] = [])).push(i);
      }
    }
    return { n: n, lat: lat, lng: lng, m: m, ea: ea, eb: eb, em: em, start: deg, to: to, w: w, grid: grid };
  }

  /* nearest point on any street segment: { e, t (0..1 along edge), d (metres off the street), du, dv } */
  function snap(lat, lng) {
    var best = null, gi = Math.floor(lat / CELL), gj = Math.floor(lng / CELL);
    var kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 111320;
    for (var ring = 0; ring <= 6; ring++) {
      for (var di = -ring; di <= ring; di++) for (var dj = -ring; dj <= ring; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        var arr = G.grid[(gi + di) + ":" + (gj + dj)];
        if (!arr) continue;
        for (var q = 0; q < arr.length; q++) {
          var e = arr[q], u = G.ea[e], v = G.eb[e];
          var ax = (G.lng[u] - lng) * kx, ay = (G.lat[u] - lat) * ky;
          var bx = (G.lng[v] - lng) * kx, by = (G.lat[v] - lat) * ky;
          var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
          var t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
          var px = ax + t * dx, py = ay + t * dy, dd = Math.sqrt(px * px + py * py);
          if (!best || dd < best.d) best = { e: e, t: t, d: dd };
        }
      }
      /* anything in a farther ring is at least (ring) * cell away */
      if (best && best.d <= ring * CELL * 100000) break;
    }
    if (!best) return null;
    var L = G.em[best.e];
    best.du = L * best.t; best.dv = L * (1 - best.t);
    return best;
  }

  /* binary heap of (dist, node) */
  function dijkstra(seeds) {
    var n = G.n, D = new Float64Array(n), i;
    for (i = 0; i < n; i++) D[i] = Infinity;
    var hd = [], hn = [];
    function push(d, x) {
      hd.push(d); hn.push(x);
      var c = hd.length - 1;
      while (c > 0) { var p = (c - 1) >> 1; if (hd[p] <= hd[c]) break; swap(p, c); c = p; }
    }
    function swap(a, b) { var td = hd[a]; hd[a] = hd[b]; hd[b] = td; var tn = hn[a]; hn[a] = hn[b]; hn[b] = tn; }
    function pop() {
      var rd = hd[0], rn = hn[0], ld = hd.pop(), ln = hn.pop();
      if (hd.length) {
        hd[0] = ld; hn[0] = ln;
        var c = 0;
        for (;;) {
          var l = 2 * c + 1, r = l + 1, s = c;
          if (l < hd.length && hd[l] < hd[s]) s = l;
          if (r < hd.length && hd[r] < hd[s]) s = r;
          if (s === c) break;
          swap(s, c); c = s;
        }
      }
      return [rd, rn];
    }
    seeds.forEach(function (s) { if (s[0] < D[s[1]]) { D[s[1]] = s[0]; push(s[0], s[1]); } });
    while (hd.length) {
      var top = pop(), d = top[0], x = top[1];
      if (d > D[x]) continue;
      for (var k = G.start[x]; k < G.start[x + 1]; k++) {
        var y = G.to[k], nd = d + G.w[k];
        if (nd < D[y]) { D[y] = nd; push(nd, y); }
      }
    }
    return D;
  }

  function placeKeySnap(p) {
    if (placeSnap && typeof p === "object" && p.lat != null && p.lng != null && !(p instanceof Array)) {
      var s = placeSnap.get(p);
      if (s !== undefined) return s;
      s = snap(p.lat, p.lng);
      placeSnap.set(p, s);
      return s;
    }
    return snap(p.lat, p.lng);
  }

  function from(origin) {
    if (!G) return null;
    var o = ll(origin);
    if (!o) return null;
    var key = o.lat.toFixed(5) + "," + o.lng.toFixed(5);
    var c = originCache[key];
    if (c === undefined) {
      var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
      var s = snap(o.lat, o.lng);
      if (!s || s.d > MAX_SNAP_M) c = null;
      else {
        var u = G.ea[s.e], v = G.eb[s.e];
        var D = dijkstra([[s.d + s.du, u], [s.d + s.dv, v]]);
        var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
        c = { D: D, snap: s.d, ms: t1 - t0 };
      }
      var keys = Object.keys(originCache);
      if (keys.length > 12) delete originCache[keys[0]];
      originCache[key] = c;
    }
    if (!c) return null;
    var D2 = c.D;
    return {
      ms: c.ms,
      snapMeters: c.snap,
      to: function (place) {
        var p = ll(place);
        if (!p) return null;
        var s = placeKeySnap(place && place.lat != null ? place : p);
        if (!s || s.d > MAX_PLACE_SNAP_M) return null;
        var u = G.ea[s.e], v = G.eb[s.e];
        var best = Math.min(D2[u] + s.du, D2[v] + s.dv) + s.d;
        return isFinite(best) ? best : null;
      }
    };
  }

  function load() {
    if (G) return Promise.resolve(true);
    if (loading) return loading;
    loading = fetch(window.HBRoadGraphUrl || "data/road-graph.json").then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      G = decode(j);
      readyFns.splice(0).forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
      return true;
    }).catch(function () { failed = true; loading = null; return false; });
    return loading;
  }
  function onReady(fn) {
    if (G) { setTimeout(fn, 0); return; }
    readyFns.push(fn);
  }

  window.HBRoad = {
    load: load,
    ready: function () { return !!G; },
    failed: function () { return failed; },
    from: from,
    onReady: onReady,
    stats: function () { return G ? { nodes: G.n, edges: G.m } : null; }
  };
})();
