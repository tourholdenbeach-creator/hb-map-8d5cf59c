/* Map colors (Keith, Dec 15 2026): the current look stays the default; visitors can pick one of three
   blue-and-yellow versions of the illustrated map. The recolored art is pre-built (tools/palette_recolor.py) under
   tiles/palettes/<id>/illustrated, illustrated-wide and illustrated-supply; the default tiles keep their paths.
   Loaded in <head> before the stylesheets so the chosen colors apply before the first paint.
   Which palette shows:
     1. the visitor's own saved choice (localStorage "hb-map-colors", set only by the Map colors picker),
     2. otherwise ?palette=<id> on a link someone shared (remembered for this browser tab in sessionStorage),
     3. otherwise "current".
   A shared link never overwrites a recipient's own saved choice. ?briefrender (the Worker's headless Beach Brief
   render for the Facebook Page) always uses the default colors. */
(function () {
  "use strict";
  var KEY = "hb-map-colors", LINK_KEY = "hb-map-colors-link";
  var PALETTES = {
    current:  { id: "current",  name: "Current",           water: "#66a6a5", header: "#064e5c", teal: "#0a7080", tealDk: "#064e5c", land: "231,215,191", bar: "6,78,92" },
    sunny:    { id: "sunny",    name: "Sunny Coastal",     water: "#7ea2c3", header: "#1b4f7c", teal: "#1f5a8a", tealDk: "#1b4f7c", land: "238,224,191", bar: "27,79,124" },
    nautical: { id: "nautical", name: "Classic Nautical",  water: "#647ba6", header: "#0e2344", teal: "#1d3a6b", tealDk: "#0e2344", land: "236,215,176", bar: "14,35,68" },
    beachday: { id: "beachday", name: "Bright Beach Day",  water: "#72b0bb", header: "#0d3b78", teal: "#124a8c", tealDk: "#0d3b78", land: "240,226,186", bar: "13,59,120" }
  };
  var ORDER = ["current", "sunny", "nautical", "beachday"];
  function valid(id) { return !!(id && Object.prototype.hasOwnProperty.call(PALETTES, id)); }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } return null; }

  var forced = false, urlId = null;
  try {
    var q = new URLSearchParams(location.search);
    if (q.has("briefrender")) forced = true;
    urlId = q.get("palette");
  } catch (e) { /* old browser */ }
  if (valid(urlId) && !forced) ss(LINK_KEY, urlId);
  var saved = ls(KEY);
  var active = forced ? "current" : (valid(saved) ? saved : (valid(urlId) ? urlId : (valid(ss(LINK_KEY)) ? ss(LINK_KEY) : "current")));
  var listeners = [];

  function apply() {
    var root = document.documentElement;
    if (active === "current") root.removeAttribute("data-palette"); else root.setAttribute("data-palette", active);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && meta.getAttribute("data-hb-default") == null) meta.setAttribute("data-hb-default", meta.getAttribute("content") || "");
    /* Phone status-bar color follows the palette on the main map only (the planner and events pages keep their colors). */
    var onMap = !!document.getElementById("map");
    if (meta) meta.setAttribute("content", active === "current" || !onMap ? meta.getAttribute("data-hb-default") : PALETTES[active].header);
  }
  apply();
  document.addEventListener("DOMContentLoaded", apply);

  function tileDir(dir, root) {
    var base = root || "tiles/";
    return active === "current" ? base + dir : base + "palettes/" + active + "/" + dir;
  }
  function addParam(url) {
    try {
      var u = new URL(url, location.href);
      if (active === "current") u.searchParams.delete("palette"); else u.searchParams.set("palette", active);
      return u.toString();
    } catch (e) { return url; }
  }
  function set(id) {
    if (!valid(id) || forced) return;
    try { localStorage.setItem(KEY, id); } catch (e) { /* private mode: applies for this visit */ }
    if (id === active) return;
    active = id;
    apply();
    listeners.forEach(function (fn) { try { fn(PALETTES[active]); } catch (e) { /* keep going */ } });
    try { if (typeof window.gtag === "function") window.gtag("event", "map_colors", { palette: id }); } catch (e) { /* ignore */ }
  }

  /* The "Map colors" button and picker on the main map (called from js/map.js once the Leaflet map exists). */
  function mountControl(map) {
    if (typeof L === "undefined" || !map) return;
    var Ctl = L.Control.extend({
      options: { position: "bottomleft" },
      onAdd: function () {
        var box = L.DomUtil.create("div", "hb-colors");
        var rows = ORDER.map(function (id) {
          var p = PALETTES[id];
          return '<button type="button" class="hb-colors-opt" data-palette-id="' + id + '" aria-pressed="false">'
            + '<span class="hb-colors-sw" aria-hidden="true" style="background:linear-gradient(135deg, rgb(' + p.land + ') 0 50%, ' + p.water + ' 50% 100%);box-shadow:inset 0 0 0 3px ' + p.header + '"></span>'
            + '<span class="hb-colors-name">' + p.name + (id === "current" ? '<small>the original look</small>' : "") + '</span>'
            + '<span class="hb-colors-check" aria-hidden="true">\u2713</span></button>';
        }).join("");
        box.innerHTML =
          '<button type="button" class="hb-colors-btn" aria-expanded="false" aria-controls="hb-colors-card" aria-label="Map colors" title="Map colors">'
          + '<span class="hb-colors-dots" aria-hidden="true"><i style="background:#66a6a5"></i><i style="background:#7ea2c3"></i><i style="background:#647ba6"></i><i style="background:#72b0bb"></i></span></button>'
          + '<div class="hb-colors-card" id="hb-colors-card" hidden role="group" aria-label="Map colors">'
          + '<p class="hb-colors-title">Map colors</p>' + rows
          + '<button type="button" class="hb-colors-done">Done</button></div>';
        var btn = box.querySelector(".hb-colors-btn"), card = box.querySelector(".hb-colors-card");
        function mark() {
          Array.prototype.forEach.call(box.querySelectorAll(".hb-colors-opt"), function (b) {
            var on = b.getAttribute("data-palette-id") === active;
            b.setAttribute("aria-pressed", on ? "true" : "false");
            b.classList.toggle("on", on);
          });
        }
        function setOpen(open) {
          card.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false"); btn.classList.toggle("on", open);
          map.getContainer().classList.toggle("colors-open", open);
          if (open) mark();
        }
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);
        btn.addEventListener("click", function () { setOpen(card.hidden); });
        box.querySelector(".hb-colors-done").addEventListener("click", function () { setOpen(false); });
        Array.prototype.forEach.call(box.querySelectorAll(".hb-colors-opt"), function (b) {
          b.addEventListener("click", function () { set(b.getAttribute("data-palette-id")); mark(); });
        });
        map.on("click movestart", function () { setOpen(false); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
        return box;
      }
    });
    new Ctl().addTo(map);
  }

  window.HBColors = {
    PALETTES: PALETTES,
    id: function () { return active; },
    current: function () { return PALETTES[active]; },
    tileDir: tileDir,
    addParam: addParam,
    set: set,
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    mountControl: mountControl
  };
})();
