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

  function tideDayTables(predictions, today, tomorrow) {
    var groups = {};
    groups[today] = [];
    groups[tomorrow] = [];
    (predictions || []).forEach(function (p) {
      var d = parseTideDate(p.t);
      if (groups[d]) groups[d].push(p);
    });
    function rows(list) {
      if (!list.length) return "<tr><td colspan=\"3\">Not available</td></tr>";
      return list.map(function (p) {
        var kind = p.type === "H" ? "High" : "Low";
        return "<tr><th>" + kind + "</th><td>" + formatClock(p.t) + "</td><td>" + ft(p.v) + "</td></tr>";
      }).join("");
    }
    return '<div class="brief-split">' +
      '<div class="brief-tide-day" data-day="today"><h4>Today</h4><table class="brief-table">' + rows(groups[today]) + "</table></div>" +
      '<div class="brief-tide-day" data-day="tomorrow"><h4>Tomorrow</h4><table class="brief-table">' + rows(groups[tomorrow]) + "</table></div>" +
      "</div>";
  }

  function renderStationCard(meta, rec, today, tomorrow) {
    var body;
    if (!rec || rec.error || !rec.predictions) {
      body = '<p class="brief-error">Tide times could not be loaded right now.</p>';
    } else {
      body = tideDayTables(rec.predictions, today, tomorrow);
    }
    return '<article class="brief-tide-station">' +
      '<div class="brief-tide-end">' + escapeHtml(meta.end) + "</div>" +
      '<h4 class="brief-tide-place">' + escapeHtml(meta.place) + "</h4>" +
      body +
      "</article>";
  }

  var tideDay = "today";
  function renderTides(data, today, tomorrow) {
    var stations = data.stations || {};
    var hasAny = (stations.west && stations.west.predictions) ||
      (stations.east && stations.east.predictions);
    if (data.tideError && !hasAny) {
      return '<p class="brief-error">Tide times could not be loaded right now.</p>';
    }
    return '<div class="brief-tide-toggle" role="group" aria-label="Choose tide day">' +
      '<button type="button" class="brief-tide-btn" data-tide-day="today" aria-pressed="' + (tideDay === "today") + '">Today</button>' +
      '<button type="button" class="brief-tide-btn" data-tide-day="tomorrow" aria-pressed="' + (tideDay === "tomorrow") + '">Tomorrow</button>' +
      "</div>" +
      '<div class="brief-tides" data-show="' + tideDay + '">' +
      renderStationCard(stationMeta("west"), stations.west, today, tomorrow) +
      renderStationCard(stationMeta("east"), stations.east, today, tomorrow) +
      "</div>" +
      '<p class="brief-meta">Heights are in feet, MLLW, from NOAA. East end / Lockwoods Folly River typically runs about 40–55 minutes later than the west end.</p>';
  }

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
      '<section class="brief-sec brief-sec-weather" data-sec="weather"><h3>Weather &amp; Beach Conditions</h3>' + renderWeather(data) + "</section>" +
      '<section class="brief-sec brief-sec-safety" data-sec="safety"><h3>Beach Safety</h3>' +
        '<div class="brief-sub"><h4 class="brief-subhead">Tri-Beach Fire Dept. live status</h4>' +
        '<div id="brief-tribeach" class="brief-tribeach" aria-live="polite">' + TriBeach.html() + "</div></div>" +
      "</section>" +
      '<section class="brief-sec brief-sec-fishing" data-sec="fishing"><h3>Fishing Windows</h3>' + renderFishing(data, today, tomorrow) + "</section>" +
      parkingBlock(parking) +
      '<section class="brief-sec brief-sec-tides" data-sec="tides"><h3>Tides</h3>' + renderTides(data, today, tomorrow) + "</section>";
    TriBeach.start();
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

  function setup() {
    var btn = $("btn-brief");
    var panel = $("brief-panel");
    if (!btn || !panel) return;
    panel.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("[data-tide-day]") : null;
      if (!b) return;
      tideDay = b.getAttribute("data-tide-day") === "tomorrow" ? "tomorrow" : "today";
      var wrap = panel.querySelector(".brief-tides");
      if (wrap) wrap.setAttribute("data-show", tideDay);
      Array.prototype.forEach.call(panel.querySelectorAll("[data-tide-day]"), function (x) {
        x.setAttribute("aria-pressed", String(x.getAttribute("data-tide-day") === tideDay));
      });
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
      });
    }
    window.HBBrief = {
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
