/* Google-Maps-style type-ahead for address boxes (My Rental and event location).
   Local index: data/addresses.json (Brunswick County GIS address points within
   ~4.5 miles of the Holden Beach bridge: Holden Beach, Supply, Bolivia, Oak Island,
   Shallotte). Fallback: Photon (OSM), debounced, keyless. */
(function () {
  "use strict";
  var TOWNS = ["Holden Beach", "Supply", "Bolivia", "Oak Island", "Shallotte"];
  /* Island, causeway and mainland within ~4.5 miles of the bridge (east edge past Oak Island / Sunset Harbor). */
  var BBOX = { west: -78.365, south: 33.852, east: -78.180, north: 34.040 };
  var MAX = 8;
  var index = null, loading = null;
  var dataUrl = "data/addresses.json";
  var ABBR = { street: "st", st: "st", drive: "dr", dr: "dr", road: "rd", rd: "rd", boulevard: "blvd", blvd: "blvd",
    avenue: "ave", ave: "ave", lane: "ln", ln: "ln", court: "ct", ct: "ct", circle: "cir", cir: "cir",
    place: "pl", pl: "pl", trail: "trl", way: "way", east: "e", west: "w", southwest: "sw", southeast: "se" };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function norm(s) { return String(s || "").toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim(); }
  function tokens(s) {
    return norm(s).replace(/\b(holden beach|supply|bolivia|oak island|shallotte|varnamtown|nc|north carolina|28462|28422|28465|28470)\b/g, " ").split(" ").filter(Boolean);
  }

  function distMeters(lat1, lng1, lat2, lng2) {
    var R = 6371000, toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad, dLng = (lng2 - lng1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function load(url) {
    if (url) dataUrl = url;
    if (index) return Promise.resolve(index);
    if (loading) return loading;
    loading = fetch(dataUrl).then(function (r) { return r.json(); }).then(function (d) {
      index = (d.a || []).map(function (r) {
        var parts = norm(r[0]).split(" ");
        return { label: r[0], lat: r[1], lng: r[2], town: TOWNS[r[3]] || "", num: parts[0],
          words: parts.slice(1).map(function (w) { return ABBR[w] || w; }) };
      });
      return index;
    }).catch(function () { loading = null; return []; });
    return loading;
  }

  function wordMatch(words, t) {
    var tt = ABBR[t] || t;
    for (var i = 0; i < words.length; i++) {
      if (words[i].indexOf(t) === 0 || words[i].indexOf(tt) === 0) return true;
    }
    return false;
  }

  function searchLocal(q) {
    var toks = tokens(q);
    if (!toks.length || !index) return [];
    var num = /^\d/.test(toks[0]) ? toks.shift() : null;
    if (!num && toks.join("").length < 2) return [];
    var out = collect(toks, num);
    /* House number that does not exist on that street (e.g. "1500 stone chimney road"):
       offer the real addresses on the matching street(s) with the closest house numbers. */
    var near = false;
    if (!out.length && num && toks.length) { out = collect(toks, null); near = true; }
    out.sort(function (x, y) {
      if (near) {
        var dx = Math.abs(parseInt(x.a.num, 10) - parseInt(num, 10)), dy = Math.abs(parseInt(y.a.num, 10) - parseInt(num, 10));
        if (dx !== dy) return dx - dy;
      }
      return x.rank - y.rank || (parseInt(x.a.num, 10) - parseInt(y.a.num, 10)) || (x.a.label < y.a.label ? -1 : 1);
    });
    return out.slice(0, MAX).map(function (o) {
      return { label: o.a.label, sub: o.a.town + ", NC", lat: o.a.lat, lng: o.a.lng, source: "county-gis" };
    });
  }

  function collect(toks, num) {
    var out = [];
    for (var i = 0; i < index.length; i++) {
      var a = index[i];
      if (num && a.num.indexOf(num) !== 0) continue;
      var ok = true;
      for (var j = 0; j < toks.length; j++) { if (!wordMatch(a.words, toks[j])) { ok = false; break; } }
      if (!ok) continue;
      var rank = (num && a.num === num ? 0 : 2) + (a.town === "Holden Beach" ? 0 : 1);
      out.push({ a: a, rank: rank });
    }
    return out;
  }

  function searchPhoton(q) {
    var url = "https://photon.komoot.io/api/?limit=6&lat=33.914&lon=-78.272&bbox=" +
      [BBOX.west, BBOX.south, BBOX.east, BBOX.north].join(",") + "&q=" + encodeURIComponent(q + " Holden Beach NC");
    return fetch(url).then(function (r) { return r.ok ? r.json() : { features: [] }; }).then(function (d) {
      return (d.features || []).map(function (f) {
        var p = f.properties || {}, c = (f.geometry || {}).coordinates || [];
        var line = [p.housenumber, p.street || p.name].filter(Boolean).join(" ");
        return { label: line || p.name || q, sub: [p.city || p.district, p.state].filter(Boolean).join(", "),
          lat: Number(c[1]), lng: Number(c[0]), source: "photon" };
      }).filter(function (h) {
        return isFinite(h.lat) && isFinite(h.lng) && h.lng >= BBOX.west && h.lng <= BBOX.east && h.lat >= BBOX.south && h.lat <= BBOX.north;
      });
    }).catch(function () { return []; });
  }

  function nearest(lat, lng, maxMeters) {
    maxMeters = maxMeters == null ? 80 : maxMeters;
    return load().then(function (list) {
      if (!list || !list.length) return null;
      var best = null, bestD = Infinity;
      for (var i = 0; i < list.length; i++) {
        var d = distMeters(lat, lng, list[i].lat, list[i].lng);
        if (d < bestD) { bestD = d; best = list[i]; }
      }
      if (!best || bestD > maxMeters) return null;
      return { label: best.label, sub: best.town + ", NC", lat: best.lat, lng: best.lng, source: "county-gis", meters: bestD };
    });
  }

  function highlight(label, q) {
    var toks = tokens(q), words = label.split(" ");
    return words.map(function (w) {
      var lw = w.toLowerCase();
      for (var i = 0; i < toks.length; i++) {
        if (lw.indexOf(toks[i]) === 0) return "<b>" + esc(w.slice(0, toks[i].length)) + "</b>" + esc(w.slice(toks[i].length));
      }
      return esc(w);
    }).join(" ");
  }

  var PIN = '<svg class="sg-pin" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';

  function attach(opts) {
    opts = opts || {};
    var input = typeof opts.input === "string" ? $(opts.input) : opts.input;
    var ul = typeof opts.list === "string" ? $(opts.list) : opts.list;
    var form = typeof opts.form === "string" ? $(opts.form) : opts.form;
    var onPick = opts.onPick;
    if (opts.dataUrl) dataUrl = opts.dataUrl;
    if (!input || !ul) return null;

    var items = [], active = -1, remoteTimer = null, remoteSeq = 0;

    function hide() {
      ul.hidden = true;
      ul.innerHTML = "";
      input.setAttribute("aria-expanded", "false");
      items = [];
      active = -1;
    }

    function render(list, q, note) {
      items = list;
      active = -1;
      if (!list.length) { hide(); return; }
      ul.innerHTML = list.map(function (h, i) {
        return '<li role="option" id="' + esc(input.id || "sg") + "-opt-" + i + '"><button type="button" data-i="' + i + '">' + PIN +
          '<span class="sg-text"><span class="sg-main">' + highlight(h.label, q) + '</span><span class="sg-sub">' + esc(h.sub || "") + "</span></span></button></li>";
      }).join("") + (note ? '<li class="sg-note">' + esc(note) + "</li>" : "");
      ul.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }

    function pick(i) {
      var h = items[i];
      if (!h) return;
      hide();
      input.value = h.label;
      input.blur();
      if (typeof onPick === "function") onPick(h, h.label);
    }

    function onInput() {
      var q = input.value;
      clearTimeout(remoteTimer);
      var seq = ++remoteSeq;
      if (norm(q).length < 2) { hide(); return; }
      load().then(function () {
        if (seq !== remoteSeq) return;
        var hits = searchLocal(q);
        render(hits, q, hits.length ? "Holden Beach area addresses · Brunswick County GIS" : "");
        if (!hits.length && norm(q).length >= 4) {
          remoteTimer = setTimeout(function () {
            searchPhoton(q).then(function (r) { if (seq === remoteSeq && r.length) render(r, q, "Results from OpenStreetMap (Photon)"); });
          }, 450);
        }
      });
    }

    function setActive(n) {
      if (!items.length) return;
      active = (n + items.length) % items.length;
      Array.prototype.forEach.call(ul.querySelectorAll("button"), function (b, i) { b.classList.toggle("is-active", i === active); });
    }

    input.addEventListener("input", onInput);
    input.addEventListener("focus", function () { load(); if (input.value) onInput(); });
    input.addEventListener("keydown", function (e) {
      if (ul.hidden) return;
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Escape") { hide(); }
      else if (e.key === "Enter" && active >= 0) { e.preventDefault(); e.stopPropagation(); pick(active); }
    });
    ul.addEventListener("pointerdown", function (e) { e.preventDefault(); });
    ul.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-i]");
      if (b) pick(Number(b.getAttribute("data-i")));
    });
    input.addEventListener("blur", function () { setTimeout(hide, 200); });
    if (form) form.addEventListener("submit", function () { hide(); }, true);

    return { hide: hide, load: load };
  }

  function boot() {
    if ($("rental-address") && $("rental-suggest")) {
      attach({
        input: "rental-address",
        list: "rental-suggest",
        form: "rental-form",
        onPick: function (h, label) {
          if (window.HBRental && window.HBRental.apply) {
            window.HBRental.apply({ lat: h.lat, lng: h.lng, label: h.label + (h.sub ? ", " + h.sub : ""), source: h.source }, label || h.label);
          }
        }
      });
    }
  }

  window.HBAddressSuggest = {
    load: load,
    searchLocal: searchLocal,
    searchPhoton: searchPhoton,
    nearest: nearest,
    attach: attach,
    bbox: BBOX
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
