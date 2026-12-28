/* /tides/ live tides, Dec 27, 2026. Progressive enhancement: the page ships dated NOAA tide tables in the HTML,
   and this script replaces them with fresh NOAA predictions from the same stations and request used by
   Today's Beach Brief (js/brief.js): 8659665 Bowen Point, Shallotte Inlet (West End) and
   8659414 Varnamtown, Lockwoods Folly River (East End). If NOAA cannot be reached, the dated tables stay. */
(function () {
  "use strict";
  var STATIONS = [
    { key: "west", id: "8659665", end: "West End", place: "Shallotte Inlet" },
    { key: "east", id: "8659414", end: "East End", place: "Lockwoods Folly River" }
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function nyDateStr(d) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function nyClockMin(d) {
    var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
    var h = 0, m = 0;
    parts.forEach(function (p) { if (p.type === "hour") h = Number(p.value) % 24; if (p.type === "minute") m = Number(p.value); });
    return h * 60 + m;
  }
  function addDaysYmd(ymd, days) {
    var p = ymd.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + days)).toISOString().slice(0, 10);
  }
  function dayLabel(ymd) {
    var p = ymd.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(d);
  }
  function formatClock(t) {
    var hm = (t.split(" ")[1] || "00:00").split(":");
    var h = parseInt(hm[0], 10);
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + hm[1] + " " + ap;
  }
  /* "YYYY-MM-DD HH:MM" station local time -> minutes on a naive clock, counted from a base date */
  function naiveMin(t, base) {
    var d = t.split(" ")[0].split("-").map(Number), b = base.split("-").map(Number);
    var days = Math.round((Date.UTC(d[0], d[1] - 1, d[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
    var hm = (t.split(" ")[1] || "00:00").split(":");
    return days * 1440 + parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
  }
  function tideUrl(begin, hours, stationId) {
    return "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter" +
      "?product=predictions&application=HoldenBeachMap" +
      "&begin_date=" + begin.replace(/-/g, "") +
      "&range=" + hours +
      "&datum=MLLW&station=" + encodeURIComponent(stationId) +
      "&time_zone=lst_ldt&units=english&interval=hilo&format=json";
  }
  function getJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || !Array.isArray(j.predictions)) throw new Error("no predictions");
      return j.predictions;
    });
  }

  function tableHtml(preds, ymd, label, today, nowMin) {
    var rows = preds.filter(function (p) { return p.t.split(" ")[0] === ymd; });
    var nextMarked = false;
    var trs = rows.map(function (p) {
      var cls = "";
      var m = naiveMin(p.t, today);
      if (ymd === today && m < nowMin) cls = "is-past";
      else if (!nextMarked && m >= nowMin) { cls = "is-next"; nextMarked = true; }
      return '<tr' + (cls ? ' class="' + cls + '"' : "") + "><td>" + (p.type === "H" ? "High" : "Low") + (cls === "is-next" ? ' <span class="muted">(next)</span>' : "") +
        "</td><td>" + esc(formatClock(p.t)) + '</td><td class="num">' + Number(p.v).toFixed(1) + " ft</td></tr>";
    }).join("");
    return '<div class="table-scroll"><table aria-label="' + esc(label) + '"><thead><tr><th scope="col">Tide</th><th scope="col">Time (ET)</th><th scope="col" class="num">Height</th></tr></thead><tbody>' + trs + "</tbody></table></div>";
  }

  function nextOf(preds, today, nowMin, type) {
    for (var i = 0; i < preds.length; i++) {
      if (preds[i].type === type && naiveMin(preds[i].t, today) >= nowMin) return preds[i];
    }
    return null;
  }

  function whenLabel(p, today) {
    var d = p.t.split(" ")[0];
    if (d === today) return "";
    if (d === addDaysYmd(today, 1)) return " tomorrow";
    return " " + dayLabel(d);
  }

  function render(results) {
    var now = new Date();
    var today = nyDateStr(now);
    var tomorrow = addDaysYmd(today, 1);
    var nowMin = nyClockMin(now);
    var nextBox = document.getElementById("tide-next");
    var cards = [];
    STATIONS.forEach(function (s, i) {
      var preds = results[i];
      if (!preds) return;
      ["H", "L"].forEach(function (type) {
        var p = nextOf(preds, today, nowMin, type);
        if (!p) return;
        var inMin = naiveMin(p.t, today) - nowMin;
        var rel = inMin < 60 ? "in " + inMin + " min" : "in " + Math.floor(inMin / 60) + " hr " + (inMin % 60) + " min";
        cards.push("<div><small>" + esc(s.end) + " · " + esc(s.place) + "</small><strong>Next " + (type === "H" ? "high" : "low") + " tide " +
          esc(formatClock(p.t)) + esc(whenLabel(p, today)) + "</strong><span>" + esc(rel) + " · " + Number(p.v).toFixed(1) + " ft</span></div>");
      });
      var box = document.querySelector('.tide-station[data-station="' + s.key + '"]');
      if (!box) return;
      var d0 = box.querySelector('[data-day="0"]'), d1 = box.querySelector('[data-day="1"]');
      if (d0) d0.innerHTML = '<h4 class="tide-day">Today · ' + esc(dayLabel(today)) + "</h4>" + tableHtml(preds, today, s.end + " tides today", today, nowMin);
      if (d1) d1.innerHTML = '<h4 class="tide-day">Tomorrow · ' + esc(dayLabel(tomorrow)) + "</h4>" + tableHtml(preds, tomorrow, s.end + " tides tomorrow", today, nowMin);
    });
    if (nextBox && cards.length) nextBox.innerHTML = cards.join("");
    var stamp = document.getElementById("tide-stamp");
    if (stamp && cards.length) {
      var t = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(now);
      stamp.textContent = "Live NOAA tide predictions, updated " + t + " ET. Heights are in feet, MLLW. East end / Lockwoods Folly River typically runs about 40–55 minutes later than the west end. Tide predictions are estimates; weather and wind can change actual water levels.";
    }
  }

  function load() {
    var today = nyDateStr(new Date());
    Promise.all(STATIONS.map(function (s) {
      return getJson(tideUrl(today, 72, s.id)).catch(function () { return null; });
    })).then(function (results) {
      if (results[0] || results[1]) render(results);
      else {
        var nb = document.getElementById("tide-next");
        if (nb) nb.innerHTML = "<div><small>Live tides</small><strong>Tide times unavailable</strong><span>NOAA tide predictions could not be loaded right now. The tables below show the latest saved predictions.</span></div>";
      }
    });
  }
  load();
  setInterval(load, 10 * 60 * 1000);
})();
