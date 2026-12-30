/* Holden Beach interactive map. Self-contained Leaflet app. No measure tools. */
(function () {
  "use strict";

  var TILE_BOUNDS = L.latLngBounds([[33.877387, -78.390334], [33.955684, -78.228504]]);
  // Whole Island frames both inlets: Shallotte Inlet / Ocean Isle tip (W) and Lockwood Folly Inlet / Oak Island tip (E)
  var ISLAND_BOUNDS = L.latLngBounds([[33.8990, -78.4050], [33.9205, -78.2100]]);
  // Illustrated base (final print art, UTM 17N rasters warped to Web Mercator): main map + Supply detail, z18 detail at the bridge
  var ILL_MAIN = L.latLngBounds([[33.85277, -78.38569], [33.94930, -78.22871]]);
  var ILL_SUPPLY = L.latLngBounds([[34.00249, -78.29403], [34.03329, -78.25208]]);
  var ILL_Z18 = L.latLngBounds([[33.91290, -78.27260], [33.91909, -78.26340]]);
  /* Tri-Beach VFD Station 8 (854 Sabbath Home Rd SW): separate 0.5 m z18 patch (3x2 tiles, trimmed 1e-5 deg so edge-touching neighbours are not requested). Downtown ILL_Z18 is untouched. */
  var ILL_Z18_FIRE = L.latLngBounds([[33.930837, -78.265218], [33.933096, -78.261118]]);
  /* Holden Beach Fishing Pier (441 Ocean Blvd W): larger-than-life 0.5 m z18 patch (3x5 tiles, trimmed 1e-5 deg). */
  var ILL_Z18_PIER = L.latLngBounds([[33.906906, -78.299551], [33.912584, -78.295451]]);
  var ILL_BOUNDS = L.latLngBounds(ILL_MAIN.getSouthWest(), ILL_MAIN.getNorthEast()).extend(ILL_SUPPLY);
  // everything with a pin (Supply pins and Oak & Anchor sit outside the plain tiles)
  var VIEW_BOUNDS = L.latLngBounds(TILE_BOUNDS.getSouthWest(), TILE_BOUNDS.getNorthEast()).extend(ILL_SUPPLY).extend([33.93, -78.2150]);
  // Default opening view: Holden Beach Bridge / causeway landing / Jordan Blvd (sharp to z18)
  var BRIDGE_CENTER = L.latLng(33.91600, -78.26800);
  var BRIDGE_BOUNDS = L.latLngBounds([[33.9125, -78.2735], [33.9200, -78.2625]]);
  /* Online-only context art beyond the main map (tiles/illustrated-wide, z11-16, build_wide_tiles.py): both inlets, the
     faded ends of Ocean Isle Beach and Oak Island (no pins/labels), and the mainland north of the island. */
  var ILL_WIDE = L.latLngBounds([[33.860, -78.435], [34.068, -78.185]]);
  var MAIN_MAX_BOUNDS = ILL_MAIN.pad(0.02).extend([[33.86, -78.425], [33.95, -78.192]]);
  var MIN_ZOOM = 11;          // floor when showing the whole island or Supply
  var DEFAULT_MIN_ZOOM = 14;  // everyday use: no zooming out into empty paper
  var DEFAULT_ZOOM = 16;
  var MAX_ZOOM = 18;
  var CLUSTER_DISABLE_ZOOM = 16;
  var MINOR_LAYER_MIN_ZOOM = 15; // hide accesses / restrooms / parking / safety-station markers below this

  var COLORS = {
    park: "#1a4e2c",
    place: "#0a7080",
    civic: "#081528",
    restaurant: "#d65440",
    business: "#d6b03e",
    gate: "#081528",
    teal: "#0a7080",
    access: "#0a7080",
    restroom: "#0a7080",
    cream: "#fffbf4",
    gold: "#d6b03e",
    navy: "#081528"
  };

  var state = {
    map: null,
    layers: {},
    tiles: {},
    userLatLng: null,
    locMarker: null,
    locCircle: null,
    locWatch: null,
    features: [], // searchable
    ready: false,
    includeSupply: false,
    viewMode: "bridge", // "bridge" | "full"
    layerPreset: "",
    businessFilter: null,
    accessMarks: [],
    parkingMarks: [],
    adaMarks: [],
    turtleCount: 0,
    seashellCount: 0,
    sharktoothCount: 0,
    spotItems: [],
    seashellPick: ""
  };

  function $(id) { return document.getElementById(id); }

  function toast(msg, ms) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.hidden = true; }, ms || 3200);
  }

  /* Directions start point (Dec 14 2026): when a beach house is selected in Near My Beach House, every directions
     link starts from that house, not from the phone's GPS. Otherwise: the Near Me point if the visitor used
     "What's Near Me Now", then the map's locate-button position; with none of those, Google Maps uses current location. */
  function directionsOrigin() {
    try {
      var o = window.HBRental && typeof window.HBRental.origin === "function" ? window.HBRental.origin() : null;
      if (o && isFinite(o.lat) && isFinite(o.lng)) return o;
    } catch (e) { /* fall through */ }
    return state.userLatLng || null;
  }

  function mapsDirUrl(lat, lon, mode) {
    var url = "https://www.google.com/maps/dir/?api=1"
      + "&destination=" + encodeURIComponent(lat + "," + lon)
      + "&travelmode=" + mode;
    var from = directionsOrigin();
    if (from) {
      url += "&origin=" + encodeURIComponent(from.lat + "," + from.lng);
    }
    return url;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function firstPoint(geom) {
    if (!geom) return null;
    if (geom.type === "Point") return geom.coordinates;
    if (geom.type === "LineString") {
      var mid = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
      return mid;
    }
    if (geom.type === "MultiLineString") return geom.coordinates[0][0];
    if (geom.type === "Polygon") return geom.coordinates[0][0];
    return null;
  }

  /* ----------------------------- icons ----------------------------- */
  function svgIcon(html, size, className) {
    return L.divIcon({
      className: "hb-divicon",
      html: html,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2]
    });
  }

  function ringMarker(fill, ring, glyph, size, ada) {
    size = size || 28;
    var inner = size - 6;
    var adaBadge = ada
      ? '<span class="hb-ada" title="ADA"><svg width="8" height="8" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="2.2" r="1.5" fill="#f2e09c"/><path d="M4.6 4h2.8L9 8.2H7.2L6.6 6.6 6 8.2H4z" fill="#f2e09c"/><circle cx="4.3" cy="9.2" r="1.6" fill="none" stroke="#f2e09c" stroke-width="1.1"/></svg></span>'
      : "";
    var html = '<div class="hb-marker" style="width:' + size + 'px;height:' + size + 'px;background:' + ring + '">'
      + '<div class="hb-marker" style="width:' + inner + 'px;height:' + inner + 'px;background:' + fill + '">'
      + glyph + "</div>" + adaBadge + "</div>";
    return svgIcon(html, size);
  }

  var GLYPH = {
    tree: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M8 1.4 3.2 8h2.3L3 12h3.1v2.5h3.8V12H13l-2.5-4h2.3z"/></svg>',
    civic: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M8 2 2.5 6.2h11zM3.2 7.1h9.6v1H3.2zm1 1.7h1.4V12H4.2zm2.2 0h1.4V12H6.4zm2.2 0h1.4V12H8.6zm2.2 0h1.4V12h-1.4zM3 12.7h10v1.2H3z"/></svg>',
    fork: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M5 2v4c0 1.2-.8 1.8-1.5 2v6h2V8.2C6.3 7.8 7 7 7 5.5V2H6v4H5.4V2H5zm6 0c1.8 0 3 1.5 2.7 3.6-.2 1.4-1 2.2-2 2.5V14h-1.6V8.1c-1-.3-1.8-1.1-2-2.5C7.8 3.5 9.2 2 11 2z"/></svg>',
    cup: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M5 2c-.7.8-.7 1.6 0 2.2S4.3 6 5 6.6M8 2c-.7.8-.7 1.6 0 2.2S7.3 6 8 6.6M11 2c-.7.8-.7 1.6 0 2.2S10.3 6 11 6.6M3 8h8l-.8 5H4.6L3 8zm8.2.6c1.6 0 2.6 1 2.3 2.5-.3 1.2-1.3 1.7-2.5 1.7"/></svg>',
    house: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M2 8 8 2.6 14 8h-1.4v6H9.2V10H6.8v4H3.4V8z"/></svg>',
    store: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#081528"><path d="M2.2 6.4 8 2.4l5.8 4V7.8c-1.2-.8-2.5.4-3 .4s-1.6-1.2-2.8-1.2S5.6 8.2 4.4 8.2 2.8 7 2.2 7.8zM3.2 8.6h9.6v5.2h-3V11H6.2v2.8h-3z"/></svg>',
    gate: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#f2e09c"><path d="M2.5 3.5h1.8v10H2.5zm9.2 0h1.8v10h-1.8zM5 5.2h6v1.4H5zm0 4.2h6v1.4H5zM6 5.2v5.6M8 5.2v5.6M10 5.2v5.6"/></svg>',
    pier: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M1.8 6.2h12.4v1.4H1.8zM3 7.6h1.2V11H3zm3 0h1.2V11H6zm3 0h1.2V11H9zm3 0h1.2V11H12zM2 12.2c1.2-1 2.2-.2 3 0s1.8-1 3 0 1.8 1 3 0 1.8-1 3 0"/></svg>',
    boat: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M8.2 2v6.2l4.2-.1L8.2 2zM2.2 9.2h11.6L12 12.2H4zM2 13.2c1.2-1 2.2-.2 3 0s1.8-1 3 0 1.8 1 3 0 1.8-1 3 0"/></svg>',
    kayak: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M1.5 8c2-2.3 11-2.3 13 0-2 2.3-11 2.3-13 0z"/><ellipse cx="8" cy="8" rx="1.5" ry="1.1" fill="#081528"/><path d="M3 4.2 13 11.8" stroke="#fffbf4" stroke-width="1.3"/></svg>',
    dock: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M2 5h12v2.2H2zM7 7.2h2V13H7zM3 7.2h1.4V11H3zM11.6 7.2H13V11h-1.4zM2 13.2c1.2-1 2.2-.2 3 0s1.8-1 3 0 1.8 1 3 0 1.8-1 3 0"/></svg>',
    fire: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M2.4 6.2 8 2.4l5.6 3.8V13H10V8.4H6V13H2.4z"/></svg>',
    restroom: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><rect x="3.2" y="2.2" width="9.6" height="11.6" rx="1.2" fill="none" stroke="#fffbf4" stroke-width="1.4"/><circle cx="8" cy="6" r="1.5"/><path d="M5.6 8.2h4.8v1.6H8.8V13H7.2V9.8H5.6z"/></svg>',
    porta: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#0a7080"><path d="M7 1.6h2v1.2H7zM4 3.2h8l.6 10.2H3.4z"/><rect x="6.2" y="5.4" width="3.6" height="6.4" fill="#c5e6e8"/></svg>',
    walkway: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="5" y="2" width="6" height="8.2" rx="0.6" fill="#fffbf4"/><path d="M5 4.2h6M5 6.1h6M5 8h6" stroke="#0a7080" stroke-width="1"/><path d="M2.4 11.4c1.3-1 2.4-.2 3.2 0s1.8-1 3.2 0 1.8 1 3.2 0 1.8-1 3.2 0" stroke="#fffbf4" stroke-width="1.3" fill="none"/></svg>',
    water: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M5.2 3.2h5.6v3.2H5.2zM6.2 6.4 5.2 13h5.6L9.8 6.4z"/><path d="M6.4 9h3.2" stroke="#081528" stroke-width="1"/></svg>',
    chapel: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M8 1.5v3M6.6 2.7h2.8"/><path d="M8 4.2 4 8.2h8zM5 8.2h6V13H5z"/></svg>',
    bridge: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M1.6 8h12.8" stroke="#fffbf4" stroke-width="1.6"/><path d="M3 8c2.5-4 7.5-4 10 0" stroke="#fffbf4" stroke-width="1.3"/><path d="M4.5 8v3.6M11.5 8v3.6" stroke="#fffbf4" stroke-width="1.3"/></svg>',
    stage: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M1.5 6.5 8 2.5l6.5 4H13v1.2H3V6.5zM3 8.6h10v1.4H3zM3.6 10.6h1.4v3H3.6zm7.4 0h1.4v3H11z"/><circle cx="8" cy="12" r="1.3"/></svg>',
    camping: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M1.5 4.5h9.5l3 3.3v4.2h-1.3a1.7 1.7 0 0 0-3.4 0H5.7a1.7 1.7 0 0 0-3.4 0H1.5z"/><rect x="3" y="6" width="2.4" height="2" fill="#081528"/><rect x="6.4" y="6" width="2.4" height="2" fill="#081528"/><circle cx="4" cy="12.4" r="1.1"/><circle cx="11" cy="12.4" r="1.1"/></svg>',
    mailbox: '<svg width="14" height="14" viewBox="0 0 16 16" fill="#fffbf4"><path d="M2 6.2h12v7.1H2z"/><path d="M2 6.2 8 2.8l6 3.4"/><rect x="10.1" y="7.5" width="2.2" height="2.1" fill="#0a7080"/><path d="M7.3 1.8h1.4v2.2"/></svg>',
    default: '<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3" fill="#fffbf4"/></svg>'
  };

  function landmarkIcon(prop) {
    var cat = prop.category || "civic";
    var icon = prop.icon || "civic";
    var fill = COLORS[cat] || COLORS.civic;
    var ring = (cat === "business") ? COLORS.navy : COLORS.gold;
    var glyphColorNeed = icon;
    var glyph = GLYPH[icon] || GLYPH.civic;
    if (icon === "restaurant") glyph = GLYPH.fork;
    if (icon === "coffee") glyph = GLYPH.cup;
    if (icon === "realty") glyph = GLYPH.house;
    if (icon === "store") glyph = GLYPH.store;
    if (icon === "fire_station") glyph = GLYPH.fire;
    if (icon === "boat_launch") glyph = GLYPH.boat;
    if (icon === "water_tower") glyph = GLYPH.water;
    if (icon === "town_hall") glyph = GLYPH.civic;
    if (icon === "restroom") glyph = GLYPH.restroom;
    if (icon === "pier") glyph = GLYPH.pier;
    if (icon === "kayak") glyph = GLYPH.kayak;
    if (icon === "dock") glyph = GLYPH.dock;
    if (icon === "chapel") glyph = GLYPH.chapel;
    if (icon === "bridge") glyph = GLYPH.bridge;
    if (icon === "gate") glyph = GLYPH.gate;
    if (icon === "stage") glyph = GLYPH.stage;
    if (icon === "camping") glyph = GLYPH.camping;
    if (icon === "mailbox") glyph = GLYPH.mailbox;
    return ringMarker(fill, ring, glyph, 28, false);
  }

  function parkIcon() {
    return ringMarker(COLORS.park, COLORS.gold, GLYPH.tree, 28, false);
  }
  function accessIcon(ada) {
    return ringMarker(COLORS.access, COLORS.gold, GLYPH.walkway, 20, !!ada);
  }

  /* Official Public Walkway IDs (PW1, PW20, PW100, …) from Town My Maps and
     NC DCM. Not the Town's written 1–23 access list (town_list_number). */
  function officialPwLabel(p) {
    var raw = ((p && (p.map_label || p.id)) || "") + "";
    var m = raw.toUpperCase().match(/PW\s*(\d+)/);
    return m ? "PW" + m[1] : null;
  }

  function accessNumberIcon(label, ada) {
    var adaBadge = ada
      ? '<span class="hb-ada" title="ADA"><svg width="8" height="8" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="2.2" r="1.5" fill="#f2e09c"/><path d="M4.6 4h2.8L9 8.2H7.2L6.6 6.6 6 8.2H4z" fill="#f2e09c"/><circle cx="4.3" cy="9.2" r="1.6" fill="none" stroke="#f2e09c" stroke-width="1.1"/></svg></span>'
      : "";
    var m = String(label || "").toUpperCase().match(/PW\s*(\d+)/);
    var num = m ? m[1] : String(label || "");
    var digits = num.length;
    var wide = digits >= 3;
    var mid = digits === 2;
    var w = wide ? 38 : mid ? 32 : 30;
    var h = 30;
    var cls = "hb-access-num" + (wide ? " wide" : mid ? " mid" : "");
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="' + cls + '"><span class="pw-prefix">PW</span><span class="pw-num">'
        + escapeHtml(num) + "</span>" + adaBadge + "</div>",
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
      popupAnchor: [0, -h / 2]
    });
  }

  /* Place the access number on the beach / ocean side (south of Ocean Blvd). */
  var ACCESS_BEACH_OFFSET = 0.00022; // ~25 m south
  function accessBeachLatLng(f) {
    var p = f.properties || {};
    var c = f.geometry.coordinates;
    var lat = c[1], lon = c[0];
    var se = p.street_end_point;
    if (se && se.length >= 2) lat = Math.min(lat, se[1]);
    return L.latLng(lat - ACCESS_BEACH_OFFSET, lon);
  }

  function isLayerChecked(id) {
    var el = $(id);
    return !!(el && el.checked);
  }

  /* Numbers when Beach Accesses is on and the business directory is off
     (includes ?layers=beach). Combined map with businesses keeps small icons. */
  function accessNumbersMode() {
    return isLayerChecked("ly-accesses") && !isLayerChecked("ly-business");
  }

  /* Space-count badges only when Parking is the sole overlay (or ?layers=parking). */
  function parkingCountsMode() {
    return isLayerChecked("ly-parking")
      && !isLayerChecked("ly-business")
      && !isLayerChecked("ly-parks")
      && !isLayerChecked("ly-landmarks")
      && !isLayerChecked("ly-accesses")
      && !isLayerChecked("ly-restrooms")
      && !isLayerChecked("ly-ada-parking")
      && !isLayerChecked("ly-turtles")
      && !isLayerChecked("ly-seashells")
      && !isLayerChecked("ly-sharkteeth")
      && !isLayerChecked("ly-safety")
      && !isLayerChecked("ly-deals")
      && !isLayerChecked("ly-events");
  }

  /* HC count badges when ADA Parking is the sole overlay (or ?layers=ada). */
  function adaCountsMode() {
    return isLayerChecked("ly-ada-parking")
      && !isLayerChecked("ly-business")
      && !isLayerChecked("ly-parks")
      && !isLayerChecked("ly-landmarks")
      && !isLayerChecked("ly-accesses")
      && !isLayerChecked("ly-restrooms")
      && !isLayerChecked("ly-parking")
      && !isLayerChecked("ly-turtles")
      && !isLayerChecked("ly-seashells")
      && !isLayerChecked("ly-sharkteeth")
      && !isLayerChecked("ly-safety")
      && !isLayerChecked("ly-events");
  }

  function officialHcCount(p) {
    var n = p && p.hc_spaces;
    if (n == null || n === "") return 0;
    var num = Number(n);
    if (!isFinite(num) || num <= 0) return 0;
    return Math.round(num);
  }

  function applyMarkerModes() {
    var accessFocus = accessNumbersMode();
    var parkingSolo = parkingCountsMode();
    var adaSolo = adaCountsMode();
    var adaOn = isLayerChecked("ly-ada-parking");
    if (state.map) {
      var el = state.map.getContainer();
      el.classList.toggle("access-focus", accessFocus);
      el.classList.toggle("parking-solo", parkingSolo);
      el.classList.toggle("ada-solo", adaSolo);
    }
    (state.accessMarks || []).forEach(function (item) {
      var p = item.feature.properties || {};
      var num = officialPwLabel(p);
      if (accessFocus) {
        item.marker.setLatLng(item.beachLl);
        item.marker.setIcon(num ? accessNumberIcon(num, p.ada) : accessIcon(p.ada));
      } else {
        item.marker.setLatLng(item.origin);
        item.marker.setIcon(accessIcon(p.ada));
      }
    });
    var polyOn = parkingPolyStyle(parkingSolo);
    var polyOff = parkingPolyStyle(false);
    (state.parkingMarks || []).forEach(function (item) {
      var hide = adaOn && officialHcCount(item.props) > 0;
      item.marker.setIcon(parkingSolo ? parkingCountIcon(item.props) : parkingCompactIcon(item.props));
      item.marker.setOpacity(hide ? 0 : 1);
      if (item.marker.getElement()) item.marker.getElement().style.pointerEvents = hide ? "none" : "";
      if (item.poly) {
        var st = hide ? polyOff : (parkingSolo ? polyOn : polyOff);
        item.poly.setStyle(st);
        if (item.poly.eachLayer) {
          item.poly.eachLayer(function (l) {
            if (l.setStyle) l.setStyle(st);
          });
        }
      }
    });
    (state.adaMarks || []).forEach(function (item) {
      item.marker.setIcon(adaSolo ? adaCountIcon(item.props) : adaCompactIcon(item.props));
      if (item.poly) {
        var st = adaSolo ? adaPolyStyle(true) : adaPolyStyle(false);
        item.poly.setStyle(st);
        if (item.poly.eachLayer) {
          item.poly.eachLayer(function (l) {
            if (l.setStyle) l.setStyle(st);
          });
        }
      }
    });
  }
  function restroomIcon(prop) {
    var porta = prop.type === "porta_john";
    if (porta) return ringMarker("#fffbf4", COLORS.teal, GLYPH.porta, 24, !!prop.ada);
    return ringMarker(COLORS.restroom, COLORS.gold, GLYPH.restroom, 28, !!prop.ada);
  }

  /* ----------------------------- popups ----------------------------- */
  function layerLabel(kind) {
    return {
      park: "Park",
      trail: "Fit Trail",
      landmark: "Landmark",
      access: "Beach access",
      restroom: "Public restroom",
      porta_john: "Porta-john",
      parking: "Town parking zone",
      turtle: "Sea Turtle Nest",
      safety: "Beach Safety Station"
    }[kind] || kind;
  }

  function popupHtml(item) {
    var p = item.props;
    var kind = item.kind;
    var kicker = kind === "restroom" && p.type === "porta_john" ? "Porta-john" : layerLabel(kind);
    if (p.icon === "mailbox" || p.category === "place") kicker = "Memory Mailbox";
    var name = p.name || p.map_label || "Place";
    if (kind === "access") {
      var pw = officialPwLabel(p);
      if (pw) name = pw;
    }
    var addr = p.address || p.town_list_location || "";
    var chips = [];
    if (p.ada) chips.push("ADA");
    if (kind === "access") {
      if (p.parking) chips.push(p.amenities && p.amenities.parking_count ? "Parking: " + p.amenities.parking_count + " spaces" : "Parking");
      if (p.restroom) chips.push("Restroom");
      if (p.golf_cart_parking) chips.push("Golf cart parking");
      if (p.bike_rack) chips.push("Bike rack");
      if (p.shower) chips.push("Shower");
      if (p.beach_mat) chips.push("Beach mat");
    }
    if (kind === "restroom" && p.type === "restroom") chips.push("Public restroom");
    if (p.approximate === true || p.precision === "approximate") chips.push("Approximate location");
    var notes = p.notes || p.location_description || p.status_note || "";
    if (notes.length > 520) notes = notes.slice(0, 517) + "…";
    var ll = item.latlng;
    var walk = mapsDirUrl(ll.lat, ll.lng, "walking");
    var bike = mapsDirUrl(ll.lat, ll.lng, "bicycling");
    var chipsHtml = chips.length
      ? '<ul class="popup-chips">' + chips.map(function (c) { return "<li>" + escapeHtml(c) + "</li>"; }).join("") + "</ul>"
      : "";
    /* Town public parks only — not the Fit Trail or landmarks. No space counts. */
    var parkParking = kind === "park"
      ? '<p class="park-parking-note">Free parking for park use when spaces are available (check posted signs).</p>'
      : "";
    var itinParkAttr = "";
    if (kind === "park" && p.id) itinParkAttr = ' data-itin-key="b:park.' + escapeHtml(p.id) + '" data-itin-name="' + escapeHtml(name) + '" data-itin-type="Park"';
    var itinAttr = kind === "access" && p.id ? ' data-itin-key="a:' + escapeHtml(p.id) + '" data-itin-name="' + escapeHtml(name) + '" data-itin-type="Beach access"' : "";
    return '<div class="popup"' + (itinAttr || itinParkAttr) + ">"
      + '<div class="popup-kicker">' + escapeHtml(kicker) + "</div>"
      + "<h2>" + escapeHtml(name) + "</h2>"
      + (addr ? '<p class="popup-addr">' + escapeHtml(addr) + "</p>" : "")
      + chipsHtml
      + parkParking
      + (notes ? '<p class="popup-notes">' + escapeHtml(notes) + "</p>" : "")
      + '<div class="popup-dirs">'
      + '<a class="dir-btn walk" href="' + walk + '" target="_blank" rel="noopener noreferrer">Walking directions</a>'
      + '<a class="dir-btn bike" href="' + bike + '" target="_blank" rel="noopener noreferrer">Biking directions</a>'
      + "</div></div>";
  }

  function bindPopup(layer, item) {
    layer.bindPopup(function () { return popupHtml(item); }, { maxWidth: 340 });
    var tip = (item.kind === "access" && officialPwLabel(item.props)) || item.props.map_label || item.props.name;
    if (tip) layer.bindTooltip(tip, { className: "hb-tip", direction: "top", offset: [0, -14], opacity: 0.95 });
  }

  function searchText(item) {
    var p = item.props;
    var bits = [
      p.id, p.name, p.map_label, p.address, p.notes, p.type, p.category,
      p.location, p.zone, p.kind, p.spaces_label, p.vehicle_label, p.side, p.town_list_number,
      p.nest, p.season, p.status, p.laid, p.hatch_est, p.sponsor, p.sponsor_url,
      p.location_description, p.status_note, p.website_list_name,
      p.town_list_location, p.town_mymaps_description, p.station_id, item.kind, item.layerName
    ];
    var pw = officialPwLabel(p);
    if (pw) bits.push(pw, pw.replace("PW", "PW "), pw.replace("PW", "public walkway "));
    if (Array.isArray(p.aka)) bits = bits.concat(p.aka);
    /* Service tags ("rents": ["bike", "beachcart", "golfcart"]) make "bikes", "beach cart", "golf cart" searches work. */
    if (Array.isArray(p.rents)) p.rents.forEach(function (r) { bits.push(r === "bike" ? "bike bikes" : r === "beachcart" ? "beach cart wagon" : r === "golfcart" ? "golf cart" : r); });
    if (Array.isArray(p.sources)) bits = bits.concat(p.sources);
    if (p.amenities && typeof p.amenities === "object") bits.push(JSON.stringify(p.amenities));
    return bits.filter(Boolean).join(" ").toLowerCase();
  }

  function addSearchable(kind, layerName, feature, layer, latlng, opts) {
    var item = {
      kind: kind,
      layerName: layerName,
      props: feature.properties || {},
      feature: feature,
      layer: layer,
      latlng: latlng,
      haystack: ""
    };
    item.haystack = searchText(item);
    state.features.push(item);
    if (!opts || opts.bindPopup !== false) bindPopup(layer, item);
    return item;
  }

  /* ----------------------------- data layers ----------------------------- */
  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("Failed to load " + url + " (" + r.status + ")");
      return r.json();
    });
  }

  /* ---- Live data (seashell spots, turtle nests, events): ONE call to the Worker's /api/map-data.
     The Worker caches the answer for about a minute, so a visit costs one request and almost no
     database reads. The page asks again only every LIVE_REFRESH_MS, and not while the tab is hidden. */
  var LIVE_REFRESH_MS = 12 * 60 * 1000;

  function mapDataUrl(fresh) {
    var url = seashellsApiUrl("/api/map-data");
    if (!url || url.indexOf("http") !== 0) return "";
    return fresh ? url + "?fresh=1" : url;
  }

  function fetchMapData(fresh) {
    var url = mapDataUrl(fresh);
    if (!url) return Promise.reject(new Error("no api"));
    return fetch(url, fresh ? { cache: "no-store" } : {}).then(function (res) {
      if (!res.ok) throw new Error("map-data " + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !data.ok) throw new Error("bad map-data payload");
      state.liveAt = Date.now();
      return data;
    });
  }

  /* opts.renew: ask the Worker again (normal cache rules); opts.fresh: skip every cache (after the visitor posts). */
  function getMapData(opts) {
    opts = opts || {};
    if (!opts.renew && !opts.fresh && state.mapDataPromise) return state.mapDataPromise;
    var p = fetchMapData(!!opts.fresh);
    if (!opts.fresh) state.mapDataPromise = p;
    p.catch(function () { if (state.mapDataPromise === p) state.mapDataPromise = null; });
    return p;
  }

  function liveProblem(kind) {
    if (state.liveNoted) return;
    state.liveNoted = true;
    toast(kind === "old"
      ? "Live seashell spots, nests and events may be a little out of date."
      : "Live seashell spots, nests and events can't load right now. The rest of the map works.", 6500);
  }

  function liveDegraded(data, part) {
    return !!(data && Array.isArray(data.degraded) && data.degraded.indexOf(part) >= 0);
  }

  /* Business self-service listings (owners edit their own info with an access code from Keith/Bo).
     They ride along in /api/map-data ("listings"), so this adds no extra request. If the Worker is slow
     or down, the static businesses file is used as is (waits at most 4 s). */
  var BIZ_LEVELS = ["free", "basic", "featured", "premium"];
  /* 0 free, 1 basic, 2 featured, 3 premium. Businesses with no listing record are Free. */
  function bizLvl(p) {
    if (window.HBPremium) return window.HBPremium.level(p);
    var n = BIZ_LEVELS.indexOf(p && p.level);
    if (n >= 0) return n;
    return p && p.paid === true ? 2 : 0;
  }
  /* Premium moves ahead only within its own category (js/premium-order.js). */
  function premiumInCategory(list, propsOf) {
    return window.HBPremium ? window.HBPremium.withinCategory(list, propsOf) : list;
  }
  function mergeListings(fc, listings) {
    if (!fc || !Array.isArray(fc.features) || !Array.isArray(listings) || !listings.length) return fc;
    var by = {};
    listings.forEach(function (l) { if (l && l.business_id) by[l.business_id] = l; });
    var ok = function (u) { return /^https:\/\//i.test(u || "") ? u : ""; };
    var out = {};
    for (var k in fc) if (Object.prototype.hasOwnProperty.call(fc, k)) out[k] = fc[k];
    out.features = fc.features.map(function (f) {
      var p = f.properties || {};
      var l = by[p.id];
      if (!l) return f;
      var q = Object.assign({}, p);
      /* Listing levels (cumulative): free = name, pin, Call, Directions; basic + Website/Facebook;
         featured + description, hours, Instagram, logo, photo, deal; premium + full profile (gallery, services, menu). */
      var n = BIZ_LEVELS.indexOf(l.level);
      if (n < 0) n = l.featured ? 2 : 0;
      q.level = BIZ_LEVELS[n];
      q.paid = n >= 2;
      delete q.description; delete q.hours; delete q.website; delete q.photo; delete q.logo;
      if (l.phone) q.phone = String(l.phone);
      if (n >= 1) { if (ok(l.website)) q.website = l.website; q.facebook = ok(l.facebook); }
      if (n >= 3) {
        if (l.services) q.services = String(l.services);
        q.menu_url = ok(l.menu_url);
        q.gallery = Array.isArray(l.gallery) ? l.gallery.filter(ok).slice(0, 6) : [];
      }
      if (n >= 2) {
        if (l.hours) q.hours = String(l.hours);
        if (l.description) q.description = String(l.description);
        q.deal = null;
        if (l.deal_card && typeof l.deal_card === "object") {
          var dd = {};
          ["type", "value", "what", "with", "days", "times", "title", "code", "fine", "end"].forEach(function (k) { if (l.deal_card[k] != null && l.deal_card[k] !== "") dd[k] = String(l.deal_card[k]); });
          if (ok(l.deal_card.photo)) dd.photo = l.deal_card.photo;
          q.deal = dd;
        }
        q.instagram = ok(l.instagram);
        q.photo = ok(l.photo);
        q.logo = ok(l.logo);
      }
      return { type: "Feature", geometry: f.geometry, properties: q };
    });
    return out;
  }

  /* Sheet sync (Map Admin "Sync New Businesses"): base map data from Keith's business sheet rides in /api/map-data as "base"
     (only once something has been synced). It updates name, category, address, phone, website and location of existing
     pins and adds approved new businesses. Listing records (levels) are applied after it, as before. */
  function applySheetBase(fc, base) {
    if (!fc || !Array.isArray(fc.features) || !Array.isArray(base) || !base.length) return fc;
    var by = {}, seen = {};
    base.forEach(function (b) { if (b && b.business_id) by[b.business_id] = b; });
    var web = function (u) { return /^https?:\/\//i.test(u || "") ? String(u) : ""; };
    function put(p, b) {
      ["name", "category", "address", "area", "phone"].forEach(function (k) { if (b[k] != null && b[k] !== "") p[k] = String(b[k]); });
      if (web(b.website)) p.website = web(b.website);
      if (b.aka) p.aka = String(b.aka).split(/\s*,\s*/).filter(Boolean);
    }
    function pt(b) { var la = Number(b.lat), lo = Number(b.lon); return (isFinite(la) && isFinite(lo) && b.lat != null && b.lon != null) ? [lo, la] : null; }
    var out = {};
    for (var k in fc) if (Object.prototype.hasOwnProperty.call(fc, k)) out[k] = fc[k];
    out.features = fc.features.map(function (f) {
      var p = f.properties || {}, b = by[p.id];
      if (!b) return f;
      seen[p.id] = 1;
      var q = Object.assign({}, p); put(q, b);
      var c = pt(b), g = f.geometry;
      if (c) { g = { type: "Point", coordinates: c }; q.true_point = c; }
      return { type: "Feature", geometry: g, properties: q };
    });
    base.forEach(function (b) {
      if (!b || !b.added || seen[b.business_id] || !b.name || !(Number(b.pin) > 0)) return;
      var c = pt(b); if (!c) return;
      var q = { id: b.business_id, pin: Number(b.pin), name: "", category: "", area: "", address: "", layer: "businesses", true_point: c,
        source: "Business sheet (synced)", phone: "", website: "", paid: false, photo: "", website_source: "", logo: "", shared_with: [] };
      put(q, b);
      out.features.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: q });
    });
    return out;
  }

  function loadBusinesses() {
    var base = loadJSON("data/businesses.geojson");
    if (!mapDataUrl()) return base;
    var live = getMapData().then(function (d) { return { listings: (d && d.listings) || [], base: (d && d.base) || [] }; }).catch(function () { return { listings: [], base: [] }; });
    var capped = Promise.race([live, new Promise(function (r) { setTimeout(function () { r({ listings: [], base: [] }); }, 4000); })]);
    return Promise.all([base, capped]).then(function (r) {
      var fc = r[0];
      try { fc = applySheetBase(fc, r[1].base); } catch (e) { fc = r[0]; }
      try { return mergeListings(fc, r[1].listings); } catch (e) { return fc; }
    });
  }

  /* Live turtle nests from the Worker; fall back to the static GeoJSON file if offline. */
  function loadTurtleNests() {
    var empty = { type: "FeatureCollection", features: [] };
    var fallback = function () {
      return loadJSON("data/turtle_nests.geojson").catch(function () { return empty; });
    };
    if (!mapDataUrl()) return fallback();
    return getMapData().then(function (data) {
      var n = data && data.nests;
      if (!n || n.type !== "FeatureCollection" || !Array.isArray(n.features)) {
        throw new Error("bad nests payload");
      }
      if (liveDegraded(data, "nests")) liveProblem(n.features.length ? "old" : "down");
      return n;
    }).catch(function () { liveProblem("down"); return fallback(); });
  }

  /* ---- Marker clustering for the unnumbered place markers (preview) ----
     Numbered business pins keep their own clusters (addBusinesses; never merged with anything else).
     Landmarks (navy) and Parks (green) each get their own cluster group, so a bubble always means
     "several of ONE kind here" and carries that kind's colour. Clustering only joins icons that really
     overlap at z16 and is switched off from z17, so the default z16 view stays as readable as before
     and every pin stays tappable once you zoom in. Accesses, restrooms and parking are z15+ minor layers
     with their own number/solo modes and are left alone. */
  var PLACE_CLUSTER_OFF_ZOOM = 17;
  function placeClusterGroup(tone) {
    return L.markerClusterGroup({
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      spiderfyOnMaxZoom: false,
      disableClusteringAtZoom: PLACE_CLUSTER_OFF_ZOOM,
      maxClusterRadius: function (z) { return z >= 16 ? 30 : z >= 14 ? 44 : 56; },
      animate: false,
      iconCreateFunction: function (cluster) {
        var n = cluster.getChildCount();
        var size = n >= 10 ? "md" : "sm";
        var px = size === "md" ? 40 : 34;
        return L.divIcon({
          className: "hb-divicon",
          html: '<div class="hb-cluster ' + tone + " " + size + '">' + n + "</div>",
          iconSize: [px, px],
          iconAnchor: [px / 2, px / 2]
        });
      }
    });
  }

  function addParks(fc) {
    var group = placeClusterGroup("green");
    var count = 0;
    fc.features.forEach(function (f) {
      var g = f.geometry;
      var p = f.properties || {};
      if (g && g.type === "LineString") {
        var line = L.polyline(g.coordinates.map(function (c) { return [c[1], c[0]]; }), {
          color: "#247a3c", weight: 4, dashArray: "10 8", opacity: 0.95, lineCap: "round"
        });
        var mid = firstPoint(g);
        var ll = L.latLng(mid[1], mid[0]);
        line.addTo(group);
        addSearchable("trail", "Parks & Fit Trail", f, line, ll);
        count += 1;
        return;
      }
      if (!g || g.type !== "Point") return;
      var ll = L.latLng(g.coordinates[1], g.coordinates[0]);
      var m = L.marker(ll, { icon: parkIcon(), title: p.map_label || p.name, keyboard: true, riseOnHover: true });
      m.addTo(group);
      m.__hbCluster = group;
      addSearchable("park", "Parks & Fit Trail", f, m, ll);
      if (p.id === "sailfish_park") { state.sailfishParkMarker = m; m.on("add", updateSailfishParkNudge); }
      count += 1;
    });
    group.addTo(state.map);
    state.layers.parks = group;
    setupSailfishParkNudge();
    return count;
  }

  /* Sailfish Park: its pin and the Sailfish Park Memory Mailbox pin (landmarks) are only ~20 m apart,
     and the OSM park polygon is small, so at z16-z17 the two 28 px icons overlap. From z16 up (not at
     z18, where they are already ~40 px apart) the park icon is drawn a little to the north, into the
     illustrated park green, so both pins show and can be tapped. Only the drawing moves: the marker's
     lat/lng, popup, tooltip and search still use the data point. Below z16 no nudge (whole-island zooms). */
  var SAILFISH_MAILBOX_LL = [-78.335802, 33.912825]; // landmarks.geojson mailbox_sailfish
  var SAILFISH_NUDGE_MIN_ZOOM = 16;
  var SAILFISH_NUDGE_TARGET_PX = 34;  // wanted centre-to-centre spacing on screen
  var SAILFISH_NUDGE_MAX_M = 80;      // never draw the park icon more than ~80 m north (shoreline)

  function setupSailfishParkNudge() {
    if (!state.sailfishParkMarker || state.sailfishNudgeHooked) return;
    state.sailfishNudgeHooked = true;
    state.map.on("zoomend", updateSailfishParkNudge);
    updateSailfishParkNudge();
  }

  function updateSailfishParkNudge() {
    var m = state.sailfishParkMarker;
    var el = m && m.getElement && m.getElement();
    if (!el) return;
    var dy = 0;
    var z = state.map.getZoom();
    if (z >= SAILFISH_NUDGE_MIN_ZOOM) {
      var a = state.map.project(m.getLatLng(), z);
      var b = state.map.project(L.latLng(SAILFISH_MAILBOX_LL[1], SAILFISH_MAILBOX_LL[0]), z);
      var dx = a.x - b.x, dyy = a.y - b.y;          // park icon centre relative to mailbox, screen px (y down)
      var sep = Math.sqrt(dx * dx + dyy * dyy);
      if (sep < SAILFISH_NUDGE_TARGET_PX) {
        var disc = SAILFISH_NUDGE_TARGET_PX * SAILFISH_NUDGE_TARGET_PX - dx * dx;
        if (disc > 0) dy = dyy + Math.sqrt(disc);    // move north (negative y) until spacing reaches target
        var mpp = 156543.03392 * Math.cos(m.getLatLng().lat * Math.PI / 180) / Math.pow(2, z);
        dy = Math.min(dy, SAILFISH_NUDGE_MAX_M / mpp);
        dy = Math.max(dy, 0);
      }
    }
    var inner = el.querySelector(".hb-marker");
    if (inner) inner.style.transform = dy > 0.5 ? "translateY(" + (-dy).toFixed(1) + "px)" : "";
    el.classList.toggle("hb-nudged-north", dy > 0.5);
  }

  function addLandmarks(fc) {
    var group = placeClusterGroup("navy");
    var count = 0;
    fc.features.forEach(function (f) {
      var g = f.geometry;
      if (!g || g.type !== "Point") return;
      var p = f.properties || {};
      var ll = L.latLng(g.coordinates[1], g.coordinates[0]);
      var m = L.marker(ll, { icon: landmarkIcon(p), title: p.map_label || p.name, keyboard: true, riseOnHover: true });
      m.addTo(group);
      m.__hbCluster = group;
      addSearchable("landmark", "Landmarks", f, m, ll);
      count += 1;
    });
    group.addTo(state.map);
    state.layers.landmarks = group;
    return count;
  }

  function addAccesses(fc) {
    var group = L.layerGroup();
    var count = 0;
    state.accessMarks = [];
    fc.features.forEach(function (f) {
      var g = f.geometry;
      if (!g || g.type !== "Point") return;
      var p = f.properties || {};
      var ll = L.latLng(g.coordinates[1], g.coordinates[0]);
      var num = officialPwLabel(p);
      var title = num || p.map_label || p.name || "Beach access";
      var m = L.marker(ll, { icon: accessIcon(p.ada), title: title, keyboard: true, riseOnHover: true });
      m.addTo(group);
      addSearchable("access", "Beach accesses", f, m, ll);
      state.accessMarks.push({
        marker: m,
        feature: f,
        origin: ll,
        beachLl: accessBeachLatLng(f)
      });
      count += 1;
    });
    group.addTo(state.map);
    state.layers.accesses = group;
    return count;
  }

  function addRestrooms(fc) {
    var group = L.layerGroup();
    var count = 0;
    fc.features.forEach(function (f) {
      var g = f.geometry;
      if (!g || g.type !== "Point") return;
      var p = f.properties || {};
      // Hard exclusions, in case a stale file is dropped in later.
      if (p.id === "rr_jordan_bridge" || p.id === "rr_131_jordan" || p.id === "rr_jordan_pavilion_merged") return;
      var lon = g.coordinates[0], lat = g.coordinates[1];
      if (Math.abs(lon - (-78.231778)) < 0.0003 && Math.abs(lat - 33.915826) < 0.0003) return;
      var ll = L.latLng(lat, lon);
      var m = L.marker(ll, { icon: restroomIcon(p), title: p.map_label || p.name, keyboard: true, riseOnHover: true });
      m.addTo(group);
      var kind = p.type === "porta_john" ? "porta_john" : "restroom";
      addSearchable(kind, "Public restrooms", f, m, ll);
      count += 1;
    });
    group.addTo(state.map);
    state.layers.restrooms = group;
    return count;
  }

  /* ----------------------------- businesses (numbered pins, as printed) ----------------------------- */
  var AREA_TITLE = {
    island: ["Holden Beach Island", "Bridge Area & Ocean Blvd"],
    causeway: ["Causeway (NC 130)", "Holden Beach Rd, mainland side of the bridge"],
    mainland: ["Mainland", "Stone Chimney Rd, Old Ferry, Clubhouse Dr"],
    supply: ["Supply (US 17 & NC 211)", "Around the Hardee's corner"]
  };
  var CAT_ORDER = ["Restaurants", "Seafood Markets", "Candy & Ice Cream", "Coffee, Sweets & Treats", "Shopping & Groceries", "Rentals & Water Sports",
                   "Fun & Attractions", "Realty & Vacation Rentals", "Real Estate", "Services & Lodging"];
  var CANDY_CAT = "Candy & Ice Cream";
  /* Saltwater-taffy berry + waffle cone: distinct from restaurant rust and shopping gold. */
  var CANDY_CONE = '<svg class="dir-cone" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 1.15A3.85 3.85 0 0 1 11.85 5c0 .9-.3 1.72-.8 2.35H4.95A3.85 3.85 0 0 1 4.15 5 3.85 3.85 0 0 1 8 1.15z"/><path fill="currentColor" d="M5.1 7.95h5.8L8 15.1 5.1 7.95z"/></svg>';
  function isCandyCat(c) { return c === CANDY_CAT; }
  function catHeadingHtml(c) {
    if (isCandyCat(c)) return '<div class="dir-cat cat-candy">' + CANDY_CONE + " " + escapeHtml(c) + "</div>";
    return '<div class="dir-cat">' + escapeHtml(c) + "</div>";
  }
  function catLabelHtml(c) {
    if (isCandyCat(c)) return '<span class="biz-cat-badge cat-candy">' + CANDY_CONE + " " + escapeHtml(c) + "</span>";
    return escapeHtml(c);
  }

  function pinIcon(num, hasDeal) {
    var n = String(num);
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-pin' + (n.length > 2 ? " n3" : "") + (hasDeal ? " has-deal" : "") + '">' + n + "</div>",
      iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -14]
    });
  }

  var CFG = window.HB_CONFIG || {};
  function claimHref(p) {
    var base = CFG.claimUrl || "claim.html";
    if (!p) return base;
    var q = "business=" + encodeURIComponent(p.name) + "&pin=" + encodeURIComponent(p.pin) + "&id=" + encodeURIComponent(p.id);
    return base + (base.indexOf("?") === -1 ? "?" : "&") + q;
  }
  function previewHref(p) {
    if (!p || !p.id) return "advertise/preview/";
    return "advertise/preview/?id=" + encodeURIComponent(p.id);
  }
  function telHref(phone) {
    var d = String(phone || "").replace(/[^0-9]/g, "");
    if (d.length === 10) d = "1" + d;
    return "tel:+" + d;
  }
  function photoUrl(u) { return /^(https?:\/\/|[\w][\w.\/-]*$)/i.test(u || "") ? u : ""; }
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }
  function bizDirUrl(p, fallback) {
    var tp = p.true_point || [fallback.lng, fallback.lat];
    var url = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(tp[1] + "," + tp[0]);
    var from = directionsOrigin();
    if (from) url += "&origin=" + encodeURIComponent(from.lat + "," + from.lng);
    return url;
  }

  function bizCardHtml(p, pin) {
    var ext = ' target="_blank" rel="noopener noreferrer"';
    var n = bizLvl(p);
    var h = '<li class="biz-card lvl-' + BIZ_LEVELS[n] + (n >= 2 ? " paid" : "") + (n >= 3 ? " premium" : "") + '"' + (p.id ? ' data-itin-key="b:' + escapeHtml(p.id) + '" data-itin-name="' + escapeHtml(p.name || "") + '" data-itin-type="' + escapeHtml(p.category || "Business") + '"' : "") + ">";
    if (n >= 2 && photoUrl(p.photo)) h += '<img class="biz-photo" src="' + escapeHtml(photoUrl(p.photo)) + '" alt="' + escapeHtml(p.name) + '" loading="lazy">';
    if (n >= 2 && safeUrl(p.logo)) h += '<img class="biz-logo" src="' + escapeHtml(p.logo) + '" alt="' + escapeHtml(p.name) + ' logo" loading="lazy">';
    h += "<b>" + escapeHtml(p.name) + (n >= 3 ? ' <span class="biz-premium">Premium</span>' : "") + "</b>";
    /* Free: name, pin, Call and Directions only. */
    if (n >= 1) h += "<span>" + catLabelHtml(p.category) + (p.address ? " • " + escapeHtml(p.address) : "") + "</span>";
    if (n >= 2 && p.description) h += '<p class="biz-desc">' + escapeHtml(p.description) + "</p>";
    if (n >= 2 && p.hours) h += '<p class="biz-hours"><span class="biz-hours-k">Hours</span> ' + escapeHtml(p.hours) + "</p>";
    h += '<div class="biz-actions">';
    if (bizHasDeal(p)) h += '<button type="button" class="biz-dealbtn" data-deal-open="' + escapeHtml(p.id) + '" aria-label="Open the deal from ' + escapeHtml(p.name) + '">' + DEAL_TAG_SVG + "Deal</button>";
    if (p.phone) h += '<a class="biz-btn call" href="' + telHref(p.phone) + '" aria-label="Call ' + escapeHtml(p.name) + '">Call ' + escapeHtml(p.phone) + "</a>";
    h += '<a class="biz-btn dirs" href="' + bizDirUrl(p, pin.latlng) + '"' + ext + ' aria-label="Directions to ' + escapeHtml(p.name) + '">Directions</a>';
    if (n >= 1 && safeUrl(p.website)) h += '<a class="biz-btn web" href="' + escapeHtml(p.website) + '"' + ext + ">Website</a>";
    if (n >= 2 && safeUrl(p.instagram)) h += '<a class="biz-btn web" href="' + escapeHtml(p.instagram) + '"' + ext + ">Instagram</a>";
    if (n >= 1 && safeUrl(p.facebook)) h += '<a class="biz-btn web" href="' + escapeHtml(p.facebook) + '"' + ext + ">Facebook</a>";
    h += "</div>";
    if (n >= 3) h += '<button type="button" class="biz-profile-btn" data-profile-open="' + escapeHtml(p.id) + '">See full profile</button>';
    if (n === 0) {
      h += '<details class="biz-own"><summary>Own this business?</summary><div class="biz-claim-row">';
      h += '<a class="biz-claim" href="' + escapeHtml(claimHref(p)) + '">Claim your listing</a>';
      h += '<a class="biz-sample" href="' + escapeHtml(previewHref(p)) + '">See your sample ad</a>';
      h += "</div></details>";
    }
    return h + "</li>";
  }

  function bizPopupHtml(pin) {
    var first = pin.items[0].props;
    var area = (AREA_TITLE[first.area] || [first.area])[0];
    var lis = premiumInCategory(pin.items, function (it) { return it.props; }).map(function (it) { return bizCardHtml(it.props, pin); }).join("");
    return '<div class="popup">'
      + '<div class="popup-kicker">Pin ' + pin.num + " • " + escapeHtml(area) + "</div>"
      + '<ul class="popup-biz">' + lis + "</ul></div>";
  }

  function addBusinesses(fc) {
    var group = L.markerClusterGroup({
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: CLUSTER_DISABLE_ZOOM,
      maxClusterRadius: 48,
      animate: false,
      iconCreateFunction: function (cluster) {
        var n = cluster.getChildCount();
        var size = n >= 20 ? "lg" : n >= 8 ? "md" : "sm";
        var px = size === "lg" ? 50 : size === "md" ? 42 : 36;
        return L.divIcon({
          className: "hb-divicon",
          html: '<div class="hb-cluster ' + size + '">' + n + "</div>",
          iconSize: [px, px],
          iconAnchor: [px / 2, px / 2]
        });
      }
    });
    var pins = {};
    fc.features.forEach(function (f) {
      var p = f.properties || {};
      var c = f.geometry.coordinates;
      if (!pins[p.pin]) pins[p.pin] = { num: p.pin, latlng: L.latLng(c[1], c[0]), items: [] };
      pins[p.pin].items.push({ props: p, feature: f });
    });
    state.pins = pins;
    Object.keys(pins).forEach(function (k) {
      var pin = pins[k];
      var names = pin.items.map(function (i) { return i.props.name; });
      var m = L.marker(pin.latlng, { icon: pinIcon(pin.num), title: pin.num + " " + names.join(" • "), keyboard: true, riseOnHover: true, zIndexOffset: 400 });
      m.bindPopup(function () { return bizPopupHtml(pin); }, { maxWidth: 340, autoPanPaddingTopLeft: L.point(12, 136), autoPanPaddingBottomRight: L.point(12, 24) });
      m.bindTooltip(pin.num + " • " + names.join(" • "), { className: "hb-tip", direction: "top", offset: [0, -14], opacity: 0.95 });
      m.addTo(group);
      pin.marker = m;
      pin.items.forEach(function (it) {
        var item = { kind: "business", layerName: "Business • pin " + pin.num, props: it.props, feature: it.feature, layer: m, latlng: pin.latlng, haystack: "" };
        item.haystack = (searchText(item) + " pin " + pin.num + " #" + pin.num).toLowerCase();
        state.features.push(item);
      });
    });
    /* Added in applyOverlayVisibility when the Businesses checkbox is on,
       so presets like Beach Information never flash numbered pins or clusters. */
    state.layers.business = group;
    state.layers.deals = L.layerGroup();
    refreshDeals();
    return fc.features.length;
  }

  /* ----------------------------- deals ----------------------------- */
  var DEAL_TAG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.4 11.6 12.4 2.6A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7c0 .5.2 1 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8zM6.5 8A1.5 1.5 0 1 1 6.5 5a1.5 1.5 0 0 1 0 3z"/></svg>';
  function bizHasDeal(p) { return !!(p && bizLvl(p) >= 2 && p.deal && window.HBDeal && window.HBDeal.active(p.deal)); }

  /* Businesses with a live deal (Featured, filled in, not past its end date). One row per business, in pin order; Premium deals move ahead only within their own category. */
  function dealBusinesses() {
    var out = [];
    (state.features || []).forEach(function (it) {
      if (it.kind !== "business" || !it.props || !bizHasDeal(it.props)) return;
      out.push({ id: it.props.id, props: it.props, pin: it.props.pin, latlng: it.latlng, headline: window.HBDeal.headline(it.props.deal).head });
    });
    out.sort(function (a, b) { return Number(a.pin) - Number(b.pin); });
    return premiumInCategory(out, function (d) { return d.props; });

  }

  /* Rebuild the Deals layer and the little deal tag on numbered pins. Runs at load and again when a day rolls over,
     so an expired deal disappears without any network call. */
  function refreshDeals() {
    if (!state.pins || !state.layers.deals) return;
    var layer = state.layers.deals;
    layer.clearLayers();
    var list = dealBusinesses();
    var byPin = {};
    list.forEach(function (d) { (byPin[d.pin] = byPin[d.pin] || []).push(d); });
    Object.keys(state.pins).forEach(function (k) {
      var pin = state.pins[k];
      var has = !!byPin[k];
      if (pin.marker && !!pin.hasDeal !== has) { pin.hasDeal = has; pin.marker.setIcon(pinIcon(pin.num, has)); }
      pin.dealMarker = null;
      if (!has) return;
      var n = String(pin.num);
      var m = L.marker(pin.latlng, {
        icon: L.divIcon({ className: "hb-divicon", html: '<div class="hb-deal-pin"><b>Deal</b><i>' + escapeHtml(n) + "</i></div>", iconSize: [46, 48], iconAnchor: [23, 46], popupAnchor: [0, -44] }),
        title: "Deal at " + n + " " + byPin[k].map(function (d) { return d.props.name; }).join(" • "), keyboard: true, riseOnHover: true, zIndexOffset: 700
      });
      m.bindPopup(function () { return bizPopupHtml(pin); }, { maxWidth: 340, autoPanPaddingTopLeft: L.point(12, 136), autoPanPaddingBottomRight: L.point(12, 24) });
      m.bindTooltip(n + " • " + byPin[k].map(function (d) { return d.props.name; }).join(" • ") + " — deal", { className: "hb-tip", direction: "top", offset: [0, -44], opacity: 0.95 });
      m.addTo(layer);
      pin.dealMarker = m;
    });
    var cnt = $("ly-deals-count");
    if (cnt) cnt.textContent = list.length ? "(" + list.length + ")" : "";
    state.dealCount = list.length;
    if (window.HBDeal) state.dealDay = window.HBDeal.todayET();
    if (state.ready) applyOverlayVisibility();
    try { if (window.HBRental && typeof window.HBRental.refresh === "function") window.HBRental.refresh(); } catch (e) { /* ignore */ }
  }

  function findBizById(id) {
    for (var i = 0; i < (state.features || []).length; i++) {
      var it = state.features[i];
      if (it.kind === "business" && it.props && it.props.id === id) return it;
    }
    return null;
  }

  /* The coupon: a clean full-screen card. Counting a VIEW uses the existing click beacon; nothing else is sent. */
  function openCoupon(id) {
    var it = findBizById(id);
    if (!it || !bizHasDeal(it.props) || !window.HBDeal) return false;
    var ov = $("deal-coupon");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "deal-coupon"; ov.className = "hbd-overlay"; ov.hidden = true;
      ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Deal");
      ov.addEventListener("click", function (e) { if (e.target === ov || e.target.closest("[data-deal-close]")) closeCoupon(); });
      document.body.appendChild(ov);
    }
    ov.innerHTML = '<div class="hbd-modal"><button type="button" class="hbd-close" data-deal-close aria-label="Close deal">\u00d7</button>'
      + window.HBDeal.couponHtml(it.props.deal, it.props.name) + '<button type="button" class="hbd-done" data-deal-close>Done</button></div>';
    ov.hidden = false;
    try { if (window.HBClicks) window.HBClicks.add("deal_view", id); } catch (e) { /* ignore */ }
    var c = ov.querySelector(".hbd-done"); if (c && c.focus) c.focus({ preventScroll: true });
    return true;
  }
  function closeCoupon() { var ov = $("deal-coupon"); if (ov) { ov.hidden = true; ov.innerHTML = ""; } }
  function couponOpen() { var ov = $("deal-coupon"); return !!(ov && !ov.hidden); }

  /* From the "Deals" list: fly to the pin, open its card, then show the coupon on top. */
  function openDealPin(id) {
    var it = findBizById(id);
    if (!it || !bizHasDeal(it.props) || !state.map) return;
    var pin = state.pins && state.pins[it.props.pin];
    if (!pin) return;
    prepareForTarget(pin.latlng);
    if ($("ly-deals")) $("ly-deals").checked = true;
    applyOverlayVisibility();
    var done = false;
    function show() {
      if (done) return; done = true;
      var m = pin.dealMarker || pin.marker;
      if (m && m.openPopup) m.openPopup();
      setTimeout(function () { openCoupon(id); }, 160);
    }
    state.map.once("moveend", function () { setTimeout(show, 60); });
    state.map.setView(pin.latlng, Math.max(state.map.getZoom(), 17), { animate: true });
    setTimeout(show, 900);
  }

  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-deal-open]");
    if (b) { e.preventDefault(); openCoupon(b.getAttribute("data-deal-open")); return; }
    var pb = e.target && e.target.closest && e.target.closest("[data-profile-open]");
    if (pb) { e.preventDefault(); openProfile(pb.getAttribute("data-profile-open")); }
  });

  /* Premium: full profile, a scrolling sheet built from the cached listing data (no extra request). */
  function openProfile(id) {
    var it = findBizById(id);
    if (!it || bizLvl(it.props) < 3) return false;
    var p = it.props, pin = state.pins && state.pins[p.pin];
    var ext = ' target="_blank" rel="noopener noreferrer"';
    var ov = $("biz-profile");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "biz-profile"; ov.className = "hbp-overlay"; ov.hidden = true;
      ov.setAttribute("data-biz-id", "");
      ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
      ov.addEventListener("click", function (e) { if (e.target === ov || e.target.closest("[data-profile-close]")) closeProfile(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !couponOpen()) closeProfile(); });
      document.body.appendChild(ov);
    }
    ov.setAttribute("aria-label", (p.name || "Business") + " profile");
    var pics = (p.gallery || []).slice(0, 6);
    if (!pics.length && photoUrl(p.photo)) pics = [p.photo];
    var h = '<div class="hbp-sheet"><button type="button" class="hbp-close" data-profile-close aria-label="Close profile">×</button>';
    if (pics.length) {
      h += '<div class="hbp-gallery' + (pics.length === 1 ? " one" : "") + '">' + pics.map(function (u, i) {
        return '<img src="' + escapeHtml(u) + '" alt="' + escapeHtml(p.name) + " photo " + (i + 1) + '"' + (i ? ' loading="lazy"' : "") + ">";
      }).join("") + "</div>";
      if (pics.length > 1) h += '<p class="hbp-swipe">Swipe for more photos (' + pics.length + ")</p>";
    }
    h += '<div class="hbp-body"><div class="hbp-head">';
    if (safeUrl(p.logo)) h += '<img class="hbp-logo" src="' + escapeHtml(p.logo) + '" alt="">';
    h += '<div><span class="biz-premium">Premium</span><h2 class="hbp-name">' + escapeHtml(p.name) + "</h2>"
      + '<p class="hbp-meta">' + (p.pin != null ? "Pin " + escapeHtml(String(p.pin)) + " • " : "") + catLabelHtml(p.category) + (p.address ? " • " + escapeHtml(p.address) : "") + "</p></div></div>";
    h += '<div class="hbp-actions">';
    if (bizHasDeal(p)) h += '<button type="button" class="biz-dealbtn" data-deal-open="' + escapeHtml(p.id) + '">' + DEAL_TAG_SVG + "Deal</button>";
    if (p.phone) h += '<a class="hbp-btn call" href="' + telHref(p.phone) + '">Call ' + escapeHtml(p.phone) + "</a>";
    if (pin) h += '<a class="biz-btn dirs hbp-btn" href="' + bizDirUrl(p, pin.latlng) + '"' + ext + ' aria-label="Directions to ' + escapeHtml(p.name) + '">Directions</a>';
    if (safeUrl(p.menu_url)) h += '<a class="hbp-btn web" href="' + escapeHtml(p.menu_url) + '"' + ext + ">Menu</a>";
    if (safeUrl(p.website)) h += '<a class="hbp-btn web" href="' + escapeHtml(p.website) + '"' + ext + ">Website</a>";
    if (safeUrl(p.facebook)) h += '<a class="hbp-btn web" href="' + escapeHtml(p.facebook) + '"' + ext + ">Facebook</a>";
    if (safeUrl(p.instagram)) h += '<a class="hbp-btn web" href="' + escapeHtml(p.instagram) + '"' + ext + ">Instagram</a>";
    h += "</div>";
    if (p.description) h += '<h3 class="hbp-h">About</h3><p class="hbp-text">' + escapeHtml(p.description) + "</p>";
    var svc = String(p.services || "").split(/\n+/).map(function (x) { return x.replace(/^[\s\u2022*-]+/, "").trim(); }).filter(Boolean);
    if (svc.length) h += '<h3 class="hbp-h">Services</h3><ul class="hbp-services">' + svc.map(function (x) { return "<li>" + escapeHtml(x) + "</li>"; }).join("") + "</ul>";
    if (p.hours) h += '<h3 class="hbp-h">Hours</h3><p class="hbp-text hbp-hours">' + escapeHtml(p.hours) + "</p>";
    h += '<button type="button" class="hbp-done" data-profile-close>Back to the map</button></div></div>';
    ov.innerHTML = h;
    ov.setAttribute("data-biz-id", id);
    try { if (window.HBClicks && window.HBClicks.bizAdd) window.HBClicks.bizAdd("biz_profile", id); } catch (e) { /* ignore */ }
    ov.hidden = false;
    ov.scrollTop = 0;
    document.documentElement.classList.add("hbp-lock");
    var c = ov.querySelector(".hbp-close"); if (c && c.focus) c.focus({ preventScroll: true });
    return true;
  }
  function closeProfile() {
    var ov = $("biz-profile");
    if (!ov || ov.hidden) return;
    ov.hidden = true; ov.innerHTML = "";
    document.documentElement.classList.remove("hbp-lock");
  }
  setInterval(function () {
    var d = window.HBDeal ? window.HBDeal.todayET() : "";
    if (d && state.dealDay && d !== state.dealDay) refreshDeals();
    state.dealDay = d;
  }, 120000);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || !window.HBDeal) return;
    var d = window.HBDeal.todayET();
    if (state.dealDay && d !== state.dealDay) refreshDeals();
    state.dealDay = d;
  });

  function parkingPopupOpts() {
    var bar = document.querySelector(".topbar");
    var top = 230;
    if (bar) top = Math.max(230, Math.round(bar.getBoundingClientRect().bottom + 16));
    return {
      maxWidth: 340,
      autoPanPaddingTopLeft: L.point(12, top),
      autoPanPaddingBottomRight: L.point(12, 96)
    };
  }

  function parkingCompactIcon(p) {
    var lot = p && p.placement === "off-street";
    var cls = "hb-parking compact" + (lot ? " lot" : "");
    if (p && p.location_quality === "uncertain") cls += " uncertain";
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="' + cls + '">P</div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -8]
    });
  }

  function parkingSpaceLabel(p) {
    var n = p && p.spaces;
    if (n == null || n === "") return null;
    var num = Number(n);
    if (!isFinite(num) || num < 0) return null;
    return String(Math.round(num));
  }

  function parkingCountIcon(p) {
    var label = parkingSpaceLabel(p) || "P";
    var lot = p && p.placement === "off-street";
    var cls = "hb-parking count" + (lot ? " lot" : "") + (label.length > 1 ? " wide" : "");
    if (p && p.location_quality === "uncertain") cls += " uncertain";
    var w = label.length > 1 ? 30 : 24;
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="' + cls + '">' + escapeHtml(label) + "</div>",
      iconSize: [w, 24],
      iconAnchor: [w / 2, 12],
      popupAnchor: [0, -12]
    });
  }

  function parkingPolyStyle(solo) {
    if (solo) {
      return { color: "#163a70", weight: 1.5, fillColor: "#1e40af", fillOpacity: 0.22, opacity: 1, className: "hb-parking-poly" };
    }
    return { color: "#163a70", weight: 0, fillColor: "#1e40af", fillOpacity: 0, opacity: 0, className: "hb-parking-poly", interactive: false };
  }

  var ADA_WHEELCHAIR = '<svg class="hb-ada-glyph" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="13.2" cy="4.1" r="2.15" fill="#fff"/><path fill="#fff" d="M9.1 7.15h5.2l1.55 4.15h2.15v1.85h-2.9l-.85-2.25-1.35 3.85H8.6v1.85h3.85c.2 2.85 2.55 5.1 5.45 5.1 3.05 0 5.55-2.5 5.55-5.55 0-2.15-1.25-4.05-3.05-4.95l-.7 1.95c1.1.65 1.85 1.85 1.85 3.15 0 2.05-1.65 3.7-3.7 3.7-2.05 0-3.7-1.65-3.7-3.7 0-.2 0-.4.05-.6L14.9 8.9h-2.15L11.15 13.1H8.2L9.1 7.15z"/></svg>';

  function adaCompactIcon(p) {
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-parking ada compact" title="ADA parking">' + ADA_WHEELCHAIR + "</div>",
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      popupAnchor: [0, -11]
    });
  }

  function adaCountIcon(p) {
    var n = officialHcCount(p);
    var label = n > 0 ? String(n) : "P";
    var wide = label.length > 1;
    var w = wide ? 40 : 34;
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-parking ada count' + (wide ? " wide" : "") + '">' + ADA_WHEELCHAIR + '<span>' + escapeHtml(label) + "</span></div>",
      iconSize: [w, 26],
      iconAnchor: [w / 2, 13],
      popupAnchor: [0, -13]
    });
  }

  function adaPolyStyle(solo) {
    if (solo) {
      return { color: "#163a70", weight: 1.5, fillColor: "#1e40af", fillOpacity: 0.22, opacity: 1, className: "hb-parking-poly ada" };
    }
    return { color: "#163a70", weight: 0, fillColor: "#1e40af", fillOpacity: 0, opacity: 0, className: "hb-parking-poly ada", interactive: false };
  }

  function addParking(fc) {
    var group = L.layerGroup();
    var n = 0;
    state.parkingMarks = [];
    var polyStyle = parkingPolyStyle(false);
    fc.features.forEach(function (f) {
      var p = f.properties || {};
      var c = p.center;
      var ll;
      if (c && c.length >= 2) ll = L.latLng(c[1], c[0]);
      else if (f.geometry && f.geometry.type === "Point") ll = L.latLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
      else return;
      var name = p.name || (p.zone ? "Zone " + p.zone : "Parking");
      var chips = [];
      if (p.kind) chips.push(p.kind);
      if (p.spaces_label) chips.push(p.spaces_label);
      else if (p.spaces) chips.push(p.spaces + " spaces");
      if (p.vehicle_label) chips.push(p.vehicle_label);
      if (p.side) chips.push(p.side);
      if (p.location_quality === "uncertain") chips.push("Location approximate");
      var html = function () {
        return window.HBParking.popupHtml({
          name: name,
          location: p.location || "",
          chips: chips,
          dirUrl: mapsDirUrl(ll.lat, ll.lng, "driving"),
          paidInfo: p.paid_zone !== false,
          kicker: p.paid_zone === false ? "Public parking" : undefined,
          sourceNote: p.paid_zone === false ? "Check posted signs." : "Zone info per Town of Holden Beach (May 2025 table); check posted signs."
        });
      };
      var opts = parkingPopupOpts();
      var poly = null;
      if (f.geometry && f.geometry.type !== "Point") {
        poly = L.geoJSON(f, { style: polyStyle, interactive: true });
        poly.bindPopup(html, opts);
        poly.addTo(group);
      }
      var m = L.marker(ll, { icon: parkingCompactIcon(p), title: name + (p.location ? " — " + p.location : ""), zIndexOffset: 200, keyboard: true, riseOnHover: true });
      m.bindPopup(html, opts);
      m.addTo(group);
      addSearchable("parking", "Parking • " + name, f, m, ll, { bindPopup: false });
      state.parkingMarks.push({ marker: m, poly: poly, props: p, feature: f });
      n += 1;
    });
    state.layers.parking = group;
    return n;
  }

  function addAdaParking(fc) {
    var group = L.layerGroup();
    var n = 0;
    state.adaMarks = [];
    var polyStyle = adaPolyStyle(false);
    fc.features.forEach(function (f) {
      var p = f.properties || {};
      var hc = officialHcCount(p);
      if (hc <= 0) return;
      var c = p.center;
      var ll;
      if (c && c.length >= 2) ll = L.latLng(c[1], c[0]);
      else if (f.geometry && f.geometry.type === "Point") ll = L.latLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
      else return;
      var name = p.name || (p.zone ? "Zone " + p.zone : "ADA parking");
      var chips = [];
      chips.push(hc === 1 ? "1 handicap space" : hc + " handicap spaces");
      if (p.kind) chips.push(p.kind);
      if (p.spaces && p.spaces !== hc) chips.push(p.spaces + " spaces total");
      if (p.vehicle_label) chips.push(p.vehicle_label);
      if (p.side) chips.push(p.side);
      var html = function () {
        return window.HBParking.popupHtml({
          name: name,
          location: p.location || "",
          chips: chips,
          ada: true,
          dirUrl: mapsDirUrl(ll.lat, ll.lng, "driving"),
          sourceNote: "Zone info per Town of Holden Beach (May 2025 table); check posted signs."
        });
      };
      var opts = parkingPopupOpts();
      var poly = null;
      if (f.geometry && f.geometry.type !== "Point") {
        poly = L.geoJSON(f, { style: polyStyle, interactive: true });
        poly.bindPopup(html, opts);
        poly.addTo(group);
      }
      var m = L.marker(ll, {
        icon: adaCompactIcon(p),
        title: name + " — " + (hc === 1 ? "1 handicap space" : hc + " handicap spaces"),
        zIndexOffset: 260,
        keyboard: true,
        riseOnHover: true
      });
      m.bindPopup(html, opts);
      m.addTo(group);
      state.adaMarks.push({ marker: m, poly: poly, props: p, feature: f });
      n += 1;
    });
    state.layers.adaParking = group;
    return n;
  }

  function nestSeasonYear(p, fallback) {
    var n = Number(p && p.season);
    if (isFinite(n) && n >= 2000) return n;
    return fallback || 0;
  }

  function isRetiredNest(p) {
    if (!p) return false;
    if (p.archived === true || p.archived === "true") return true;
    var status = String(p.status || "").trim().toLowerCase();
    return status === "boiled out / complete" || status === "inventory complete";
  }

  function activeTurtleSeason(fc) {
    var declared = Number(fc && fc.season);
    var max = 0;
    ((fc && fc.features) || []).forEach(function (f) {
      var y = nestSeasonYear(f && f.properties, 0);
      if (y > max) max = y;
    });
    if (isFinite(declared) && declared > max) return declared;
    return max || (isFinite(declared) ? declared : 0);
  }

  function isPublicTurtleNest(p, activeSeason) {
    if (isRetiredNest(p)) return false;
    var y = nestSeasonYear(p, activeSeason);
    if (activeSeason && y && y !== activeSeason) return false;
    return true;
  }

  function safeHttpUrl(raw) {
    var s = String(raw || "").trim().replace(/[\u0000-\u001F\u007F]/g, "");
    if (!s) return "";
    var lower = s.toLowerCase();
    if (/^(javascript|data|vbscript|file|about|blob):/.test(lower)) return "";
    if (/^\/\//.test(s)) s = "https:" + s;
    else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) s = "https://" + s;
    try {
      var u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      if (!u.hostname) return "";
      return u.href;
    } catch (e) {
      return "";
    }
  }

  function sponsorLineHtml(p) {
    var name = (p && p.sponsor) ? String(p.sponsor).trim() : "";
    if (!name) return "";
    var url = safeHttpUrl(p && p.sponsor_url);
    if (url) {
      return '<p class="popup-meta popup-sponsor">Sponsored by: <a href="'
        + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">'
        + escapeHtml(name) + "</a></p>";
    }
    return '<p class="popup-meta popup-sponsor">Sponsored by: ' + escapeHtml(name) + "</p>";
  }

  function turtlePatrolHtml() {
    return '<a class="popup-patrol" href="https://www.hbturtlewatch.org/" target="_blank" rel="noopener noreferrer">'
      + '<img src="assets/hbtwp-logo.png" width="103" height="28" alt="">'
      + "<span>Holden Beach Turtle Patrol</span></a>";
  }

  function nestNumber(p) {
    if (!p) return "";
    var n = p.nest != null ? p.nest : p.number;
    if (n == null || n === "") return "";
    return String(n);
  }

  function formatNestDate(iso) {
    if (!iso) return "";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00");
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function estHatchDate(p) {
    if (p && p.hatch_est) return p.hatch_est;
    var laid = p && p.laid;
    if (!laid) return "";
    var d = new Date(String(laid).slice(0, 10) + "T00:00:00");
    if (isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + 60);
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }

  var TURTLE_SVG = '<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">'
    + '<ellipse cx="7" cy="25" rx="5" ry="3" fill="#0e6b58" transform="rotate(-30 7 25)"/>'
    + '<ellipse cx="25" cy="25" rx="5" ry="3" fill="#0e6b58" transform="rotate(30 25 25)"/>'
    + '<ellipse cx="5" cy="13" rx="6.5" ry="3.2" fill="#14806c" transform="rotate(-20 5 13)"/>'
    + '<ellipse cx="27" cy="13" rx="6.5" ry="3.2" fill="#14806c" transform="rotate(20 27 13)"/>'
    + '<ellipse cx="16" cy="17" rx="8" ry="9.2" fill="#1a8f76" stroke="#f2e09c" stroke-width="1.25"/>'
    + '<path d="M16 10 v14 M10.5 14.5 h11 M10.2 19.5 h11.6" stroke="#0a5346" stroke-width="0.8" opacity=".4" fill="none"/>'
    + '<ellipse cx="16" cy="17" rx="4.6" ry="5.6" fill="none" stroke="#0a5346" stroke-width="0.7" opacity=".35"/>'
    + '<ellipse cx="16" cy="6.2" rx="3.1" ry="3.4" fill="#14806c" stroke="#0a5346" stroke-width="0.6"/>'
    + '<circle cx="14.9" cy="5.6" r="0.65" fill="#081528"/>'
    + '<circle cx="17.1" cy="5.6" r="0.65" fill="#081528"/>'
    + "</svg>";

  function turtleIcon(num) {
    var badge = num
      ? '<span class="hb-turtle-badge">' + escapeHtml(String(num)) + "</span>"
      : "";
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-turtle">' + TURTLE_SVG + badge + "</div>",
      iconSize: [34, 34],
      iconAnchor: [17, 18],
      popupAnchor: [0, -16]
    });
  }

  function turtlePopupHtml(p, ll) {
    var num = nestNumber(p);
    var title = num ? "Nest #" + num : (p.name || "Sea turtle nest");
    var laid = formatNestDate(p.laid);
    var hatch = formatNestDate(estHatchDate(p));
    var notes = p.notes || "";
    if (notes.length > 120) notes = notes.slice(0, 117) + "…";
    var walk = mapsDirUrl(ll.lat, ll.lng, "walking");
    var bike = mapsDirUrl(ll.lat, ll.lng, "bicycling");
    var bits = [];
    if (p.season) bits.push(String(p.season));
    if (laid) bits.push("Laid " + laid);
    if (hatch) bits.push("Hatch " + hatch);
    if (p.species) bits.push(p.species);
    var meta = bits.length
      ? '<p class="popup-meta">' + escapeHtml(bits.join(" · ")) + "</p>"
      : "";
    return '<div class="popup turtle-popup">'
      + turtlePatrolHtml()
      + '<div class="turtle-popup-body">'
      + "<h2>" + escapeHtml(title) + "</h2>"
      + (p.status ? '<div class="popup-status">' + escapeHtml(p.status) + "</div>" : "")
      + meta
      + sponsorLineHtml(p)
      + (notes ? '<p class="popup-notes">' + escapeHtml(notes) + "</p>" : "")
      + '<p class="popup-protect">Keep lights off at night. Stay clear of the nest.</p>'
      + (isVolunteerMode() ? '<p class="popup-volunteer"><a href="turtle-nests/">Add a nest</a></p>' : "")
      + "</div>"
      + '<div class="popup-dirs">'
      + '<a class="dir-btn walk" href="' + walk + '" target="_blank" rel="noopener noreferrer">Walk to</a>'
      + '<a class="dir-btn bike" href="' + bike + '" target="_blank" rel="noopener noreferrer">Bike to</a>'
      + "</div></div>";
  }

  function turtlePopupOpts() {
    var mobile = typeof window !== "undefined" && window.innerWidth <= 520;
    return {
      maxWidth: mobile ? 242 : 260,
      minWidth: 196,
      keepInView: false,
      className: "turtle-nest-popup",
      autoPanPaddingTopLeft: L.point(10, 120),
      autoPanPaddingBottomRight: L.point(10, 24)
    };
  }

  function addTurtles(fc) {
    var group = L.layerGroup();
    var n = 0;
    var features = (fc && fc.features) || [];
    var activeSeason = activeTurtleSeason(fc);
    state.turtleSeason = activeSeason;
    features.forEach(function (f) {
      var g = f && f.geometry;
      if (!g || g.type !== "Point" || !g.coordinates || g.coordinates.length < 2) return;
      var p = f.properties || {};
      if (!isPublicTurtleNest(p, activeSeason)) return;
      var ll = L.latLng(g.coordinates[1], g.coordinates[0]);
      var num = nestNumber(p);
      var name = num ? "Nest #" + num : (p.name || "Sea turtle nest");
      if (!p.name) p.name = name;
      var m = L.marker(ll, {
        icon: turtleIcon(num),
        title: name + (p.status ? " — " + p.status : ""),
        zIndexOffset: 280,
        keyboard: true,
        riseOnHover: true
      });
      m.bindPopup(function () { return turtlePopupHtml(p, ll); }, turtlePopupOpts());
      m.addTo(group);
      addSearchable("turtle", "Sea Turtle Nest", f, m, ll, { bindPopup: false });
      n += 1;
    });
    state.layers.turtles = group;
    state.turtleCount = n;
    return n;
  }

  function maybeEmptyTurtleToast() {
    if (isLayerChecked("ly-turtles") && !(state.turtleCount > 0)) {
      toast("No sea turtle nests recorded yet for this season.");
    }
  }

  function safetyStationId(p) {
    if (!p) return "";
    return String(p.station_id || p.id || "").trim();
  }

  function safetyIcon(id) {
    var badge = id
      ? '<span class="hb-safety-badge">' + escapeHtml(String(id)) + "</span>"
      : "";
    /* 22x28 teardrop matches other map pins more closely than the old 28x36 pin. */
    var svg = '<svg viewBox="0 0 32 40" width="22" height="28" aria-hidden="true">'
      + '<path d="M16 1c7.7 0 14 6.2 14 14 0 10.5-14 24-14 24S2 25.5 2 15C2 7.2 8.3 1 16 1z" fill="#d4452a" stroke="#fffbf4" stroke-width="1.8"/>'
      + '<rect x="13.1" y="8" width="5.8" height="16.2" rx="2.8" fill="#f4b942" stroke="#081528" stroke-width="0.7"/>'
      + "</svg>";
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-safety">' + svg + badge + "</div>",
      iconSize: [22, 28],
      iconAnchor: [11, 26],
      popupAnchor: [0, -24]
    });
  }

  function safetyPopupHtml(p, ll) {
    var id = safetyStationId(p);
    var title = id || p.name || "Beach Safety Station";
    var addr = p.address || "";
    var status = p.status || "";
    var notes = p.notes || "";
    if (notes.length > 280) notes = notes.slice(0, 277) + "…";
    var walk = mapsDirUrl(ll.lat, ll.lng, "walking");
    var bike = mapsDirUrl(ll.lat, ll.lng, "bicycling");
    return '<div class="popup safety-popup">'
      + '<div class="popup-kicker">Beach Safety Station</div>'
      + "<h2>" + escapeHtml(title) + "</h2>"
      + (addr ? '<p class="popup-addr">' + escapeHtml(addr) + "</p>" : "")
      + (status ? '<div class="popup-status">' + escapeHtml(status) + "</div>" : "")
      + (notes ? '<p class="popup-notes">' + escapeHtml(notes) + "</p>" : "")
      + '<div class="popup-911-row">'
      + '<p class="popup-911">THROW, DON’T GO — Call 911 and give this Station ID' + (id ? " (" + escapeHtml(id) + ")" : "") + ".</p>"
      + '<a class="popup-call-911" href="tel:911">Call 911</a>'
      + "</div>"
      + '<div class="popup-vfd"><p>Tri-Beach Volunteer Fire Department</p>'
      + '<a href="https://www.tribeachfire.com/safety-stations" target="_blank" rel="noopener noreferrer">About Beach Safety Stations</a></div>'
      + '<div class="popup-dirs">'
      + '<a class="dir-btn walk" href="' + walk + '" target="_blank" rel="noopener noreferrer">Walking directions</a>'
      + '<a class="dir-btn bike" href="' + bike + '" target="_blank" rel="noopener noreferrer">Biking directions</a>'
      + "</div>"
      + (isVolunteerMode() ? '<p class="popup-volunteer"><a href="safety-stations/">Log a safety station</a></p>' : "")
      + "</div>";
  }

  function addSafetyStations(fc) {
    var group = L.layerGroup();
    var n = 0;
    var features = (fc && fc.features) || [];
    features.forEach(function (f) {
      var g = f && f.geometry;
      if (!g || g.type !== "Point" || !g.coordinates || g.coordinates.length < 2) return;
      var p = f.properties || {};
      var ll = L.latLng(g.coordinates[1], g.coordinates[0]);
      var id = safetyStationId(p);
      var name = id ? "Beach Safety Station " + id : (p.name || "Beach Safety Station");
      if (!p.name) p.name = name;
      var m = L.marker(ll, {
        icon: safetyIcon(id),
        title: name + (p.status ? " — " + p.status : ""),
        zIndexOffset: 290,
        keyboard: true,
        riseOnHover: true
      });
      m.bindPopup(function () { return safetyPopupHtml(p, ll); }, { maxWidth: 340 });
      m.addTo(group);
      addSearchable("safety", "Beach Safety Station", f, m, ll, { bindPopup: false });
      n += 1;
    });
    state.layers.safety = group;
    state.safetyCount = n;
    return n;
  }

  function applySafetyLayerRow() {
    var row = $("ly-safety-row");
    var cb = $("ly-safety");
    if (!row || !cb) return;
    var has = state.safetyCount > 0;
    var volunteer = isVolunteerMode();
    row.hidden = !(has || volunteer);
    if (!state.layerPreset) cb.checked = !!has;
    else if (!has && volunteer) cb.checked = false;
  }

  /* ----------------------------- seashell spots ----------------------------- */
  var SHELL_SVG = '<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">'
    + '<path d="M16 4c2.4 3.2 3.6 6.4 3.8 9.2 2.6-1.6 5.6-2.2 8.2-1.6-1.2 3.4-3.6 6-6.8 7.4 2.2 1.8 3.4 4 3.6 6.6-3.2-.2-6-1.6-8-4-1.8 2.6-4.6 4-8 4 .2-2.6 1.4-4.8 3.6-6.6C9.2 17.6 6.8 15 5.6 11.6c2.6-.6 5.6 0 8.2 1.6C14 10.4 13.6 7.2 16 4z" fill="#f2e09c" stroke="#081528" stroke-width="1.25" stroke-linejoin="round"/>'
    + '<path d="M16 8.2c.4 2.6.4 5.2 0 7.8M10.6 12.4c1.8 1.4 3.6 2.4 5.4 3M21.4 12.4c-1.8 1.4-3.6 2.4-5.4 3M9.8 18.2C12 19 14 19.4 16 19.4M22.2 18.2C20 19 18 19.4 16 19.4" fill="none" stroke="#0a7080" stroke-width="0.85" stroke-linecap="round" opacity=".7"/>'
    + '<circle cx="16" cy="6.4" r="1.15" fill="#0a7080"/>'
    + "</svg>";

  function seashellsApiUrl(path) {
    var base = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "";
    return String(base).replace(/\/+$/, "") + (path || "/api/seashells");
  }

  function formatTideClock(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZoneName: "short"
    }).format(d);
  }

  function formatSpotted(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return "Spotted just now";
    if (mins === 1) return "Spotted 1 min ago";
    if (mins < 60) return "Spotted " + mins + " min ago";
    var hrs = Math.round(mins / 60);
    if (hrs === 1) return "Spotted 1 hour ago";
    if (hrs < 18) return "Spotted " + hrs + " hours ago";
    return "Spotted " + new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(d);
  }

  var TOOTH_SVG = '<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">'
    + '<path d="M16 2.6C17.2 9.6 21.4 16.2 27.6 21.4c.7.6.9 1.6.3 2.4-.7 1-1.9 1.4-3 .9-3.2-1.4-6.2-1.8-8.9-4-2.7 2.2-5.7 2.6-8.9 4-1.1.5-2.3.1-3-.9-.6-.8-.4-1.8.3-2.4C10.6 16.2 14.8 9.6 16 2.6z" fill="#3f4a55" stroke="#fffbf4" stroke-width="1.6" stroke-linejoin="round"/>'
    + '<path d="M16 8.6c.2 3.6 1.5 6.8 3.7 9.6M12.4 13.4c-.7 1.6-1.5 2.9-2.7 4.1" fill="none" stroke="#f2e09c" stroke-width="1.1" stroke-linecap="round" opacity=".8"/>'
    + '<path d="M6.5 22.6c3.2-1.1 6-1.3 9.5-.2 3.5-1.1 6.3-.9 9.5.2" fill="none" stroke="#0a7080" stroke-width="1.2" stroke-linecap="round"/>'
    + "</svg>";

  var SPOT_KINDS = {
    seashell: {
      kind: "seashell", label: "Seashell Locator", spot: "Seashell Spot", short: "Seashell",
      svg: SHELL_SVG, cb: "ly-seashells", countId: "ly-seashells-count", layerKey: "seashells", posted: "Seashell spot"
    },
    sharktooth: {
      kind: "sharktooth", label: "Shark\u2019s Tooth Locator", spot: "Shark\u2019s Tooth Spot", short: "Shark\u2019s Tooth",
      svg: TOOTH_SVG, cb: "ly-sharkteeth", countId: "ly-sharkteeth-count", layerKey: "sharkteeth", posted: "Shark\u2019s tooth spot"
    }
  };
  function spotKindOf(s) {
    var k = String((s && s.kind) || "").toLowerCase();
    return k === "sharktooth" ? "sharktooth" : "seashell";
  }

  function spotIcon(kind) {
    var def = SPOT_KINDS[kind] || SPOT_KINDS.seashell;
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-seashell hb-spot-' + def.kind + '">' + def.svg + "</div>",
      iconSize: [32, 32],
      iconAnchor: [16, 18],
      popupAnchor: [0, -16]
    });
  }

  function spotPopupHtml(spot, ll, kind) {
    var def = SPOT_KINDS[kind] || SPOT_KINDS.seashell;
    var spotted = formatSpotted(spot.created_at);
    var clears = formatTideClock(spot.expires_at);
    var walk = mapsDirUrl(ll.lat, ll.lng, "walking");
    var bike = mapsDirUrl(ll.lat, ll.lng, "bicycling");
    return '<div class="popup popup-seashell popup-' + def.kind + '">'
      + '<div class="popup-kicker">' + escapeHtml(def.label) + "</div>"
      + "<h2>" + escapeHtml(def.spot) + "</h2>"
      + (spotted ? '<p class="popup-meta">' + escapeHtml(spotted) + "</p>" : "")
      + (clears
        ? '<p class="popup-meta">Clears at next high tide · ' + escapeHtml(clears) + "</p>"
        : '<p class="popup-meta">Clears automatically at the next high tide</p>')
      + '<div class="popup-dirs">'
      + '<a class="dir-btn walk" href="' + walk + '" target="_blank" rel="noopener noreferrer">Walking directions</a>'
      + '<a class="dir-btn bike" href="' + bike + '" target="_blank" rel="noopener noreferrer">Biking directions</a>'
      + "</div></div>";
  }

  function updateSeashellCount(n, kind) {
    var def = SPOT_KINDS[kind || "seashell"];
    if ((kind || "seashell") === "seashell") state.seashellCount = n; else state.sharktoothCount = n;
    var el = $(def.countId);
    if (!el) return;
    el.textContent = n ? "(" + n + ")" : "";
  }

  /* Drop a spot from the map the moment it expires (no network call), then look again only on the slow live refresh. */
  function scheduleSeashellRefresh(spots) {
    if (state.seashellTimer) {
      clearTimeout(state.seashellTimer);
      state.seashellTimer = null;
    }
    var soonest = null;
    (spots || []).forEach(function (s) {
      var t = Date.parse(s.expires_at);
      if (isFinite(t) && t > Date.now()) {
        if (soonest == null || t < soonest) soonest = t;
      }
    });
    if (soonest == null) return;
    var wait = Math.max(15000, soonest - Date.now() + 1000);
    state.seashellTimer = setTimeout(function () { renderSeashells(spots); }, wait);
  }

  function refreshLive() {
    state.liveDue = false;
    return getMapData({ renew: true }).then(function (data) {
      applyLiveSeashells(data);
      applyLiveEvents(data);
      applyOverlayVisibility();
    }).catch(function () { liveProblem("down"); }).then(scheduleLiveRefresh);
  }

  function scheduleLiveRefresh() {
    clearTimeout(state.liveTimer);
    state.liveTimer = setTimeout(function () {
      if (document.hidden) { state.liveDue = true; return; }
      refreshLive();
    }, LIVE_REFRESH_MS);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden || !state.ready) return;
    if (state.liveDue || (state.liveAt && Date.now() - state.liveAt > LIVE_REFRESH_MS)) refreshLive();
  });

  function renderSeashells(spots) {
    ["seashells", "sharkteeth"].forEach(function (k) {
      if (state.layers[k] && state.map && state.map.hasLayer(state.layers[k])) state.map.removeLayer(state.layers[k]);
    });
    var groups = { seashell: L.layerGroup(), sharktooth: L.layerGroup() };
    var counts = { seashell: 0, sharktooth: 0 };
    state.spotItems = [];
    (spots || []).forEach(function (s) {
      if (!s || !isFinite(Number(s.lat)) || !isFinite(Number(s.lng))) return;
      /* Same expiry for every kind: gone at the next high tide after it was dropped. */
      if (s.expires_at && Date.parse(s.expires_at) <= Date.now()) return;
      var kind = spotKindOf(s);
      var def = SPOT_KINDS[kind];
      var ll = L.latLng(Number(s.lat), Number(s.lng));
      var m = L.marker(ll, {
        icon: spotIcon(kind),
        title: def.spot,
        zIndexOffset: 260,
        keyboard: true,
        riseOnHover: true
      });
      m.bindPopup(function () { return spotPopupHtml(s, ll, kind); }, { maxWidth: 340 });
      m.addTo(groups[kind]);
      counts[kind] += 1;
      state.spotItems.push({ kind: kind, id: s.id, latlng: ll, spot: s, marker: m });
    });
    state.layers.seashells = groups.seashell;
    state.layers.sharkteeth = groups.sharktooth;
    updateSeashellCount(counts.seashell, "seashell");
    updateSeashellCount(counts.sharktooth, "sharktooth");
    ["seashell", "sharktooth"].forEach(function (kind) {
      var def = SPOT_KINDS[kind];
      if (isLayerChecked(def.cb) && state.map) groups[kind].addTo(state.map);
    });
    scheduleSeashellRefresh(spots);
    notifySpotsChanged();
    return counts.seashell + counts.sharktooth;
  }

  function notifySpotsChanged() {
    try { if (window.HBRental && typeof window.HBRental.refresh === "function") window.HBRental.refresh(); } catch (e) { /* ignore */ }
  }

  /* Live (not yet expired) Seashell / Shark's Tooth spots for the Near You list. Only kinds whose layer is on are "selected". */
  function liveSpotList() {
    var now = Date.now();
    return (state.spotItems || []).filter(function (it) {
      return !(it.spot.expires_at && Date.parse(it.spot.expires_at) <= now);
    }).map(function (it) {
      var def = SPOT_KINDS[it.kind];
      return {
        kind: it.kind, id: it.id, latlng: it.latlng, marker: it.marker,
        created_at: it.spot.created_at, expires_at: it.spot.expires_at,
        selected: isLayerChecked(def.cb),
        ageText: formatSpotted(it.spot.created_at),
        clearsText: formatTideClock(it.spot.expires_at)
      };
    });
  }

  function openSpot(id) {
    var it = null;
    (state.spotItems || []).forEach(function (x) { if (x.id === id) it = x; });
    if (!it || !state.map) return;
    var def = SPOT_KINDS[it.kind];
    if ($(def.cb)) $(def.cb).checked = true;
    applyOverlayVisibility();
    var done = false;
    function show() { if (done) return; done = true; if (it.marker && it.marker.openPopup) it.marker.openPopup(); }
    state.map.once("moveend", function () { setTimeout(show, 60); });
    state.map.setView(it.latlng, Math.max(state.map.getZoom(), 16), { animate: true });
    setTimeout(show, 900);
  }

  function applyLiveSeashells(data) {
    var part = data && data.seashells;
    if (!part || !Array.isArray(part.spots)) throw new Error("no seashells");
    state.nextHighTide = part.next_high_tide || null;
    if (liveDegraded(data, "seashells")) liveProblem(part.spots.length ? "old" : "down");
    return renderSeashells(part.spots);
  }

  function loadSeashells(opts) {
    if (!mapDataUrl()) return Promise.resolve(0);
    return getMapData(opts).then(applyLiveSeashells).catch(function () {
      liveProblem("down");
      if (!state.layers.seashells) {
        state.layers.seashells = L.layerGroup();
        updateSeashellCount(0, "seashell");
      }
      if (!state.layers.sharkteeth) {
        state.layers.sharkteeth = L.layerGroup();
        updateSeashellCount(0, "sharktooth");
      }
      return 0;
    });
  }

  function setSeashellBannerPos() {
    var banner = $("seashell-pick-banner");
    var bar = document.querySelector(".topbar");
    if (!banner || !bar) return;
    var top = Math.ceil(bar.getBoundingClientRect().bottom) + 8;
    banner.style.setProperty("--seashell-banner-top", top + "px");
  }

  function cancelSeashellPick() {
    state.seashellPick = "";
    var banner = $("seashell-pick-banner");
    if (banner) banner.hidden = true;
    ["btn-drop-seashell", "btn-drop-sharktooth"].forEach(function (id) {
      if ($(id)) $(id).setAttribute("aria-pressed", "false");
    });
    if (state.map) {
      state.map.getContainer().classList.remove("seashell-picking");
      state.map.off("click", onSeashellMapClick);
    }
  }

  /* Layers fallback: kind is "seashell" or "sharktooth"; the next map tap drops that kind of spot. */
  function startSeashellPick(kind) {
    kind = kind === "sharktooth" ? "sharktooth" : "seashell";
    closeSpotChooser();
    if (state.seashellPick) cancelSeashellPick();
    state.seashellPick = kind;
    if ($("layer-panel")) $("layer-panel").hidden = true;
    if ($("btn-layers")) $("btn-layers").setAttribute("aria-expanded", "false");
    var banner = $("seashell-pick-banner");
    if (banner) {
      var p = $("seashell-pick-text");
      if (p) p.textContent = kind === "sharktooth"
        ? "Tap the beach where you found a shark\u2019s tooth (no notes needed \u2014 disappears at next high tide)"
        : "Tap the beach where you found shells (no notes needed \u2014 disappears at next high tide)";
      setSeashellBannerPos();
      banner.hidden = false;
    }
    var btn = $(kind === "sharktooth" ? "btn-drop-sharktooth" : "btn-drop-seashell");
    if (btn) btn.setAttribute("aria-pressed", "true");
    if (state.map) {
      state.map.getContainer().classList.add("seashell-picking");
      state.map.on("click", onSeashellMapClick);
    }
    var cbId = SPOT_KINDS[kind].cb;
    if ($(cbId)) $(cbId).checked = true;
    applyOverlayVisibility();
  }

  function onSeashellMapClick(e) {
    if (!state.seashellPick || !e || !e.latlng) return;
    if (e.originalEvent) {
      L.DomEvent.stop(e);
    }
    var kind = state.seashellPick;
    cancelSeashellPick();
    postSpot(e.latlng.lat, e.latlng.lng, kind);
  }

  /* One submit path for both the Layers drop and the press-and-hold drop. The Worker applies the same
     beach-bounds check, rate limit and next-high-tide expiry for every kind. */
  function postSpot(lat, lng, kind) {
    kind = kind === "sharktooth" ? "sharktooth" : "seashell";
    var def = SPOT_KINDS[kind];
    fetch(seashellsApiUrl("/api/seashells"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: lat, lng: lng, kind: kind })
    }).then(function (res) {
      return res.json().then(function (data) {
        return { res: res, data: data };
      }).catch(function () {
        return { res: res, data: null };
      });
    }).then(function (out) {
      var data = out.data || {};
      if (!out.res.ok || !data.ok || !data.spot) {
        toast(data.error || "Couldn't post that " + def.short.toLowerCase() + " spot. Please try again.");
        return;
      }
      return loadSeashells({ fresh: true }).then(function () {
        var ll = L.latLng(data.spot.lat, data.spot.lng);
        if ($(def.cb)) $(def.cb).checked = true;
        applyOverlayVisibility();
        var marker = null;
        (state.spotItems || []).forEach(function (it) {
          if (marker) return;
          if (Math.abs(it.latlng.lat - ll.lat) < 1e-6 && Math.abs(it.latlng.lng - ll.lng) < 1e-6) marker = it.marker;
        });
        if (state.map) state.map.setView(ll, Math.max(state.map.getZoom(), 16), { animate: true });
        if (marker && marker.openPopup) setTimeout(function () { marker.openPopup(); }, 250);
        var clock = formatTideClock(data.spot.expires_at);
        if (data.expires_reason === "fallback_12h") {
          toast(def.posted + " posted! Tide times were unavailable, so this pin will clear in about 12 hours.");
        } else if (clock) {
          toast(def.posted + " posted! Clears automatically at next high tide (" + clock + ").", 5000);
        } else {
          toast(def.posted + " posted! Clears automatically at the next high tide.");
        }
      });
    }).catch(function () {
      toast("Couldn't post the " + def.short.toLowerCase() + " spot. Check your connection and try again.");
    });
  }

  /* ---- Press-and-hold on the map: drop a spot ---- */
  var HOLD_MS = 600;
  var HOLD_SLOP_PX = 10;
  var holdMarker = null;
  var holdLatLng = null;
  var holdFiredAt = 0;

  function closeSpotChooser() {
    var box = $("spot-chooser");
    if (box) box.hidden = true;
    if (holdMarker && state.map) state.map.removeLayer(holdMarker);
    holdMarker = null;
    holdLatLng = null;
  }

  function openSpotChooser(latlng) {
    var box = $("spot-chooser");
    if (!box || !state.map) return;
    if (state.seashellPick) cancelSeashellPick();
    closeLayerPanel();
    closeSpotChooser();
    holdLatLng = latlng;
    holdFiredAt = Date.now();
    holdMarker = L.marker(latlng, {
      icon: L.divIcon({ className: "hb-divicon", html: '<div class="hb-spot-drop"></div>', iconSize: [28, 28], iconAnchor: [14, 14] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1200
    }).addTo(state.map);
    box.hidden = false;
    try { if (navigator.vibrate) navigator.vibrate(18); } catch (e) { /* ignore */ }
    var first = $("spot-choose-seashell");
    if (first && first.focus) { try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function chooseHeldSpot(kind) {
    var ll = holdLatLng;
    closeSpotChooser();
    if (!ll) return;
    postSpot(ll.lat, ll.lng, kind);
  }

  function setupLongPressDrop() {
    var map = state.map;
    if (!map) return;
    var el = map.getContainer();
    var timer = null;
    var start = null;
    var lastType = "mouse";

    function clearTimer() {
      if (timer) { clearTimeout(timer); timer = null; }
      start = null;
    }
    function skipTarget(t) {
      return !!(t && t.closest && t.closest(".leaflet-marker-icon, .leaflet-popup, .leaflet-control, .leaflet-tooltip, .spot-chooser, .seashell-pick-banner, a, button, input, select, textarea, label"));
    }
    function latlngAt(x, y) {
      var r = el.getBoundingClientRect();
      return map.containerPointToLatLng(L.point(x - r.left, y - r.top));
    }

    el.addEventListener("pointerdown", function (e) {
      lastType = e.pointerType || "mouse";
      if (e.isPrimary === false) { clearTimer(); return; } /* second finger: pinch-zoom */
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (state.seashellPick || skipTarget(e.target)) return;
      clearTimer();
      var x = e.clientX, y = e.clientY;
      start = { x: x, y: y };
      timer = setTimeout(function () {
        timer = null;
        if (!start) return;
        start = null;
        openSpotChooser(latlngAt(x, y));
      }, HOLD_MS);
    }, true);
    el.addEventListener("pointermove", function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (dx * dx + dy * dy > HOLD_SLOP_PX * HOLD_SLOP_PX) clearTimer(); /* finger/mouse moved: it's a pan, not a hold */
    }, true);
    function release() { clearTimer(); }
    el.addEventListener("pointerup", release, true);
    el.addEventListener("pointercancel", release, true);
    el.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") clearTimer(); }, true);
    ["dragstart", "movestart", "zoomstart"].forEach(function (ev) { map.on(ev, clearTimer); });
    window.addEventListener("blur", clearTimer);
    el.addEventListener("wheel", clearTimer, { passive: true });

    /* Suppress the browser's native long-press / right-click menu on the map. A desktop right-click opens the chooser too.
       On touch the 600 ms timer above does the work, so the native menu event is only swallowed. */
    el.addEventListener("contextmenu", function (e) {
      if (skipTarget(e.target)) return;
      e.preventDefault();
      if (state.seashellPick) return;
      if (lastType === "mouse" && Date.now() - holdFiredAt > 1000) {
        clearTimer();
        openSpotChooser(latlngAt(e.clientX, e.clientY));
      }
    }, true);

    /* The release of a hold can arrive as a click on the map; ignore it so it doesn't close the chooser. */
    map.on("click", function () {
      if (Date.now() - holdFiredAt < 700) return;
      closeSpotChooser();
    });
    var hk = { "spot-choose-seashell": "seashell", "spot-choose-sharktooth": "sharktooth" };
    Object.keys(hk).forEach(function (id) {
      if ($(id)) $(id).addEventListener("click", function () { chooseHeldSpot(hk[id]); });
    });
    if ($("spot-choose-cancel")) $("spot-choose-cancel").addEventListener("click", closeSpotChooser);
    if ($("spot-chooser")) {
      L.DomEvent.disableClickPropagation($("spot-chooser"));
    }
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeSpotChooser(); });
  }

  function setupSeashellUi() {
    var drop = $("btn-drop-seashell");
    var dropShark = $("btn-drop-sharktooth");
    var cancel = $("btn-seashell-cancel");
    [["btn-drop-seashell", "seashell"], ["btn-drop-sharktooth", "sharktooth"]].forEach(function (pair) {
      var b = $(pair[0]);
      if (!b) return;
      b.addEventListener("click", function () {
        if (state.seashellPick === pair[1]) cancelSeashellPick();
        else startSeashellPick(pair[1]);
      });
    });
    if (cancel) cancel.addEventListener("click", cancelSeashellPick);
    /* Same icons everywhere: layer rows and the chooser. */
    [["ly-ico-seashell", "seashell"], ["ly-ico-sharktooth", "sharktooth"], ["spot-ico-seashell", "seashell"], ["spot-ico-sharktooth", "sharktooth"]].forEach(function (pair) {
      if ($(pair[0])) $(pair[0]).innerHTML = SPOT_KINDS[pair[1]].svg;
    });
    window.addEventListener("resize", function () {
      if (state.seashellPick) setSeashellBannerPos();
    });
    setupLongPressDrop();
  }

  /* ----------------------------- navigate to a pin / place ----------------------------- */

  function isSupplyLatLng(ll) {
    return ILL_SUPPLY.pad(0.25).contains(ll);
  }

  function setIncludeSupply(on) {
    state.includeSupply = !!on;
    applyBase();
    if (state.map) {
      state.map.setMaxBounds(on ? VIEW_BOUNDS.pad(0.12) : MAIN_MAX_BOUNDS);
      if (on && state.map.getMinZoom() > MIN_ZOOM) state.map.setMinZoom(MIN_ZOOM);
    }
  }

  function prepareForTarget(ll) {
    if (isSupplyLatLng(ll)) setIncludeSupply(true);
  }

  function topbarPad() {
    var bar = document.querySelector(".topbar");
    var h = bar ? Math.ceil(bar.getBoundingClientRect().height) + 8 : 136;
    return L.point(16, h);
  }

  function goTo(latlng, zoom, marker, openPopup) {
    prepareForTarget(latlng);
    var z = Math.max(zoom || DEFAULT_ZOOM, MINOR_LAYER_MIN_ZOOM);
    function after() {
      applyOverlayVisibility();
      if (!(openPopup && marker && marker.openPopup)) return;
      var pg = marker.__hbCluster; // landmark / park markers can sit inside a place cluster
      if (pg && pg.hasLayer && pg.hasLayer(marker) && pg.zoomToShowLayer) {
        pg.zoomToShowLayer(marker, function () { marker.openPopup(latlng); });
      } else {
        marker.openPopup(latlng);
      }
    }
    var group = state.layers.business;
    if (marker && group && group.hasLayer && !group.hasLayer(marker) && marker.options && !marker.__hbCluster) {
      group.addLayer(marker);
    }
    var inCluster = marker && group && group.hasLayer && group.hasLayer(marker) && group.zoomToShowLayer;
    if (inCluster) {
      if (!state.map.hasLayer(group) && $("ly-business").checked) group.addTo(state.map);
      group.zoomToShowLayer(marker, after);
    } else {
      state.map.setView(latlng, Math.max(state.map.getZoom(), z), { animate: true });
      state.map.once("moveend", after);
      // If already on target, moveend may not fire.
      setTimeout(function () {
        if (state.map.getBounds().contains(latlng)) after();
      }, 900);
    }
  }

  /* ----------------------------- directory panel ----------------------------- */
  function setupDirectory(fc) {
    var panel = $("dir-panel"), list = $("dir-list"), filter = $("dir-filter"), catsEl = $("dir-cats");
    if ($("dir-claim-link")) $("dir-claim-link").href = claimHref(null);
    var rows = fc.features.map(function (f) { return f.properties; });
    var dirCatFilter = null;
    function renderCatPills() {
      if (!catsEl) return;
      var html = ['<button type="button" class="dir-cat-pill" data-cat="" aria-pressed="' + (dirCatFilter ? "false" : "true") + '">All</button>'];
      CAT_ORDER.forEach(function (c) {
        var on = dirCatFilter === c;
        var cls = "dir-cat-pill" + (isCandyCat(c) ? " cat-candy" : "");
        var label = isCandyCat(c) ? (CANDY_CONE + " " + escapeHtml(c)) : escapeHtml(c);
        html.push('<button type="button" class="' + cls + '" data-cat="' + escapeHtml(c) + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>");
      });
      catsEl.innerHTML = html.join("");
    }
    function presetCats() {
      var key = state.layerPreset;
      var preset = key ? LAYER_PRESETS[key] : null;
      return (preset && preset.cats) || null;
    }
    function setDirCatFilter(cat) {
      dirCatFilter = cat || null;
      renderCatPills();
      applyBusinessFilter(dirCatFilter ? [dirCatFilter] : presetCats());
    }
    function render(q) {
      q = (q || "").trim().toLowerCase().replace(/^#/, "");
      var isNum = /^\d+$/.test(q);
      var html = [];
      var total = 0;
      ["island", "causeway", "mainland", "supply"].forEach(function (a) {
        var inArea = rows.filter(function (p) { return p.area === a; }).filter(function (p) {
          if (dirCatFilter && p.category !== dirCatFilter) return false;
          if (state.businessFilter && state.businessFilter.indexOf(p.category) === -1) return false;
          if (!q) return true;
          if (isNum) return String(p.pin) === q || String(p.pin).indexOf(q) === 0;
          return p.name.toLowerCase().indexOf(q) !== -1 || (p.category || "").toLowerCase().indexOf(q) !== -1;
        });
        if (!inArea.length) return;
        html.push('<div class="dir-area">' + escapeHtml(AREA_TITLE[a][0]) + "<small>" + escapeHtml(AREA_TITLE[a][1]) + "</small></div>");
        CAT_ORDER.forEach(function (c) {
          var its = inArea.filter(function (p) { return p.category === c; });
          if (!its.length) return;
          its.sort(function (x, y) { return x.name.toLowerCase().localeCompare(y.name.toLowerCase()); });
          its = premiumInCategory(its); /* Premium first within this category, then A to Z */
          html.push(catHeadingHtml(c));
          its.forEach(function (p) {
            total += 1;
            html.push('<button type="button" class="dir-item" data-pin="' + p.pin + '"><span class="dir-num">' + p.pin + "</span><span>" + escapeHtml(p.name) + "</span></button>");
          });
        });
      });
      list.innerHTML = total ? html.join("") : '<div class="dir-empty">No businesses match “' + escapeHtml(q) + '”.</div>';
      return total;
    }
    renderCatPills();
    if (catsEl) {
      catsEl.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-cat]");
        if (!b) return;
        setDirCatFilter(b.getAttribute("data-cat") || "");
      });
    }
    render("");
    function open_() { panel.hidden = false; $("btn-dir").setAttribute("aria-expanded", "true"); $("layer-panel").hidden = true; }
    function close_() { panel.hidden = true; $("btn-dir").setAttribute("aria-expanded", "false"); }
    $("btn-dir").addEventListener("click", function () { if (panel.hidden) open_(); else close_(); });
    $("btn-dir-close").addEventListener("click", close_);
    filter.addEventListener("input", function () { render(filter.value); });
    list.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-pin]");
      if (!b) return;
      var pin = state.pins[b.getAttribute("data-pin")];
      if (!pin) return;
      close_();
      if (!state.map.hasLayer(state.layers.business)) { $("ly-business").checked = true; }
      goTo(pin.latlng, 17, pin.marker, true);
    });
    window.HBDirectory = {
      render: render,
      count: rows.length,
      resetCatFilter: function () {
        dirCatFilter = null;
        renderCatPills();
      }
    };
  }

  /* ----------------------------- search ----------------------------- */
  function setupSearch() {
    var input = $("search");
    var list = $("search-results");
    var clear = $("search-clear");

    function hide() { list.hidden = true; list.innerHTML = ""; if (window.HBSearchShare) window.HBSearchShare.cancel(); }

    /* ---- Share the result list (Dec 14 2026): picture + link, code loaded the first time results show ---- */
    var shareLib = null;
    function loadShareLib() {
      if (window.HBSearchShare) return Promise.resolve();
      if (!shareLib) shareLib = new Promise(function (res, rej) {
        var s = document.createElement("script");
        s.src = "js/search-share.js"; s.async = true;
        s.onload = function () { res(); };
        s.onerror = function () { shareLib = null; rej(new Error("share code did not load")); };
        document.head.appendChild(s);
      });
      return shareLib;
    }
    function shareRows(hits) {
      return hits.map(function (h) {
        var biz = h.kind === "business";
        return { pin: biz && h.props.pin != null ? h.props.pin : null, name: String(h.props.name || h.props.map_label || "Place"),
          phone: biz && h.props.phone ? String(h.props.phone) : "", sub: biz ? "" : String(h.layerName || "") };
      });
    }
    var SHARE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M18 16.1c-.8 0-1.5.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3c0 .2 0 .5.1.7L8 9.8C7.500 9.300 6.800 9 6 9c-1.700 0-3 1.300-3 3s1.300 3 3 3c.8 0 1.500-.3 2-.8l7.100 4.200c-.1.200-.1.400-.1.600 0 1.600 1.300 2.900 2.900 2.900s2.900-1.300 2.900-2.900-1.200-2.900-2.800-2.900z"/></svg>';

    function showResults(q) {
      var raw = q.trim();
      q = raw.toLowerCase();
      list._hits = [];
      if (q.length < 2 && !/^\d$/.test(q)) { hide(); return; }
      var words = q.split(/\s+/).filter(Boolean);
      var hits = [];
      // Category searches ("restrooms", "parks", "beach access") list that whole layer and nothing else.
      var CATS = [
        { re: /^(public )?(rest ?rooms?|bath ?rooms?|toilets?|porta[- ]?johns?|potties|potty)$/, kinds: ["restroom", "porta_john"] },
        { re: /^(public )?(parks?|parks? (and|&) (fit )?trails?|fit ?trails?)$/, kinds: ["park", "trail"] },
        { re: /^(beach )?(access(es)?|walkways?|beach accesses)$/, kinds: ["access"] },
        { re: /^landmarks?$/, kinds: ["landmark"] },
        { re: /^(memory )?mailboxes?$|^(holden )?golden (holden )?memory mailboxes?$/, kinds: ["landmark"], prop: "mailbox" },
        { re: /^(places?|activities|places? (and|&) activities)$/, kinds: ["park", "landmark"], prop: "places" },
        { re: /^restaurants?$/, kinds: ["business"], category: "Restaurants" },
        { re: /^(businesses|business|shops?|stores?)$/, kinds: ["business"] },
        { re: /^(sea )?turtles?( nests?)?$|^nests?$/, kinds: ["turtle"] }
      ];
      var cat = null;
      for (var c = 0; c < CATS.length; c++) { if (CATS[c].re.test(q)) { cat = CATS[c]; break; } }
      if (cat) {
        for (var k = 0; k < state.features.length; k++) {
          var feat = state.features[k];
          if (cat.kinds.indexOf(feat.kind) === -1) continue;
          if (cat.category && feat.props.category !== cat.category) continue;
          if (cat.prop === "mailbox" && feat.props.icon !== "mailbox" && feat.props.category !== "place") continue;
          if (cat.prop === "places") {
            var isPark = feat.kind === "park";
            var isMailbox = feat.kind === "landmark" && (feat.props.icon === "mailbox" || feat.props.category === "place");
            if (!isPark && !isMailbox) continue;
          }
          hits.push(feat);
        }
        words = [];
      }
      for (var i = 0; !cat && i < state.features.length; i++) {
        var item = state.features[i];
        var ok = true;
        for (var w = 0; w < words.length; w++) {
          if (item.haystack.indexOf(words[w]) === -1) { ok = false; break; }
        }
        if (ok) hits.push(item);
      }
      hits.sort(function (a, b) {
        var an = (a.props.name || "").toLowerCase();
        var bn = (b.props.name || "").toLowerCase();
        var ap = an.indexOf(q) === 0 ? 0 : 1;
        var bp = bn.indexOf(q) === 0 ? 0 : 1;
        return ap - bp || an.localeCompare(bn);
      });
      if (/^#?\d+$/.test(q)) {
        var num = Number(q.replace("#", ""));
        hits = state.features.filter(function (it) { return it.kind === "business" && it.props.pin === num; });
      }
      /* Premium first only among its own category; non-business results never move. */
      hits = premiumInCategory(hits, function (it) { return it.kind === "business" ? it.props : null; });
      hits = hits.slice(0, 40);
      /* Dec 27, 2026: a street address typed in the main search ("296 ocean blvd w", "105 durham") offers the rental
         address lookup instead of a dead-end "No matches". */
      var addrQ = streetAddressQuery(raw);
      list._addr = addrQ;
      if (!hits.length) {
        list._hits = [];
        list._q = raw;
        list.innerHTML = addrQ
          ? rentalLookupRow(raw)
          : '<li class="search-empty">No matches for “' + escapeHtml(q) + '”</li>';
        list.hidden = false;
        return;
      }
      list.innerHTML = hits.map(function (item, idx) {
        var name = (item.kind === "business" ? item.props.pin + " • " : "") + (item.props.name || item.props.map_label || "Place");
        var addr = item.props.address || "";
        return '<li><button type="button" role="option" data-i="' + idx + '">'
          + '<div><div class="search-kicker">' + escapeHtml(item.layerName) + "</div>"
          + '<div class="search-title">' + escapeHtml(name) + "</div>"
          + (addr ? '<div class="search-sub">' + escapeHtml(addr) + "</div>" : "")
          + "</div></button></li>";
      }).join("");
      list._hits = hits;
      list._q = raw;
      list._rows = shareRows(hits);
      list.insertAdjacentHTML("afterbegin", '<li class="search-share-row" role="presentation"><span class="search-count">' + hits.length + (hits.length === 1 ? " result" : " results") + '</span>'
        + '<button type="button" class="search-share-btn" data-share="1">' + SHARE_ICON + ' Share</button></li>');
      /* Address-like query that also matched places (for example businesses on that street): still offer the rental lookup. */
      if (addrQ) list.insertAdjacentHTML("beforeend", rentalLookupRow(raw));
      list.hidden = false;
      loadShareLib().then(function () { if (list._q === raw) window.HBSearchShare.update(raw, list._rows); }, function () { /* the Share button copies the link instead */ });
    }

    /* Street-address-like: house number (optionally a letter or a range) followed by a street name. */
    var ADDRESS_RE = /^\s*\d+[a-zA-Z]?(?:-\d+)?\s+[a-zA-Z]{2,}/;
    function streetAddressQuery(raw) {
      raw = String(raw || "").replace(/\s+/g, " ").trim();
      return raw.length <= 80 && ADDRESS_RE.test(raw) ? raw : "";
    }
    function rentalLookupRow(raw) {
      return '<li class="search-rental-row"><button type="button" role="option" data-rental-lookup="1">'
        + '<div><div class="search-kicker">Beach rental</div>'
        + '<div class="search-title">Look up rental address: ' + escapeHtml(raw) + "</div>"
        + '<div class="search-sub">Find nearest beach access, parking &amp; distance</div>'
        + "</div></button></li>";
    }
    function runRentalLookup(addr) {
      hide();
      try { input.blur(); } catch (er) { /* ignore */ }
      if (window.HBRental && window.HBRental.lookup) { window.HBRental.lookup(addr); return; }
      /* Fallback if an older rental script is cached: open the panel, fill the address and submit its form. */
      if (window.HBRental && window.HBRental.open) window.HBRental.open();
      var rin = $("rental-address"), form = $("rental-form");
      if (rin) rin.value = addr;
      if (form) {
        if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    }
    function hasExactMatch(raw) {
      var q = String(raw || "").replace(/\s+/g, " ").trim().toLowerCase();
      return (list._hits || []).some(function (it) {
        var n = String(it.props.name || it.props.map_label || "").replace(/\s+/g, " ").trim().toLowerCase();
        return n === q;
      });
    }

    function openItem(item) {
      hide();
      input.blur();
      var layerId = {
        park: "parks", trail: "parks", landmark: "landmarks",
        access: "accesses", restroom: "restrooms", porta_john: "restrooms", business: "business",
        parking: "parking", turtle: "turtles", seashell: "seashells", safety: "safety"
      }[item.kind];
      if (layerId) {
        var cb = { parks: "ly-parks", landmarks: "ly-landmarks", accesses: "ly-accesses", restrooms: "ly-restrooms", business: "ly-business", parking: "ly-parking", turtles: "ly-turtles", seashells: "ly-seashells", safety: "ly-safety", events: "ly-events" }[layerId];
        if (cb) $(cb).checked = true;
      }
      goTo(item.latlng, item.kind === "business" ? 17 : 16, item.layer, true);
    }

    input.addEventListener("input", function () {
      clear.hidden = !input.value;
      showResults(input.value);
    });
    /* Enter / the phone keyboard's Search key on a street address runs the rental lookup, unless a result is named
       exactly what was typed. Other searches keep their current Enter behavior (nothing happens). */
    var lastEnterLookup = 0;
    function enterLookup(e) {
      if (e.isComposing || e.keyCode === 229) return;
      var addr = streetAddressQuery(input.value);
      if (!addr) return;
      if (list.hidden || list._q !== input.value.trim()) showResults(input.value);
      if (hasExactMatch(addr)) return;
      e.preventDefault();
      /* Android can send both Enter and a "search" event for one press: run the lookup once. */
      var now = Date.now();
      if (now - lastEnterLookup < 800) return;
      lastEnterLookup = now;
      runRentalLookup(addr);
    }
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.keyCode === 13) enterLookup(e);
    });
    input.addEventListener("search", function (e) {
      /* Some Android keyboards fire "search" (and clear on the native x); only act while there is text. */
      if (input.value.trim()) enterLookup(e);
    });
    input.addEventListener("focus", function () {
      if (input.value.trim().length >= 2) showResults(input.value);
    });
    clear.addEventListener("click", function () { input.value = ""; clear.hidden = true; hide(); input.focus(); });
    list.addEventListener("mousedown", function (e) { if (e.target.closest(".search-share-row")) e.preventDefault(); }); /* keep the keyboard from jumping mid-tap */
    list.addEventListener("click", function (e) {
      var sb = e.target.closest("button[data-share]");
      if (!sb) return;
      var q = list._q, rows = list._rows;
      if (!q || !rows || !rows.length) return;
      try { input.blur(); } catch (er) { /* ignore */ }
      if (window.HBSearchShare) { window.HBSearchShare.share(q, rows); return; }
      loadShareLib().then(function () { window.HBSearchShare.share(q, rows); },
        function () { toast("Sharing is not available right now."); });
    });
    list.addEventListener("click", function (e) {
      var rb = e.target.closest("button[data-rental-lookup]");
      if (rb) { runRentalLookup(list._addr || input.value.trim()); return; }
      var btn = e.target.closest("button[data-i]");
      if (!btn) return;
      var item = (list._hits || [])[Number(btn.getAttribute("data-i"))];
      if (item) openItem(item);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        hide();
        closeLayerPanel();
        $("dir-panel").hidden = true;
        if (window.HBRental && window.HBRental.close) window.HBRental.close();
        if (state.seashellPick) cancelSeashellPick();
      }
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".search-wrap")) hide();
    });

    /* Shared link: /?q=rentals (any term, from a /s/<term>/ share page or a plain /?q= link) fills the search box and
       shows the same list. The map data is loaded here, so "No matches" can only appear for a real miss. Text the visitor
       typed (or cleared) before the data arrived wins over the link. */
    var early = window.HBSearchEarly;
    if (early) early.ready = true;
    var dq = queryParam("q");
    var startQ = dq && dq.length <= 80 ? dq : "";
    if (early && early.typed != null) startQ = early.cleared ? "" : early.typed;
    if (startQ) {
      input.value = startQ; clear.hidden = false; showResults(startQ);
    } else if (early && (dq || early.cleared)) {
      input.value = ""; clear.hidden = true; hide();
    }

    // Expose for tests
    window.HBSearch = { run: function (q) { showResults(q); return (list._hits || []).map(function (i) { return i.props.id || i.props.name; }); }, openItem: openItem };
  }


  function eventIsPast(ev) {
    var end = ev && (ev.end || ev.start);
    if (!end) return false;
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end + "T23:59:59-05:00" : end;
    var t = Date.parse(iso);
    return !isNaN(t) && t < Date.now();
  }

  function eventIcon() {
    /* Events pin option A (calendar icon), picked by Keith on Dec 14, 2026. Inline SVG stays crisp on high-DPI phones.
       The marker box is 44x44 so the tap target is at least 44 px; the drawn pin stays 36 px, centered. */
    var svg = '<svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true" focusable="false">'
      + '<circle cx="18" cy="18" r="16.5" fill="#d65440" stroke="#f2e09c" stroke-width="3"/>'
      + '<rect x="9" y="10" width="18" height="17" rx="2" fill="#fffbf4"/>'
      + '<path d="M11 10h14a2 2 0 0 1 2 2v2.5H9V12a2 2 0 0 1 2-2z" fill="#12304b"/>'
      + '<rect x="12" y="7.5" width="2" height="4.5" rx="1" fill="#f2e09c"/>'
      + '<rect x="22" y="7.5" width="2" height="4.5" rx="1" fill="#f2e09c"/>'
      + '<rect x="12" y="17.5" width="2.6" height="2.4" rx="0.6" fill="#d65440"/>'
      + '<rect x="17.2" y="17.5" width="2.6" height="2.4" rx="0.6" fill="#d65440"/>'
      + '<rect x="22.4" y="17.5" width="2.6" height="2.4" rx="0.6" fill="#d65440"/>'
      + '<rect x="12" y="22.1" width="2.6" height="2.4" rx="0.6" fill="#d65440"/>'
      + '<rect x="17.2" y="22.1" width="2.6" height="2.4" rx="0.6" fill="#0b5d7a"/>'
      + '<rect x="22.4" y="22.1" width="2.6" height="2.4" rx="0.6" fill="#d65440"/>'
      + '</svg>';
    return L.divIcon({
      className: "hb-divicon hb-event-icon",
      html: '<div class="hb-event-pin hb-event-pin-cal" title="Event">' + svg + "</div>",
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      popupAnchor: [0, -18]
    });
  }

  function eventPopup(ev) {
    var tag = ev.source === "happenings" ? '<div class="event-source-tag">Holden Beach Happenings</div>' : "";
    var when = ev.whenLabel ? "<p>" + escapeHtml(ev.whenLabel) + "</p>" : "";
    var loc = ev.location ? "<p>" + escapeHtml(ev.location) + "</p>" : "";
    var fb = ev.facebookUrl ? '<a class="popup-fb-link" href="' + escapeHtml(ev.facebookUrl) + '" target="_blank" rel="noopener">View on Facebook</a>' : "";
    var pimg = ev.imageUrl ? ev.imageUrl : (ev.imageKind && /^[a-z]+$/.test(ev.imageKind) ? "assets/event-defaults/" + ev.imageKind + ".svg" : "");
    var picture = pimg ? '<img src="' + escapeHtml(pimg) + '" alt="" loading="lazy" style="display:block;width:100%;max-height:120px;object-fit:cover;border-radius:8px;margin:0 0 8px">' : "";
    return '<div class="popup"' + (ev.id ? ' data-itin-key="e:' + escapeHtml(ev.id) + '" data-itin-name="' + escapeHtml(ev.title || "Event") + '" data-itin-type="Event"' : "") + '><div class="popup-kicker">Event</div>' + picture + tag + "<h2>" +
      escapeHtml(ev.title || "Event") + "</h2>" + (window.HBSignup ? window.HBSignup.badgeHtml(ev) : "") + when + loc + fb + "</div>";
  }

  function hasEventCoords(ev) {
    return !!ev && ev.lat !== null && ev.lat !== undefined && ev.lat !== "" && ev.lng !== null && ev.lng !== undefined && ev.lng !== "" && isFinite(Number(ev.lat)) && isFinite(Number(ev.lng));
  }

  /* Upcoming events with coordinates, from the events the map already loaded (no extra request).
     Past events are dropped here too, so a page left open overnight stays current. */
  function upcomingEvents() {
    var out = [], group = state.layers.events;
    if (group && group.eachLayer) group.eachLayer(function (m) {
      var ev = m._hbEvent;
      if (!ev || eventIsPast(ev) || !hasEventCoords(ev)) return;
      out.push({ id: String(ev.id || ""), title: ev.title || "Event", whenLabel: ev.whenLabel || "", start: ev.start || "", allDay: !!ev.allDay, latlng: m.getLatLng(), marker: m });
    });
    out.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    return out;
  }

  function focusEventMarker(marker) {
    var group = state.layers.events, ll = marker.getLatLng();
    if ($("ly-events") && !$("ly-events").checked) { $("ly-events").checked = true; }
    if (group && state.map && !state.map.hasLayer(group)) group.addTo(state.map);
    prepareForTarget(ll);
    state.map.stop();
    state.map.setView(ll, Math.max(state.map.getZoom(), 17), { animate: false });
    state.viewMode = "bridge";
    updateViewButton();
    applyOverlayVisibility();
    setTimeout(function () {
      try { marker.openPopup(); } catch (e) { /* popup optional */ }
    }, 250);
  }

  /* Tapping an event in the Near You list: same result as "Show on the map". */
  function openEventById(id) {
    var hit = null;
    upcomingEvents().forEach(function (e) { if (!hit && e.id === String(id)) hit = e; });
    if (hit) focusEventMarker(hit.marker);
    return !!hit;
  }

  function eventPinSvg() {
    var html = eventIcon().options.html;
    var i = html.indexOf("<svg");
    return i < 0 ? "" : html.slice(i, html.lastIndexOf("</svg>") + 6);
  }

  function applyLiveEvents(data) {
    var part = data && data.events;
    if (!part || !Array.isArray(part.events)) throw new Error("no events");
    if (liveDegraded(data, "events")) liveProblem(part.events.length ? "old" : "down");
    var group = L.layerGroup();
    var count = 0;
    part.events.forEach(function (ev) {
      if (ev.status && ev.status !== "published") return;
      if (eventIsPast(ev)) return;
      if (!hasEventCoords(ev)) return;
      var m = L.marker([ev.lat, ev.lng], { icon: eventIcon(), zIndexOffset: 900, title: ev.title || "Event", riseOnHover: true });
      m.bindPopup(eventPopup(ev), { maxWidth: 280, className: "event-popup" });
      m._hbEvent = ev;
      group.addLayer(m);
      count += 1;
    });
    if (state.layers.events && state.map && state.map.hasLayer(state.layers.events)) {
      state.map.removeLayer(state.layers.events);
    }
    state.layers.events = group;
    state.eventCount = count;
    var el = $("ly-events-count");
    if (el) el.textContent = count ? "(" + count + ")" : "";
    if (isLayerChecked("ly-events") && state.map) group.addTo(state.map);
    try { if (window.HBRental && typeof window.HBRental.refresh === "function") window.HBRental.refresh(); } catch (e) { /* list optional */ }
  }

  function loadEvents() {
    if (!mapDataUrl()) return Promise.resolve();
    return getMapData().then(applyLiveEvents).catch(function () {
      liveProblem("down");
      if (!state.layers.events) state.layers.events = L.layerGroup();
    });
  }

  /* "Show on the map" on the Events page: ?layers=events&event=<id>&elat=<lat>&elng=<lng>.
     Centers and zooms on the event, makes sure its pin is on the map, and opens its popup. */
  function openEventFromQuery() {
    var id = queryParam("event");
    var qlat = queryParam("elat"), qlng = queryParam("elng");
    var hasQ = qlat !== "" && qlng !== "" && isFinite(Number(qlat)) && isFinite(Number(qlng));
    if (!id && !hasQ) {
      /* Older links used #zoom/lat/lng with the slashes encoded (%2F), which the hash reader did not recognise. */
      var oh = /^#(\d{1,2})%2F(-?\d+\.\d+)%2F(-?\d+\.\d+)$/i.exec(location.hash || "");
      if (!oh || queryLayers() !== "events") return;
      qlat = oh[2]; qlng = oh[3]; hasQ = true;
    }
    var group = state.layers.events, marker = null;
    if (group && group.eachLayer) {
      group.eachLayer(function (m) {
        if (marker || !m._hbEvent) return;
        var ev = m._hbEvent;
        if (id && String(ev.id) === id) marker = m;
        else if (!id && hasQ && Math.abs(Number(ev.lat) - Number(qlat)) < 1e-5 && Math.abs(Number(ev.lng) - Number(qlng)) < 1e-5) marker = m;
      });
      if (!marker && id && hasQ) {
        group.eachLayer(function (m) {
          var ev = m._hbEvent;
          if (!marker && ev && Math.abs(Number(ev.lat) - Number(qlat)) < 1e-5 && Math.abs(Number(ev.lng) - Number(qlng)) < 1e-5) marker = m;
        });
      }
    }
    var ll = marker ? marker.getLatLng() : (hasQ ? L.latLng(Number(qlat), Number(qlng)) : null);
    if (!ll) return;
    if (!marker) {
      marker = L.marker(ll, { icon: eventIcon(), zIndexOffset: 900, title: "Event" });
      (group || L.layerGroup().addTo(state.map)).addLayer(marker);
    }
    focusEventMarker(marker);
  }

  /* ----------------------------- locate ----------------------------- */
  function setupLocate() {
    var btn = $("btn-locate");
    var locating = false;
    function onFound(latlng, accuracy) {
      locating = false;
      state.userLatLng = latlng;
      try { window.HBTrack && HBTrack.open(latlng.lat, latlng.lng); } catch (e) { /* ignore */ }
      btn.classList.remove("locating");
      btn.classList.add("active");
      if (!state.locMarker) {
        state.locMarker = L.marker(latlng, {
          icon: L.divIcon({ className: "", html: '<div class="hb-loc-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
          zIndexOffset: 1000, interactive: false, keyboard: false
        }).addTo(state.map);
      } else {
        state.locMarker.setLatLng(latlng);
      }
      var acc = Math.max(accuracy || 0, 12);
      if (!state.locCircle) {
        state.locCircle = L.circle(latlng, { radius: acc, color: "#1a73e8", weight: 1, fillColor: "#1a73e8", fillOpacity: 0.12, interactive: false }).addTo(state.map);
      } else {
        state.locCircle.setLatLng(latlng).setRadius(acc);
      }
      if (!VIEW_BOUNDS.pad(0.15).contains(latlng)) {
        toast("Your location is outside the Holden Beach map area.");
      } else {
        if (isSupplyLatLng(latlng)) setIncludeSupply(true);
        state.map.stop();
        state.map.setView(latlng, Math.max(state.map.getZoom(), 16), { animate: false });
      }
    }
    function onError(e) {
      locating = false;
      btn.classList.remove("locating");
      var msg = "Could not read your location.";
      if (e && e.code === 1) msg = "Location permission was denied. Turn on Location for this site in your browser settings.";
      if (e && e.code === 2) msg = "Your location is currently unavailable. Check that Location is on.";
      if (e && e.code === 3) msg = "Location request timed out. Try again.";
      toast(msg);
    }
    function getPos(highAcc, timeout, maxAge) {
      return new Promise(function (resolve, reject) {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: !!highAcc, timeout: timeout, maximumAge: maxAge
        });
      });
    }
    btn.addEventListener("click", function () {
      if (locating) return;
      if (!navigator.geolocation) { toast("This browser cannot share your location."); return; }
      locating = true;
      btn.classList.add("locating");
      getPos(true, 8000, 30000).then(function (pos) {
        onFound(L.latLng(pos.coords.latitude, pos.coords.longitude), pos.coords.accuracy);
      }).catch(function (err) {
        if (err && err.code === 1) { onError(err); return; }
        /* Indoor Android fallback: retry with quicker Wi-Fi/network fix */
        getPos(false, 10000, 60000).then(function (pos) {
          onFound(L.latLng(pos.coords.latitude, pos.coords.longitude), pos.coords.accuracy);
        }).catch(onError);
      });
    });
  }

  /* ---- Map key: small "Key" button above the zoom buttons; opens a compact card (preview) ---- */
  function setupMapKey(map) {
    var Key = L.Control.extend({
      options: { position: "bottomleft" },
      onAdd: function () {
        var box = L.DomUtil.create("div", "hb-key");
        box.innerHTML =
          '<button type="button" class="hb-key-btn" aria-expanded="false" aria-controls="hb-key-card">Key</button>'
          + '<div class="hb-key-card" id="hb-key-card" hidden role="group" aria-label="Map key">'
          + '<div class="hb-key-row"><span class="key-sw pin">12</span><span><b>Numbered pins</b> businesses, same numbers as the printed map</span></div>'
          + '<div class="hb-key-row"><span class="key-sw navy"></span><span><b>Navy</b> landmarks &amp; civic</span></div>'
          + '<div class="hb-key-row"><span class="key-sw green"></span><span><b>Green</b> parks &amp; trails</span></div>'
          + '<div class="hb-key-row"><span class="key-sw blue">P</span><span><b>Blue P</b> parking</span></div>'
          + '<div class="hb-key-row"><span class="key-sw teal"></span><span><b>Turquoise</b> beach accesses &amp; restrooms</span></div>'
          + '<div class="hb-key-row"><span class="hb-cluster navy sm">3</span><span><b>Bubble with a number</b> several close together. Tap it to zoom in.</span></div>'
          + "</div>";
        var btn = box.querySelector(".hb-key-btn"), card = box.querySelector(".hb-key-card");
        function setOpen(open) { card.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false"); btn.classList.toggle("on", open); map.getContainer().classList.toggle("key-open", open); }
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.disableScrollPropagation(box);
        btn.addEventListener("click", function () { setOpen(card.hidden); });
        map.on("click movestart", function () { setOpen(false); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
        return box;
      }
    });
    new Key().addTo(map);
    if (window.HBColors) window.HBColors.mountControl(map);
  }

  /* ----------------------------- layers panel ----------------------------- */
  function applyOverlayVisibility() {
    if (!state.map) return;
    var z = state.map.getZoom();
    function vis(layer, id, minZ) {
      if (!layer || !$(id)) return;
      var want = $(id).checked && (minZ == null || z >= minZ);
      if (want && !state.map.hasLayer(layer)) layer.addTo(state.map);
      if (!want && state.map.hasLayer(layer)) state.map.removeLayer(layer);
    }
    var relaxMinor = state.layerPreset === "beach" || state.layerPreset === "parking"
      || state.layerPreset === "ada"
      || accessNumbersMode() || parkingCountsMode() || adaCountsMode();
    vis(state.layers.business, "ly-business", null);
    vis(state.layers.parks, "ly-parks", null);
    vis(state.layers.landmarks, "ly-landmarks", null);
    vis(state.layers.accesses, "ly-accesses", relaxMinor ? null : MINOR_LAYER_MIN_ZOOM);
    vis(state.layers.restrooms, "ly-restrooms", relaxMinor ? null : MINOR_LAYER_MIN_ZOOM);
    vis(state.layers.parking, "ly-parking", relaxMinor ? null : MINOR_LAYER_MIN_ZOOM);
    vis(state.layers.adaParking, "ly-ada-parking", relaxMinor ? null : MINOR_LAYER_MIN_ZOOM);
    vis(state.layers.turtles, "ly-turtles", null);
    vis(state.layers.seashells, "ly-seashells", null);
    vis(state.layers.sharkteeth, "ly-sharkteeth", null);
    vis(state.layers.events, "ly-events", null);
    vis(state.layers.deals, "ly-deals", null);
    /* Same threshold as parking: hide at Whole Island, show from z15 (beach strand). */
    vis(state.layers.safety, "ly-safety", MINOR_LAYER_MIN_ZOOM);
    applyMarkerModes();
  }

  function closeLayerPanel() {
    var panel = $("layer-panel");
    if (!panel) return;
    panel.hidden = true;
    if ($("btn-layers")) $("btn-layers").setAttribute("aria-expanded", "false");
  }

  function setupLayerPanel() {
    var panel = $("layer-panel");
    var btn = $("btn-layers");
    function toggle() {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) $("dir-panel").hidden = true;
      btn.setAttribute("aria-expanded", panel.hidden ? "false" : "true");
    }
    btn.addEventListener("click", toggle);
    $("btn-layers-close").addEventListener("click", function () { closeLayerPanel(); });
    /* Outside-tap and Escape closing for the layer menu (and every other window)
       is handled by the shared helper in js/dismiss.js. */

    $("ly-streets").addEventListener("change", applyBase);
    $("bm-illustrated").addEventListener("change", applyBase);
    $("bm-plain").addEventListener("change", applyBase);
    ["ly-business", "ly-parking", "ly-ada-parking", "ly-parks", "ly-landmarks", "ly-accesses", "ly-restrooms", "ly-turtles", "ly-seashells", "ly-sharkteeth", "ly-safety", "ly-events", "ly-deals"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("change", function () { applyOverlayVisibility(); if (id === "ly-seashells" || id === "ly-sharkteeth" || id === "ly-deals") notifySpotsChanged(); });
    });
    if ($("ly-turtles")) {
      $("ly-turtles").addEventListener("change", maybeEmptyTurtleToast);
    }
    applyVolunteerUi();
    state.map.on("zoomend", applyOverlayVisibility);
  }

  /* ----------------------------- boot ----------------------------- */
  function applyBase() {
    var ill = $("bm-illustrated").checked;
    var names = $("ly-streets").checked;
    var t = state.tiles, map = state.map;
    function on(l, yes) { if (!l) return; if (yes && !map.hasLayer(l)) l.addTo(map); if (!yes && map.hasLayer(l)) map.removeLayer(l); }
    on(t.streets, !ill && names);
    on(t.base, !ill && !names);
    on(t.backdrop, ill); on(t.backdropPlain, !ill); on(t.illWide, ill); on(t.ill, ill); on(t.ill18, ill); on(t.ill18fire, ill); on(t.ill18pier, ill); on(t.names, ill && names);
    // Supply art sits far north of the island; only show it when a Supply listing is opened,
    // so the whole-island phone view is not a floating inset on empty paper.
    on(t.illSupply, ill && state.includeSupply);
    map.getContainer().classList.toggle("illustrated", ill);
    try { localStorage.setItem("hb-basemap", ill ? "illustrated" : "plain"); } catch (e) { /* private mode */ }
  }

  /* Map colors (js/map-colors.js): the illustrated art folder for the visitor's palette ("tiles/illustrated" for the default). */
  function artDir(dir) { return window.HBColors ? window.HBColors.tileDir(dir) : "tiles/" + dir; }
  function illLayer(z18, bounds, dir) {
    return L.tileLayer(artDir(dir || "illustrated") + "/{z}/{x}/{y}.webp", {
      minZoom: z18 ? 18 : MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      minNativeZoom: z18 ? 18 : 11,
      maxNativeZoom: z18 ? 18 : 17,
      bounds: bounds || (z18 ? ILL_Z18 : ILL_MAIN),
      noWrap: true,
      errorTileUrl: "tiles/clear.png",
      zIndex: z18 ? 3 : 2,
      attribution: 'Illustrated map: The Holden Beach Family Map • Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, Brunswick County GIS'
    });
  }

  /* Land / ocean backdrop under the illustrated art. The art is a rotated rectangle whose outer ~48 px is alpha-feathered
     (tiles/illustrated, see feather_edges.py), so what shows through the feather is this layer: mainland-tan north of the
     shoreline (the art's north, west and east edges are all on land), and the container's ocean teal (#66a6a5, identical
     to the art's water) south of it. Result: no visible card edge when zoomed out. Line is in z13 world pixels. */
  var BACKDROP_LAND = "231,215,191";
  var BACKDROP_LINE = [[591942, 838391], [592872, 838361]]; // shoreline through the art's west and east edges
  function backdropLayer(landRgb) {
    var Backdrop = L.GridLayer.extend({
      createTile: function (coords) {
        var land = landRgb || (window.HBColors ? window.HBColors.current().land : BACKDROP_LAND);
        var c = document.createElement("canvas"), size = this.getTileSize();
        c.width = size.x; c.height = size.y;
        var g = c.getContext("2d");
        var k = Math.pow(2, 13 - coords.z); // z13 world px per this-zoom px
        var x0 = BACKDROP_LINE[0][0], y0 = BACKDROP_LINE[0][1];
        var slope = (BACKDROP_LINE[1][1] - y0) / (BACKDROP_LINE[1][0] - x0);
        var half = 20; // soft shoreline half-width, screen px
        for (var i = 0; i < size.x; i += 4) {
          var yl = (y0 + slope * ((coords.x * size.x + i) * k - x0)) / k - coords.y * size.y; // shoreline row inside this tile
          if (yl + half <= 0) continue;
          var grad = g.createLinearGradient(0, yl - half, 0, yl + half);
          grad.addColorStop(0, "rgba(" + land + ",1)");
          grad.addColorStop(1, "rgba(" + land + ",0)");
          g.fillStyle = yl - half >= size.y ? "rgba(" + land + ",1)" : grad;
          g.fillRect(i, 0, 4, size.y);
        }
        return c;
      }
    });
    return new Backdrop({ zIndex: 0, tileSize: 256, minZoom: 0, maxZoom: MAX_ZOOM + 2, updateWhenZooming: false, keepBuffer: 2 });
  }

  function tileLayer(kind) {
    return L.tileLayer("tiles/" + kind + "/{z}/{x}/{y}.png", {
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      maxNativeZoom: 16,
      bounds: ILL_WIDE,
      noWrap: true,
      errorTileUrl: "tiles/empty.png",
      attribution: 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    });
  }

  function positionZoom() {
    if (state.map) state.map.invalidateSize();
  }

  /* On phones the top UI stack (header, search, Beach Brief, Near You chip)
     covers a Leaflet popup that opens above its pin, and the card cannot be
     scrolled to reveal the hidden title. Present every pin card as a bottom
     sheet instead. Desktop popups stay as they are.

     Position the sheet with the visual viewport (not 100vh / layout bottom).
     On Android Chrome the URL bar and system/tool bars make innerHeight and
     100dvh taller than the visible area, so a bottom:0 sheet sits off-screen
     and its content cannot be scrolled (there is no overflow inside the sheet).
     Isolate touch events so Leaflet cannot swallow swipes on the card. */
  var SHEET_MQ = "(max-width: 720px)";

  function isPhoneSheet() {
    return typeof window !== "undefined" && window.matchMedia && window.matchMedia(SHEET_MQ).matches;
  }

  function topUiBottom() {
    var bar = document.querySelector(".topbar");
    return bar ? Math.ceil(bar.getBoundingClientRect().bottom) : 136;
  }

  function visualViewportRect() {
    var vv = window.visualViewport;
    if (vv && isFinite(vv.height) && vv.height > 50) {
      return {
        top: vv.offsetTop || 0,
        left: vv.offsetLeft || 0,
        width: vv.width,
        height: vv.height
      };
    }
    return {
      top: 0,
      left: 0,
      width: window.innerWidth || document.documentElement.clientWidth || 0,
      height: window.innerHeight || document.documentElement.clientHeight || 0
    };
  }

  function popupSheetEls() {
    return {
      sheet: $("popup-sheet"),
      body: $("popup-sheet-body"),
      close: $("popup-sheet-close")
    };
  }

  var sheetState = { popup: null, dragging: false, viewportBound: false };

  function hidePopupSheet() {
    var els = popupSheetEls();
    if (!els.sheet) return;
    els.sheet.hidden = true;
    els.sheet.style.transform = "";
    els.sheet.style.transition = "";
    els.sheet.style.bottom = "";
    els.sheet.style.top = "";
    els.sheet.style.left = "";
    els.sheet.style.width = "";
    els.sheet.style.maxHeight = "";
    document.body.classList.remove("hb-sheet-open");
    if (els.body) els.body.innerHTML = "";
    var p = sheetState.popup;
    sheetState.popup = null;
    sheetState.dragging = false;
    if (p && p._container) L.DomUtil.removeClass(p._container, "hb-popup-hidden");
  }

  function closePopupSheet() {
    var p = sheetState.popup;
    if (p && p.close) p.close();
    else {
      hidePopupSheet();
      if (state.map) state.map.closePopup();
    }
  }

  /* Pin the sheet inside the visible area: bottom aligns to the visual
     viewport bottom (layout innerHeight minus visual bottom), max-height is
     70% of the visible height but never under the top UI. */
  function layoutPopupSheet() {
    var els = popupSheetEls();
    var sheet = els.sheet;
    if (!sheet || sheet.hidden || !isPhoneSheet()) return;
    if (sheetState.dragging) return;
    var vis = visualViewportRect();
    var layoutH = window.innerHeight || document.documentElement.clientHeight || vis.height;
    var bottomGap = Math.max(0, Math.round(layoutH - vis.top - vis.height));
    var barBottom = topUiBottom();
    var topClear = Math.max(8, Math.round(barBottom - vis.top) + 8);
    var maxH = Math.round(Math.min(vis.height * 0.7, vis.height - topClear - 8));
    if (!isFinite(maxH) || maxH < 160) {
      maxH = Math.max(120, Math.round(vis.height - topClear - 8));
    }
    sheet.style.position = "fixed";
    sheet.style.left = Math.round(vis.left) + "px";
    sheet.style.width = Math.round(vis.width) + "px";
    sheet.style.right = "auto";
    sheet.style.top = "auto";
    sheet.style.bottom = bottomGap + "px";
    sheet.style.maxHeight = maxH + "px";
    sheet.style.setProperty("--sheet-top", topClear + "px");
    sheet.style.transform = "";
  }

  function panPinAboveSheet(popup, sheet) {
    if (!popup || !popup._latlng || !state.map || !sheet) return;
    var map = state.map;
    var mapRect = map.getContainer().getBoundingClientRect();
    var sheetRect = sheet.getBoundingClientRect();
    var padTop = topUiBottom() + 12;
    var yMin = padTop - mapRect.top;
    var yMax = sheetRect.top - mapRect.top - 12;
    var mid = (yMax - yMin < 48) ? yMin + 24 : (yMin + yMax) / 2;
    var pt = map.latLngToContainerPoint(popup._latlng);
    if (pt.y < yMin || pt.y > yMax) {
      map.panBy([0, pt.y - mid], { animate: true });
    }
  }

  function showPopupSheet(popup) {
    var els = popupSheetEls();
    if (!els.sheet || !els.body || !popup) return;
    var html = popup._contentNode ? popup._contentNode.innerHTML : "";
    if (!html) return;
    els.body.innerHTML = html;
    els.body.scrollTop = 0;
    els.sheet.style.transition = "";
    var heading = els.body.querySelector("h2, .popup-kicker, b");
    if (heading && heading.textContent) {
      els.sheet.setAttribute("aria-label", heading.textContent.replace(/\s+/g, " ").trim());
    } else {
      els.sheet.setAttribute("aria-label", "Place details");
    }
    els.sheet.hidden = false;
    document.body.classList.add("hb-sheet-open");
    sheetState.popup = popup;
    sheetState.dragging = false;
    if (popup._container) L.DomUtil.addClass(popup._container, "hb-popup-hidden");
    if (popup.options) {
      popup.options.autoPan = false;
      popup.options.keepInView = false;
    }
    layoutPopupSheet();
    requestAnimationFrame(function () {
      layoutPopupSheet();
      requestAnimationFrame(function () {
        layoutPopupSheet();
        panPinAboveSheet(popup, els.sheet);
      });
    });
  }

  function presentOpenPopup(popup) {
    if (!popup) return;
    allowMapGesturesThroughPopup(popup);
    if (isPhoneSheet()) showPopupSheet(popup);
    else {
      hidePopupSheet();
      if (popup._container) L.DomUtil.removeClass(popup._container, "hb-popup-hidden");
      setTimeout(function () { keepPopupClear(popup); }, 320);
    }
  }

  function onSheetViewportChange() {
    if (!sheetState.popup || !isPhoneSheet()) return;
    layoutPopupSheet();
  }

  function bindPopupSheet() {
    var els = popupSheetEls();
    if (!els.sheet || els.sheet._hbBound) return;
    els.sheet._hbBound = true;

    var startY = 0, startX = 0, startScroll = 0, tracking = false, dragging = false;
    var handle = els.sheet.querySelector(".popup-sheet-handle");
    var head = els.sheet.querySelector(".popup-sheet-head");

    function isFromChrome(el) {
      return !!(el && el.closest && el.closest(".popup-sheet-close, a, button, input, textarea, select, label"));
    }
    function isFromHandle(el) {
      return !!(head && el && (el === head || head.contains(el) || (handle && (el === handle || handle.contains(el)))));
    }

    /* Swipe listeners run in capture on the sheet itself, registered before
       stopPropagation, so they still fire. */
    els.sheet.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { tracking = false; return; }
      if (isFromChrome(e.target)) { tracking = false; return; }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startScroll = els.body ? els.body.scrollTop : 0;
      tracking = true;
      dragging = false;
      els.sheet.style.transition = "none";
    }, { capture: true, passive: true });

    els.sheet.addEventListener("touchmove", function (e) {
      if (!tracking || e.touches.length !== 1) return;
      var dy = e.touches[0].clientY - startY;
      var dx = e.touches[0].clientX - startX;
      var atTop = !els.body || (startScroll <= 0 && els.body.scrollTop <= 0);
      var fromHandle = isFromHandle(e.target);
      /* Swipe down to close from the handle, or from the body when already
         scrolled to the top. Swipe up is native overflow scroll. */
      if ((fromHandle || atTop) && dy > 10 && Math.abs(dy) > Math.abs(dx)) {
        dragging = true;
        sheetState.dragging = true;
        els.sheet.style.transform = "translateY(" + dy + "px)";
        if (e.cancelable) e.preventDefault();
      }
    }, { capture: true, passive: false });

    function endSwipe(e) {
      if (!tracking) return;
      tracking = false;
      var touch = e.changedTouches && e.changedTouches[0];
      var dy = touch ? touch.clientY - startY : 0;
      els.sheet.style.transition = "transform 0.2s ease";
      if (dragging && dy > 80) {
        els.sheet.style.transform = "translateY(100%)";
        sheetState.dragging = false;
        setTimeout(closePopupSheet, 180);
      } else {
        els.sheet.style.transform = "";
        sheetState.dragging = false;
      }
      dragging = false;
    }
    els.sheet.addEventListener("touchend", endSwipe, { capture: true });
    els.sheet.addEventListener("touchcancel", endSwipe, { capture: true });

    /* Keep Leaflet (and any document-level map handlers) from seeing
       touches that start on the sheet, so the card can scroll and swipe. */
    ["touchstart", "touchmove", "touchend", "touchcancel",
      "pointerdown", "pointermove", "pointerup", "pointercancel",
      "mousedown", "mousemove", "mouseup", "wheel", "dblclick", "contextmenu"
    ].forEach(function (type) {
      els.sheet.addEventListener(type, function (e) {
        e.stopPropagation();
      }, { capture: true, passive: true });
    });

    if (els.close) {
      els.close.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        closePopupSheet();
      });
    }

    if (!sheetState.viewportBound) {
      sheetState.viewportBound = true;
      window.addEventListener("resize", onSheetViewportChange);
      window.addEventListener("orientationchange", onSheetViewportChange);
      if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", onSheetViewportChange);
        window.visualViewport.addEventListener("scroll", onSheetViewportChange);
      }
    }

    window.addEventListener("resize", function () {
      if (!sheetState.popup) return;
      if (isPhoneSheet()) {
        layoutPopupSheet();
      } else {
        var p = sheetState.popup;
        hidePopupSheet();
        if (p && p.isOpen && p.isOpen() && p._container) {
          L.DomUtil.removeClass(p._container, "hb-popup-hidden");
          keepPopupClear(p);
        }
      }
    });
  }

  /* Leaflet popups call disableClickPropagation / disableScrollPropagation,
     which swallow mousedown, touchstart, and wheel so a drag or pinch that
     starts on the open popup never reaches the map. Unwrap those handlers
     and only stop single-finger taps on links, buttons, and scrollable
     content. keepInView stays off so a user pan is not pulled back. */
  function allowMapGesturesThroughPopup(popup) {
    var container = popup && popup._container;
    var content = popup && popup._contentNode;
    if (!container || container._hbGestures) return;
    container._hbGestures = true;
    if (popup.options) popup.options.keepInView = false;

    L.DomEvent.off(container, "mousedown touchstart dblclick contextmenu", L.DomEvent.stopPropagation);
    if (content) L.DomEvent.off(content, "wheel", L.DomEvent.stopPropagation);

    function isInteractive(el) {
      if (el && el.nodeType !== 1) el = el.parentElement;
      return !!(el && el.closest && el.closest("a, button, input, textarea, select, label, .leaflet-popup-close-button"));
    }

    function isScrollable(el) {
      while (el && el !== container) {
        if (el.classList && (el.classList.contains("leaflet-popup-scrolled") || el.classList.contains("popup-biz"))) {
          return true;
        }
        if (el.nodeType === 1 && el.scrollHeight > el.clientHeight + 2) {
          var oy = window.getComputedStyle(el).overflowY;
          if (oy === "auto" || oy === "scroll") return true;
        }
        el = el.parentElement;
      }
      return false;
    }

    function onPointerDown(e) {
      var touches = e.touches ? e.touches.length : 0;
      if (touches >= 2) return;
      if (isInteractive(e.target) || isScrollable(e.target)) {
        L.DomEvent.stopPropagation(e);
      }
    }

    L.DomEvent.on(container, "mousedown", onPointerDown);
    L.DomEvent.on(container, "touchstart", onPointerDown);
  }

  /* Keep popups clear of the top bar (including the view chip) and the
     phone dock — padding is measured at bind time, before that chip appears. */
  function keepPopupClear(popup) {
    var el = popup && popup.getElement && popup.getElement();
    var bar = document.querySelector(".topbar");
    if (!el || !bar || !state.map) return;
    var topNeed = bar.getBoundingClientRect().bottom + 10;
    var bottomLimit = window.innerHeight - 8;
    var tab = document.getElementById("brief-tab");
    if (tab && !tab.hidden) {
      var tabTop = tab.getBoundingClientRect().top;
      if (tabTop > 0) bottomLimit = Math.min(bottomLimit, tabTop - 8);
    }
    var r = el.getBoundingClientRect();
    if (r.height < 20) return;
    var shift = 0; /* positive = move the popup down the screen */
    if (r.top < topNeed) shift += topNeed - r.top;
    if (r.bottom + shift > bottomLimit) shift -= (r.bottom + shift) - bottomLimit;
    if (Math.abs(shift) >= 2) state.map.panBy([0, -shift], { animate: false });
  }

  function queryView() {
    try {
      return (new URLSearchParams(location.search).get("view") || "").toLowerCase();
    } catch (e) { return ""; }
  }

  function queryParam(name) {
    try {
      return (new URLSearchParams(location.search).get(name) || "").trim();
    } catch (e) { return ""; }
  }

  var VOLUNTEER_KEY = "hb-volunteer";

  /* ?volunteer=1 remembers volunteer mode on this device and reveals
     a tucked-away "Add a nest" link. ?volunteer=0 clears it. */
  function isVolunteerMode() {
    var q = "";
    try { q = (queryParam("volunteer") || "").toLowerCase(); } catch (e) { q = ""; }
    try {
      if (q === "1" || q === "true" || q === "yes") {
        localStorage.setItem(VOLUNTEER_KEY, "1");
        return true;
      }
      if (q === "0" || q === "false" || q === "off") {
        localStorage.removeItem(VOLUNTEER_KEY);
        return false;
      }
      return localStorage.getItem(VOLUNTEER_KEY) === "1";
    } catch (e) {
      return q === "1" || q === "true" || q === "yes";
    }
  }

  function applyVolunteerUi() {
    var el = $("volunteer-nest-entry");
    if (!el) return;
    el.hidden = !isVolunteerMode();
  }

  /* ?biz=<id> opens that listing's pin popup (used by sample tracked QR codes
     when a business has no verified website of its own). */
  function openBizFromQuery() {
    var id = queryParam("biz");
    if (!id) return false;
    var item = null;
    for (var i = 0; i < state.features.length; i++) {
      var it = state.features[i];
      if (it.kind === "business" && it.props && it.props.id === id) { item = it; break; }
    }
    if (!item || !item.latlng) return false;
    var pin = state.pins && item.props.pin != null ? state.pins[item.props.pin] : null;
    var marker = (pin && pin.marker) || item.layer;
    goTo(item.latlng, DEFAULT_ZOOM, marker, true);
    return true;
  }

  function updateViewButton() {
    var btn = $("btn-island");
    if (!btn) return;
    var full = state.viewMode === "full";
    btn.textContent = full ? "Bridge Area" : "Whole island";
    btn.title = full ? "Open on the Bridge Area" : "Show the whole island";
    btn.setAttribute("aria-pressed", full ? "true" : "false");
  }

  function showBridgeArea(opts) {
    opts = opts || {};
    setIncludeSupply(false);
    state.viewMode = "bridge";
    state.map.stop();
    state.map.setMaxBounds(MAIN_MAX_BOUNDS);
    // z16 is the target; fitBounds of the Bridge Area with topbar padding
    // keeps the landing on-screen under the header on a phone.
    var z = DEFAULT_ZOOM;
    try {
      z = state.map.getBoundsZoom(BRIDGE_BOUNDS, false, topbarPad());
    } catch (e) { z = DEFAULT_ZOOM; }
    if (!isFinite(z) || z < 1) z = DEFAULT_ZOOM;
    // Default is z16; only go a little lower if a narrow phone can't frame the landing at 16.
    z = Math.min(DEFAULT_ZOOM, Math.max(DEFAULT_MIN_ZOOM, z));
    if (Math.abs(z - DEFAULT_ZOOM) < 0.6) z = DEFAULT_ZOOM;
    // Set view before raising minZoom: calling setMinZoom(14) while zoomed out
    // to Whole Island triggers an internal Leaflet zoom that clobbers setView.
    state.map.setView(BRIDGE_CENTER, z, { animate: false });
    state.map.setMinZoom(DEFAULT_MIN_ZOOM);
    updateViewButton();
  }

  function showWholeIsland(opts) {
    opts = opts || {};
    setIncludeSupply(false);
    state.viewMode = "full";
    state.map.setMinZoom(MIN_ZOOM);
    state.map.setMaxBounds(MAIN_MAX_BOUNDS);
    var pad = topbarPad();
    var z = state.map.getBoundsZoom(ISLAND_BOUNDS, false, pad);
    if (!isFinite(z)) z = MIN_ZOOM;
    state.map.setMinZoom(Math.max(MIN_ZOOM, z));
    state.map.fitBounds(ISLAND_BOUNDS, {
      paddingTopLeft: pad,
      paddingBottomRight: L.point(16, 24),
      maxZoom: 15,
      animate: !!opts.animate
    });
    updateViewButton();
  }

  /* ?layers=directory|beach|todo (alias: ?show=) turns matching overlays on
     and the rest off. ?view=full and ?biz= still work alongside it. */
  var DIR_CATS = ["Restaurants", "Seafood Markets", "Candy & Ice Cream", "Coffee, Sweets & Treats", "Shopping & Groceries", "Realty & Vacation Rentals", "Real Estate", "Services & Lodging"];
  var LAYER_PRESETS = {
    directory: {
      label: "Local Business Directory",
      layers: { business: true, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: false, events: false },
      cats: DIR_CATS,
      view: "bridge",
      brief: false
    },
    beach: {
      label: "Beach Information",
      layers: { business: false, parks: false, landmarks: false, accesses: true, restrooms: true, parking: true, ada: false, turtles: false, seashells: true, sharkteeth: true, safety: true, events: false },
      cats: null,
      view: "bridge",
      brief: true
    },
    todo: {
      label: "Things to Do",
      layers: { business: false, parks: true, landmarks: true, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    parking: {
      label: "Parking zones",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: true, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false,
      note: "Public parks: free parking for park use when spaces are available (check posted signs)."
    },
    ada: {
      label: "ADA Parking",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: true, turtles: false, seashells: false, sharkteeth: false, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    turtles: {
      label: "Sea Turtle Nests",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: true, seashells: false, sharkteeth: false, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    safety: {
      label: "Beach Safety Stations",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: true, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    sharkteeth: {
      label: "Shark\u2019s Tooth Locator",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: true, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    seashells: {
      label: "Seashell Locator",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: true, sharkteeth: false, safety: false, events: false },
      cats: null,
      view: "bridge",
      brief: false
    },
    events: {
      label: "Events & Specials",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: false, events: true },
      cats: null,
      view: "bridge",
      brief: false
    },
    deals: {
      label: "Deals",
      layers: { business: false, parks: false, landmarks: false, accesses: false, restrooms: false, parking: false, ada: false, turtles: false, seashells: false, sharkteeth: false, safety: false, events: false, deals: true },
      cats: null,
      view: "bridge",
      brief: false
    }
  };

  function queryLayers() {
    var raw = (queryParam("layers") || queryParam("show") || "").toLowerCase().replace(/_/g, "-");
    if (raw === "directory" || raw === "dir") return "directory";
    if (raw === "beach") return "beach";
    if (raw === "todo" || raw === "things" || raw === "things-to-do") return "todo";
    if (raw === "parking" || raw === "parking-zones") return "parking";
    if (raw === "ada" || raw === "ada-parking" || raw === "accessible") return "ada";
    if (raw === "turtles" || raw === "turtle" || raw === "turtle-nests" || raw === "sea-turtles" || raw === "nests") return "turtles";
    if (raw === "safety" || raw === "safety-stations" || raw === "beach-safety" || raw === "stations") return "safety";
    if (raw === "sharkteeth" || raw === "sharktooth" || raw === "shark-teeth" || raw === "shark-tooth" || raw === "sharks-teeth" || raw === "shark") return "sharkteeth";
    if (raw === "seashells" || raw === "seashell" || raw === "shells" || raw === "shell") return "seashells";
    if (raw === "events" || raw === "event" || raw === "specials") return "events";
    if (raw === "deals" || raw === "deal" || raw === "coupons" || raw === "coupon") return "deals";
    return "";
  }

  function pinMatchesFilter(pin) {
    if (!state.businessFilter) return true;
    return pin.items.some(function (it) {
      return state.businessFilter.indexOf(it.props.category) !== -1;
    });
  }

  function applyBusinessFilter(cats) {
    state.businessFilter = cats && cats.length ? cats : null;
    var group = state.layers.business;
    if (!group || !state.pins) return;
    Object.keys(state.pins).forEach(function (k) {
      var pin = state.pins[k];
      if (!pin.marker) return;
      var want = pinMatchesFilter(pin);
      var has = group.hasLayer(pin.marker);
      if (want && !has) group.addLayer(pin.marker);
      if (!want && has) group.removeLayer(pin.marker);
    });
    if (window.HBDirectory && typeof window.HBDirectory.render === "function") {
      var filter = $("dir-filter");
      window.HBDirectory.render(filter ? filter.value : "");
    }
  }

  function showViewChip(preset) {
    var chip = $("view-chip");
    var label = $("view-chip-label");
    var note = $("view-chip-note");
    if (!chip) return;
    if (!preset) {
      chip.hidden = true;
      if (label) label.textContent = "";
      if (note) { note.hidden = true; note.textContent = ""; }
      return;
    }
    if (label) label.textContent = preset.label;
    chip.hidden = false;
    if (note) {
      if (preset.note) {
        note.textContent = preset.note;
        note.hidden = false;
      } else {
        note.textContent = "";
        note.hidden = true;
      }
    }
  }

  function openBeachBrief() {
    var tries = 0;
    function go() {
      if (window.HBBrief && typeof window.HBBrief.open === "function") {
        window.HBBrief.open();
        return;
      }
      tries += 1;
      if (tries < 20) setTimeout(go, 50);
    }
    go();
  }

  function applyLayerPreset() {
    var key = queryLayers();
    state.layerPreset = key;
    var preset = key ? LAYER_PRESETS[key] : null;
    showViewChip(preset);
    if (window.HBDirectory && typeof window.HBDirectory.resetCatFilter === "function") {
      window.HBDirectory.resetCatFilter();
    }
    if (!preset) {
      applyBusinessFilter(null);
      return;
    }
    var layers = preset.layers;
    [["ly-business", layers.business], ["ly-parks", layers.parks], ["ly-landmarks", layers.landmarks],
     ["ly-accesses", layers.accesses], ["ly-restrooms", layers.restrooms], ["ly-parking", layers.parking],
     ["ly-ada-parking", layers.ada], ["ly-turtles", layers.turtles], ["ly-seashells", layers.seashells], ["ly-sharkteeth", layers.sharkteeth], ["ly-safety", layers.safety], ["ly-events", layers.events], ["ly-deals", layers.deals]].forEach(function (pair) {
      if ($(pair[0])) $(pair[0]).checked = !!pair[1];
    });
    applyBusinessFilter(preset.cats);
    if (!layers.business && state.layers.business && state.map.hasLayer(state.layers.business)) {
      state.map.removeLayer(state.layers.business);
    }
    if (preset.brief) openBeachBrief();
  }

  function applyInitialView() {
    var hm = /^#(\d{1,2})\/(-?\d+\.\d+)\/(-?\d+\.\d+)$/.exec(location.hash || "");
    if (hm) {
      var ll = L.latLng(Number(hm[2]), Number(hm[3]));
      if (isSupplyLatLng(ll)) setIncludeSupply(true);
      else {
        state.map.setMinZoom(DEFAULT_MIN_ZOOM);
        state.map.setMaxBounds(MAIN_MAX_BOUNDS);
      }
      state.map.setView(ll, Number(hm[1]));
      state.viewMode = "bridge";
      updateViewButton();
      return;
    }
    if (!state.layerPreset) state.layerPreset = queryLayers();
    var preset = state.layerPreset ? LAYER_PRESETS[state.layerPreset] : null;
    /* ?layers=deals: frame the businesses that have a deal (the causeway test listing sits north of the Bridge Area view). */
    if (state.layerPreset === "deals" && state.pins) {
      var dl = dealBusinesses();
      if (dl.length) {
        dl.forEach(function (d) { prepareForTarget(d.latlng); });
        state.map.stop();
        state.map.fitBounds(L.latLngBounds(dl.map(function (d) { return d.latlng; })), { paddingTopLeft: topbarPad(), paddingBottomRight: L.point(16, 24), maxZoom: 16, animate: false });
        state.viewMode = "bridge";
        updateViewButton();
        return;
      }
    }
    var view = queryView();
    var wantFull = view === "full" || (preset && preset.view === "full" && view !== "bridge");
    if (wantFull) showWholeIsland({ animate: false });
    else showBridgeArea({ animate: false });
  }

  function setupViewButton() {
    var btn = $("btn-island");
    if (!btn) return;
    btn.addEventListener("click", function () {
      if (state.viewMode === "full") showBridgeArea({ animate: true });
      else showWholeIsland({ animate: true });
    });
    updateViewButton();
  }

  function init() {
    var map = L.map("map", {
      zoomControl: false,
      attributionControl: true,
      minZoom: DEFAULT_MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      zoomSnap: 0.25,
      zoomDelta: 1,
      maxBounds: MAIN_MAX_BOUNDS,
      maxBoundsViscosity: 0.85,
      bounceAtZoomLimits: true
    });
    state.map = map;
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    setupMapKey(map);
    // Deliberately no scale control and no measure tools.

    state.tiles.streets = tileLayer("streets");
    state.tiles.base = tileLayer("base");
    state.tiles.base.options.zIndex = 1; state.tiles.streets.options.zIndex = 1;
    state.tiles.ill = illLayer(false, ILL_MAIN);
    state.tiles.illSupply = illLayer(false, ILL_SUPPLY, "illustrated-supply");
    state.tiles.backdrop = backdropLayer();
    state.tiles.backdropPlain = backdropLayer("242,228,198"); // plain map sand (#f2e4c6)
    state.tiles.illWide = L.tileLayer(artDir("illustrated-wide") + "/{z}/{x}/{y}.webp", {
      minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, minNativeZoom: 11, maxNativeZoom: 16,
      bounds: ILL_WIDE, noWrap: true, errorTileUrl: "tiles/clear.png", zIndex: 1
    });
    /* Ask only for wide tiles that exist (the island itself is covered by the main layer), so loading makes no 404 requests. */
    var wideTiles = window.HB_WIDE_TILES || null;
    var wideUrl = L.TileLayer.prototype.getTileUrl;
    state.tiles.illWide.getTileUrl = function (coords) {
      if (wideTiles) {
        var z = this._getZoomForUrl();
        var spec = wideTiles[z];
        if (!spec) return "tiles/clear.png";
        var b = spec.b, x = coords.x, y = coords.y;
        if (x < b[0] || x > b[1] || y < b[2] || y > b[3]) return "tiles/clear.png";
        for (var k = 0; k < spec.m.length; k++) {
          var r = spec.m[k];
          if (x >= r[0] && x <= r[1] && y >= r[2] && y <= r[3]) return "tiles/clear.png";
        }
      }
      return wideUrl.call(this, coords);
    };
    state.tiles.ill18 = illLayer(true, ILL_Z18);
    state.tiles.ill18fire = illLayer(true, ILL_Z18_FIRE);
    state.tiles.ill18pier = illLayer(true, ILL_Z18_PIER);
    /* Map colors picker: swap the art folders and the land backdrop in place (no reload). */
    if (window.HBColors) window.HBColors.onChange(function () {
      var t = state.tiles;
      [t.ill, t.ill18, t.ill18fire, t.ill18pier].forEach(function (l) { if (l) l.setUrl(artDir("illustrated") + "/{z}/{x}/{y}.webp"); });
      if (t.illSupply) t.illSupply.setUrl(artDir("illustrated-supply") + "/{z}/{x}/{y}.webp");
      if (t.illWide) t.illWide.setUrl(artDir("illustrated-wide") + "/{z}/{x}/{y}.webp");
      if (t.backdrop) t.backdrop.redraw();
    });
    /* Street-name tiles are lossless WebP (58% smaller, pixel-identical to the PNGs); a browser that cannot show WebP gets the PNGs. */
    var canWebp = false;
    try { canWebp = document.createElement("canvas").toDataURL("image/webp").indexOf("data:image/webp") === 0; } catch (e) { canWebp = false; }
    state.tiles.names = L.tileLayer("tiles/names/{z}/{x}/{y}." + (canWebp ? "webp" : "png"), {
      minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, maxNativeZoom: 18,
      bounds: TILE_BOUNDS, noWrap: true, errorTileUrl: "tiles/clear.png", zIndex: 4, className: "hb-names"
    });
    // Only request tiles that were actually rendered so the network log
    // is not filled with 404s for empty ocean / unlabeled tiles.
    var nameSet = window.HB_NAME_TILE_SET || {};
    var namesTileUrl = L.TileLayer.prototype.getTileUrl;
    state.tiles.names.getTileUrl = function (coords) {
      var z = this._getZoomForUrl();
      if (nameSet[z + "/" + coords.x + "/" + coords.y]) return namesTileUrl.call(this, coords);
      return "tiles/clear.png";
    };
    function zoomClass() { map.getContainer().classList.toggle("z-low", map.getZoom() < 14); }
    map.on("zoomend", zoomClass); zoomClass();
    bindPopupSheet();
    var _adjustPanOrig = L.Popup.prototype._adjustPan;
    L.Popup.prototype._adjustPan = function () {
      if (isPhoneSheet()) return;
      return _adjustPanOrig.apply(this, arguments);
    };
    map.on("popupopen", function (e) {
      presentOpenPopup(e.popup);
    });
    map.on("popupclose", function (e) {
      if (sheetState.popup === e.popup || (e.popup && e.popup._container && L.DomUtil.hasClass(e.popup._container, "hb-popup-hidden"))) {
        hidePopupSheet();
      }
    });
    var saved = null;
    try { saved = localStorage.getItem("hb-basemap"); } catch (e) { saved = null; }
    if (saved === "plain") $("bm-plain").checked = true;
    applyBase();

    applyInitialView();
    setupViewButton();
    positionZoom();
    window.addEventListener("resize", positionZoom);

    if (mapDataUrl()) getMapData().catch(function () {}); /* start the one live-data call now, in parallel with the files below */
    Promise.all([
      loadJSON("data/parks.geojson"),
      loadJSON("data/landmarks.geojson"),
      loadJSON("data/beach-accesses.geojson"),
      loadJSON("data/restrooms.geojson"),
      loadBusinesses(),
      loadJSON("data/parking.geojson"),
      loadTurtleNests(),
      loadJSON("data/safety_stations.geojson").catch(function () {
        return { type: "FeatureCollection", features: [] };
      })
    ]).then(function (all) {
      var parks = addParks(all[0]);
      var landmarks = addLandmarks(all[1]);
      var accesses = addAccesses(all[2]);
      var restrooms = addRestrooms(all[3]);
      var businesses = addBusinesses(all[4]);
      var parking = addParking(all[5]);
      var adaParking = addAdaParking(all[5]);
      var turtles = addTurtles(all[6]);
      var safety = addSafetyStations(all[7]);
      setupDirectory(all[4]);
      setupSearch();
      setupLocate();
      setupLayerPanel();
      setupSeashellUi();
      positionZoom();
      state.map.invalidateSize();
      applySafetyLayerRow();
      applyLayerPreset();
      applyInitialView();
      applyOverlayVisibility();
      maybeEmptyTurtleToast();
      loadSeashells().then(function () { applyOverlayVisibility(); });
      loadEvents().then(function () { applyOverlayVisibility(); openEventFromQuery(); });
      scheduleLiveRefresh();
      openBizFromQuery();
      state.ready = true;
      var counts = {
        parks: parks,
        landmarks: landmarks,
        accesses: accesses,
        restrooms: restrooms,
        businesses: businesses,
        pins: Object.keys(state.pins).length,
        parking: parking,
        adaParking: adaParking,
        turtles: turtles,
        seashells: state.seashellCount,
        sharkteeth: state.sharktoothCount,
        safetyStations: safety,
        searchable: state.features.length
      };
      window.HB_COUNTS = counts;
      window.HBMap = {
        map: map,
        state: state,
        counts: counts,
        goTo: goTo,
        shellSpots: liveSpotList,
        upcomingEvents: upcomingEvents,
        openEvent: openEventById,
        eventPinSvg: eventPinSvg,
        spotSvg: function (k) { return (SPOT_KINDS[k] || SPOT_KINDS.seashell).svg; },
        openSpot: openSpot,
        deals: { list: dealBusinesses, open: openDealPin, openCoupon: openCoupon, closeCoupon: closeCoupon, isOpen: couponOpen, refresh: refreshDeals },
        applyOverlayVisibility: applyOverlayVisibility,
        officialPwLabel: officialPwLabel,
        toast: toast
      };
      if (window.HBRental && typeof window.HBRental.setup === "function") {
        window.HBRental.setup(window.HBMap);
      }
      document.documentElement.setAttribute("data-ready", "1");
      document.documentElement.setAttribute("data-counts", JSON.stringify(counts));
    }).catch(function (err) {
      console.error(err);
      toast("The map data could not be loaded. " + (err && err.message ? err.message : ""));
      var earlyList = document.getElementById("search-results");
      if (earlyList && earlyList.querySelector(".search-loading")) {
        earlyList.innerHTML = '<li class="search-empty">The map data could not be loaded. Please reload the page.</li>';
      }
      document.documentElement.setAttribute("data-ready", "error");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
