/* Today's Beach Brief: tides, NWS forecast, UV, beach-day rating, fishing window, rip current, parking. */
(function () {
  "use strict";

  var CACHE_KEY = "hb-brief-cache-v2";
  var CACHE_MS = 30 * 60 * 1000;
  var STATIONS = [
    {
      key: "west",
      id: "8659665",
      name: "Bowen Point, Shallotte Inlet",
      end: "West End",
      place: "Shallotte Inlet"
    },
    {
      key: "east",
      id: "8659414",
      name: "Varnamtown, Lockwoods Folly River",
      end: "East End",
      place: "Lockwoods Folly"
    }
  ];
  var LAT = 33.914;
  var LON = -78.27;
  var NWS_POINTS = "https://api.weather.gov/points/" + LAT + "," + LON;
  var NWS_FORECAST = "https://api.weather.gov/gridpoints/ILM/79,60/forecast";
  var NWS_SRF_LIST = "https://api.weather.gov/products/types/SRF/locations/ILM";
  var BEACH_FORECAST_URL = "https://www.weather.gov/beach/ilm";
  var RIP_SAFETY_URL = "https://www.weather.gov/safety/ripcurrent";
  /* NWS daily rip current forecast season (Keith, Dec 10 2026: April 1 or mid-April
     through October 31, so no day is named). Used in the off-season note below. */
  var RIP_FORECAST_SEASON = "April through October";
  var OFFSEASON_NOTE = "The National Weather Service issues the daily rip current forecast from " +
    RIP_FORECAST_SEASON + ". " +
    "Rip currents can happen any time of year, so check the posted flags before you go in.";
  /* Seasonal "posted flag" lines in the Tri-Beach status (Keith, Dec 10 2026):
     1. the Fire Station flag line from the Tri-Beach page, and
     2. "Posted flags on the beach and fire department guidance are the authority…"
     Shown April 1 through October 31, hidden November 1 through March 31
     (America/New_York date), so they return on their own on April 1. */
  var FLAG_LINES_SEASON_START_MONTH = 4;  // April
  var FLAG_LINES_SEASON_END_MONTH = 10;   // October
  var UV_URL = "https://api.open-meteo.com/v1/forecast?latitude=" + LAT +
    "&longitude=" + LON + "&daily=uv_index_max&timezone=America%2FNew_York";
  var ADVERTISE_URL = "advertise/";

  function $(id) { return document.getElementById(id); }

  function nyDateStr(d) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit"
    }).format(d);
  }

  function nyWeekday(d) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", weekday: "long"
    }).format(d);
  }

  function nyMonth(d) {
    return Number(new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", month: "numeric"
    }).format(d));
  }

  function addDaysYmd(ymd, days) {
    var p = ymd.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
    return d.toISOString().slice(0, 10);
  }

  function formatClock(t) {
    var hm = (t.split(" ")[1] || "00:00").split(":");
    var h = parseInt(hm[0], 10);
    var m = hm[1];
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + m + " " + ap;
  }

  function parseTideDate(t) { return t.split(" ")[0]; }

  function parseTideMinutes(t) {
    var parts = t.split(" ");
    var hm = (parts[1] || "00:00").split(":");
    return parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
  }

  function minutesToClock(mins) {
    mins = (mins + 24 * 60) % (24 * 60);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + String(m).padStart(2, "0") + " " + ap;
  }

  function tideUrl(begin, hours, stationId) {
    return "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter" +
      "?product=predictions&application=HoldenBeachMap" +
      "&begin_date=" + begin.replace(/-/g, "") +
      "&range=" + hours +
      "&datum=MLLW&station=" + encodeURIComponent(stationId) +
      "&time_zone=lst_ldt&units=english&interval=hilo&format=json";
  }

  function stationMeta(key) {
    for (var i = 0; i < STATIONS.length; i++) {
      if (STATIONS[i].key === key) return STATIONS[i];
    }
    return null;
  }

  function applyStationResult(part, cachedStation, meta) {
    if (part && part.ok && part.value && part.value.predictions) {
      return { id: meta.id, name: meta.name, predictions: part.value.predictions };
    }
    if (cachedStation && cachedStation.predictions) {
      return {
        id: cachedStation.id || meta.id,
        name: cachedStation.name || meta.name,
        predictions: cachedStation.predictions,
        stale: true
      };
    }
    return { id: meta.id, name: meta.name, predictions: null, error: true };
  }

  /* Prefer west-end / Shallotte Inlet (beachfront) timing; fall back to the east end. */
  function pickPrimary(data) {
    var stations = (data && data.stations) || {};
    if (stations.west && stations.west.predictions) {
      return { key: "west", station: stations.west, tides: stations.west.predictions };
    }
    if (stations.east && stations.east.predictions) {
      return { key: "east", station: stations.east, tides: stations.east.predictions };
    }
    return null;
  }

  function getCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.ts) return null;
      return obj;
    } catch (e) { return null; }
  }

  function setCache(data) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { /* private mode */ }
  }

  var UV_CACHE_KEY = "hb-uv-v1";
  function getUvCache(day) {
    try {
      var o = JSON.parse(localStorage.getItem(UV_CACHE_KEY) || "null");
      return o && o.day === day && o.uv ? o.uv : null;
    } catch (e) { return null; }
  }
  function setUvCache(day, uv) {
    try { localStorage.setItem(UV_CACHE_KEY, JSON.stringify({ day: day, uv: uv })); } catch (e) { /* private mode */ }
  }

  function fetchJson(url, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    return fetch(url, { headers: headers }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function settledValue(p) {
    return p.then(function (v) { return { ok: true, value: v }; },
      function (e) { return { ok: false, error: e }; });
  }

  function parseWindMph(s) {
    var nums = String(s || "").match(/\d+/g);
    if (!nums) return 0;
    return Math.max.apply(null, nums.map(Number));
  }

  function uvLabel(v) {
    if (v == null || isNaN(v)) return null;
    var n = Number(v);
    var name = n < 3 ? "Low" : n < 6 ? "Moderate" : n < 8 ? "High" : n < 11 ? "Very High" : "Extreme";
    return { value: Math.round(n * 10) / 10, name: name };
  }

  function beachRating(period) {
    if (!period) return { label: "—", note: "Need a forecast to rate the beach day." };
    var temp = Number(period.temperature);
    var wind = parseWindMph(period.windSpeed);
    var popObj = period.probabilityOfPrecipitation || {};
    var pop = popObj.value;
    var forecast = String(period.shortForecast || "").toLowerCase();
    if (pop == null) {
      if (/thunderstorm|heavy rain/.test(forecast)) pop = 80;
      else if (/rain|shower/.test(forecast)) pop = 50;
      else if (/slight chance/.test(forecast)) pop = 20;
      else pop = 10;
    }
    var score = 3; // Good, then adjust
    if (pop >= 70 || /thunderstorm|heavy rain/.test(forecast)) score -= 2;
    else if (pop >= 50 || /likely/.test(forecast)) score -= 1;
    else if (pop >= 40 || /rain|shower/.test(forecast)) score -= 1;
    if (wind >= 25) score -= 2;
    else if (wind >= 18) score -= 1;
    if (!isNaN(temp) && (temp <= 55 || temp >= 98)) score -= 1;
    if (!isNaN(temp) && temp >= 72 && temp <= 88 && pop < 30 && wind < 15) score += 1;
    score = Math.max(1, Math.min(4, score));
    return {
      label: ["", "Poor", "Fair", "Good", "Great"][score],
      score: score,
      note: "Rough guide from today’s forecast."
    };
  }

  function pickForecast(periods) {
    var today = nyDateStr(new Date());
    var now = Date.now();
    var day = null, night = null, overnight = null;
    (periods || []).forEach(function (p) {
      var d = p.startTime ? nyDateStr(new Date(p.startTime)) : "";
      var name = p.name || "";
      var end = p.endTime ? new Date(p.endTime).getTime() : 0;
      if (p.isDaytime && (d === today || !day) && !day) {
        if (d === today) day = p;
      }
      if (!p.isDaytime) {
        if (/^Overnight$/i.test(name) && end > now) overnight = p;
        if (/(Tonight|\bNight)$/i.test(name) && d === today && !night) night = p;
      }
    });
    if (!day) {
      day = (periods || []).filter(function (p) { return p.isDaytime; })[0] || (periods || [])[0] || null;
    }
    if (!night) night = overnight;
    if (!night) {
      night = (periods || []).filter(function (p) {
        return !p.isDaytime && (p.endTime ? new Date(p.endTime).getTime() > now : true);
      })[0] || null;
    }
    return { day: day, night: night };
  }

  function fishingWindows(predictions, today, tomorrow) {
    var items = (predictions || []).filter(function (p) {
      var d = parseTideDate(p.t);
      return d === today || d === tomorrow;
    });
    var out = [];
    items.forEach(function (p) {
      var mid = parseTideMinutes(p.t);
      var start = mid - 60;
      var end = mid + 60;
      var d = parseTideDate(p.t);
      // If the window crosses midnight, still label by the tide's date
      out.push({
        date: d,
        text: minutesToClock(start) + " – " + minutesToClock(end),
        tide: p.type === "H" ? "high" : "low",
        when: formatClock(p.t)
      });
    });
    return out;
  }

  function inRipSeason(d) {
    var m = nyMonth(d || new Date());
    return m >= 5 && m <= 9;
  }

  function parseRipText(text) {
    if (!text) return null;
    if (/SURF ZONE FORECAST HAS ENDED/i.test(text) || /have ended/i.test(text) && /resume/i.test(text)) {
      return { ended: true };
    }
    var idx = text.search(/Coastal Brunswick/i);
    if (idx < 0) return null;
    var rest = text.slice(idx);
    var end = rest.search(/\n\$\$/);
    if (end > 0) rest = rest.slice(0, end);

    var todayName = nyWeekday(new Date()).toUpperCase();
    var blocks = rest.split(/\n\./);
    var block = null;
    var prefer = ["TODAY", "REST OF TODAY", todayName];
    for (var i = 0; i < blocks.length; i++) {
      var head = (blocks[i].split("...")[0] || "").replace(/^\s+/, "").toUpperCase();
      if (prefer.indexOf(head) >= 0) { block = blocks[i]; break; }
    }
    if (!block) return null;

    var ripSection = block.match(/Rip Current Risk\*?\s*\.{0,}\s*([\s\S]*?)(?:\nSurf Height|\nThunderstorm|\nUV |\nWater |\nWeather|\nHigh Temperature|\nWinds|\nTides|\nRemarks|$)/i);
    var chunk = ripSection ? ripSection[1] : block;
    var east = chunk.match(/East of Ocean Isle Beach\s*\.{0,}\s*(Low|Moderate|High)/i);
    var any = chunk.match(/\b(Low|Moderate|High)\b/i);
    var level = east ? east[1] : (any ? any[1] : null);
    if (!level) {
      var compact = block.match(/rip current risk\*?\s*[:.\s]*(Low|Moderate|High)/i);
      if (compact) level = compact[1];
    }
    if (!level) return null;
    return {
      ended: false,
      level: level.charAt(0).toUpperCase() + level.slice(1).toLowerCase(),
      zone: "Brunswick County beaches (east of Ocean Isle, including Holden Beach)"
    };
  }

  function loadRip() {
    if (!inRipSeason()) return Promise.resolve({ offSeason: true });
    return fetchJson(NWS_SRF_LIST).then(function (list) {
      var items = list["@graph"] || list.products || [];
      if (!items.length) return { offSeason: false, missing: true };
      var latest = items[0];
      var id = latest["@id"] || latest.id;
      if (!id) return { offSeason: false, missing: true };
      return fetchJson(id).then(function (prod) {
        var parsed = parseRipText(prod.productText || prod.product_text || "");
        if (!parsed) return { offSeason: false, unparsed: true };
        if (parsed.ended) return { offSeason: true };
        return parsed;
      });
    });
  }

  function loadAll(force) {
    var cached = getCache();
    if (!force && cached && Date.now() - cached.ts < CACHE_MS && cached.ok) {
      return Promise.resolve(cached);
    }
    var today = nyDateStr(new Date());
    var westMeta = stationMeta("west");
    var eastMeta = stationMeta("east");
    var westP = fetchJson(tideUrl(today, 60, westMeta.id));
    var eastP = fetchJson(tideUrl(today, 60, eastMeta.id));
    var wxP = fetchJson(NWS_FORECAST);
    var uvToday = getUvCache(today);
    /* UV max changes once a day: reuse today's reading and only call the free weather service when we have none. */
    var uvP = uvToday ? Promise.resolve(null) : fetchJson(UV_URL);
    var ripP = loadRip();
    return Promise.all([
      settledValue(westP), settledValue(eastP),
      settledValue(wxP), settledValue(uvP), settledValue(ripP)
    ]).then(function (parts) {
        var data = { ts: Date.now(), ok: false };
        var cachedStations = (cached && cached.stations) || {};
        data.stations = {
          west: applyStationResult(parts[0], cachedStations.west, westMeta),
          east: applyStationResult(parts[1], cachedStations.east, eastMeta)
        };
        if ((data.stations.west && data.stations.west.stale) ||
            (data.stations.east && data.stations.east.stale)) {
          data.stale = true;
        }
        var primary = pickPrimary(data);
        if (primary) {
          data.tides = primary.tides;
          data.stationName = primary.station.name;
          data.stationId = primary.station.id;
          data.primaryKey = primary.key;
        } else {
          data.tideError = true;
        }
        if (parts[2].ok && parts[2].value && parts[2].value.properties) {
          data.forecast = pickForecast(parts[2].value.properties.periods || []);
        } else if (cached && cached.forecast) {
          data.forecast = cached.forecast;
          data.stale = true;
        } else {
          data.forecastError = true;
        }
        if (uvToday) {
          data.uv = uvToday;
        } else if (parts[3].ok && parts[3].value && parts[3].value.daily) {
          var days = parts[3].value.daily.time || [];
          var uvs = parts[3].value.daily.uv_index_max || [];
          var i = days.indexOf(today);
          data.uv = uvLabel(i >= 0 ? uvs[i] : uvs[0]);
          if (data.uv) setUvCache(today, data.uv);
        } else if (cached && cached.uv) {
          data.uv = cached.uv;
        }
        if (parts[4].ok) data.rip = parts[4].value;
        else data.rip = { unparsed: true };
        data.ok = !!(data.tides || data.forecast);
        if (data.ok) setCache(data);
        else if (cached && (cached.tides || cached.forecast || cached.stations)) {
          cached.stale = true;
          return cached;
        }
        return data;
      });
  }

  function ft(v) {
    var n = Number(v);
    if (isNaN(n)) return v;
    return (Math.round(n * 10) / 10).toFixed(1) + " ft";
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ---------- Tides: station + day tabs, next-tide card, highlighted/dimmed rows ---------- */
  var tideDay = "today";
  var tideEnd = "west";

  function tideNaiveMin(t) { // "YYYY-MM-DD HH:MM" (station local = ET) -> minutes on a naive clock
    var p = t.split(" ");
    var d = p[0].split("-").map(Number);
    var hm = (p[1] || "00:00").split(":").map(Number);
    return Date.UTC(d[0], d[1] - 1, d[2], hm[0], hm[1]) / 60000;
  }

  function nyNaiveNowMin() { // "now" on the same naive Eastern clock
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", hourCycle: "h23"
    }).formatToParts(new Date());
    var v = {};
    parts.forEach(function (x) { v[x.type] = parseInt(x.value, 10); });
    return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute) / 60000;
  }

  function nextTideOf(predictions) {
    var now = nyNaiveNowMin();
    var list = predictions || [];
    for (var i = 0; i < list.length; i++) {
      if (tideNaiveMin(list[i].t) >= now) return { p: list[i], inMin: Math.round(tideNaiveMin(list[i].t) - now) };
    }
    return null;
  }

  function inText(mins) {
    if (mins < 1) return "now";
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h && m) return "in " + h + " h " + m + " min";
    if (h) return "in " + h + " h";
    return "in " + m + " min";
  }

  function eastOffsetNote(data, today) {
    var w = data.stations && data.stations.west && data.stations.west.predictions;
    var e = data.stations && data.stations.east && data.stations.east.predictions;
    if (!w || !e) return "";
    var wt = w.filter(function (p) { return parseTideDate(p.t) === today; });
    var et = e.filter(function (p) { return parseTideDate(p.t) === today; });
    if (!wt.length || wt.length !== et.length) return "";
    var diffs = [];
    for (var i = 0; i < wt.length; i++) {
      if (wt[i].type !== et[i].type) return "";
      diffs.push(Math.round(tideNaiveMin(et[i].t) - tideNaiveMin(wt[i].t)));
    }
    var lo = Math.min.apply(null, diffs), hi = Math.max.apply(null, diffs);
    if (lo < 0 || hi > 180) return "";
    return " Today the East End runs " + (lo === hi ? lo : lo + "–" + hi) + " minutes after the West End.";
  }

  function tidePanelHtml(data, today, tomorrow) {
    var meta = stationMeta(tideEnd);
    var rec = (data.stations || {})[tideEnd];
    if (!rec || rec.error || !rec.predictions) {
      return '<p class="brief-error">Tide times could not be loaded right now for the ' + escapeHtml(meta.end) + ".</p>";
    }
    var nowMin = nyNaiveNowMin();
    var nx = nextTideOf(rec.predictions);
    var day = tideDay === "tomorrow" ? tomorrow : today;
    var html = "";
    if (nx) {
      var nd = parseTideDate(nx.p.t);
      var when = nd === today ? "" : (nd === tomorrow ? " tomorrow" : "");
      html += '<div class="brief-next-tide"><div class="brief-next-main"><strong>Next: ' +
        (nx.p.type === "H" ? "High" : "Low") + " tide " + formatClock(nx.p.t) + escapeHtml(when) + "</strong> " +
        '<span class="brief-next-in">(' + inText(nx.inMin) + ")</span></div>" +
        '<div class="brief-next-sub">' + ft(nx.p.v) + " · " + escapeHtml(meta.end) + ", " + escapeHtml(meta.place) + "</div></div>";
    }
    var list = rec.predictions.filter(function (p) { return parseTideDate(p.t) === day; });
    var rows;
    if (!list.length) {
      rows = '<tr><td colspan="4">Not available</td></tr>';
    } else {
      rows = list.map(function (p) {
        var cls = "";
        if (nx && nx.p.t === p.t) cls = "is-next";
        else if (day === today && tideNaiveMin(p.t) < nowMin) cls = "is-past";
        return '<tr class="' + cls + '"><th scope="row">' + (p.type === "H" ? "High" : "Low") + "</th><td>" +
          formatClock(p.t) + "</td><td>" + ft(p.v) + "</td>" +
          '<td class="brief-tide-flag">' + (cls === "is-next" ? "Next" : "") + "</td></tr>";
      }).join("");
    }
    html += '<table class="brief-table brief-tide-table" aria-label="' + escapeHtml(meta.end + " tides, " + (day === today ? "today" : "tomorrow")) + '">' + rows + "</table>";
    html += '<p class="brief-meta">NOAA tide predictions for ' + escapeHtml(rec.name || meta.name) + " (station " + escapeHtml(rec.id || meta.id) +
      "). Heights are in feet, MLLW. East end / Lockwoods Folly River typically runs about 40–55 minutes later than the west end." +
      (tideEnd === "east" ? escapeHtml(eastOffsetNote(data, today)) : "") + "</p>";
    return html;
  }

  function tabBtn(attr, value, selected, label, sub, group) {
    return '<button type="button" role="tab" class="brief-tab-btn" id="brief-tt-' + group + "-" + value + '" ' + attr + '="' + value +
      '" aria-selected="' + selected + '" aria-controls="brief-tide-panel" tabindex="' + (selected ? "0" : "-1") + '">' +
      "<span>" + label + "</span>" + (sub ? '<small>' + sub + "</small>" : "") + "</button>";
  }

  function renderTides(data, today, tomorrow) {
    var stations = data.stations || {};
    var hasAny = (stations.west && stations.west.predictions) ||
      (stations.east && stations.east.predictions);
    if (data.tideError && !hasAny) {
      return '<p class="brief-error">Tide times could not be loaded right now.</p>';
    }
    return '<div class="brief-seg" role="tablist" aria-label="Choose tide station">' +
      tabBtn("data-tide-end", "west", tideEnd === "west", "West End", "Shallotte Inlet", "end") +
      tabBtn("data-tide-end", "east", tideEnd === "east", "East End", "Lockwoods Folly", "end") + "</div>" +
      '<div class="brief-seg" role="tablist" aria-label="Choose tide day">' +
      tabBtn("data-tide-day", "today", tideDay === "today", "Today", "", "day") +
      tabBtn("data-tide-day", "tomorrow", tideDay === "tomorrow", "Tomorrow", "", "day") + "</div>" +
      '<div id="brief-tide-panel" class="brief-tide-panel" role="tabpanel" aria-live="off">' +
      tidePanelHtml(data, today, tomorrow) + "</div>";
  }

  function paintTidePanel() {
    var el = $("brief-tide-panel");
    if (!el || !lastBriefData) return;
    var today = nyDateStr(new Date());
    el.innerHTML = tidePanelHtml(lastBriefData, today, addDaysYmd(today, 1));
  }

  function syncTideTabs() {
    Array.prototype.forEach.call(document.querySelectorAll("#brief-content [data-tide-day], #brief-content [data-tide-end]"), function (x) {
      var on = x.hasAttribute("data-tide-day")
        ? x.getAttribute("data-tide-day") === tideDay
        : x.getAttribute("data-tide-end") === tideEnd;
      x.setAttribute("aria-selected", String(on));
      x.setAttribute("tabindex", on ? "0" : "-1");
    });
  }

  function onTideTab(el) {
    if (el.hasAttribute("data-tide-day")) tideDay = el.getAttribute("data-tide-day") === "tomorrow" ? "tomorrow" : "today";
    else tideEnd = el.getAttribute("data-tide-end") === "east" ? "east" : "west";
    syncTideTabs();
    paintTidePanel();
  }

  var tideTimer = null;
  function startTideTimer() {
    if (tideTimer) return;
    tideTimer = setInterval(function () {
      var panel = $("brief-panel");
      if (!panel || panel.hidden) return;
      paintTidePanel();
    }, 60 * 1000);
  }

  /* ---------- Weather & Beach Conditions: sunrise/sunset, feels-like, wind now, water temp ---------- */
  var HB_LAT = 33.913, HB_LON = -78.30;

  function nyClockFromDate(d) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hour: "numeric", minute: "2-digit"
    }).format(new Date(d.getTime() + 30000)).replace(/\u202f/g, " ");
  }

  /* NOAA solar-position method (declination + equation of time), iterated at the event
     time; computed in the browser, accurate to about a minute. Sunrise/sunset at -0.833 deg. */
  function sunTimes(ymd, lat, lon) {
    var p = ymd.split("-").map(Number);
    var rad = Math.PI / 180;
    var midnightUtc = Date.UTC(p[0], p[1] - 1, p[2]);
    function solar(ms) { // returns { decl, eqTime (min) } for an instant
      var jd = ms / 86400000 + 2440587.5;
      var T = (jd - 2451545.0) / 36525;
      var L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
      var M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
      var e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
      var C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
        Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * rad) * 0.000289;
      var trueLong = L0 + C;
      var omega = 125.04 - 1934.136 * T;
      var lam = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
      var eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
      var eps = eps0 + 0.00256 * Math.cos(omega * rad);
      var decl = Math.asin(Math.sin(eps * rad) * Math.sin(lam * rad)) / rad;
      var y = Math.tan(eps * rad / 2); y = y * y;
      var eq = 4 / rad * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) +
        4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) -
        1.25 * e * e * Math.sin(2 * M * rad));
      return { decl: decl, eq: eq };
    }
    function event(rise) {
      var ms = midnightUtc + (rise ? 11 : 22) * 3600000; // first guess (UTC)
      for (var i = 0; i < 4; i++) {
        var sol = solar(ms);
        var cosH = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(sol.decl * rad))) -
          Math.tan(lat * rad) * Math.tan(sol.decl * rad);
        if (cosH < -1 || cosH > 1) return null;
        var ha = Math.acos(cosH) / rad;
        var minutesUtc = 720 - 4 * (lon + (rise ? ha : -ha)) - sol.eq;
        ms = midnightUtc + minutesUtc * 60000;
      }
      return new Date(ms);
    }
    var r = event(true), st = event(false);
    return r && st ? { rise: r, set: st } : null;
  }

  function compass16(deg) {
    if (deg == null || isNaN(deg)) return "";
    return ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(Number(deg) / 22.5) % 16];
  }

  function milesBetween(lat1, lon1, lat2, lon2) {
    var rad = Math.PI / 180, R = 3958.8;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  var NowConditions = (function () {
    var FRESH_MS = 2 * 60 * 60 * 1000;      // observations older than 2 h are not shown
    var REFRESH_MS = 10 * 60 * 1000;
    var OBS_STATIONS = [
      /* Keith's pick: Cape Fear Regional Jetport (Oak Island) is the source for every current
         condition. KCRE is used only if KSUT is missing or its report is older than 2 h. */
      { id: "KSUT", name: "Cape Fear Regional Jetport" },
      { id: "KCRE", name: "Grand Strand Airport (North Myrtle Beach)" }
    ];
    /* Water temperature (Keith's picks, Dec 10 2026): NDBC buoy 41024 Sunset Beach Nearshore
       (UNCW CORMP) is the main reading; NDBC 41108 Wilmington Harbor (CDIP 200 waverider) is
       shown alongside as the offshore reading. NDBC has no CORS, so both come through the map's
       Worker (/api/buoy). If 41024 is missing or older than 3 h, NOAA CO-OPS Wrightsville Beach
       pier (8658163) takes its place. Missing or stale readings are hidden, never estimated. */
    var WORKER = "https://hb-seashells-api.tourholdenbeach.workers.dev";
    var WATER_FALLBACK = { id: "8658163", name: "Wrightsville Beach pier (NOAA CO-OPS)" };
    var st = { temp: null, wind: null, feels: null, water: null }, at = 0, loading = false;

    function cToF(c) { return c * 9 / 5 + 32; }
    function kmhToMph(k) { return k / 1.609344; }
    function fresh(iso) { var t = new Date(iso).getTime(); return !isNaN(t) && Date.now() - t < FRESH_MS && t - Date.now() < 10 * 60 * 1000; }

    function readObs(i) {
      if (i >= OBS_STATIONS.length) return Promise.resolve(null);
      var s = OBS_STATIONS[i];
      return fetchJson("https://api.weather.gov/stations/" + s.id + "/observations/latest").then(function (o) {
        var p = (o && o.properties) || {};
        if (!p.timestamp || !fresh(p.timestamp)) throw new Error("stale obs");
        var hasT = p.temperature && p.temperature.value != null;
        var hasW = p.windSpeed && p.windSpeed.value != null;
        if (!hasT && !hasW) throw new Error("no values");
        return { station: s, p: p };
      }).catch(function () { return readObs(i + 1); });
    }

    function readBuoy(id, label, kind) {
      return fetchJson(WORKER + "/api/buoy?station=" + id).then(function (j) {
        if (!j || !j.ok || j.wtmp_f == null || !j.observed_at) throw new Error("no data");
        var t = new Date(j.observed_at).getTime();
        if (isNaN(t) || Date.now() - t > 3 * 60 * 60 * 1000 || t - Date.now() > 10 * 60 * 1000) throw new Error("stale");
        var f = Number(j.wtmp_f);
        if (isNaN(f) || f < 25 || f > 100) throw new Error("implausible");
        return { f: f, clock: nyClockFromDate(new Date(t)) + " ET", label: label, id: id, kind: kind,
          miles: milesBetween(HB_LAT, HB_LON, j.lat, j.lon) };
      });
    }

    function readCoops() {
      var url = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_temperature&application=HoldenBeachMap&station=" +
        WATER_FALLBACK.id + "&date=latest&units=english&time_zone=lst_ldt&format=json";
      return fetchJson(url).then(function (j) {
        var d = j && j.data && j.data[0];
        var m = j && j.metadata;
        if (!d || d.v === "" || d.v == null || !m) throw new Error("no data");
        var flags = String(d.f || "").split(",");
        if (flags.some(function (x) { return x !== "0"; })) throw new Error("flagged");
        var v = parseFloat(d.v);
        if (isNaN(v) || v < 25 || v > 100) throw new Error("implausible");
        var ageMin = nyNaiveNowMin() - tideNaiveMin(d.t);
        if (ageMin > 180 || ageMin < -10) throw new Error("stale");
        return { f: v, clock: formatClock(d.t) + " ET", label: WATER_FALLBACK.name, id: WATER_FALLBACK.id, kind: "Nearshore",
          miles: milesBetween(HB_LAT, HB_LON, parseFloat(m.lat), parseFloat(m.lon)) };
      });
    }

    function readWater() {
      var none = function () { return null; };
      var near = readBuoy("41024", "Sunset Beach Nearshore buoy (UNCW CORMP)", "Nearshore").catch(readCoops).catch(none);
      var off = readBuoy("41108", "Wilmington Harbor buoy (CDIP 200)", "Offshore").catch(none);
      return Promise.all([near, off]);
    }

    /* NWS wind chill / heat index formulas, applied to the station's own observed values and
       only inside the ranges where NWS defines them. */
    function windChillF(tF, mph) {
      if (tF > 50 || mph <= 3) return null;
      var v = Math.pow(mph, 0.16);
      return 35.74 + 0.6215 * tF - 35.75 * v + 0.4275 * tF * v;
    }
    function heatIndexF(tF, rh) {
      if (tF < 80 || rh == null) return null;
      var simple = 0.5 * (tF + 61 + (tF - 68) * 1.2 + rh * 0.094);
      var hi = (simple + tF) / 2;
      if (hi < 80) return null;
      hi = -42.379 + 2.04901523 * tF + 10.14333127 * rh - 0.22475541 * tF * rh - 0.00683783 * tF * tF -
        0.05481717 * rh * rh + 0.00122874 * tF * tF * rh + 0.00085282 * tF * rh * rh - 0.00000199 * tF * tF * rh * rh;
      if (rh < 13 && tF <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(tF - 95)) / 17);
      else if (rh > 85 && tF <= 87) hi += ((rh - 85) / 10) * ((87 - tF) / 5);
      return hi >= 80 ? hi : null;
    }

    function load(force) {
      if (loading) return;
      if (!force && at && Date.now() - at < REFRESH_MS) return;
      loading = true;
      Promise.all([readObs(0).catch(function () { return null; }), readWater()])
        .then(function (r) {
          var obs = r[0];
          st.temp = null; st.wind = null; st.feels = null;
          if (obs) {
            var p = obs.p, who = obs.station.name;
            var tF = p.temperature && p.temperature.value != null ? cToF(p.temperature.value) : null;
            var rh = p.relativeHumidity && p.relativeHumidity.value != null ? p.relativeHumidity.value : null;
            var mph = p.windSpeed && p.windSpeed.value != null ? kmhToMph(p.windSpeed.value) : null;
            if (tF != null) st.temp = { f: tF, ts: p.timestamp, station: who, rh: rh };
            if (mph != null) {
              var gust = p.windGust && p.windGust.value != null ? kmhToMph(p.windGust.value) : null;
              st.wind = { mph: mph, gust: gust, dir: p.windDirection && p.windDirection.value, ts: p.timestamp, station: who };
            }
            var hi = p.heatIndex && p.heatIndex.value, wc = p.windChill && p.windChill.value;
            if (hi != null) st.feels = { f: cToF(hi), kind: "Heat index", src: who + " report" };
            else if (wc != null) st.feels = { f: cToF(wc), kind: "Wind chill", src: who + " report" };
            else if (tF != null) {
              var hF = heatIndexF(tF, rh), cF = mph != null ? windChillF(tF, mph) : null;
              if (hF != null) st.feels = { f: hF, kind: "Heat index", src: "NWS formula, " + who + " report" };
              else if (cF != null) st.feels = { f: cF, kind: "Wind chill", src: "NWS formula, " + who + " report" };
            }
            if (st.feels) st.feels.ts = p.timestamp;
          }
          st.water = r[1] || [null, null];
          at = Date.now();
          loading = false;
          paint();
        }, function () { loading = false; });
    }

    function etFromIso(iso) { return nyClockFromDate(new Date(iso)) + " ET"; }
    function etFromTide(t) { return formatClock(t) + " ET"; }

    function tile(label, value, sub) {
      return '<div class="brief-now-tile"><span class="brief-now-label">' + label + '</span><strong class="brief-now-val">' +
        value + "</strong>" + (sub ? '<span class="brief-now-sub">' + sub + "</span>" : "") + "</div>";
    }

    function html() {
      var out = "";
      if (st.temp) {
        out += tile("Temperature now", Math.round(st.temp.f) + "°F",
          escapeHtml(st.temp.station + " · " + etFromIso(st.temp.ts)));
      }
      if (st.feels) {
        out += tile("Feels like", Math.round(st.feels.f) + "°F",
          escapeHtml(st.feels.kind + " · " + st.feels.src + " · " + etFromIso(st.feels.ts)));
      }
      if (st.wind) {
        var w = st.wind, mph = Math.round(w.mph), dir = compass16(w.dir);
        var val = mph < 1 ? "Calm" : (dir ? dir + " " : "") + mph + " mph" +
          (w.gust != null && Math.round(w.gust) > mph ? ", gusts " + Math.round(w.gust) : "");
        out += tile("Wind now", escapeHtml(val), escapeHtml(w.station + " · " + etFromIso(w.ts)));
      }
      var sun = sunTimes(nyDateStr(new Date()), HB_LAT, HB_LON);
      if (sun) {
        out += tile("Sunrise", nyClockFromDate(sun.rise), "Eastern Time");
        out += tile("Sunset", nyClockFromDate(sun.set), "Eastern Time");
      }
      (st.water || []).forEach(function (w) {
        if (!w) return;
        out += tile("Water temp · " + w.kind, (Math.round(w.f * 10) / 10).toFixed(1) + "°F",
          escapeHtml(w.label + " (" + (w.id.length === 5 ? "NDBC " : "station ") + w.id + "), about " +
            Math.round(w.miles) + " mi away · " + w.clock));
      });
      return out;
    }

    function paint() {
      var el = $("brief-now");
      if (el) el.innerHTML = html();
    }
    return { html: html, load: load, paint: paint };
  })();

  function renderWeather(data) {
    if (data.forecastError && !data.forecast) {
      return '<p class="brief-error">The forecast could not be loaded right now.</p>';
    }
    var f = data.forecast || {};
    var day = f.day;
    var night = f.night;
    var html = "";
    if (day) {
      html += '<p class="brief-lead"><strong>' + escapeHtml(day.name || "Today") + ":</strong> " +
        escapeHtml(String(day.temperature)) + "°" + escapeHtml(day.temperatureUnit || "F") +
        " · " + escapeHtml(day.shortForecast || "") + "</p>";
      html += '<p class="brief-line">Wind ' + escapeHtml(day.windDirection || "") + " " +
        escapeHtml(day.windSpeed || "") + "</p>";
      var pop = day.probabilityOfPrecipitation && day.probabilityOfPrecipitation.value;
      if (pop != null) html += '<p class="brief-line">Rain chance ' + pop + "%</p>";
    }
    if (night) {
      html += '<p class="brief-line"><strong>' + escapeHtml(night.name || "Tonight") + ":</strong> " +
        escapeHtml(String(night.temperature)) + "°" + escapeHtml(night.temperatureUnit || "F") +
        " · " + escapeHtml(night.shortForecast || "") + "</p>";
    }
    if (data.uv) {
      html += '<p class="brief-line">UV index ' + data.uv.value + " (" + data.uv.name + ")</p>";
    }
    var rating = beachRating(day);
    html += '<div class="brief-rating score-' + (rating.score || 0) + '">' +
      '<span class="brief-rating-label">Beach day</span>' +
      '<span class="brief-rating-value">' + escapeHtml(rating.label) + "</span>" +
      '<span class="brief-rating-note">' + escapeHtml(rating.note) + "</span></div>";
    return html;
  }

  function renderFishing(data, today, tomorrow) {
    var primary = pickPrimary(data);
    if (!primary) {
      return '<p class="brief-error">Fishing windows need tide times.</p>';
    }
    var wins = fishingWindows(primary.tides, today, tomorrow);
    var todayWins = wins.filter(function (w) { return w.date === today; });
    var basis = primary.key === "west"
      ? "Times are for the west end (Shallotte Inlet). East end / Lockwoods Folly River typically runs about 40–55 minutes later."
      : "West-end tides could not be loaded, so these times are for the east end (Lockwoods Folly River).";
    var html = '<p class="brief-meta">Best times are about 1 hour around each tide change — not a bite guarantee. ' +
      escapeHtml(basis) + "</p>";
    if (!todayWins.length) {
      html += "<p>No tide changes listed for today.</p>";
    } else {
      html += '<ul class="brief-windows">' + todayWins.map(function (w) {
        return "<li>" + escapeHtml(w.text) + " <span>(" + w.tide + " at " + w.when + ")</span></li>";
      }).join("") + "</ul>";
    }
    html += '<p class="brief-sponsor">Presented by <a href="' + ADVERTISE_URL + '">Your business here</a></p>';
    return html;
  }

  function renderRip(data) {
    var rip = data.rip || {};
    var links = '<p class="brief-links"><a href="' + BEACH_FORECAST_URL +
      '" target="_blank" rel="noopener">NWS Wilmington beach forecast</a>' +
      ' · <a href="' + RIP_SAFETY_URL + '" target="_blank" rel="noopener">Rip current safety</a></p>';
    if (inRipSeason() && rip.level) {
      return '<p class="brief-lead"><strong>NWS rip current risk:</strong> ' +
        escapeHtml(rip.level) + "</p>" +
        '<p class="brief-meta">' + escapeHtml(rip.zone || "Brunswick County beaches") + ".</p>" +
        links;
    }
    return '<p class="brief-lead">Check today’s rip current risk before you go in.</p>' + links;
  }

  function nyNowMinutes() {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date());
    var h = 0, m = 0;
    parts.forEach(function (p) {
      if (p.type === "hour") h = parseInt(p.value, 10);
      if (p.type === "minute") m = parseInt(p.value, 10);
    });
    return h * 60 + m;
  }

  function briefSummary(data) {
    if (!data) return "";
    var parts = [];
    var today = nyDateStr(new Date());
    var now = nyNowMinutes();
    var primary = pickPrimary(data);
    var tides = ((primary && primary.tides) || data.tides || []).filter(function (p) {
      return parseTideDate(p.t) === today;
    });
    var next = null;
    for (var i = 0; i < tides.length; i++) {
      if (parseTideMinutes(tides[i].t) >= now) { next = tides[i]; break; }
    }
    if (!next && tides.length) next = tides[tides.length - 1];
    if (next) {
      var endBit = primary && primary.key === "east" ? " east" : " west";
      if (!primary) endBit = "";
      parts.push((next.type === "H" ? "High" : "Low") + " " + formatClock(next.t) + endBit);
    }
    var day = data.forecast && data.forecast.day;
    if (day && day.temperature != null) {
      parts.push(String(day.temperature) + "°" + (day.temperatureUnit || "F"));
    }
    return parts.join(" · ");
  }

  var lastBriefData = null;
  function updateTabSummary(data) {
    var el = $("brief-tab-summary");
    if (el) el.textContent = briefSummary(data || lastBriefData);
  }

  /* Beach Parking: all existing parking info, collapsed behind one button. */
  function parkingBlock(parkingHtml) {
    if (!parkingHtml) return "";
    return '<section class="brief-sec brief-sec-parking" data-sec="parking">' +
      '<details class="brief-parking"><summary class="brief-parking-btn">' +
      '<span>BEACH PARKING &amp; RATES</span><span class="brief-parking-plus" aria-hidden="true">+</span></summary>' +
      '<div class="brief-parking-body">' + parkingHtml + "</div></details></section>";
  }

  /* LIVE Tri-Beach VFD status via the map's Worker (which reads tribeachfire.com and
     caches 5 minutes). Refreshes every 5 minutes on its own, separate from the
     30-minute brief cache, and never guesses a flag when the read fails. */
  var TriBeach = (function () {
    var URL_ = "https://hb-seashells-api.tourholdenbeach.workers.dev/api/tribeach-flag";
    var SOURCE = "https://www.tribeachfire.com/beachwater-safety";
    var EVERY_MS = 5 * 60 * 1000;
    var STALE_MS = 20 * 60 * 1000;
    var state = null, failed = false, timer = null, ageTimer = null, loading = false, lastTry = 0;

    function etClock(iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return null;
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", hour: "numeric", minute: "2-digit"
      }).format(d) + " ET";
    }
    function etDateTime(iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return null;
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
      }).format(d) + " ET";
    }
    function html() {
      var src = '<a href="' + SOURCE + '" target="_blank" rel="noopener">Tri-Beach beach &amp; water safety page</a>';
      var showFlagLines = (function () {
        var m = nyMonth(new Date());
        return m >= FLAG_LINES_SEASON_START_MONTH && m <= FLAG_LINES_SEASON_END_MONTH;
      })();
      var authority = !showFlagLines ? "" : '<p class="brief-meta brief-tb-authority"><strong>Posted flags on the beach and fire department guidance are the authority.</strong> Holden Beach has no lifeguards.</p>';
      if (!state) {
        return (failed
          ? '<p class="brief-tb-warn">⚠️ Live Tri-Beach status could not be loaded. Check the ' + src + ".</p>"
          : '<p class="brief-meta">Checking Tri-Beach Fire Dept. status…</p>') + authority;
      }
      var age = state.fetched_at ? Date.now() - new Date(state.fetched_at).getTime() : Infinity;
      var tooOld = !(age < STALE_MS);
      var out = "";
      /* Off-season: NWS answered but lists no surf zone forecast for ILM, and nothing
         failed. Then a calm note replaces the "RIP CURRENT FORECAST UNAVAILABLE" badge.
         Real errors (page unreadable, NWS request failed) and stale warnings stay. */
      var nwsInfo = state.nws || {};
      var offSeason = state.parse === "ok" && state.mode === "page_widget_nws" &&
        state.status === "UNAVAILABLE" && nwsInfo.srf_available === false && !state.error;
      if (offSeason) {
        out += '<p class="brief-tb-note">' + escapeHtml(OFFSEASON_NOTE) + "</p>";
      } else if (state.parse === "ok" && state.status) {
        out += '<div class="brief-tb-badge" style="background:' + escapeHtml(state.color || "#64748b") +
          ";color:" + escapeHtml(state.text_color || "#fff") + '">' +
          '<span aria-hidden="true">' + escapeHtml(state.icon || "") + "</span> " + escapeHtml(state.label || state.status) + "</div>";
        if (state.summary) out += '<p class="brief-line brief-tb-summary">' + escapeHtml(state.summary) + "</p>";
        if (state.beach_hazards && state.beach_hazards.active) {
          out += '<p class="brief-tb-warn">⚠️ ' + escapeHtml(state.beach_hazards.headline || "Beach Hazards Statement in effect.") + "</p>";
        }
        var n = state.nws || {};
        var bits = [];
        if (n.surf) bits.push("Surf " + escapeHtml(n.surf));
        if (n.water_temp) bits.push("Water " + escapeHtml(n.water_temp));
        if (bits.length) out += '<p class="brief-line">' + bits.join(" · ") + "</p>";
        if (state.mode === "page_widget_nws") {
          out += '<p class="brief-meta">Tri-Beach’s page builds this badge from the NWS surf zone forecast' +
            (n.issued_at ? " (NWS issued " + escapeHtml(etDateTime(n.issued_at)) + ")" : "") + ".</p>";
        }
      } else {
        out += '<p class="brief-tb-warn">⚠️ The Tri-Beach page could not be read, so no status is shown. Check the ' + src + ".</p>";
      }
      if (tooOld || state.stale) {
        out += '<p class="brief-tb-warn">⚠️ This status may be out of date' +
          (state.fetched_at ? " (last read " + escapeHtml(etClock(state.fetched_at)) + ")" : "") + ".</p>";
      }
      out += '<p class="brief-meta">' + (state.fetched_at ? "As of " + escapeHtml(etClock(state.fetched_at)) + " · " : "") +
        "Source: " + src + "</p>";
      if (showFlagLines && state.physical_flag_note) out += '<p class="brief-meta">' + escapeHtml(state.physical_flag_note) + "</p>";
      return out + authority;
    }
    function paint() {
      var el = $("brief-tribeach");
      if (el) el.innerHTML = html();
    }
    function load() {
      if (loading) return;
      loading = true;
      lastTry = Date.now();
      fetchJson(URL_).then(function (d) {
        if (d && d.fetched_at) { state = d; failed = false; } else { failed = true; }
      }, function () { failed = true; }).then(function () {
        loading = false;
        paint();
      });
    }
    function start() {
      if (timer) { paint(); return; }
      load();
      timer = setInterval(function () {
        if (document.visibilityState !== "hidden") load();
      }, EVERY_MS);
      ageTimer = setInterval(paint, 60 * 1000);
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible" && Date.now() - lastTry >= EVERY_MS) load();
      });
    }
    return { html: html, start: start, refresh: load };
  })();

  function render(data) {
    var body = $("brief-content");
    if (!body) return;
    lastBriefData = data || lastBriefData;
    updateTabSummary(lastBriefData);
    var parking = (window.HBParking && window.HBParking.briefSection)
      ? window.HBParking.briefSection()
      : "";
    if (!data || (!data.tides && !data.forecast)) {
      body.innerHTML = '<p class="brief-error">Today’s beach brief could not be loaded. Check your connection and try again.</p>' +
        '<p class="brief-links"><a href="' + BEACH_FORECAST_URL + '" target="_blank" rel="noopener">NWS Wilmington beach forecast</a></p>' +
        '<section class="brief-sec brief-sec-safety" data-sec="safety"><h3>Beach Safety</h3>' +
        '<div class="brief-sub"><h4 class="brief-subhead">Tri-Beach Fire Dept. live status</h4>' +
        '<div id="brief-tribeach" class="brief-tribeach" aria-live="polite">' + TriBeach.html() + "</div></div></section>" +
        parkingBlock(parking);
      TriBeach.start();
      return;
    }
    var today = nyDateStr(new Date());
    var tomorrow = addDaysYmd(today, 1);
    var stale = data.stale ? '<p class="brief-meta">Showing the last saved brief. Some information may be out of date.</p>' : "";
    body.innerHTML = stale +
      '<section class="brief-sec brief-sec-weather" data-sec="weather"><h3>Weather &amp; Beach Conditions</h3>' +
        '<div id="brief-now" class="brief-now">' + NowConditions.html() + "</div>" + renderWeather(data) + "</section>" +
      '<section class="brief-sec brief-sec-safety" data-sec="safety"><h3>Beach Safety</h3>' +
        '<div class="brief-sub"><h4 class="brief-subhead">Tri-Beach Fire Dept. live status</h4>' +
        '<div id="brief-tribeach" class="brief-tribeach" aria-live="polite">' + TriBeach.html() + "</div></div>" +
      "</section>" +
      '<section class="brief-sec brief-sec-fishing" data-sec="fishing"><h3>Fishing Windows</h3>' + renderFishing(data, today, tomorrow) + "</section>" +
      parkingBlock(parking) +
      '<section class="brief-sec brief-sec-tides" data-sec="tides"><h3>Tides</h3>' + renderTides(data, today, tomorrow) + "</section>";
    TriBeach.start();
    NowConditions.load(false);
    startTideTimer();
  }

  function positionPanel() {
    var panel = $("brief-panel");
    var bar = document.querySelector(".topbar");
    if (!panel || !bar) return;
    var r = bar.getBoundingClientRect();
    panel.style.top = Math.round(r.bottom + 8) + "px";
  }

  function setOpen(open) {
    var panel = $("brief-panel");
    var btn = $("btn-brief");
    var tab = $("brief-tab");
    if (!panel || !btn) return;
    /* Always hide the collapsed bottom peek — one tap should open the
       full Beach Brief on phones and desktops alike. */
    if (tab) {
      tab.hidden = true;
      tab.setAttribute("aria-expanded", open ? "true" : "false");
    }
    if (!open) {
      panel.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      btn.classList.remove("open");
      return;
    }
    btn.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    panel.hidden = false;
    positionPanel();
  }

  /* ---- Share today's Beach Brief (visitors), Dec 13 2026 ----
     Shares today's Beach Brief graphic (the same 1080x1350 picture the Facebook post uses, drawn in the browser by
     window.HBBriefPost.build in js/brief-share.js) as an image file through the phone's share sheet.
     If the phone cannot share image files, the link is shared as before. If there is no share sheet at all, a small
     box offers to save the image and copy the link. The share sheet only opens straight after a tap, so the picture
     is drawn ahead of time (when the panel opens, and a few seconds after the map loads). */
  var SHARE_URL_BASE = "https://holdenbeachfamilymap.com/?brief=1";
  /* Map colors: shared links carry ?palette= when the visitor picked other colors (js/map-colors.js). */
  function shareUrl() { return window.HBColors ? window.HBColors.addParam(SHARE_URL_BASE) : SHARE_URL_BASE; }
  var SHARE_TITLE = "Today\u2019s Beach Brief \u00b7 Holden Beach";
  var SHARE_TEXT = "Check today\u2019s weather, tides, fishing windows & beach safety on the Family Map.";
  var FRESH_MS = 10 * 60 * 1000;
  var graphic = null;      /* { file, url, caption, day, at } */
  var preparing = null;

  function briefToast(msg, ms) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(briefToast._t);
    briefToast._t = setTimeout(function () { t.hidden = true; }, ms || 2800);
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      var ok = document.execCommand && document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  /* Writes the clipboard straight away, inside the tap, with the older copy command (synchronous, so it cannot use up
     the tap that the share sheet needs). If that did not work, the newer clipboard call is tried. Never throws. */
  function copyNow(text) {
    if (legacyCopy(text)) return Promise.resolve(true);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve(false);
  }
  function copyText(text) {
    return copyNow(text);
  }
  var COPIED_MSG = "Link copied. Paste it in your post.";
  /* Share also puts the Brief link on the clipboard (Keith, Dec 14 2026): some apps, like Facebook, keep only the
     picture and drop the text, so the link can then be pasted into the post. */
  var linkCopied = false;
  function copyLinkForShare() {
    linkCopied = false;
    try {
      copyNow(shareUrl()).then(function (ok) { linkCopied = !!ok; if (ok) briefToast(COPIED_MSG, 4000); }, function () { /* silent */ });
    } catch (e) { /* silent */ }
  }
  /* After "Preparing…" the toast is hidden; if the link was copied, leave the copied message up instead. */
  function endPreparingToast() {
    var t = document.getElementById("toast"); if (t) t.hidden = true;
    if (linkCopied) briefToast(COPIED_MSG, 4000);
  }
  function nyDay() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function graphicFresh() {
    return !!(graphic && graphic.day === nyDay() && Date.now() - graphic.at < FRESH_MS);
  }
  function prepareGraphic(force) {
    if (!force && graphicFresh()) return Promise.resolve(graphic);
    if (preparing) return preparing;
    var P = window.HBBriefPost;
    if (!P || !P.build) return Promise.reject(new Error("The Beach Brief picture code did not load."));
    preparing = P.build().then(function (b) {
      return new Promise(function (res) { b.canvas.toBlob(res, "image/jpeg", 0.92); }).then(function (blob) {
        if (!blob) throw new Error("Could not make the picture.");
        var day = nyDay();
        var file;
        try { file = new File([blob], "holden-beach-brief-" + day + ".jpg", { type: "image/jpeg" }); }
        catch (e) { file = null; }
        if (graphic && graphic.url) { try { URL.revokeObjectURL(graphic.url); } catch (e) { /* ignore */ } }
        graphic = { file: file, url: URL.createObjectURL(blob), caption: b.caption || "", day: day, at: Date.now() };
        return graphic;
      });
    });
    preparing.then(function () { preparing = null; }, function () { preparing = null; });
    return preparing;
  }
  function shareText(g) {
    var cap = g && g.caption ? g.caption.replace(/\s+$/, "") : SHARE_TEXT;
    /* The caption already ends with the site address; the shared link opens the Beach Brief itself. */
    cap = cap.replace(/\n?Full Beach Brief, tides and map:\s*\S+\s*$/, "");
    return cap + "\nFull Beach Brief, tides and map: " + shareUrl();
  }
  function canShareFiles(g) {
    if (!g || !g.file || !navigator.share || !navigator.canShare) return false;
    try { return !!navigator.canShare({ files: [g.file] }); } catch (e) { return false; }
  }

  /* ---- small box: save the image / copy the link (and "Share" when the first tap could not open the sheet) ---- */
  var box = null;
  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "bbs-overlay"; box.hidden = true;
    box.innerHTML =
      '<div class="bbs-card" role="dialog" aria-modal="true" aria-labelledby="bbs-title">' +
      '<button type="button" class="bbs-x" aria-label="Close">\u00d7</button>' +
      '<h2 id="bbs-title">Share Today\u2019s Beach Brief</h2>' +
      '<p class="bbs-sub"></p>' +
      '<img class="bbs-img" alt="Today\u2019s Beach Brief" hidden>' +
      '<button type="button" class="bbs-btn bbs-share" hidden>Share</button>' +
      '<a class="bbs-btn bbs-save" download>Save image</a>' +
      '<button type="button" class="bbs-btn alt bbs-copy">Copy link</button>' +
      '<p class="bbs-status" role="status" aria-live="polite"></p>' +
      '</div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) { if (e.target === box) closeBox(); });
    box.querySelector(".bbs-x").addEventListener("click", closeBox);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) closeBox(); });
    box.querySelector(".bbs-copy").addEventListener("click", function () {
      copyText(shareUrl()).then(function (ok) { box.querySelector(".bbs-status").textContent = ok ? "Link copied" : "Copy this link: " + shareUrl(); });
    });
    box.querySelector(".bbs-share").addEventListener("click", function () {
      closeBox();
      copyLinkForShare();
      doShare(graphicFresh() ? graphic : null);
    });
    return box;
  }
  function closeBox() { if (box) box.hidden = true; }
  function showBox(opts) {
    opts = opts || {};
    ensureBox();
    var g = graphic;
    var img = box.querySelector(".bbs-img"), save = box.querySelector(".bbs-save");
    if (g) { img.src = g.url; img.hidden = false; save.href = g.url; save.setAttribute("download", g.file ? g.file.name : "holden-beach-brief.jpg"); save.hidden = false; }
    else { img.hidden = true; save.hidden = true; }
    box.querySelector(".bbs-share").hidden = !opts.offerShare;
    box.querySelector(".bbs-sub").textContent = opts.sub || (g ? "Save today\u2019s Beach Brief picture, or copy the link." : "Copy the link to today\u2019s Beach Brief.");
    box.querySelector(".bbs-status").textContent = "";
    box.hidden = false;
  }

  function setBusy(on) {
    var btn = document.getElementById("btn-brief-share");
    if (!btn) return;
    var lbl = btn.querySelector(".brief-share-lbl");
    if (on) { btn.setAttribute("aria-busy", "true"); btn.disabled = true; if (lbl) lbl.textContent = "Preparing\u2026"; }
    else { btn.removeAttribute("aria-busy"); btn.disabled = false; if (lbl) lbl.textContent = "Share"; }
  }

  function linkShare() {
    var data = { title: SHARE_TITLE, text: SHARE_TEXT, url: shareUrl() };
    if (navigator.share) {
      navigator.share(data).then(function () { /* shared */ }, function (err) {
        if (err && err.name === "AbortError") return;
        copyThenToast();
      });
      return;
    }
    copyThenToast();
  }
  function copyThenToast() {
    copyText(shareUrl()).then(function (ok) {
      briefToast(ok ? "Link copied" : "Copy this link: " + shareUrl());
    });
  }

  /* Called straight from a tap (or from the box's Share button, also a tap). */
  function doShare(g) {
    if (g && canShareFiles(g)) {
      navigator.share({ files: [g.file], title: SHARE_TITLE, text: shareText(g) }).then(function () { /* shared */ }, function (err) {
        if (err && err.name === "AbortError") return; /* visitor closed the share sheet */
        if (err && err.name === "NotAllowedError") { showBox({ offerShare: true, sub: "Tap Share to open your phone\u2019s share sheet." }); return; }
        linkShare();
      });
      return;
    }
    if (!navigator.share) { showBox(); return; }
    linkShare();
  }

  function shareBrief() {
    copyLinkForShare();
    if (graphicFresh()) { doShare(graphic); return; }
    if (!window.HBBriefPost || !window.HBBriefPost.build) { if (!navigator.share) copyThenToast(); else linkShare(); return; }
    setBusy(true);
    briefToast("Preparing today\u2019s Beach Brief\u2026", 15000);
    prepareGraphic(false).then(function (g) {
      setBusy(false);
      endPreparingToast();
      /* The tap is a moment old now; try the sheet, and if the browser refuses, offer a fresh Share tap. */
      if (canShareFiles(g)) {
        navigator.share({ files: [g.file], title: SHARE_TITLE, text: shareText(g) }).then(function () { /* shared */ }, function (err) {
          if (err && err.name === "AbortError") return;
          showBox({ offerShare: true, sub: "Your Beach Brief picture is ready. Tap Share to send it." });
        });
        return;
      }
      doShare(g);
    }, function () {
      setBusy(false);
      endPreparingToast();
      if (!navigator.share) { copyThenToast(); return; }
      linkShare();
    });
  }

  function warmGraphic() {
    if (graphicFresh() || preparing) return;
    prepareGraphic(false).catch(function () { /* the share button will fall back to the link */ });
  }

  function setup() {
    /* Visitor share (Keith, Dec 13 2026): the phone's share sheet where there is one, otherwise copy the link.
       The PIN-protected "post to the Facebook Page" tool now lives in /admin/ (js/brief-share.js, HBBriefPost). */
    /* Only the Share button inside the Beach Brief panel (Keith, Dec 13 2026: the button on the map itself was removed). */
    var shareIn = document.getElementById("btn-brief-share");
    if (shareIn) shareIn.addEventListener("click", shareBrief);
    /* Draw the picture ahead of time so sharing can open straight from the tap. */
    var briefToggle = document.getElementById("btn-brief");
    if (briefToggle) briefToggle.addEventListener("click", function () { setTimeout(warmGraphic, 300); });
    setTimeout(warmGraphic, 4000);
    var btn = $("btn-brief");
    var panel = $("brief-panel");
    if (!btn || !panel) return;
    panel.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("[data-tide-day], [data-tide-end]") : null;
      if (b) onTideTab(b);
    });
    panel.addEventListener("keydown", function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null;
      if (!t) return;
      var tabs = Array.prototype.slice.call(t.parentNode.querySelectorAll('[role="tab"]'));
      var i = tabs.indexOf(t), n = i;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = tabs.length - 1;
      else return;
      e.preventDefault();
      tabs[n].focus();
      onTideTab(tabs[n]);
    });
    $("btn-brief-close").addEventListener("click", function () {
      setOpen(false);
    });
    btn.addEventListener("click", function () {
      var opening = !btn.classList.contains("open");
      if (opening) {
        setOpen(true);
        loadAll(false).then(render);
      } else {
        setOpen(false);
      }
    });
    var tab = $("brief-tab");
    if (tab) {
      tab.addEventListener("click", function () {
        setOpen(true);
        loadAll(false).then(render);
      });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && btn.classList.contains("open") && !panel.hidden) {
        setOpen(false);
      }
    });
    window.addEventListener("resize", function () {
      if (!btn.classList.contains("open") || panel.hidden) return;
      positionPanel();
    });
    ["btn-dir", "btn-layers"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("click", function () { setOpen(false); });
    });
    if (window.HBParking && window.HBParking.briefSection) {
      var content = $("brief-content");
      if (content) {
        content.innerHTML = '<p class="brief-meta">Loading tides, weather and rip current info…</p>' +
          parkingBlock(window.HBParking.briefSection());
      }
    }
    var wantOpen = false;
    try {
      wantOpen = /(?:\?|&)brief=(1|open)\b/i.test(location.search);
    } catch (e) { wantOpen = false; }
    /* The brief's tide, weather and UV calls wait until someone opens the Beach Brief
       (or the page was opened with ?brief=1), so a normal map visit makes no weather requests. */
    if (wantOpen) {
      loadAll(false).then(function (data) {
        render(data);
        setOpen(true);
        warmGraphic();
      });
    }
    window.HBBrief = {
      loadData: loadAll,
      beachRating: beachRating,
      open: function () {
        setOpen(true);
        loadAll(false).then(render);
      },
      close: function () {
        setOpen(false);
      }
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
