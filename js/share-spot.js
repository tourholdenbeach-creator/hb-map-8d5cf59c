/* Share my spot: branded social image of the visitor's place on the
   Holden Beach Family Map. Loaded after map.js / rental.js. */
(function () {
  "use strict";

  var SHARE_URL = "https://holdenbeachfamilymap.com";
  var SHARE_HOST = "holdenbeachfamilymap.com";
  var TITLE = "The Holden Beach Family Map";
  var TAGLINE = "A Map for Every Generation";
  var TEAL = "#064e5c";
  var SAND = "#f2e4c6";
  var CREAM = "#fffbf4";
  var WATER = "#66a6a5";
  var GOLD = "#d6b03e";
  var GOLD_HI = "#f2e09c";
  var NAVY = "#081528";
  var PARK = "#1a4e2c";
  var CORAL = "#c4512f";
  var PIN_GOLD = "#f2cf6a";
  var BLUE = "#1a73e8";
  var TILE = 256;
  var AT_M = 40;
  var NEAR_ACCESS_M = 900;
  var NEAR_BIZ_M = 750;
  var NEAR_PLACE_M = 800;
  var NEAR_PIER_M = 900;
  var MAX_NEAR = 6;
  var FEED_W = 1080;
  var FEED_H = 1350;
  var STORY_W = 1080;
  var STORY_H = 1920;
  var CLOSE_Z = 16;
  var AREA_Z = 15;
  var ISLAND_Z = 13;
  var ISLAND_CENTER = { lat: 33.9105, lng: -78.3075 };
  var QR_SRC = "assets/share-qr.png";
  var MARK_SRC = "assets/family-mark.png";
  var DEFAULT_CAPTION_LEAD = "Making memories at Holden Beach \uD83C\uDF0A";

  /* Map colors (js/map-colors.js): the picture uses the visitor's palette for the map art, water and header bands,
     and the shared link carries ?palette= so the person who opens it sees the same colors (unless they chose their own). */
  function artDir(dir) { return window.HBColors ? window.HBColors.tileDir(dir) : "tiles/" + dir; }
  function syncPalette() {
    var p = window.HBColors ? window.HBColors.current() : null;
    WATER = p ? p.water : "#66a6a5";
    TEAL = p ? p.header : "#064e5c";
  }
  function shareLink() { return window.HBColors ? window.HBColors.addParam(SHARE_URL) : SHARE_URL; }

  var featureCache = null;
  var assetCache = {};
  var modal = null;
  var session = null; /* { lat, lng, accuracy, offMap, islandOnly, general, story, at, nearby, picks, blob, url, caption } */

  function $(id) { return document.getElementById(id); }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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

  function inMapBounds(lat, lng) {
    var ll = { lat: lat, lng: lng };
    if (typeof L !== "undefined" && L.latLngBounds) {
      var b = L.latLngBounds([[33.877387, -78.390334], [33.955684, -78.228504]])
        .extend([[34.00249, -78.29403], [34.03329, -78.25208]])
        .extend([33.93, -78.2150]);
      return b.pad(0.15).contains(L.latLng(lat, lng));
    }
    return lng >= -78.42 && lng <= -78.19 && lat >= 33.86 && lat <= 34.05;
  }

  function loadImage(src) {
    if (!src) return Promise.resolve(null);
    if (assetCache[src]) return assetCache[src];
    var p = new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      /* Business logos/photos come from the Worker (another origin): ask for CORS so the canvas stays exportable. */
      if (/^https?:\/\//i.test(src) && src.indexOf(location.origin + "/") !== 0) img.crossOrigin = "anonymous";
      img.src = src;
    });
    assetCache[src] = p;
    return p;
  }

  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([
      document.fonts.load('400 64px "Lilita One"'),
      document.fonts.load('400 28px "Josefin Sans"'),
      document.fonts.load('700 32px "Josefin Sans"')
    ]).catch(function () { /* use fallbacks */ });
  }

  function coordsOf(item) {
    if (item.latlng) {
      var ll = item.latlng;
      return { lat: typeof ll.lat === "function" ? ll.lat() : ll.lat, lng: typeof ll.lng === "function" ? ll.lng() : (ll.lng != null ? ll.lng : ll.lon) };
    }
    var g = item.feature && item.feature.geometry;
    var c = g && g.coordinates;
    if (g && g.type === "Point" && c) return { lat: c[1], lng: c[0] };
    var p = item.props || {};
    if (p.true_point && p.true_point.length >= 2) return { lat: p.true_point[1], lng: p.true_point[0] };
    return null;
  }

  function officialPw(p) {
    var raw = ((p && (p.map_label || p.id || p.name)) || "") + "";
    var m = raw.toUpperCase().match(/PW\s*(\d+)/);
    return m ? "PW" + m[1] : null;
  }

  /* Official display name only — never invent a shorter or different name. */
  function officialName(item) {
    var p = item && item.props ? item.props : item || {};
    var kind = item && item.kind;
    if (kind === "access") {
      var pw = officialPw(p);
      if (pw) return "Beach Access " + pw;
    }
    return (p.name || p.map_label || "").trim() || null;
  }

  function isPierOrMarina(name, item) {
    var n = (name || "") + " " + ((item && item.props && (item.props.map_label || item.props.id)) || "");
    return /\b(pier|marina)\b/i.test(n);
  }

  function isAtCandidate(item) {
    var k = item.kind;
    return k === "business" || k === "park" || k === "landmark" || k === "access";
  }

  function articleName(name) {
    if (!name) return name;
    if (/^the\s/i.test(name)) return name;
    if (/^Beach Access\s/i.test(name)) return name;
    if (/\b(Pier|Bridge|Chapel|Boat Launch|Public Dock|Water Tower|Mailbox|Concert Stage|Fire Station)\b/i.test(name) ||
        /^Public\s/i.test(name) || /^Town of\s/i.test(name) || /\bgate$/i.test(name) || /Marina$/i.test(name)) {
      return "the " + name;
    }
    return name;
  }

  function atHeadline(name) {
    return "I'm at " + articleName(name);
  }

  function loadFeatures() {
    if (window.HBMap && window.HBMap.state && window.HBMap.state.features && window.HBMap.state.features.length) {
      return Promise.resolve(window.HBMap.state.features);
    }
    if (featureCache) return featureCache;
    function fc(url, kind) {
      return fetch(url).then(function (r) { return r.ok ? r.json() : { features: [] }; }).catch(function () { return { features: [] }; })
        .then(function (data) {
          return (data.features || []).map(function (f) {
            var g = f.geometry || {};
            var c = g.coordinates;
            var latlng = (g.type === "Point" && c) ? { lat: c[1], lng: c[0] } : null;
            return { kind: kind, props: f.properties || {}, feature: f, latlng: latlng };
          }).filter(function (it) { return it.latlng; });
        });
    }
    featureCache = Promise.all([
      fc("data/parks.geojson", "park"),
      fc("data/landmarks.geojson", "landmark"),
      fc("data/beach-accesses.geojson", "access"),
      fc("data/businesses.geojson", "business")
    ]).then(function (parts) {
      var all = [];
      parts.forEach(function (p) { all = all.concat(p); });
      return all;
    });
    return featureCache;
  }

  var roadSolver = null;
  function scored(features, origin) {
    roadSolver = null;
    try { if (window.HBRoad && window.HBRoad.ready()) roadSolver = window.HBRoad.from(origin); } catch (e) { roadSolver = null; }
    var out = [];
    for (var i = 0; i < features.length; i++) {
      var it = features[i];
      if (it.kind === "trail") continue;
      var name = officialName(it);
      if (!name) continue;
      var c = coordsOf(it);
      if (!c) continue;
      /* Street distance when the road graph is loaded (Dec 14 2026); straight line only as a fallback. */
      var rm = roadSolver ? roadSolver.to(c) : null;
      out.push({ item: it, name: name, kind: it.kind, lat: c.lat, lng: c.lng, meters: rm != null ? rm : distMeters(origin, c) });
    }
    out.sort(function (a, b) { return a.meters - b.meters; });
    return out;
  }

  function samePlace(a, b) {
    if (!a || !b) return false;
    if (a.item && b.item && a.item.props && b.item.props && a.item.props.id && a.item.props.id === b.item.props.id) return true;
    return a.name === b.name && a.kind === b.kind;
  }

  function pickAt(rows) {
    var close = rows.filter(function (r) { return r.meters <= AT_M && isAtCandidate(r.item); });
    if (!close.length) return null;
    close.sort(function (a, b) {
      if (a.meters !== b.meters) return a.meters - b.meters;
      var ap = a.item.props && a.item.props.paid ? 0 : 1;
      var bp = b.item.props && b.item.props.paid ? 0 : 1;
      if (ap !== bp) return ap - bp;
      var food = function (r) { return /restaurant|candy|coffee|seafood|grill|cafe/i.test((r.item.props && r.item.props.category) || "") ? 0 : 1; };
      return food(a) - food(b);
    });
    return close[0];
  }

  function pickNearby(rows, at) {
    function first(pred, maxM) {
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (at && samePlace(r, at)) continue;
        if (r.meters > maxM) continue;
        if (pred(r)) return r;
      }
      return null;
    }
    var used = [];
    function add(r) {
      if (!r) return;
      for (var i = 0; i < used.length; i++) if (samePlace(used[i], r) || used[i].name === r.name) return;
      if (used.length >= MAX_NEAR) return;
      used.push(r);
    }
    add(first(function (r) { return r.kind === "access"; }, NEAR_ACCESS_M));
    add(first(function (r) { return r.kind === "park" || (r.kind === "landmark" && !isPierOrMarina(r.name, r.item)); }, NEAR_PLACE_M));
    add(first(function (r) { return isPierOrMarina(r.name, r.item); }, NEAR_PIER_M));
    var biz = 0;
    for (var i = 0; i < rows.length && biz < 3 && used.length < MAX_NEAR; i++) {
      var r = rows[i];
      if (at && samePlace(r, at)) continue;
      if (r.kind !== "business" || r.meters > NEAR_BIZ_M) continue;
      var before = used.length;
      add(r);
      if (used.length > before) biz += 1;
    }
    if (used.length < 4) {
      for (var j = 0; j < rows.length && used.length < 4; j++) {
        var s = rows[j];
        if (at && samePlace(s, at)) continue;
        if (s.meters > 1200) break;
        if (s.kind === "business" || s.kind === "park" || s.kind === "landmark" || s.kind === "access") add(s);
      }
    }
    return used;
  }

  /* Only p.paid === true counts as an advertiser. Logos alone are not ads. */
  function advertiserFrom(at, opts) {
    if (!at || !at.item || at.kind !== "business") return null;
    var p = at.item.props || {};
    var demo = !!(opts && opts.demoPaid);
    var paid = p.paid === true || p.paid === "true" || p.paid === 1;
    if (!paid && !demo) return null;
    var logo = (p.logo || "").trim();
    if (logo && !/^(https?:\/\/|advertise\/|assets\/|data\/)/i.test(logo)) logo = "";
    var deal = (p.deal && typeof p.deal === "object" && window.HBDeal && window.HBDeal.active(p.deal)) ? window.HBDeal.headline(p.deal).head : "";
    var website = /^https?:\/\//i.test(p.website || "") ? p.website : "";
    if (demo && !deal) deal = "Sample tagline for advertisers — not a live offer.";
    return {
      name: officialName(at.item) || at.name,
      logo: logo,
      photo: (paid && p.photo && /^(https?:\/\/|advertise\/|assets\/)/i.test(p.photo)) ? p.photo : "",
      deal: deal,
      website: website,
      linkText: linkForCaption(website),
      sample: demo && !paid
    };
  }

  function linkForCaption(website) {
    if (!website) return "";
    var u;
    try { u = new URL(website); } catch (e) { return ""; }
    var host = (u.hostname || "").replace(/^www\./i, "");
    var path = (u.pathname || "/").replace(/\/+$/, "");
    var parts = path.split("/").filter(Boolean);
    if (/(^|\.)instagram\.com$/i.test(host) && parts[0] && !/^(p|reel|stories|explore)$/i.test(parts[0])) {
      return "@" + parts[0];
    }
    if (/(^|\.)(facebook|fb)\.com$/i.test(host) && parts[0] && !/^(profile\.php|pages|groups|events|watch|share)$/i.test(parts[0]) && !/^\d+$/.test(parts[0])) {
      return "facebook.com/" + parts[0];
    }
    if (!host) return "";
    return host;
  }

  function buildCaption(at, nearby, ad) {
    var lead;
    if (at) lead = "At " + at.name + " on Holden Beach \uD83C\uDF0A";
    else lead = DEFAULT_CAPTION_LEAD;
    var names = [];
    (nearby || []).forEach(function (n) { if (n && n.name) names.push(n.name); });
    var bits = [lead];
    if (names.length) bits.push("Nearby: " + names.join(", ") + ".");
    bits.push("Find your spot on The Holden Beach Family Map \u2192 " + SHARE_HOST);
    if (ad && ad.linkText) bits.push(ad.linkText);
    bits.push("#HoldenBeach #HoldenBeachFamilyMap");
    var text = bits.join(" ");
    if (/\d+\.\d{3,}/.test(text) && /-\d{2}\.\d{3,}/.test(text)) {
      /* Guard: never include raw coordinates. */
      text = text.replace(/-?\d{1,3}\.\d{3,}/g, "").replace(/\s{2,}/g, " ");
    }
    return text;
  }

  /* ---------------- canvas drawing ---------------- */

  function lngToX(lng, z) { return (lng + 180) / 360 * Math.pow(2, z) * TILE; }
  function latToY(lat, z) {
    var s = Math.sin(lat * Math.PI / 180);
    s = Math.min(0.9999, Math.max(-0.9999, s));
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * Math.pow(2, z) * TILE;
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || "").split(/\s+/);
    var lines = [], line = "";
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width <= maxWidth) line = test;
      else {
        if (line) lines.push(line);
        line = words[i];
      }
    }
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      var last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + "\u2026").width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/[.,\s]+$/, "") + "\u2026";
    }
    return lines;
  }

  function tryTile(urls) {
    function next(i) {
      if (i >= urls.length) return Promise.resolve(null);
      return loadImage(urls[i]).then(function (img) {
        if (img && img.width > 1) return img;
        return next(i + 1);
      });
    }
    return next(0);
  }

  function collectTileJobs(z, x0, y0, mapW, mapH) {
    var tx0 = Math.floor(x0 / TILE);
    var ty0 = Math.floor(y0 / TILE);
    var tx1 = Math.floor((x0 + mapW - 1) / TILE);
    var ty1 = Math.floor((y0 + mapH - 1) / TILE);
    var jobs = [];
    for (var tx = tx0; tx <= tx1; tx++) {
      for (var ty = ty0; ty <= ty1; ty++) {
        var path = z + "/" + tx + "/" + ty;
        var nameSet = window.HB_NAME_TILE_SET || {};
        var names = nameSet[path] ? ["tiles/names/" + path + ".png", "tiles/names/" + path + ".webp"] : [];
        jobs.push({
          x: tx * TILE - x0,
          y: ty * TILE - y0,
          base: [
            artDir("illustrated") + "/" + path + ".webp",
            artDir("illustrated-wide") + "/" + path + ".webp",
            artDir("illustrated-supply") + "/" + path + ".webp"
          ],
          names: names
        });
      }
    }
    return jobs;
  }

  function drawTiles(ctx, jobs, mapX, mapY, mapW, mapH) {
    return Promise.all(jobs.map(function (job) {
      return tryTile(job.base).then(function (base) {
        return tryTile(job.names).then(function (names) {
          return { job: job, base: base, names: names };
        });
      });
    })).then(function (tiles) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mapX, mapY, mapW, mapH);
      ctx.clip();
      tiles.forEach(function (t) {
        if (t.base) ctx.drawImage(t.base, mapX + t.job.x, mapY + t.job.y);
      });
      tiles.forEach(function (t) {
        if (t.names) ctx.drawImage(t.names, mapX + t.job.x, mapY + t.job.y);
      });
      ctx.restore();
    });
  }

  function drawYouAreHere(ctx, x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 46, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(26,115,232,0.16)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 28, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(26,115,232,0.28)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fillStyle = BLUE;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawCategoryIcon(ctx, cx, cy, row) {
    var r = 22;
    var kind = row.kind;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (kind === "business") {
      ctx.fillStyle = PIN_GOLD;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = CORAL;
      ctx.stroke();
      var num = row.item && row.item.props && row.item.props.pin != null ? String(row.item.props.pin) : "";
      if (num) {
        ctx.fillStyle = NAVY;
        ctx.font = '800 ' + (num.length > 2 ? "16px" : "18px") + ' "Josefin Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(num, cx, cy + 1);
      }
    } else if (kind === "park") {
      ctx.fillStyle = PARK;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = GOLD;
      ctx.stroke();
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12);
      ctx.lineTo(cx - 10, cy + 2);
      ctx.lineTo(cx - 4, cy + 2);
      ctx.lineTo(cx - 9, cy + 12);
      ctx.lineTo(cx + 9, cy + 12);
      ctx.lineTo(cx + 4, cy + 2);
      ctx.lineTo(cx + 10, cy + 2);
      ctx.closePath();
      ctx.fill();
    } else if (kind === "access") {
      ctx.fillStyle = TEAL;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = GOLD;
      ctx.stroke();
      ctx.fillStyle = CREAM;
      ctx.font = '800 13px "Josefin Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PW", cx, cy + 1);
    } else if (isPierOrMarina(row.name, row.item)) {
      ctx.fillStyle = TEAL;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = GOLD;
      ctx.stroke();
      ctx.strokeStyle = CREAM;
      ctx.lineCap = "round";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 5);
      ctx.lineTo(cx + 10, cy - 5);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 5);
      ctx.lineTo(cx - 6, cy + 6);
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx, cy + 6);
      ctx.moveTo(cx + 6, cy - 5);
      ctx.lineTo(cx + 6, cy + 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 9);
      ctx.quadraticCurveTo(cx - 4, cy + 6, cx, cy + 9);
      ctx.quadraticCurveTo(cx + 4, cy + 12, cx + 10, cy + 9);
      ctx.stroke();
    } else {
      ctx.fillStyle = TEAL;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = GOLD;
      ctx.stroke();
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHeader(ctx, w, headerH, mark) {
    ctx.fillStyle = TEAL;
    ctx.fillRect(0, 0, w, headerH);
    var markSize = 88;
    var mx = 36, my = (headerH - markSize) / 2;
    if (mark) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx + markSize / 2, my + markSize / 2, markSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(mark, mx, my, markSize, markSize);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(mx + markSize / 2, my + markSize / 2, markSize / 2, 0, Math.PI * 2);
      ctx.strokeStyle = GOLD_HI;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    var textX = mx + markSize + 22;
    ctx.fillStyle = CREAM;
    ctx.font = '400 50px "Lilita One", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    var titleY = headerH / 2 + 8;
    ctx.fillText(TITLE, textX, titleY);
    ctx.fillStyle = SAND;
    ctx.font = '700 22px "Josefin Sans", sans-serif';
    ctx.fillText(TAGLINE, textX, titleY + 34);
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, headerH - 6, w, 6);
  }

  function drawFooter(ctx, y, w, h, qr) {
    ctx.fillStyle = TEAL;
    ctx.fillRect(0, y, w, h);
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, y, w, 6);
    var qrSize = Math.min(200, h - 36);
    var qx = w - 36 - qrSize;
    var qy = y + (h - qrSize) / 2;
    if (qr) {
      ctx.fillStyle = CREAM;
      roundRect(ctx, qx - 8, qy - 8, qrSize + 16, qrSize + 16, 12);
      ctx.fill();
      ctx.drawImage(qr, qx, qy, qrSize, qrSize);
    }
    ctx.fillStyle = CREAM;
    ctx.font = '700 36px "Josefin Sans", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(SHARE_HOST, 40, y + h / 2 + 4);
    ctx.font = '400 20px "Josefin Sans", sans-serif';
    ctx.fillStyle = SAND;
    ctx.fillText("Scan for the interactive map", 40, y + h / 2 + 36);
  }

  function drawHeadline(ctx, mapX, mapY, mapW, text) {
    ctx.font = '700 36px "Josefin Sans", sans-serif';
    var lines = wrapLines(ctx, text, mapW - 80, 2);
    var tw = 0;
    lines.forEach(function (ln) { tw = Math.max(tw, ctx.measureText(ln).width); });
    var padX = 28, padY = 14;
    var boxW = tw + padX * 2;
    var lineH = 42;
    var boxH = lines.length * lineH + padY * 2 - 6;
    var bx = mapX + (mapW - boxW) / 2;
    var by = mapY + 24;
    ctx.save();
    ctx.shadowColor = "rgba(8,21,40,0.35)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = TEAL;
    roundRect(ctx, bx, by, boxW, boxH, 22);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = CREAM;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    lines.forEach(function (ln, i) {
      ctx.fillText(ln, mapX + mapW / 2, by + padY + (i + 1) * lineH - 12);
    });
  }

  function drawNearbyBand(ctx, x, y, w, h, rows) {
    ctx.fillStyle = CREAM;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = TEAL;
    ctx.font = '700 22px "Josefin Sans", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Nearby", x + 36, y + 36);
    var rowH = Math.min(52, (h - 52) / Math.max(1, rows.length));
    rows.forEach(function (row, i) {
      var ry = y + 54 + i * rowH + rowH / 2;
      drawCategoryIcon(ctx, x + 58, ry, row);
      ctx.fillStyle = NAVY;
      ctx.font = '700 26px "Josefin Sans", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      var lines = wrapLines(ctx, row.name, w - 130, 1);
      ctx.fillText(lines[0] || row.name, x + 90, ry + 1);
    });
  }

  function drawAdCard(ctx, x, y, w, h, ad, logoImg) {
    ctx.fillStyle = SAND;
    ctx.fillRect(x, y, w, h);
    var boxX = x + 28, boxY = y + 16, boxW = w - 56, boxH = h - 28;
    ctx.save();
    ctx.shadowColor = "rgba(8,21,40,0.18)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = CREAM;
    roundRect(ctx, boxX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    roundRect(ctx, boxX, boxY, boxW, boxH, 18);
    ctx.stroke();

    ctx.fillStyle = TEAL;
    ctx.font = '700 18px "Josefin Sans", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    var kicker = ad.sample ? "SAMPLE AD  \u2022  Featured on the Holden Beach Family Map" : "Featured on the Holden Beach Family Map";
    ctx.fillText(kicker, boxX + 24, boxY + 32);

    var logoSize = 96;
    var textX = boxX + 24;
    var art = logoImg;
    if (art) {
      var lx = boxX + 24, ly = boxY + 48;
      ctx.fillStyle = "#fff";
      roundRect(ctx, lx, ly, logoSize, logoSize, 12);
      ctx.fill();
      var pad = 8;
      var iw = art.width, ih = art.height;
      var scale = Math.min((logoSize - pad * 2) / iw, (logoSize - pad * 2) / ih);
      var dw = iw * scale, dh = ih * scale;
      ctx.drawImage(art, lx + (logoSize - dw) / 2, ly + (logoSize - dh) / 2, dw, dh);
      textX = lx + logoSize + 20;
    }
    ctx.fillStyle = NAVY;
    ctx.font = '700 34px "Josefin Sans", sans-serif';
    var nameLines = wrapLines(ctx, ad.name, boxX + boxW - textX - 20, 2);
    var ny = boxY + 70;
    nameLines.forEach(function (ln, i) {
      ctx.fillText(ln, textX, ny + i * 38);
    });
    if (ad.deal) {
      ctx.fillStyle = TEAL;
      ctx.font = '400 22px "Josefin Sans", sans-serif';
      var dealLines = wrapLines(ctx, ad.deal, boxX + boxW - textX - 20, 2);
      dealLines.forEach(function (ln, i) {
        ctx.fillText(ln, textX, ny + nameLines.length * 38 + 12 + i * 26);
      });
    }
    if (ad.sample) {
      ctx.save();
      ctx.fillStyle = CORAL;
      ctx.font = '800 16px "Josefin Sans", sans-serif';
      ctx.textAlign = "right";
      ctx.fillText("SAMPLE \u2014 not a live advertiser", boxX + boxW - 20, boxY + boxH - 16);
      ctx.restore();
    }
  }

  function layoutFor(opts, hasAt, nearCount, hasAd) {
    var story = !!opts.story;
    var w = story ? STORY_W : FEED_W;
    var h = story ? STORY_H : FEED_H;
    var headerH = 168;
    var footerH = 220;
    var nearH = nearCount ? Math.min(story ? 400 : 320, 58 + nearCount * 52 + 20) : 0;
    var adH = hasAd ? (story ? 240 : 210) : 0;
    var mapH = h - headerH - footerH - nearH - adH;
    if (mapH < 420) {
      var overflow = 420 - mapH;
      if (nearH > 160) {
        var cut = Math.min(overflow, nearH - 160);
        nearH -= cut;
        overflow -= cut;
      }
      if (overflow > 0 && adH > 170) {
        var cutA = Math.min(overflow, adH - 170);
        adH -= cutA;
        overflow -= cutA;
      }
      mapH = h - headerH - footerH - nearH - adH;
    }
    return {
      w: w, h: h, headerH: headerH, footerH: footerH, mapY: headerH, mapH: mapH,
      adY: headerH + mapH, adH: adH, nearY: headerH + mapH + adH, nearH: nearH,
      footerY: headerH + mapH + adH + nearH
    };
  }

  function renderImage(opts) {
    opts = opts || {};
    var lat = opts.lat, lng = opts.lng;
    var islandOnly = !!opts.islandOnly;
    var general = !!opts.general;
    var origin = { lat: lat, lng: lng };
    return fontsReady().then(function () {
      var road = (!islandOnly && window.HBRoad) ? Promise.race([window.HBRoad.load(), new Promise(function (r) { setTimeout(r, 4000); })]).catch(function () {}) : Promise.resolve();
      return road.then(function () { return Promise.all([
        islandOnly ? Promise.resolve([]) : loadFeatures(),
        loadImage(MARK_SRC),
        loadImage(QR_SRC)
      ]); });
    }).then(function (pack) {
      var features = pack[0] || [];
      var mark = pack[1];
      var qr = pack[2];
      var at = null, nearby = [], ad = null;
      if (!islandOnly) {
        var rows = scored(features, origin);
        at = pickAt(rows);
        nearby = pickNearby(rows, at);
        if (opts.includeAt === false) at = null;
        if (opts.nearbyIds) {
          var allow = {};
          opts.nearbyIds.forEach(function (id) { allow[id] = true; });
          nearby = nearby.filter(function (n) { return allow[nKey(n)]; });
        }
        if (at) ad = advertiserFrom(at, opts);
      }
      var lay = layoutFor(opts, !!at, nearby.length, !!ad);
      var zoom = islandOnly ? ISLAND_Z : (general ? AREA_Z : CLOSE_Z);
      var center = islandOnly ? ISLAND_CENTER : origin;
      if (islandOnly) {
        var west = lngToX(-78.4050, ISLAND_Z), east = lngToX(-78.2100, ISLAND_Z);
        var span = east - west;
        if (span > 0) {
          var fitZ = ISLAND_Z + Math.log2((lay.w - 40) / span);
          zoom = Math.max(12, Math.min(14, fitZ));
        }
        center = ISLAND_CENTER;
      }
      zoom = Math.round(zoom);
      var x0 = lngToX(center.lng, zoom) - lay.w / 2;
      var y0 = latToY(center.lat, zoom) - lay.mapH / 2;
      syncPalette();
      var canvas = document.createElement("canvas");
      canvas.width = lay.w;
      canvas.height = lay.h;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = WATER;
      ctx.fillRect(0, 0, lay.w, lay.h);
      drawHeader(ctx, lay.w, lay.headerH, mark);
      var jobs = collectTileJobs(zoom, x0, y0, lay.w, lay.mapH);
      var logoP = (ad && ad.logo) ? loadImage(ad.logo) : Promise.resolve(null);
      var photoP = (ad && ad.photo) ? loadImage(ad.photo) : Promise.resolve(null);
      return Promise.all([drawTiles(ctx, jobs, 0, lay.mapY, lay.w, lay.mapH), logoP, photoP]).then(function (drawn) {
        /* Prefer paid photo/ad art when present, otherwise the logo. */
        var logoImg = drawn[2] || drawn[1];
        drawHeader(ctx, lay.w, lay.headerH, mark);
        if (!islandOnly) {
          var dx = lngToX(lat != null ? origin.lng : center.lng, zoom) - x0;
          var dy = latToY(origin.lat, zoom) - y0 + lay.mapY;
          drawYouAreHere(ctx, dx, dy);
          ctx.font = '700 20px "Josefin Sans", sans-serif';
          var label = "You are here";
          var lw = ctx.measureText(label).width;
          var lx = Math.min(lay.w - lw - 36, Math.max(20, dx + 28));
          var ly = Math.min(lay.mapY + lay.mapH - 28, Math.max(lay.mapY + 20, dy - 36));
          ctx.fillStyle = "rgba(8,21,40,0.72)";
          roundRect(ctx, lx - 10, ly - 22, lw + 20, 32, 16);
          ctx.fill();
          ctx.fillStyle = CREAM;
          ctx.textAlign = "left";
          ctx.textBaseline = "alphabetic";
          ctx.fillText(label, lx, ly);
          if (at) drawHeadline(ctx, 0, lay.mapY, lay.w, atHeadline(at.name));
        }
        if (ad && lay.adH) drawAdCard(ctx, 0, lay.adY, lay.w, lay.adH, ad, logoImg);
        if (nearby.length && lay.nearH) drawNearbyBand(ctx, 0, lay.nearY, lay.w, lay.nearH, nearby);
        drawFooter(ctx, lay.footerY, lay.w, lay.footerH, qr);
        var caption = islandOnly
          ? (DEFAULT_CAPTION_LEAD + " Find your spot on The Holden Beach Family Map \u2192 " + SHARE_HOST + " #HoldenBeach #HoldenBeachFamilyMap")
          : buildCaption(at, nearby, ad);
        return canvasToBlob(canvas).then(function (blob) {
          return {
            canvas: canvas,
            blob: blob,
            caption: caption,
            at: at,
            nearby: nearby,
            advertiser: ad,
            zoom: zoom,
            width: lay.w,
            height: lay.h
          };
        });
      });
    });
  }

  function nKey(row) {
    var p = row.item && row.item.props;
    return (p && p.id) ? String(p.id) : (row.kind + ":" + row.name);
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (!blob) reject(new Error("Could not make the picture."));
          else resolve(blob);
        }, "image/png");
      } else {
        try {
          var data = canvas.toDataURL("image/png");
          var raw = atob(data.split(",")[1]);
          var arr = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
          resolve(new Blob([arr], { type: "image/png" }));
        } catch (e) { reject(e); }
      }
    });
  }

  /* ---------------- GPS / share ---------------- */

  function getPos(highAcc, timeout, maxAge) {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject({ code: 0, message: "unsupported" });
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: !!highAcc, timeout: timeout, maximumAge: maxAge
      });
    });
  }

  function cachedFix() {
    var st = window.HBMap && window.HBMap.state;
    if (st && st.userLatLng) {
      var ll = st.userLatLng;
      return { lat: typeof ll.lat === "function" ? ll.lat() : ll.lat, lng: typeof ll.lng === "function" ? ll.lng() : ll.lng, accuracy: null, source: "map" };
    }
    try {
      var raw = localStorage.getItem("hb-rental-v1");
      var obj = raw ? JSON.parse(raw) : null;
      if (obj && obj.source === "gps" && typeof obj.lat === "number" && typeof obj.lng === "number") {
        return { lat: obj.lat, lng: obj.lng, accuracy: obj.accuracy, source: "rental-gps" };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function requestGps() {
    return getPos(true, 8000, 60000).catch(function (err) {
      if (err && err.code === 1) throw err;
      return getPos(false, 10000, 60000);
    }).then(function (pos) {
      try { window.HBTrack && HBTrack.open(pos.coords.latitude, pos.coords.longitude); } catch (e) { /* ignore */ }
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        source: "gps"
      };
    });
  }

  function geoMessage(e) {
    if (e && e.code === 1) return "Location permission was denied. Turn on Location for this site in your browser settings.";
    if (e && e.code === 2) return "Your location is currently unavailable. Check that Location is on.";
    if (e && e.code === 3) return "Location is taking too long. Try again, or check that Location is on.";
    return "Couldn't get your location. Check location permissions and try again.";
  }

  function fileFromBlob(blob) {
    var name = "holden-beach-family-map.png";
    try { return new File([blob], name, { type: "image/png" }); }
    catch (e) { return null; }
  }

  function canShareFiles(file) {
    if (!navigator.share || !file) return false;
    try {
      if (navigator.canShare) return !!navigator.canShare({ files: [file] });
    } catch (e) { return false; }
    return true;
  }

  function facebookUrl() {
    return "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(shareLink());
  }

  /* ---------------- modal ---------------- */

  function ensureModal() {
    if (modal) return modal;
    var el = document.createElement("div");
    el.id = "share-spot-modal";
    el.className = "share-spot-modal";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "share-spot-title");
    el.innerHTML =
      '<div class="share-spot-sheet">' +
        '<div class="share-spot-head">' +
          '<h2 id="share-spot-title">Share my spot</h2>' +
          '<p class="share-spot-sub" id="share-spot-sub">Preview your picture, then share it to Instagram, Facebook, or a text. Your exact coordinates are never included.</p>' +
          '<button type="button" class="share-spot-close" id="share-spot-close" aria-label="Close">\u00d7</button>' +
        '</div>' +
        '<div class="share-spot-body">' +
          '<p class="share-spot-status" id="share-spot-status" hidden></p>' +
          '<div class="share-spot-preview-wrap" id="share-spot-preview-wrap" hidden><img id="share-spot-preview" alt="Preview of your branded map picture"></div>' +
          '<div class="share-spot-toggles" id="share-spot-toggles" hidden>' +
            '<label class="share-spot-toggle"><input type="checkbox" id="share-spot-general"> Show general area only</label>' +
          '</div>' +
          '<div class="share-spot-formats" id="share-spot-formats" hidden>' +
            '<button type="button" id="share-spot-feed" aria-pressed="true">Feed picture</button>' +
            '<button type="button" id="share-spot-story" aria-pressed="false">Story picture</button>' +
          '</div>' +
          '<div class="share-spot-picks" id="share-spot-picks" hidden></div>' +
          '<pre class="share-spot-caption" id="share-spot-caption" hidden></pre>' +
          '<div class="share-spot-actions" id="share-spot-actions" hidden>' +
            '<button type="button" class="share-spot-primary" id="share-spot-share">Share</button>' +
            '<button type="button" class="share-spot-secondary" id="share-spot-save">Save picture</button>' +
            '<button type="button" class="share-spot-secondary" id="share-spot-copy">Copy caption</button>' +
            '<a class="share-spot-fb" id="share-spot-fb" href="#" target="_blank" rel="noopener noreferrer">Share the map link on Facebook</a>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    el.addEventListener("click", function (e) {
      if (e.target === el) closeModal();
    });
    $("share-spot-close").addEventListener("click", closeModal);
    $("share-spot-general").addEventListener("change", function () {
      if (!session) return;
      session.general = $("share-spot-general").checked;
      refreshImage();
    });
    $("share-spot-feed").addEventListener("click", function () { setStory(false); });
    $("share-spot-story").addEventListener("click", function () { setStory(true); });
    $("share-spot-share").addEventListener("click", onShare);
    $("share-spot-save").addEventListener("click", onSave);
    $("share-spot-copy").addEventListener("click", onCopy);
    $("share-spot-fb").href = facebookUrl();
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal && !modal.hidden) closeModal();
    });
    modal = el;
    return el;
  }

  function setStory(on) {
    if (!session) return;
    session.story = !!on;
    $("share-spot-feed").setAttribute("aria-pressed", on ? "false" : "true");
    $("share-spot-story").setAttribute("aria-pressed", on ? "true" : "false");
    refreshImage();
  }

  function setStatus(msg, isError) {
    var el = $("share-spot-status");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; el.classList.remove("is-error"); return; }
    el.hidden = false;
    el.textContent = msg;
    el.classList.toggle("is-error", !!isError);
  }

  function openModal() {
    ensureModal();
    modal.hidden = false;
    document.body.classList.add("share-spot-open");
    closeOtherUi();
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.classList.remove("share-spot-open");
    if (session && session.previewUrl) {
      try { URL.revokeObjectURL(session.previewUrl); } catch (e) { /* ignore */ }
      session.previewUrl = null;
    }
  }

  function closeOtherUi() {
    var rental = $("rental-panel");
    if (rental) rental.hidden = true;
    var btn = $("btn-rental");
    if (btn) btn.setAttribute("aria-expanded", "false");
    var sheet = $("popup-sheet");
    if (sheet && !sheet.hidden && window.HBMap && window.HBMap.map) {
      try { window.HBMap.map.closePopup(); } catch (e) { /* ignore */ }
    }
  }

  function renderPicks() {
    var box = $("share-spot-picks");
    if (!box || !session) return;
    if (session.islandOnly || (!session.at && !(session.nearby && session.nearby.length))) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    var html = "<h3>Include on the picture</h3>";
    if (session.at) {
      html += '<label><input type="checkbox" data-share-at value="1"' + (session.includeAt !== false ? " checked" : "") + "> " +
        escapeHtml(atHeadline(session.at.name)) + "</label>";
    }
    (session.nearbyAll || session.nearby || []).forEach(function (n) {
      var id = nKey(n);
      var on = !session.excluded || !session.excluded[id];
      html += '<label><input type="checkbox" data-share-near value="' + escapeHtml(id) + '"' + (on ? " checked" : "") + "> " +
        escapeHtml(n.name) + "</label>";
    });
    box.innerHTML = html;
    box.hidden = false;
    box.querySelectorAll("input").forEach(function (input) {
      input.addEventListener("change", function () {
        if (!session) return;
        if (input.hasAttribute("data-share-at")) session.includeAt = input.checked;
        if (input.hasAttribute("data-share-near")) {
          session.excluded = session.excluded || {};
          if (input.checked) delete session.excluded[input.value];
          else session.excluded[input.value] = true;
        }
        refreshImage();
      });
    });
  }

  function showResult(result) {
    if (session && session.previewUrl) {
      try { URL.revokeObjectURL(session.previewUrl); } catch (e) { /* ignore */ }
    }
    var url = URL.createObjectURL(result.blob);
    session.blob = result.blob;
    session.previewUrl = url;
    session.caption = result.caption;
    session.at = result.at;
    session.nearby = result.nearby;
    session.advertiser = result.advertiser;
    if (!session.nearbyAll && result.nearby) session.nearbyAll = result.nearby.slice();
    var img = $("share-spot-preview");
    img.src = url;
    $("share-spot-preview-wrap").hidden = false;
    $("share-spot-toggles").hidden = !!session.islandOnly;
    $("share-spot-formats").hidden = false;
    $("share-spot-actions").hidden = false;
    var cap = $("share-spot-caption");
    cap.hidden = false;
    cap.textContent = result.caption;
    renderPicks();
  }

  function currentRenderOpts() {
    var nearbyIds = null;
    if (session.nearbyAll && session.excluded) {
      nearbyIds = session.nearbyAll.filter(function (n) { return !session.excluded[nKey(n)]; }).map(nKey);
    }
    return {
      lat: session.lat,
      lng: session.lng,
      islandOnly: !!session.islandOnly,
      general: !!session.general,
      story: !!session.story,
      includeAt: session.includeAt !== false,
      nearbyIds: nearbyIds,
      demoPaid: !!session.demoPaid
    };
  }

  function refreshImage() {
    if (!session) return Promise.resolve();
    setStatus("Making your picture\u2026");
    var btn = $("share-spot-share");
    if (btn) btn.disabled = true;
    return renderImage(currentRenderOpts()).then(function (result) {
      setStatus("");
      if (btn) btn.disabled = false;
      showResult(result);
    }).catch(function (err) {
      setStatus((err && err.message) || "Could not make the picture.", true);
      if (btn) btn.disabled = false;
    });
  }

  function startWithFix(fix, opts) {
    opts = opts || {};
    session = {
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      offMap: !inMapBounds(fix.lat, fix.lng),
      islandOnly: false,
      general: false,
      story: false,
      includeAt: true,
      excluded: {},
      nearbyAll: null,
      demoPaid: !!opts.demoPaid
    };
    openModal();
    $("share-spot-general").checked = false;
    $("share-spot-feed").setAttribute("aria-pressed", "true");
    $("share-spot-story").setAttribute("aria-pressed", "false");
    $("share-spot-preview-wrap").hidden = true;
    $("share-spot-toggles").hidden = true;
    $("share-spot-formats").hidden = true;
    $("share-spot-picks").hidden = true;
    $("share-spot-caption").hidden = true;
    $("share-spot-actions").hidden = true;
    if (session.offMap) {
      setStatus("You're outside the Holden Beach map area. You can still share a picture of the island.");
      session.islandOnly = true;
      var actions = $("share-spot-actions");
      actions.hidden = false;
      actions.innerHTML =
        '<button type="button" class="share-spot-primary" id="share-spot-island">Share a picture of the island instead</button>' +
        '<button type="button" class="share-spot-secondary" id="share-spot-cancel-off">Cancel</button>';
      $("share-spot-island").addEventListener("click", function () {
        /* restore default actions after first build */
        resetActions();
        refreshImage();
      });
      $("share-spot-cancel-off").addEventListener("click", closeModal);
      return;
    }
    resetActions();
    refreshImage();
  }

  function resetActions() {
    var actions = $("share-spot-actions");
    if (!actions) return;
    actions.innerHTML =
      '<button type="button" class="share-spot-primary" id="share-spot-share">Share</button>' +
      '<button type="button" class="share-spot-secondary" id="share-spot-save">Save picture</button>' +
      '<button type="button" class="share-spot-secondary" id="share-spot-copy">Copy caption</button>' +
      '<a class="share-spot-fb" id="share-spot-fb" href="' + facebookUrl() + '" target="_blank" rel="noopener noreferrer">Share the map link on Facebook</a>';
    $("share-spot-share").addEventListener("click", onShare);
    $("share-spot-save").addEventListener("click", onSave);
    $("share-spot-copy").addEventListener("click", onCopy);
  }

  function openShareSpot(opts) {
    opts = opts || {};
    ensureModal();
    openModal();
    if (opts.lat != null && opts.lng != null) {
      startWithFix({ lat: opts.lat, lng: opts.lng, accuracy: opts.accuracy || null }, opts);
      return;
    }
    setStatus("Finding your location\u2026");
    $("share-spot-preview-wrap").hidden = true;
    $("share-spot-toggles").hidden = true;
    $("share-spot-formats").hidden = true;
    $("share-spot-picks").hidden = true;
    $("share-spot-caption").hidden = true;
    $("share-spot-actions").hidden = true;
    var cached = cachedFix();
    requestGps().then(function (fix) {
      startWithFix(fix, opts);
    }).catch(function (err) {
      if (cached) {
        startWithFix(cached, opts);
        setStatus("Using your last location on this map.");
      } else {
        setStatus(geoMessage(err), true);
      }
    });
  }

  function onShare() {
    if (!session || !session.blob) return;
    var file = fileFromBlob(session.blob);
    var data = { text: session.caption, url: shareLink() };
    if (file && canShareFiles(file)) data.files = [file];
    if (navigator.share) {
      navigator.share(data).catch(function (err) {
        if (err && err.name === "AbortError") return;
        setStatus("Couldn't open the share menu. You can save the picture and copy the caption instead.", true);
      });
      return;
    }
    onSave();
    onCopy();
    setStatus("This browser has no share menu. The picture was saved and the caption was copied.");
  }

  function onSave() {
    if (!session || !session.blob) return;
    var url = session.previewUrl || URL.createObjectURL(session.blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "holden-beach-family-map.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function onCopy() {
    if (!session || !session.caption) return;
    var text = session.caption;
    function ok() { setStatus("Caption copied."); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); setStatus("Caption copied."); }
    catch (e) { setStatus("Copy the caption under the picture.", true); }
    ta.remove();
  }

  /* ---------------- entry points ---------------- */

  function injectRentalButton() {
    if ($("btn-share-spot")) return;
    var locate = $("rental-locate");
    if (!locate || !locate.parentNode) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-share-spot";
    btn.className = "rental-share-spot";
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M18 8a3 3 0 1 0-2.83-4H15a3 3 0 0 0 .09.72L8.7 11.1a3 3 0 1 0 0 1.8l6.39 6.38A3 3 0 0 0 15 19.28 3 3 0 1 0 16.83 16H15a3 3 0 0 0-.09-.72l6.39-6.38A3 3 0 0 0 18 8z"/></svg><span>Share my spot</span>';
    locate.parentNode.insertBefore(btn, locate.nextSibling);
    var hint = document.createElement("p");
    hint.className = "rental-share-hint";
    hint.textContent = "Post a branded map of where you are to Instagram, Facebook, or a text.";
    locate.parentNode.insertBefore(hint, btn.nextSibling);
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      openShareSpot();
    });
  }

  function locPopupHtml() {
    return '<div class="popup hb-share-loc-popup">' +
      '<div class="popup-kicker">Your location</div>' +
      "<h2>You are here</h2>" +
      '<button type="button" class="share-spot-btn" data-share-spot>Share my spot</button>' +
      "</div>";
  }

  function enhanceLocMarker() {
    var st = window.HBMap && window.HBMap.state;
    var m = st && st.locMarker;
    if (!m || m._shareSpotBound) return;
    m._shareSpotBound = true;
    m.options.interactive = true;
    m.options.keyboard = true;
    try {
      m.setIcon(L.divIcon({
        className: "hb-loc-icon",
        html: '<div class="hb-loc-dot"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -12]
      }));
    } catch (e) { /* keep original icon */ }
    var el = m.getElement && m.getElement();
    if (el) {
      if (L.DomUtil) L.DomUtil.addClass(el, "leaflet-interactive");
      el.style.pointerEvents = "auto";
      el.style.cursor = "pointer";
      el.setAttribute("title", "You are here");
    }
    try {
      if (typeof m._initInteraction === "function") m._initInteraction();
    } catch (e2) { /* ignore */ }
    try {
      m.bindPopup(locPopupHtml, { maxWidth: 280, className: "hb-loc-popup" });
    } catch (e3) { /* ignore */ }
  }

  function watchLocMarker() {
    enhanceLocMarker();
    var map = window.HBMap && window.HBMap.map;
    if (map && !map._shareSpotWatch) {
      map._shareSpotWatch = true;
      map.on("layeradd", function () { enhanceLocMarker(); });
    }
  }

  function onDocClick(e) {
    var t = e.target && e.target.closest && e.target.closest("[data-share-spot], #btn-share-spot");
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    openShareSpot();
  }

  function init() {
    injectRentalButton();
    ensureModal();
    document.addEventListener("click", onDocClick, true);
    if (window.HBMap && window.HBMap.map) watchLocMarker();
    else {
      var n = 0;
      var timer = setInterval(function () {
        n += 1;
        injectRentalButton();
        if (window.HBMap && window.HBMap.map) {
          watchLocMarker();
          clearInterval(timer);
        } else if (n > 80) clearInterval(timer);
      }, 250);
    }
  }

  window.HBShareSpot = {
    open: openShareSpot,
    renderImage: renderImage,
    buildCaption: buildCaption,
    inMapBounds: inMapBounds,
    SHARE_URL: SHARE_URL
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
