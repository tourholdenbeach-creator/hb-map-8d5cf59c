/* Near My Beach House: geocode a rental address and list nearby map features. */
(function () {
  "use strict";

  var CACHE_KEY = "hb-rental-v1";
  /* Island, causeway and mainland within ~4.5 miles of the bridge (east edge past Oak Island / Sunset Harbor);
     tight enough to drop Ocean Isle / Sunset Beach. */
  var BBOX = { west: -78.365, south: 33.852, east: -78.180, north: 34.040 };
  var BIAS = { lon: -78.272, lat: 33.914 };
  var FOREIGN = /\b(ocean isle|sunset beach|myrtle|calabash)\b/i;

  var api = null;
  var rental = null; /* { address, label, lat, lng, source } */
  var marker = null;

  function $(id) { return document.getElementById(id); }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function inBbox(lat, lon) {
    return lon >= BBOX.west && lon <= BBOX.east && lat >= BBOX.south && lat <= BBOX.north;
  }

  function milesFromIsland(lat, lng) {
    return distMeters({ lat: lat, lng: lng }, { lat: BIAS.lat, lng: BIAS.lon }) / 1609.344;
  }

  function formatMiles(miles) {
    if (miles < 10) return miles.toFixed(1);
    return String(Math.round(miles));
  }

  function formatAccuracy(meters) {
    if (typeof meters !== "number" || !isFinite(meters) || meters <= 0) return "";
    var feet = meters * 3.28084;
    if (feet < 1000) return "±" + Math.max(5, Math.round(feet)) + " ft";
    return "±" + formatMiles(meters / 1609.344) + " mi";
  }

  function gpsLabel(accuracy) {
    var acc = formatAccuracy(accuracy);
    return acc ? "Your current location (" + acc + ")" : "Your current location";
  }

  function normalizeQuery(q) {
    q = String(q || "").replace(/\s+/g, " ").trim();
    if (!q) return "";
    if (/\b(holden|supply|shallotte|ocean isle|varnamtown|sunset|28462|north carolina|\bnc\b)\b/i.test(q)) {
      return q;
    }
    return q + ", Holden Beach, NC";
  }

  function loadSaved() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj.lat !== "number" || typeof obj.lng !== "number") return null;
      /* Address lookups stay on-island; a live GPS pin may be off-island (testing from home). */
      if (!inBbox(obj.lat, obj.lng) && obj.source !== "gps") return null;
      return obj;
    } catch (e) { return null; }
  }

  function saveRental(obj) {
    rental = obj;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(obj)); } catch (e) { /* private mode */ }
    /* Anonymous planner data: count the rental address checked (not a GPS location). */
    try { if (obj && obj.source !== "gps" && window.HBPlanData) window.HBPlanData.rental(obj.address || obj.label || ""); } catch (e) { /* ignore */ }
  }

  function clearSaved() {
    rental = null;
    try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* ignore */ }
  }

  function distMeters(a, b) {
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLon = (b.lng - a.lng) * toRad;
    var lat1 = a.lat * toRad;
    var lat2 = b.lat * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* Direction of the user relative to a Beach Safety Station, for a 911 script.
     Holden Beach is in the western hemisphere (lng ~ -78.26): a less-negative
     (greater) longitude is EAST, a more-negative longitude is WEST.
     Prefer clean east/west along the island; if the user is significantly
     north or south (ICW side, ocean, or off-island), use an 8-point compass
     so the wording stays truthful. */
  var AT_STATION_FT = 30;
  var SIGNIFICANT_NS_FT = 200;

  function offsetFeet(user, station) {
    var uLat = Number(user.lat != null ? user.lat : user.latitude);
    var uLng = Number(user.lng != null ? user.lng : user.lon);
    var sLat = Number(station.lat != null ? station.lat : station.latitude);
    var sLng = Number(station.lng != null ? station.lng : station.lon);
    var latMid = ((uLat + sLat) / 2) * Math.PI / 180;
    var mPerDegLat = 111320;
    var mPerDegLng = 111320 * Math.cos(latMid);
    var eastM = (uLng - sLng) * mPerDegLng;
    var northM = (uLat - sLat) * mPerDegLat;
    return {
      eastFt: eastM * 3.28084,
      northFt: northM * 3.28084,
      distFt: Math.sqrt(eastM * eastM + northM * northM) * 3.28084
    };
  }

  function compass8(eastFt, northFt) {
    var deg = Math.atan2(eastFt, northFt) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    var names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
    return names[Math.round(deg / 45) % 8];
  }

  function format911Feet(ft) {
    var n = Math.abs(Number(ft) || 0);
    if (n < 30) return String(Math.max(1, Math.round(n)));
    return String(Math.round(n / 10) * 10);
  }

  function station911Line(user, station, stationId) {
    var off = offsetFeet(user, station);
    var id = String(stationId || "").trim();
    var label = id ? "Station " + id : "the Beach Safety Station";
    if (off.distFt <= AT_STATION_FT) {
      return "Tell 911: I'm right at " + label;
    }
    var dir;
    if (Math.abs(off.northFt) >= SIGNIFICANT_NS_FT) {
      dir = compass8(off.eastFt, off.northFt);
    } else if (Math.abs(off.eastFt) < AT_STATION_FT && Math.abs(off.northFt) > AT_STATION_FT) {
      dir = off.northFt > 0 ? "north" : "south";
    } else if (off.eastFt > 0) {
      /* userLng > stationLng → user is EAST of the station */
      dir = "east";
    } else {
      /* userLng < stationLng → user is WEST of the station */
      dir = "west";
    }
    return "Tell 911: I'm " + format911Feet(off.distFt) + " ft " + dir + " of " + label;
  }

  /* kind: "road" (street distance, js/road-dist.js) or "straight" (fallback while the street graph loads or when
     the point is off the street network). Straight-line values are always labelled "straight line". */
  function formatDist(m, kind) {
    var miles = m / 1609.344;
    var feet = m * 3.28084;
    var walkMin = Math.round((miles / 3) * 60);
    var walk = walkMin < 1 ? "under 1 min walk" : walkMin === 1 ? "1 min walk" : walkMin + " min walk";
    var tag = kind === "road" ? " by road" : " straight line";
    if (miles < 0.2) {
      var ft = Math.max(10, Math.round(feet / 10) * 10);
      return { text: ft + " ft" + tag, walk: walk, meters: m, road: kind === "road", label: ft + " ft" + tag + " · " + walk };
    }
    var mi = miles < 10 ? miles.toFixed(1) : String(Math.round(miles));
    return { text: mi + " mi" + tag, walk: walk, meters: m, road: kind === "road", label: mi + " mi" + tag + " · " + walk };
  }

  /* Street distance from the origin solver (js/road-dist.js) when available, else straight line. */
  var roadSolver = null;
  function measure(origin, latlng) {
    if (roadSolver) {
      var r = roadSolver.to(latlng);
      if (r != null) return { m: r, kind: "road" };
    }
    return { m: distMeters(origin, latlng), kind: "straight" };
  }
  function setSolver(origin) {
    roadSolver = null;
    try {
      if (!window.HBRoad) return;
      if (!window.HBRoad.ready()) { window.HBRoad.load(); return; }
      roadSolver = window.HBRoad.from(origin);
    } catch (e) { roadSolver = null; }
  }

  /* Midpoint of the 25–30 mph island / causeway average used for drive-time estimates. */
  var DRIVE_MPH = 28;

  function formatDrive(m, kind) {
    var miles = m / 1609.344;
    var mins = Math.round((miles / DRIVE_MPH) * 60);
    var mi = miles < 0.1 ? miles.toFixed(2) : (miles < 10 ? miles.toFixed(1) : String(Math.round(miles)));
    var drive = mins < 1 ? "under 1 min drive" : (mins === 1 ? "est. 1 min drive" : "est. " + mins + " min drive");
    var tag = kind === "road" ? " by road" : " straight line";
    return { text: mi + " mi" + tag, drive: drive, meters: m, miles: miles, label: mi + " mi" + tag + " · " + drive };
  }

  function mapsDriveUrl(dest) {
    var url = "https://www.google.com/maps/dir/?api=1"
      + "&destination=" + encodeURIComponent(dest.lat + "," + dest.lng)
      + "&travelmode=driving";
    if (rental) url += "&origin=" + encodeURIComponent(rental.lat + "," + rental.lng);
    return url;
  }

  /* Grocery / pharmacy are unique listings already on the map.
     Gas stations are the verified fuel stops already in businesses.geojson
     (Sky Mart on the causeway, plus Circle K and Marathon in Supply). */
  var ESSENTIAL_GAS = {
    "biz-47-sky-mart": true,
    "biz-85-circle-k": true,
    "biz-88-marathon": true
  };
  function isEssentialGas(p) {
    if (!p) return false;
    if (ESSENTIAL_GAS[p.id]) return true;
    return /^(sky mart|circle k|marathon)$/i.test(p.name || "");
  }

  function pickClosestBusiness(rows, pred) {
    var best = null;
    (rows || []).forEach(function (row) {
      var p = row.item && row.item.props;
      if (!p || !pred(p)) return;
      if (!best || row.dist.meters < best.dist.meters) best = row;
    });
    return best;
  }

  function essentialRow(role, src) {
    if (!src || !src.item) return null;
    var p = src.item.props || {};
    var drive = formatDrive(src.dist.meters, src.dist.road ? "road" : "straight");
    return {
      group: "essentials",
      item: src.item,
      role: role,
      title: p.name || role,
      sub: p.address || "",
      dist: drive,
      distLabel: drive.label,
      dirs: mapsDriveUrl(src.item.latlng)
    };
  }

  function houseIcon() {
    var svg = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 3 3 11h2v10h6v-6h2v6h6V11h2z"/></svg>';
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-rental-pin" title="My Beach House">' + svg + "</div>",
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      popupAnchor: [0, -18]
    });
  }

  function placeMarker(latlng, label) {
    if (!api || !api.map) return;
    var isGps = !!(rental && rental.source === "gps");
    var kicker = isGps ? "Current location" : "My Beach House";
    var title = isGps ? "Your current location" : "My Beach House";
    if (!marker) {
      marker = L.marker(latlng, {
        icon: houseIcon(),
        zIndexOffset: 1400,
        keyboard: true,
        riseOnHover: true,
        title: title
      }).addTo(api.map);
    } else {
      marker.setLatLng(latlng);
      marker.options.title = title;
      if (!api.map.hasLayer(marker)) marker.addTo(api.map);
    }
    marker.bindPopup(
      '<div class="popup"><div class="popup-kicker">' + escapeHtml(kicker) + "</div><h2>" +
      escapeHtml(label || "My rental") + "</h2></div>",
      { maxWidth: 280 }
    );
  }

  function removeMarker() {
    if (marker && api && api.map) api.map.removeLayer(marker);
    marker = null;
  }

  function typeRank(t) {
    t = String(t || "").toLowerCase();
    if (t === "pointaddress" || t === "house" || t === "building") return 0;
    if (t === "streetaddress") return 1;
    if (t === "streetaddressext" || t === "streetint") return 2;
    return 3;
  }

  function geocodeArcGIS(q) {
    var params = new URLSearchParams({
      SingleLine: normalizeQuery(q),
      location: BIAS.lon + "," + BIAS.lat,
      searchExtent: [BBOX.west, BBOX.south, BBOX.east, BBOX.north].join(","),
      outFields: "Addr_type,Match_addr,StAddr,City,Region,Postal,PlaceName",
      maxLocations: "6",
      f: "json"
    });
    var url = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?" + params.toString();
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      var out = [];
      (data.candidates || []).forEach(function (c) {
        var loc = c.location || {};
        var lat = Number(loc.y), lon = Number(loc.x);
        if (!isFinite(lat) || !isFinite(lon) || !inBbox(lat, lon)) return;
        var attrs = c.attributes || {};
        var label = c.address || attrs.Match_addr || q;
        var blob = [label, attrs.City, attrs.PlaceName, attrs.Match_addr].join(" ");
        if (FOREIGN.test(blob) && !FOREIGN.test(q)) return;
        out.push({
          lat: lat,
          lng: lon,
          label: label,
          score: Number(c.score) || 0,
          type: attrs.Addr_type || "",
          source: "arcgis"
        });
      });
      out.sort(function (a, b) {
        return typeRank(a.type) - typeRank(b.type) || b.score - a.score;
      });
      return out;
    });
  }

  function geocodeNominatim(q) {
    var params = new URLSearchParams({
      format: "jsonv2",
      addressdetails: "1",
      limit: "5",
      viewbox: BBOX.west + "," + BBOX.north + "," + BBOX.east + "," + BBOX.south,
      bounded: "1",
      q: normalizeQuery(q)
    });
    var url = "https://nominatim.openstreetmap.org/search?" + params.toString();
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      var out = [];
      (data || []).forEach(function (c) {
        var lat = Number(c.lat), lon = Number(c.lon);
        if (!isFinite(lat) || !isFinite(lon) || !inBbox(lat, lon)) return;
        var label = c.display_name || q;
        if (FOREIGN.test(label) && !FOREIGN.test(q)) return;
        out.push({
          lat: lat,
          lng: lon,
          label: label,
          score: Number(c.importance) ? Number(c.importance) * 100 : 80,
          type: c.type || c.addresstype || "",
          source: "nominatim"
        });
      });
      out.sort(function (a, b) { return typeRank(a.type) - typeRank(b.type) || b.score - a.score; });
      return out;
    });
  }

  function geocode(q) {
    return geocodeArcGIS(q).then(function (hits) {
      if (hits && hits.length) return hits;
      return geocodeNominatim(q);
    }).catch(function () {
      return geocodeNominatim(q);
    });
  }

  function queryParam(name) {
    try { return (new URLSearchParams(location.search).get(name) || "").trim(); }
    catch (e) { return ""; }
  }

  function closeOtherPanels() {
    ["layer-panel", "dir-panel", "brief-panel"].forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = true;
    });
    var briefBtn = $("btn-brief");
    if (briefBtn) {
      briefBtn.classList.remove("open");
      briefBtn.setAttribute("aria-expanded", "false");
    }
    var tab = $("brief-tab");
    if (tab) tab.hidden = true;
  }

  function positionPanel() {
    var panel = $("rental-panel");
    var bar = document.querySelector(".topbar");
    if (!panel || !bar) return;
    var r = bar.getBoundingClientRect();
    var top = Math.round(r.bottom + 8);
    panel.style.top = top + "px";
    var bottom = 12 + (parseInt(getComputedStyle(document.documentElement).getPropertyValue("--safe-bottom")) || 0);
    /* Keep above the Android nav / locate button, and fully on-screen. */
    var dock = 86;
    var max = Math.max(220, window.innerHeight - top - dock);
    panel.style.maxHeight = Math.round(max) + "px";
  }

  function setOpen(open) {
    var panel = $("rental-panel");
    var btn = $("btn-rental");
    if (!panel || !btn) return;
    if (open) {
      closeOtherPanels();
      panel.hidden = false;
      btn.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      positionPanel();
      updateChip();
      var input = $("rental-address");
      /* Skip autofocus on phones — the keyboard covers What’s Near Me Now. */
      var finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      if (input && !rental && finePointer) setTimeout(function () { input.focus(); }, 50);
    } else {
      panel.hidden = true;
      btn.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      updateChip();
    }
  }

  function isOpen() {
    var panel = $("rental-panel");
    return !!(panel && !panel.hidden);
  }

  function updateChip() {
    var chip = $("rental-chip");
    if (!chip) return;
    var show = !!rental && !isOpen();
    chip.hidden = !show;
    var label = $("rental-chip-label");
    if (label && rental) {
      var place = rental.source === "gps"
        ? "me"
        : (rental.address || rental.label || "my rental");
      label.textContent = "Near " + place;
      var chipOpenBtn = $("rental-chip-open");
      if (chipOpenBtn) chipOpenBtn.setAttribute("aria-label", "Show list of places near " + place);
    }
  }

  function setStatus(msg, isError) {
    var el = $("rental-status");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; el.className = "rental-status"; return; }
    el.hidden = false;
    el.className = "rental-status" + (isError ? " is-error" : "");
    el.textContent = msg;
  }

  function featureId(item) {
    var p = item.props || {};
    return item.kind + ":" + (p.id || p.zone || p.pin || "") + ":" + (item.latlng && item.latlng.lat) + "," + (item.latlng && item.latlng.lng);
  }

  /* Live nests are fetched by map.js from the Seashells Worker /nests
     endpoint (falling back to data/turtle_nests.geojson). What's Near Me
     hides boiled-out / complete nests so they stay in the volunteer log only. */
  function isPublicTurtle(item) {
    var p = (item && item.props) || {};
    if (p.archived === true || p.archived === "true") return false;
    var status = String(p.status || "").trim().toLowerCase();
    if (status === "boiled out / complete" || status === "inventory complete" || status === "boiled out") return false;
    var active = api && api.state && api.state.turtleSeason;
    if (active) {
      var y = Number(p.season);
      if (isFinite(y) && y !== Number(active)) return false;
    }
    return true;
  }

  function nearbyLists(origin) {
    var features = (api && api.state && api.state.features) || [];
    var groups = { access: [], parking: [], restroom: [], business: [], turtle: [], place: [], safety: [], seashell: [], sharktooth: [] };
    var seenBiz = {};
    features.forEach(function (item) {
      if (!item || !item.latlng) return;
      var kind = item.kind;
      if (kind === "porta_john") kind = "restroom";
      if (kind === "park") kind = "place";
      if (kind === "landmark" && (item.props.icon === "mailbox" || item.props.category === "place")) kind = "place";
      if (!groups[kind]) return;
      if (kind === "turtle" && !isPublicTurtle(item)) return;
      if (kind === "business") {
        var bid = (item.props && (item.props.id || item.props.name)) || "";
        if (seenBiz[bid]) return;
        seenBiz[bid] = true;
      }
      var mm = measure(origin, item.latlng);
      var d = formatDist(mm.m, mm.kind);
      groups[kind].push({ item: item, dist: d });
    });
    /* Seashell Locator / Shark's Tooth Locator spots: live ones only (expired spots are already dropped), kinds whose layer is on. */
    var spots = (api && typeof api.shellSpots === "function") ? api.shellSpots() : [];
    spots.forEach(function (sp) {
      if (!sp.selected || !groups[sp.kind]) return;
      groups[sp.kind].push({ item: { kind: sp.kind, props: {}, latlng: sp.latlng, spot: sp }, dist: (function () { var mm = measure(origin, sp.latlng); return formatDist(mm.m, mm.kind); })() });
    });
    Object.keys(groups).forEach(function (k) {
      groups[k].sort(function (a, b) {
        return a.dist.meters - b.dist.meters;
      });
      if (k === "business" && window.HBPremium) {
        /* Nearest first, then Premium listings move ahead only within their own category (same Premium rule as the map). */
        groups[k] = window.HBPremium.withinCategory(groups[k], function (x) { return x.item.props; });
      }
    });
    return groups;
  }

  function accessTitle(p) {
    var pw = (api && api.officialPwLabel) ? api.officialPwLabel(p) : (p.map_label || p.id || "");
    var street = p.address || p.town_list_location || "";
    return { title: pw || p.name || "Beach access", sub: street };
  }

  function parkingTitle(p) {
    var zone = p.zone || p.id || "";
    var title = zone ? "Zone " + zone : (p.name || "Parking");
    var bits = [];
    if (p.location) bits.push(p.location);
    var spaces = p.spaces != null ? p.spaces : null;
    var hc = p.hc_spaces != null ? Number(p.hc_spaces) : 0;
    if (spaces != null && isFinite(Number(spaces))) {
      bits.push(p.spaces_label || (Number(spaces) + " spaces"));
    }
    if (hc > 0) bits.push(hc + " HC");
    return { title: title, sub: bits.join(" · ") };
  }

  function restroomTitle(p) {
    return { title: p.name || p.map_label || "Restroom", sub: p.address || (p.type === "porta_john" ? "Porta-john" : "Public restroom") };
  }

  function businessTitle(p) {
    var name = p.name || "Business";
    if (p.pin != null) name = p.pin + " · " + name;
    return { title: name, sub: p.category || p.address || "" };
  }

  function turtleTitle(p) {
    var num = p.nest != null ? p.nest : p.number;
    var title = num ? "Nest #" + num : (p.name || "Sea turtle nest");
    var sub = p.location_description || p.status || p.address || "";
    if (p.sponsor) sub = (sub ? sub + " · " : "") + "Sponsored by " + p.sponsor;
    return { title: title, sub: sub };
  }

  function safetyTitle(p) {
    var id = (p.station_id || p.id || "").trim();
    var title = id ? "Station " + id : (p.name || "Beach Safety Station");
    var sub = p.address || p.status || "Beach Safety Station";
    return { title: title, sub: sub };
  }

  function placeTitle(p) {
    var title = p.name || p.map_label || "Place";
    var sub = p.address || (p.icon === "mailbox" ? "Holden Golden Memory Mailbox" : "Park");
    if (p.approximate === true || p.precision === "approximate") {
      if (sub && !/approximate/i.test(sub)) sub = "Approximate location · " + sub;
      else if (!sub) sub = "Approximate location";
    }
    return { title: title, sub: sub };
  }

  var SPOT_LABEL = { seashell: "Seashell Locator", sharktooth: "Shark\u2019s Tooth Locator" };
  var SPOT_TITLE = { seashell: "Seashell Spot", sharktooth: "Shark\u2019s Tooth Spot" };

  function spotRow(kind, row) {
    var sp = row.item.spot || {};
    var bits = [];
    if (sp.ageText) bits.push(sp.ageText);
    if (sp.clearsText) bits.push("clears " + sp.clearsText);
    return { group: kind, item: row.item, title: SPOT_TITLE[kind], sub: bits.join(" \u00b7 "), distLabel: row.dist.label };
  }

  function renderSpotChips() {
    var all = (api && typeof api.shellSpots === "function") ? api.shellSpots() : [];
    function chip(kind, id, cbId) {
      var cb = $(cbId);
      var on = !!(cb && cb.checked);
      var n = all.filter(function (x) { return x.kind === kind; }).length;
      return '<button type="button" class="rental-spotchip" id="' + id + '" data-spot-kind="' + kind + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        '<span class="rental-spotchip-ico" data-ico="' + kind + '"></span>' + escapeHtml(SPOT_LABEL[kind]) + (n ? " (" + n + ")" : "") + "</button>";
    }
    return '<div class="rental-spotchips" role="group" aria-label="Show nearest spots">' +
      chip("seashell", "rental-chip-seashell", "ly-seashells") + chip("sharktooth", "rental-chip-sharktooth", "ly-sharkteeth") + "</div>";
  }

  function renderSpotSections() {
    var html = "";
    var empties = [];
    ["seashell", "sharktooth"].forEach(function (kind) {
      var cb = $(kind === "seashell" ? "ly-seashells" : "ly-sharkteeth");
      if (!cb || !cb.checked) return;
      var rows = lastRows[kind] || [];
      if (!rows.length) { empties.push(SPOT_LABEL[kind]); return; }
      html += renderGroup("Closest " + SPOT_LABEL[kind] + " spots", rows);
    });
    if (empties.length) {
      html += '<p class="rental-spot-empty">No ' + escapeHtml(empties.join(" or ")) + " spots posted right now. Spots clear at the next high tide.</p>";
    }
    return html;
  }

  function renderSafetyStation(rows) {
    if (!rows || !rows.length) return "";
    var row = rows[0];
    var p = (row.item && row.item.props) || {};
    var id = (p.station_id || p.id || "").trim();
    var stationLl = row.item && row.item.latlng;
    var line = (rental && stationLl)
      ? station911Line(rental, stationLl, id)
      : "";
    return '<section class="rental-sec rental-safety"><h3>Nearest Beach Safety Station</h3>'
      + '<div class="rental-safety-card">'
      + '<button type="button" class="rental-hit" data-kind="safety" data-i="0" data-group="safety">'
      + '<span class="rental-hit-text"><span class="rental-hit-title">' + escapeHtml(row.title) + "</span>"
      + (row.sub ? '<span class="rental-hit-sub">' + escapeHtml(row.sub) + "</span>" : "")
      + (line ? '<span class="rental-safety-911-line">' + escapeHtml(line) + "</span>" : "")
      + "</span><span class=\"rental-hit-dist\">" + escapeHtml(row.distLabel || "") + "</span></button>"
      + '<a class="rental-call-911" href="tel:911">Call 911</a>'
      + "</div></section>";
  }


  /* "+ Itinerary" toggle on Near My Beach House / What's Near Me Now rows (Keith, Dec 14 2026).
     Same list as /plan/ (js/itinerary.js). Businesses, beach accesses, parks and events only. */
  /* Only when the map was opened from the trip planner (same from=plan flag as "Back to my trip plan"). */
  function itinFromPlan() {
    try { if (new URLSearchParams(location.search).get("from") === "plan") return true; } catch (e) { /* ignore */ }
    try { return sessionStorage.getItem("hb-from-plan") === "1"; } catch (e) { return false; }
  }
  function itinKeyFor(row) {
    if (!row) return null;
    if (row.group === "event") return row.id ? { k: "e:" + row.id, n: row.title || "Event", t: "Event" } : null;
    var it = row.item; if (!it) return null;
    var p = it.props || {};
    if (it.kind === "business" && p.id) return { k: "b:" + p.id, n: p.name || "", t: p.category || "Business" };
    if (it.kind === "access" && p.id) {
      /* Same name as the planner: "Beach Access PW220" (Keith, Dec 14 2026). */
      var lab = String(p.map_label || p.id).toUpperCase().match(/PW\s*(\d+)/);
      return { k: "a:" + p.id, n: "Beach Access " + (lab ? "PW" + lab[1] : (p.name || "")), t: "Beach access" };
    }
    if (it.kind === "park" && p.id) return { k: "b:park." + p.id, n: p.name || "", t: "Park" };
    return null;
  }
  function itinToggleHtml(info) {
    if (!info || !window.HBItinerary || !itinFromPlan()) return "";
    var on = window.HBItinerary.has(info.k);
    return '<button type="button" class="rental-itin' + (on ? " is-in" : "") + '" data-itin="' + escapeHtml(info.k) + '" data-n="' + escapeHtml(info.n) + '" data-t="' + escapeHtml(info.t) + '" aria-pressed="' + (on ? "true" : "false") + '">' + (on ? "\u2713 In itinerary" : "+ Itinerary") + "</button>";
  }
  function refreshItinToggles() {
    if (!window.HBItinerary) return;
    Array.prototype.forEach.call(document.querySelectorAll(".rental-itin[data-itin]"), function (b) {
      var on = window.HBItinerary.has(b.getAttribute("data-itin"));
      b.classList.toggle("is-in", on); b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "\u2713 In itinerary" : "+ Itinerary";
    });
  }
  if (window.HBItinerary) window.HBItinerary.onChange(refreshItinToggles);
  window.addEventListener("storage", function (e) { if (e.key === "hb-plan-itinerary-v1") refreshItinToggles(); });

  function renderGroup(title, rows, emptyHtml) {
    var html = '<section class="rental-sec"><h3>' + escapeHtml(title) + "</h3>";
    if (!rows || !rows.length) {
      html += emptyHtml || '<p class="rental-empty">None found nearby.</p>';
      return html + "</section>";
    }
    html += '<ul class="rental-list">';
    rows.forEach(function (row, i) {
      html += '<li><button type="button" class="rental-hit" data-kind="' + escapeHtml(row.item.kind) + '" data-i="' + i + '" data-group="' + escapeHtml(row.group) + '">' +
        '<span class="rental-hit-text"><span class="rental-hit-title">' + escapeHtml(row.title) + "</span>" +
        (row.sub ? '<span class="rental-hit-sub">' + escapeHtml(row.sub) + "</span>" : "") +
        "</span><span class=\"rental-hit-dist\">" + escapeHtml(row.distLabel) + "</span></button>" + itinToggleHtml(itinKeyFor(row)) + "</li>";
    });
    html += "</ul></section>";
    return html;
  }

  function renderEssentials(rows) {
    var html = '<section class="rental-sec rental-essentials"><h3>Essentials</h3>';
    html += '<p class="rental-sec-sub">Grocery, pharmacy &amp; gas</p>';
    if (!rows || !rows.length) {
      html += '<p class="rental-empty">None found nearby.</p></section>';
      return html;
    }
    html += '<ul class="rental-list">';
    rows.forEach(function (row, i) {
      html += '<li class="rental-ess-item">'
        + '<button type="button" class="rental-hit" data-kind="business" data-i="' + i + '" data-group="essentials">'
        + '<span class="rental-hit-text">'
        + '<span class="rental-hit-kicker">' + escapeHtml(row.role) + "</span>"
        + '<span class="rental-hit-title">' + escapeHtml(row.title) + "</span>"
        + (row.sub ? '<span class="rental-hit-sub">' + escapeHtml(row.sub) + "</span>" : "")
        + "</span>"
        + '<span class="rental-hit-dist"><span>' + escapeHtml(row.dist.text) + "</span><span>" + escapeHtml(row.dist.drive) + "</span></span>"
        + "</button>"
        + '<a class="rental-dirs" href="' + escapeHtml(row.dirs) + '" target="_blank" rel="noopener noreferrer">Directions</a>'
        + itinToggleHtml(itinKeyFor(row))
        + "</li>";
    });
    html += "</ul>";
    html += '<p class="rental-essentials-note">Drive times are estimates at about 25–30 mph on island and causeway roads.</p>';
    html += "</section>";
    return html;
  }

  /* Deals chip + list: same pattern as the Seashell / Shark's Tooth chips. The chip turns the map's Deals layer on or off;
     when it's on, businesses with a live deal are listed (nearest first once we know where the visitor is). Nothing is fetched. */
  var dealRows = [];
  /* Persistent "Rentals" chip: opens the "Make Your Beach Trip Easier" panel any time (after a close, or if it was skipped). */
  function rentalsChipHtml() {
    return '<button type="button" class="rental-spotchip rental-chip-rentals" id="rental-chip-rentals" aria-haspopup="dialog">' +
      '<span class="rental-spotchip-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M3 6h11v2H3zm0 4h13a4 4 0 0 1 4 4v3h-2.2a2.5 2.5 0 0 1-4.6 0H9.8a2.5 2.5 0 0 1-4.6 0H3zm4.5 6.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm8 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg></span>Rentals</button>';
  }
  function loadRideScript() {
    if (window.HBRide) return Promise.resolve();
    if (!rideScript) rideScript = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "js/ride-prompt.js?v=20261216g"; sc.async = true;
      sc.onload = function () { res(); }; sc.onerror = function () { rideScript = null; rej(new Error("ride prompt did not load")); };
      document.head.appendChild(sc);
    });
    return rideScript;
  }
  function openRentalsPanel() {
    var o = window.HBRental.origin();
    var ready = Promise.resolve();
    if (o && window.HBRoad && !window.HBRoad.ready() && !window.HBRoad.failed()) {
      ready = new Promise(function (done) {
        var fin = false, f = function () { if (!fin) { fin = true; done(); } };
        window.HBRoad.onReady(f);
        window.HBRoad.load().then(function () { setTimeout(f, 0); });
        setTimeout(f, 4000);
      });
    }
    Promise.all([loadRideScript().catch(function () {}), ready]).then(function () {
      if (!window.HBRide || !window.HBRide.open) return;
      var opts = { wheel: wheelchairOn() };
      if (o) {
        var near = nearestAccess({ lat: o.lat, lng: o.lng });
        opts.lat = o.lat; opts.lng = o.lng;
        opts.meters = near ? near.m : null; opts.road = !!(near && near.road);
      }
      window.HBRide.open(opts);
    });
  }
  function dealOrigin() {
    if (rental && isFinite(rental.lat) && isFinite(rental.lng)) return L.latLng(rental.lat, rental.lng);
    var u = api && api.state && api.state.userLatLng;
    return u && isFinite(u.lat) ? L.latLng(u.lat, u.lng) : null;
  }
  function renderDeals() {
    var box = $("rental-deals");
    if (!box) return;
    var list = (api && api.deals && typeof api.deals.list === "function") ? api.deals.list() : [];
    if (!list.length) {
      /* Rentals chip is always shown beside Deals (Dec 14 2026), even when there are no live deals. */
      box.innerHTML = '<div class="rental-spotchips" role="group" aria-label="Deals and rentals">' + rentalsChipHtml() + "</div>";
      dealRows = []; return;
    }
    var cb = $("ly-deals");
    var on = !!(cb && cb.checked);
    var origin = dealOrigin();
    var rows = list.map(function (d) {
      if (origin) setSolver(origin);
      var dist = null;
      if (origin && d.latlng) { var dm = measure(origin, d.latlng); dist = formatDist(dm.m, dm.kind); }
      return { d: d, dist: dist };
    });
    if (origin) rows.sort(function (a, b) { return a.dist.meters - b.dist.meters; });
    /* Premium deals move ahead only within their own category. */
    if (window.HBPremium) rows = window.HBPremium.withinCategory(rows, function (r) { return r.d.props; });
    dealRows = rows;
    var html = '<div class="rental-spotchips" role="group" aria-label="Deals"><button type="button" class="rental-spotchip" id="rental-chip-deals" aria-pressed="' + (on ? "true" : "false") + '">' +
      '<span class="rental-spotchip-ico"><i></i></span>Deals (' + list.length + ")</button>" + rentalsChipHtml() + "</div>";
    if (on) {
      html += '<section class="rental-sec"><h3>' + (origin ? "Closest deals" : "Deals on the map") + '</h3><ul class="rental-list">';
      rows.forEach(function (r, i) {
        html += '<li><button type="button" class="rental-hit" data-deal-i="' + i + '"><span class="rental-hit-text"><span class="rental-hit-title">' +
          escapeHtml((r.d.pin != null ? r.d.pin + " \u00b7 " : "") + (r.d.props.name || "Business")) + '</span><span class="rental-hit-sub rental-deal-head">' + escapeHtml(r.d.headline) +
          '</span></span>' + (r.dist ? '<span class="rental-hit-dist">' + escapeHtml(r.dist.label) + "</span>" : "") + "</button></li>";
      });
      html += "</ul></section>";
    }
    box.innerHTML = html;
  }

  var lastRows = { access: [], parking: [], restroom: [], business: [], turtle: [], place: [], safety: [], essentials: [], seashell: [], sharktooth: [] };

  /* Upcoming events (Dec 14 2026), for both "What's Near Me Now" and "near my beach rental":
     taken from the events the map already loaded; only upcoming ones with coordinates. */
  function eventWhenText(ev) {
    var label = String(ev.whenLabel || "").trim();
    if (label) return label;
    var t = Date.parse(String(ev.start || "").length === 10 ? ev.start + "T12:00:00-05:00" : ev.start);
    if (isNaN(t)) return "";
    try { return new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" }); } catch (e) { return ""; }
  }

  function eventRows(origin) {
    var list = (api && typeof api.upcomingEvents === "function") ? api.upcomingEvents() : [];
    var horizon = Date.now() + 30 * 86400000;
    var rows = list.filter(function (ev) {
      /* Keith, Dec 14 2026: the near-me lists show only events in the next 30 days. */
      var st = String(ev.start || "");
      var t = Date.parse(st.length === 10 ? st + "T00:00:00-05:00" : st);
      return isNaN(t) || t <= horizon;
    }).map(function (ev) {
      var mm = measure(origin, ev.latlng);
      var d = formatDist(mm.m, mm.kind);
      var when = eventWhenText(ev);
      return { group: "event", id: ev.id, title: ev.title, sub: "Event" + (when ? " · " + when : ""), distLabel: d.label, meters: d.meters, start: ev.start };
    });
    rows.sort(function (a, b) { return a.meters - b.meters; });
    return rows.slice(0, 6);
  }

  function renderEvents(rows) {
    if (!rows || !rows.length) return "";
    var svg = (api && typeof api.eventPinSvg === "function") ? api.eventPinSvg() : "";
    var html = '<section class="rental-sec rental-events"><h3>Upcoming events</h3><ul class="rental-list">';
    rows.forEach(function (row, i) {
      html += '<li><button type="button" class="rental-hit rental-event-hit" data-event-i="' + i + '">' +
        '<span class="rental-event-ico" aria-hidden="true">' + svg + '</span>' +
        '<span class="rental-hit-text"><span class="rental-hit-title">' + escapeHtml(row.title) + "</span>" +
        (row.sub ? '<span class="rental-hit-sub">' + escapeHtml(row.sub) + "</span>" : "") +
        '</span><span class="rental-hit-dist">' + escapeHtml(row.distLabel) + "</span></button>" + itinToggleHtml(itinKeyFor(row)) + "</li>";
    });
    html += "</ul></section>";
    return html + '<p class="rental-events-more"><a href="events/?plan=1">See more events / Plan my visit →</a></p>';
  }

  function renderResults() {
    if (rental) setSolver(L.latLng(rental.lat, rental.lng));
    renderDeals();
    var box = $("rental-results");
    if (!box) return;
    if (!rental) {
      box.innerHTML = "";
      lastRows = { access: [], parking: [], restroom: [], business: [], turtle: [], place: [], safety: [], essentials: [], seashell: [], sharktooth: [] };
      return;
    }
    var origin = L.latLng(rental.lat, rental.lng);
    setSolver(origin);
    var g = nearbyLists(origin);

    function take(kind, n, titleFn, distWithWalk) {
      return g[kind].slice(0, n).map(function (row) {
        var info = titleFn(row.item.props || {});
        return {
          group: kind,
          item: row.item,
          title: info.title,
          sub: info.sub,
          distLabel: distWithWalk ? row.dist.label : row.dist.text
        };
      });
    }

    lastRows.access = take("access", 3, accessTitle, true);
    lastRows.parking = take("parking", 3, parkingTitle, false);
    lastRows.restroom = take("restroom", 2, restroomTitle, true);
    lastRows.business = take("business", 5, businessTitle, true);
    lastRows.turtle = take("turtle", 3, turtleTitle, true);
    lastRows.place = take("place", 4, placeTitle, true);
    lastRows.safety = take("safety", 1, safetyTitle, true);
    lastRows.event = eventRows(origin);
    lastRows.seashell = g.seashell.slice(0, 8).map(function (row) { return spotRow("seashell", row); });
    lastRows.sharktooth = g.sharktooth.slice(0, 8).map(function (row) { return spotRow("sharktooth", row); });
    lastRows.essentials = [
      essentialRow("Grocery store", pickClosestBusiness(g.business, function (p) { return /^food lion$/i.test(p.name || ""); })),
      essentialRow("Pharmacy", pickClosestBusiness(g.business, function (p) { return /^walgreens$/i.test(p.name || ""); })),
      essentialRow("Gas station", pickClosestBusiness(g.business, isEssentialGas))
    ].filter(Boolean);

    var turtleEmpty = '<p class="rental-empty">No active nests posted yet for the season. <button type="button" class="rental-text-btn" id="rental-show-turtles">Show the Turtle Nests layer</button></p>';

    var hereNote = "";
    if (rental.source === "gps" && !inBbox(rental.lat, rental.lng)) {
      hereNote = '<p class="rental-here rental-offisland">You’re currently ' +
        formatMiles(milesFromIsland(rental.lat, rental.lng)) +
        " miles from Holden Beach — showing closest spots from your location.</p>";
    }

    box.innerHTML =
      '<p class="rental-here">Showing what’s near <strong>' + escapeHtml(rental.address || rental.label) + "</strong>." +
      ' <button type="button" class="rental-text-btn" id="rental-change">Change</button>' +
      ' · <button type="button" class="rental-text-btn" id="rental-clear">Clear</button></p>' +
      hereNote +
      renderSpotChips() +
      renderSpotSections() +
      (lastRows.event && lastRows.event.length ? renderEvents(lastRows.event) : '<p class="rental-events-more"><a href="events/?plan=1">See more events / Plan my visit →</a></p>') +
      renderGroup("Closest beach accesses", lastRows.access) +
      renderGroup("Closest parking & ADA parking", lastRows.parking) +
      renderEssentials(lastRows.essentials) +
      renderGroup("Closest restrooms", lastRows.restroom) +
      renderGroup("Closest services & businesses", lastRows.business) +
      renderGroup("Nearby places & activities", lastRows.place) +
      renderGroup("Nearby sea turtle nests", lastRows.turtle, turtleEmpty) +
      (lastRows.safety && lastRows.safety.length
        ? renderSafetyStation(lastRows.safety)
        : "");
    /* Locator chips reuse the map's own icons. */
    Array.prototype.forEach.call(box.querySelectorAll(".rental-spotchip-ico"), function (el) {
      var svg = window.HBMap && window.HBMap.spotSvg ? window.HBMap.spotSvg(el.getAttribute("data-ico")) : "";
      el.innerHTML = svg;
    });
  }

  /* "Need a ride to the beach?" (Dec 14 2026; updated same day per Keith): shown after EVERY Near Me / Near My Beach House
     lookup, at any distance (the 0.5 mile rule was removed). Offers golf cart / bike / beach cart rentals. Shown once per
     place per session, only for a point inside the Holden Beach area, and not for a rough GPS fix (accuracy worse than 800 m).
     The nearest beach access distance is the street ("by road") distance when the street graph is available. */
  var rideScript = null;
  function nearestAccess(origin) {
    var feats = (api && api.state && api.state.features) || [], best = null, solver = null;
    try { if (window.HBRoad && window.HBRoad.ready()) solver = window.HBRoad.from(origin); } catch (e) { solver = null; }
    feats.forEach(function (it) {
      if (!it || it.kind !== "access" || !it.latlng) return;
      var d = null, road = false;
      if (solver) { d = solver.to(it.latlng); road = d != null; }
      if (d == null) d = distMeters(origin, it.latlng);
      if (best == null || d < best.m) best = { m: d, road: road };
    });
    return best;
  }
  function wheelchairOn() {
    var w = window.HB_CONFIG && window.HB_CONFIG.beachWheelchair;
    var cb = $("ly-ada-parking");
    return !!(w && String(w.name || "").trim() && String(w.phone || "").trim() && cb && cb.checked);
  }
  function maybeRidePrompt(lat, lng, accuracy) {
    try {
      if (!api || !isFinite(lat) || !isFinite(lng) || !inBbox(lat, lng)) return;
      if (typeof accuracy === "number" && accuracy > 800) return;
      /* Wait for the street graph (short timeout) so the distance shown is a street distance. */
      if (window.HBRoad && !window.HBRoad.ready() && !window.HBRoad.failed()) {
        var done = false;
        var go2 = function () { if (!done) { done = true; maybeRidePrompt(lat, lng, accuracy); } };
        window.HBRoad.onReady(go2);
        window.HBRoad.load().then(function () { setTimeout(go2, 0); });
        setTimeout(go2, 4000);
        return;
      }
      var near = nearestAccess({ lat: lat, lng: lng });
      var far = true; /* every lookup offers a ride now */
      var wheel = wheelchairOn(); /* tied to the ADA Parking layer being on, not to the distance */
      var key = lat.toFixed(3) + "," + lng.toFixed(3), seen = [];
      try { seen = JSON.parse(sessionStorage.getItem("hb-ride-shown") || "[]"); } catch (e) { seen = []; }
      if (seen.indexOf(key) >= 0) return;
      seen.push(key);
      try { sessionStorage.setItem("hb-ride-shown", JSON.stringify(seen.slice(-20))); } catch (e) { /* ignore */ }
      var opts = { lat: lat, lng: lng, meters: near ? near.m : null, road: !!(near && near.road), far: far, wheel: wheel };
      var go = function () { if (window.HBRide) window.HBRide.show(opts); };
      if (window.HBRide) { setTimeout(go, 500); return; }
      loadRideScript();
      rideScript.then(function () { setTimeout(go, 500); }, function () { /* the prompt is optional */ });
    } catch (e) { /* never break Near Me */ }
  }

  function applyRental(hit, typedAddress) {
    var label = hit.label || typedAddress;
    var short = typedAddress || label;
    /* Prefer the shorter thing the visitor typed when it looks like a street address. */
    if (typedAddress && /[a-z]/i.test(typedAddress) && typedAddress.length < 80) short = typedAddress.replace(/,?\s*Holden Beach.*$/i, "").trim() || typedAddress;
    saveRental({
      address: short,
      label: label,
      lat: hit.lat,
      lng: hit.lng,
      source: hit.source || "geocode"
    });
    placeMarker(L.latLng(hit.lat, hit.lng), short);
    if (api && api.goTo) api.goTo(L.latLng(hit.lat, hit.lng), 16, marker, false);
    else if (api && api.map) api.map.setView([hit.lat, hit.lng], 16, { animate: true });
    setStatus("");
    var input = $("rental-address");
    if (input) input.value = short;
    renderResults();
    updateChip();
    maybeRidePrompt(hit.lat, hit.lng, null);
  }

  function focusHit(item) {
    if (!item || !api) return;
    var kind = item.kind;
    if ((kind === "seashell" || kind === "sharktooth") && item.spot && api.openSpot) {
      setOpen(false);
      api.openSpot(item.spot.id);
      return;
    }
    var cb = {
      park: "ly-parks", trail: "ly-parks", landmark: "ly-landmarks",
      access: "ly-accesses", restroom: "ly-restrooms", porta_john: "ly-restrooms",
      business: "ly-business", parking: "ly-parking", turtle: "ly-turtles",
      safety: "ly-safety"
    }[kind];
    if (cb && $(cb)) $(cb).checked = true;
    if (api.applyOverlayVisibility) api.applyOverlayVisibility();
    setOpen(false);
    var markerOrLayer = item.layer;
    if (api.goTo) api.goTo(item.latlng, kind === "business" ? 17 : 16, markerOrLayer, true);
  }

  function onFind(q) {
    q = String(q || "").replace(/\s+/g, " ").trim();
    if (!q) {
      setStatus("Enter a house number and street, or use your current location.", true);
      return;
    }
    setStatus("Looking up that address…");
    var btn = $("rental-submit");
    if (btn) btn.disabled = true;
    geocode(q).then(function (hits) {
      if (btn) btn.disabled = false;
      if (!hits || !hits.length) {
        try { window.HBTrack && HBTrack.rentalFail(); } catch (e) { /* ignore */ }
        setStatus("We couldn’t find that address in the Holden Beach area. Try a house number and street, or use your current location.", true);
        return;
      }
      applyRental(hits[0], q);
      try { window.HBTrack && HBTrack.rental(hits[0], q, hits.length); } catch (e) { /* ignore */ }
      if (hits.length > 1) {
        var alt = hits.slice(1, 3).filter(function (h) {
          return distMeters(L.latLng(hits[0].lat, hits[0].lng), L.latLng(h.lat, h.lng)) > 40;
        });
        if (alt.length) {
          setStatus("If that’s not the right house, try a fuller address or use your current location.");
        }
      }
    }).catch(function () {
      if (btn) btn.disabled = false;
      setStatus("The address lookup is unavailable right now. You can use your current location instead.", true);
    });
  }

  var LOCATE_LABEL = "What’s Near Me Now";
  var GPS_ERROR = "Couldn't get your location — check location permissions or enter an address instead.";
  var GPS_DENIED = "Location permission is turned off. Allow location for this site, or enter an address instead.";
  var locateInFlight = false;
  var pendingGps = null;
  var eventsBound = false;

  function setLocateBusy(busy) {
    var btn = $("rental-locate");
    if (!btn) return;
    btn.disabled = !!busy;
    btn.setAttribute("aria-busy", busy ? "true" : "false");
    var label = btn.querySelector("span");
    if (label) label.textContent = busy ? "Finding your location…" : LOCATE_LABEL;
  }

  function centerOnRental(lat, lng) {
    var ll = L.latLng(lat, lng);
    if (api && api.goTo) api.goTo(ll, 16, marker, false);
    else if (api && api.map) api.map.setView(ll, 16, { animate: true });
  }

  function applyGpsLocation(lat, lng, accuracy) {
    var label = gpsLabel(accuracy);
    saveRental({
      address: label,
      label: "Your current location",
      lat: lat,
      lng: lng,
      source: "gps",
      accuracy: typeof accuracy === "number" && isFinite(accuracy) ? accuracy : null
    });
    if (!api || !api.map) {
      pendingGps = { lat: lat, lng: lng, accuracy: accuracy };
      setStatus("Found you — loading the map…");
      return;
    }
    pendingGps = null;
    placeMarker(L.latLng(lat, lng), label);
    centerOnRental(lat, lng);
    setStatus("");
    var input = $("rental-address");
    if (input) input.value = "";
    renderResults();
    updateChip();
    maybeRidePrompt(lat, lng, accuracy);
  }

  function posFromGeolocation(pos) {
    if (!pos || !pos.coords) return null;
    return {
      lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
      lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
      accuracy: pos.coords.accuracy
    };
  }

  function geoErrorMessage(err) {
    var code = err && err.code;
    if (code === 1) return GPS_DENIED;
    if (code === 3) return "Location is taking too long. Check that Location is on, or enter an address instead.";
    if (code === 2) return "Your location is currently unavailable. Check that Location is on, or enter an address instead.";
    return GPS_ERROR;
  }

  function requestPosition(highAccuracy, timeout, maximumAge) {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject({ code: 0, message: "unsupported" });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        resolve,
        reject,
        { enableHighAccuracy: !!highAccuracy, timeout: timeout, maximumAge: maximumAge }
      );
    });
  }

  function useMyLocation(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (locateInFlight) return;
    if (!navigator.geolocation) {
      setStatus(GPS_ERROR, true);
      return;
    }
    locateInFlight = true;
    setStatus("Finding your location…");
    setLocateBusy(true);

    function finishOk(pos) {
      locateInFlight = false;
      setLocateBusy(false);
      var coords = posFromGeolocation(pos);
      if (!coords) {
        setStatus(GPS_ERROR, true);
        return;
      }
      applyGpsLocation(coords.lat, coords.lng, coords.accuracy);
      try { window.HBTrack && HBTrack.nearMe(coords.lat, coords.lng); } catch (e) { /* ignore */ }
    }

    function finishErr(err) {
      locateInFlight = false;
      setLocateBusy(false);
      try { window.HBTrack && HBTrack.nearDenied(err); } catch (e) { /* ignore */ }
      setStatus(geoErrorMessage(err), true);
    }

    /* High-accuracy first; on timeout/unavailable (typical indoors on Android),
       automatically retry with a quicker network/Wi-Fi fix. Don't retry a denial. */
    requestPosition(true, 8000, 30000).then(finishOk).catch(function (err) {
      if (err && err.code === 1) {
        finishErr(err);
        return;
      }
      setStatus("Still trying… using a quicker location fix.");
      requestPosition(false, 10000, 60000).then(finishOk).catch(finishErr);
    });
  }

  function setupEvents() {
    if (eventsBound) return;
    eventsBound = true;
    var form = $("rental-form");
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        onFind(($("rental-address") || {}).value);
      });
    }
    var btn = $("btn-rental");
    if (btn) {
      btn.addEventListener("click", function () {
        setOpen(!isOpen());
      });
    }
    var close = $("btn-rental-close");
    if (close) close.addEventListener("click", function () { setOpen(false); });
    var locate = $("rental-locate");
    if (locate) locate.addEventListener("click", useMyLocation);
    var chip = $("rental-chip");
    if (chip) {
      chip.addEventListener("click", function (e) {
        if (e.target.closest("a,button")) return;
        setOpen(true);
      });
    }
    var chipClear = $("rental-chip-clear");
    if (chipClear) chipClear.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      clearSaved();
      removeMarker();
      setStatus("");
      var inp = $("rental-address");
      if (inp) inp.value = "";
      renderResults();
      updateChip();
    });
    var chipOpen = $("rental-chip-open");
    if (chipOpen) chipOpen.addEventListener("click", function (e) { e.preventDefault(); setOpen(true); });

    var dealsBox = $("rental-deals");
    if (dealsBox) {
      dealsBox.addEventListener("click", function (e) {
        if (e.target.closest("#rental-chip-rentals")) { openRentalsPanel(); return; }
        var chipBtn = e.target.closest("#rental-chip-deals");
        if (chipBtn) {
          var cbEl = $("ly-deals");
          if (cbEl) {
            cbEl.checked = !cbEl.checked;
            if (api && api.applyOverlayVisibility) api.applyOverlayVisibility();
            renderDeals();
          }
          return;
        }
        var hit = e.target.closest("button[data-deal-i]");
        if (hit) {
          var row = dealRows[Number(hit.getAttribute("data-deal-i"))];
          if (row && api && api.deals) { setOpen(false); api.deals.open(row.d.id); }
        }
      });
    }

    var results = $("rental-results");
    if (results) {
      results.addEventListener("click", function (e) {
        var itinBtn = e.target.closest && e.target.closest(".rental-itin[data-itin]");
        if (itinBtn && window.HBItinerary) {
          e.preventDefault(); e.stopPropagation();
          window.HBItinerary.toggle({ k: itinBtn.getAttribute("data-itin"), n: itinBtn.getAttribute("data-n") || "", t: itinBtn.getAttribute("data-t") || "" });
          refreshItinToggles();
          return;
        }
        var nearHit = e.target.closest && e.target.closest("button.rental-hit");
        if (nearHit) {
          var info = null;
          if (nearHit.hasAttribute("data-event-i")) info = itinKeyFor((lastRows.event || [])[Number(nearHit.getAttribute("data-event-i"))]);
          else info = itinKeyFor(((lastRows[nearHit.getAttribute("data-group")] || [])[Number(nearHit.getAttribute("data-i"))]));
          window.HBNearItinPending = info ? { info: info, at: Date.now() } : null;
        }
        var showT = e.target.closest("#rental-show-turtles");
        if (showT) {
          if ($("ly-turtles")) $("ly-turtles").checked = true;
          if (api && api.applyOverlayVisibility) api.applyOverlayVisibility();
          return;
        }
        var chipBtn = e.target.closest(".rental-spotchip");
        if (chipBtn) {
          var cbEl = $(chipBtn.getAttribute("data-spot-kind") === "sharktooth" ? "ly-sharkteeth" : "ly-seashells");
          if (cbEl) {
            cbEl.checked = !cbEl.checked;
            if (api && api.applyOverlayVisibility) api.applyOverlayVisibility();
            renderResults();
          }
          return;
        }
        if (e.target.closest("#rental-change")) {
          var input = $("rental-address");
          if (input) { input.focus(); input.select(); }
          return;
        }
        if (e.target.closest("#rental-clear")) {
          clearSaved();
          removeMarker();
          setStatus("");
          var input2 = $("rental-address");
          if (input2) input2.value = "";
          renderResults();
          updateChip();
          return;
        }
        var hitBtn = e.target.closest("button.rental-hit");
        if (!hitBtn) return;
        if (hitBtn.hasAttribute("data-event-i")) {
          var evRow = (lastRows.event || [])[Number(hitBtn.getAttribute("data-event-i"))];
          if (evRow && api && api.openEvent) { setOpen(false); api.openEvent(evRow.id); }
          return;
        }
        var group = hitBtn.getAttribute("data-group");
        var i = Number(hitBtn.getAttribute("data-i"));
        var row = (lastRows[group] || [])[i];
        if (row && row.item) focusHit(row.item);
      });
    }

    ["btn-dir", "btn-layers", "btn-brief"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("click", function () {
        if (isOpen()) setOpen(false);
      });
    });
    window.addEventListener("resize", function () {
      if (isOpen()) positionPanel();
    });
  }

  function setup(mapApi) {
    api = mapApi;
    setupEvents();
    renderDeals();
    if (!rental) rental = loadSaved();
    if (pendingGps) {
      var queued = pendingGps;
      pendingGps = null;
      applyGpsLocation(queued.lat, queued.lng, queued.accuracy);
    } else if (rental) {
      placeMarker(L.latLng(rental.lat, rental.lng), rental.address || rental.label);
      var input = $("rental-address");
      if (input && rental.source !== "gps") input.value = rental.address || rental.label || "";
    }

    var house = queryParam("house");
    var rentalQ = queryParam("rental");
    var wantOpen = /^(1|open|yes|true)$/i.test(rentalQ);
    if (house) {
      setOpen(true);
      var inp = $("rental-address");
      if (inp) inp.value = house;
      onFind(house);
    } else if (wantOpen) {
      setOpen(true);
      if (rental) renderResults();
    } else {
      updateChip();
    }
  }

  window.HBRental = {
    setup: setup,
    refresh: function () { if (rental && isOpen()) renderResults(); },
    open: function () { setOpen(true); if (rental) renderResults(); },
    close: function () { setOpen(false); },
    station911Line: station911Line,
    refresh: function () { if (rental && api) renderResults(); else if (api) renderDeals(); },
    /* Start point for directions links: the selected beach house, or the Near Me (GPS) point. null when nothing is selected. */
    origin: function () {
      if (!rental) rental = loadSaved();
      if (!rental || !isFinite(rental.lat) || !isFinite(rental.lng)) return null;
      return { lat: rental.lat, lng: rental.lng, source: rental.source || "geocode" };
    },
    apply: function (hit, typed) { applyRental(hit, typed); },
    /* Dec 27, 2026: main map search hands a typed street address here. Same flow as submitting the rental form. */
    lookup: function (q) {
      q = String(q || "").replace(/\s+/g, " ").trim();
      setOpen(true);
      var inp = $("rental-address");
      if (inp) inp.value = q;
      onFind(q);
    }
  };

  function bootEvents() {
    setupEvents();
    if (window.HBRoad) {
      window.HBRoad.onReady(function () { try { if (api) renderResults(); } catch (e) { /* ignore */ } });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootEvents);
  else bootEvents();
})();
