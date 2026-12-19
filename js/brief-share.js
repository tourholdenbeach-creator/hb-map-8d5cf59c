/* Share Today's Beach Brief: PIN prompt, graphic drawn on a canvas, post to the Facebook Page.
   Same look and the same short caption as the daily Beach Brief card (make_post.py). Data comes from the
   same public feeds as js/brief.js (NOAA tides, NWS forecast and observations, open-meteo UV, NWS rip current).
   Nothing is guessed: a field that fails to load is left out or shown as "not available".
   The PIN is checked by the Worker, never in this file. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  try {
    var q = new URLSearchParams(location.search).get("briefapi");
    if (q && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) API = q.replace(/\/+$/, "");
  } catch (e) { /* ignore */ }
  var SITE = "https://holdenbeachfamilymap.com";
  var W = 1080, H = 1350;
  var NAVY = "#081528", TEAL = "#0b5c6a", TEALDK = "#064e5c", SAND = "#fff8ec", CORAL = "#e85d4a", GOLD = "#f4c430", GREY = "#46505f";
  var STATIONS = { west: "Shallotte Inlet", east: "Lockwoods Folly" };
  var OBS = ["KSUT", "KCRE"];
  /* Top picture strip of the graphic: "" = the original art crop; "a" = full length of the island; "b" = pier to bridge
     (assets/brief-strip-a.jpg, brief-strip-b.jpg, cut from the illustrated map tiles). Keith picks one, then it is set here.
     ?briefstrip=a|b|og overrides it for previews. */
  var STRIP = "b";
  function stripChoice() {
    try { var q = new URLSearchParams(location.search).get("briefstrip"); if (q === "a" || q === "b") return q; if (q === "og") return ""; } catch (e) { /* ignore */ }
    return STRIP;
  }

  function nyParts(d) {
    var f = function (opts) { return new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: "America/New_York" }, opts)).format(d); };
    var ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    var p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", hour: "numeric", minute: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(d).forEach(function (x) { p[x.type] = parseInt(x.value, 10); });
    return {
      ymd: ymd,
      long: f({ weekday: "long", month: "long", day: "numeric", year: "numeric" }),
      clock: f({ hour: "numeric", minute: "2-digit" }),
      month: p.month, day: p.day
    };
  }
  function clock(t) { // "2026-12-10 13:45" -> "1:45 PM"
    var hm = (t.split(" ")[1] || "00:00").split(":"), h = parseInt(hm[0], 10);
    return (h % 12 || 12) + ":" + hm[1] + " " + (h >= 12 ? "PM" : "AM");
  }
  function minsClock(m) {
    m = ((m % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60), mm = m % 60;
    return (h % 12 || 12) + ":" + (mm < 10 ? "0" : "") + mm + " " + (h >= 12 ? "PM" : "AM");
  }
  function tideMin(t) { var p = t.split(" "), d = p[0].split("-").map(Number), hm = (p[1] || "0:0").split(":").map(Number); return Date.UTC(d[0], d[1] - 1, d[2], hm[0], hm[1]) / 60000; }
  function nowNaiveMin() {
    var v = {};
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" })
      .formatToParts(new Date()).forEach(function (x) { v[x.type] = parseInt(x.value, 10); });
    return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute) / 60000;
  }
  function compass(deg) { return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.floor((Number(deg) + 22.5) / 45) % 8]; }
  function getJson(url) { return fetch(url, { headers: { Accept: "application/geo+json, application/json" } }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }

  /* Today's observed conditions (KSUT, KCRE fallback): used when the NWS feed no longer has today's daytime forecast. */
  function observedToday(todayYmd) {
    var startUtc = new Date(Date.now() - 36 * 3600 * 1000), i = 0;
    function parseStart() { // midnight ET today, as an ISO instant
      for (var h = 0; h < 40; h++) {
        var t = new Date(Date.now() - h * 3600 * 1000);
        if (nyParts(t).ymd !== todayYmd) return new Date(t.getTime() + 3600 * 1000 - (t.getUTCMinutes() * 60000) - t.getUTCSeconds() * 1000 - t.getUTCMilliseconds());
      }
      return startUtc;
    }
    var start = parseStart();
    function tryStation() {
      if (i >= OBS.length) return Promise.resolve(null);
      var id = OBS[i++];
      return getJson("https://api.weather.gov/stations/" + id + "/observations?start=" + start.toISOString().replace(/\.\d+Z$/, "Z")).then(function (j) {
        var rows = [];
        (j.features || []).forEach(function (f) {
          var p = f.properties || {}, t = new Date(p.timestamp);
          if (isNaN(t) || nyParts(t).ymd !== todayYmd || t.getTime() > Date.now()) return;
          var c = p.temperature && p.temperature.value;
          rows.push({ t: t, f: c == null ? null : c * 9 / 5 + 32, sky: (p.textDescription || "").trim(),
            wdir: p.windDirection && p.windDirection.value, wkmh: p.windSpeed && p.windSpeed.value });
        });
        var temps = rows.filter(function (r) { return r.f != null; });
        if (!temps.length) return tryStation();
        rows.sort(function (a, b) { return b.t - a.t; });
        var latest = rows.filter(function (r) { return r.f != null && Date.now() - r.t < 2 * 3600 * 1000; })[0];
        if (!latest) return tryStation();
        var sky = latest.sky || (rows.filter(function (r) { return r.sky; })[0] || {}).sky || "";
        var wind = "";
        if (latest.wkmh != null) {
          var mph = Math.round(latest.wkmh * 0.621371);
          wind = mph === 0 ? "calm" : (latest.wdir != null ? "wind " + compass(latest.wdir) + " " : "wind ") + mph + " mph";
        }
        return { high: Math.round(Math.max.apply(null, temps.map(function (r) { return r.f; }))), sky: sky, wind: wind, station: id, asOf: nyParts(latest.t).clock };
      }).catch(tryStation);
    }
    return tryStation();
  }

  function gather() {
    var B = window.HBBrief;
    if (!B || !B.loadData) return Promise.reject(new Error("The Beach Brief did not load."));
    var now = new Date(), me = nyParts(now);
    return B.loadData(true).then(function (data) {
      var d = { now: now, me: me, data: data };
      var f = (data && data.forecast) || {};
      var day = f.day && f.day.startTime && nyParts(new Date(f.day.startTime)).ymd === me.ymd ? f.day : null;
      d.day = day;
      d.rating = day ? B.beachRating(day) : null;
      d.uv = data && data.uv ? data.uv : null;
      d.rip = (data && data.rip) || { unparsed: true };
      d.primary = data && data.primaryKey;
      d.stations = {
        west: data && data.stations && data.stations.west && data.stations.west.predictions || null,
        east: data && data.stations && data.stations.east && data.stations.east.predictions || null
      };
      return day ? d : observedToday(me.ymd).then(function (o) { d.observed = o; return d; }, function () { d.observed = null; return d; });
    });
  }

  function weatherSummary(d) {
    if (d.day) {
      var b = [d.day.temperature + "°" + (d.day.temperatureUnit || "F"), d.day.shortForecast];
      var w = ((d.day.windDirection || "") + " " + (d.day.windSpeed || "")).trim();
      if (w) b.push("wind " + w);
      return b.join(", ");
    }
    if (d.observed) {
      var o = d.observed, bits = ["high " + o.high + "°F"];
      if (o.sky) bits.push(o.sky.toLowerCase());
      if (o.wind) bits.push(o.wind);
      return "Today so far: " + bits.join(", ");
    }
    return "Weather not available right now";
  }
  function ripShort(r) {
    if (r.level) return "NWS rip current risk: " + r.level + ". Check the beach flags before you go in.";
    if (r.offSeason) return "NWS rip current forecast is off-season (not issued daily). Check the beach flags.";
    return "NWS rip current forecast unavailable. Check the beach flags before you go in.";
  }
  function nextTide(d) {
    var preds = d.primary && d.stations[d.primary];
    if (!preds) return null;
    var n = nowNaiveMin();
    for (var i = 0; i < preds.length; i++) {
      if (tideMin(preds[i].t) >= n - 1) {
        var p = preds[i], when = clock(p.t);
        if (p.t.split(" ")[0] !== d.me.ymd) when += " " + new Date(p.t.split(" ")[0] + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
        return (p.type === "H" ? "High " : "Low ") + when + " (" + STATIONS[d.primary] + ")";
      }
    }
    return null;
  }
  function buildCaption(d) {
    var nt = nextTide(d);
    return ["🌊 Today's Beach Brief · " + d.me.long, "☀️ " + weatherSummary(d), "🚩 " + ripShort(d.rip),
      nt ? "🌊 Next tide: " + nt : "🌊 Tide times: see the website",
      "Full Beach Brief, tides and map: " + SITE].join("\n");
  }
  function parkingText(d) {
    var free = d.me.month >= 11 || d.me.month === 1 && d.me.day <= 2;
    return free ? "Parking: free Nov 1–Jan 2 (check posted signs)" : "Parking: $5/hr · $20/day · $80/week (9 AM–5 PM)";
  }

  /* Site root as an absolute URL, taken from where this script was loaded, so the picture files resolve the same
     on the map page and on /admin/. */
  var ROOT = (function () {
    try { var src = document.currentScript && document.currentScript.src; if (src) return src.replace(/js\/brief-share\.js(?:\?.*)?$/, ""); } catch (e) { /* ignore */ }
    return "";
  })();
  function loadImg(src) {
    if (ROOT && !/^(?:[a-z]+:)?\/\//i.test(src) && src.charAt(0) !== "/") src = ROOT + src;
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error("image " + src)); }; i.src = src; });
  }
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['72px "Lilita One"', '400 30px "Josefin Sans"', '700 30px "Josefin Sans"'].map(function (f) { return document.fonts.load(f, "Today"); }));
  }

  /* Map colors (js/map-colors.js): a visitor sharing the Beach Brief from the map gets the picture in the colors they
     picked (recolored strip + header band). The Facebook Page post (Map Admin, and the Worker's ?briefrender) does not
     load map-colors.js or forces the default, so it always uses the original colors. */
  function palette() { return window.HBColors ? window.HBColors.current() : null; }
  function draw(d) {
    var strip = stripChoice();
    var pal = palette(), pid = pal ? pal.id : "current";
    TEALDK = pid === "current" ? "#064e5c" : pal.header;
    TEAL = pid === "current" ? "#0b5c6a" : pal.teal;
    var stripSrc = strip ? (pid === "current" ? "assets/brief-strip-" + strip + ".jpg" : "assets/palettes/" + pid + "/brief-strip-" + strip + ".webp") : "assets/og-family-map-v2.jpg";
    return Promise.all([loadImg(stripSrc), loadImg("assets/family-mark.png"), fontsReady()]).then(function (a) {
      var og = a[0], mark = a[1];
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var x = c.getContext("2d");
      x.textBaseline = "top";
      var L = function (s) { return s + 'px "Lilita One", "Arial Black", sans-serif'; };
      var J = function (s, bold) { return (bold ? "700 " : "400 ") + s + 'px "Josefin Sans", Arial, sans-serif'; };
      /* Coordinates follow make_post.py (PIL top-left); Lilita One sits about 12% of its size higher on a canvas. */
      function text(s, px, py, font, color) { x.font = font; x.fillStyle = color; x.fillText(s, px, font.indexOf("Lilita") >= 0 ? py + parseInt(font, 10) * 0.12 : py); }
      function rr(rx, ry, rw, rh, r, fill, stroke) {
        x.beginPath(); x.roundRect(rx, ry, rw, rh, r);
        if (fill) { x.fillStyle = fill; x.fill(); }
        if (stroke) { x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); }
      }
      function card(y, h, title, size) { rr(40, y, W - 80, h, 26, "#fff", "#ded6c6"); text(title, 70, y + 18, L(size || 40), NAVY); return y + 72; }

      x.fillStyle = SAND; x.fillRect(0, 0, W, H);
      if (strip) x.drawImage(og, 0, 0, og.width, og.height, 0, 0, W, 360); else x.drawImage(og, 0, 0, 1200, 400, 0, 0, W, 360);
      x.fillStyle = TEALDK; x.fillRect(0, 330, W, 190);
      x.fillStyle = SAND; x.beginPath(); x.arc(40 + 83, 342 + 83, 83, 0, Math.PI * 2); x.fill();
      x.drawImage(mark, 48, 350, 150, 150);
      text("Today's Beach Brief", 228, 352, L(72), SAND);
      text(d.me.long + "  ·  Holden Beach, NC", 230, 438, J(32, true), GOLD);

      var y = 548, yy;
      /* Weather */
      yy = card(y, 212, "Weather & Beach Conditions");
      var uvTxt = d.uv ? "UV " + d.uv.value + " " + d.uv.name : null;
      if (d.day) {
        text(d.day.temperature + "°", 70, yy, L(92), TEALDK);
        text(String(d.day.shortForecast || "").slice(0, 34), 240, yy + 6, J(34, true), NAVY);
        var bits = ["Wind " + ((d.day.windDirection || "") + " " + (d.day.windSpeed || "")).trim()];
        var pop = d.day.probabilityOfPrecipitation && d.day.probabilityOfPrecipitation.value;
        if (pop != null) bits.push("Rain " + pop + "%");
        if (uvTxt) bits.push(uvTxt);
        text(bits.join("  ·  "), 240, yy + 52, J(28), GREY);
        var r = d.rating && d.rating.label;
        if (r && r !== "—") {
          rr(240, yy + 98, 330, 48, 24, r === "Great" || r === "Good" ? "#e5f4ea" : "#fff2cc");
          text("Beach day: " + r, 262, yy + 106, J(30, true), NAVY);
        }
      } else if (d.observed) {
        var o = d.observed;
        text(o.high + "°", 70, yy, L(92), TEALDK);
        text(o.sky ? ("Today so far: " + o.sky.toLowerCase()).slice(0, 36) : "Today so far", 240, yy + 6, J(34, true), NAVY);
        var ob = ["High so far today"];
        if (o.wind) ob.push(o.wind.charAt(0).toUpperCase() + o.wind.slice(1));
        if (uvTxt) ob.push(uvTxt);
        text(ob.join("  ·  "), 240, yy + 54, J(28), GREY);
        text("Observed at " + o.station + ", " + o.asOf + " ET", 240, yy + 92, J(28), GREY);
      } else {
        text("Forecast not available right now.", 70, yy, J(32), CORAL);
      }
      y += 228;
      /* Safety */
      yy = card(y, 152, "Beach Safety");
      var rip = d.rip, line1 = rip.level ? "NWS rip current risk: " + rip.level :
        rip.offSeason ? "No NWS rip current forecast issued today (seasonal)" : "NWS rip current forecast unavailable";
      text(line1, 70, yy, J(32, true), rip.level === "High" || rip.level === "Moderate" ? CORAL : NAVY);
      text("Check the beach flags & Tri-Beach Fire Dept. guidance.", 70, yy + 44, J(28), GREY);
      y += 168;
      /* Fishing + tides */
      var half = Math.floor((W - 100) / 2);
      rr(40, y, half, 240, 26, "#fff", "#ded6c6");
      text("Fishing Windows", 70, y + 18, L(38), NAVY);
      var fy = y + 76, any = false, prim = d.primary && d.stations[d.primary];
      (prim || []).filter(function (p) { return p.t.split(" ")[0] === d.me.ymd; }).slice(0, 4).forEach(function (p) {
        var m = parseInt(p.t.split(" ")[1].split(":")[0], 10) * 60 + parseInt(p.t.split(" ")[1].split(":")[1], 10);
        text(minsClock(m - 60) + " – " + minsClock(m + 60), 70, fy, J(27, true), TEALDK); fy += 40; any = true;
      });
      if (!any) text("Not available", 70, fy, J(28), CORAL);
      var x2 = 60 + half;
      rr(x2, y, W - 40 - x2, 240, 26, "#fff", "#ded6c6");
      text("Tides Today", x2 + 30, y + 18, L(38), NAVY);
      var ty = y + 74;
      ["west", "east"].forEach(function (k) {
        text(STATIONS[k], x2 + 30, ty, J(24, true), TEAL); ty += 28;
        var rows = (d.stations[k] || []).filter(function (p) { return p.t.split(" ")[0] === d.me.ymd; })
          .map(function (p) { return (p.type === "H" ? "H " : "L ") + clock(p.t); });
        if (!rows.length) rows = ["not available"];
        for (var i = 0; i < rows.length; i += 2) { text(rows.slice(i, i + 2).join("   "), x2 + 30, ty, J(23), NAVY); ty += 26; }
        ty += 4;
      });
      y += 256;
      /* Parking */
      rr(40, y, W - 80, 56, 20, NAVY);
      text(parkingText(d), 70, y + 10, J(28, true), SAND);
      /* Footer */
      x.fillStyle = TEALDK; x.fillRect(0, H - 84, W, 84);
      text("holdenbeachfamilymap.com", 40, H - 68, L(44), SAND);
      x.font = J(26, true); x.fillStyle = GOLD;
      var stamp = "Updated " + d.me.clock + " ET";
      x.fillText(stamp, W - 40 - x.measureText(stamp).width, H - 56);
      return c;
    });
  }

  /* Sign-up deadlines (Keith, Dec 15 2026): if an upcoming event's own text states a sign-up / RSVP deadline, the caption gets a
     line such as "⚠️ SIGN UP BY Fri, Jan 8 – Winter Potluck Social" (or "Sign-up closed ..." once the deadline has passed).
     Read from the same /events list as the events page; if anything fails the caption is unchanged. Never guesses a deadline. */
  function signupLines() {
    if (!window.HBSignup) return Promise.resolve([]);
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 6000) : null;
    return fetch("https://hb-seashells-api.tourholdenbeach.workers.dev/events", ctrl ? { cache: "no-store", signal: ctrl.signal } : { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { events: [] }; })
      .then(function (d) {
        var list = (d.events || []).filter(function (ev) { return ev.status === "published" && ev.title; });
        list.sort(function (a, b) { return String(a.start || "").localeCompare(String(b.start || "")); });
        return window.HBSignup.shareLines(list).slice(0, 3);
      })
      .catch(function () { return []; })
      .then(function (l) { if (timer) clearTimeout(timer); return l; });
  }
  function withSignup(caption, lines) {
    if (!lines || !lines.length) return caption;
    var parts = String(caption).split("\n"), last = parts.pop();
    var out = parts.concat(lines, [last]).join("\n");
    return out.length <= 1500 ? out : caption;
  }
  /* ===== BEGIN day-of-week Beach Brief designs (Keith, Dec 2026) =====
     Seven approved designs, one per weekday (Eastern Time): Mon Grandpa's Forecast, Tue Kids Take Over,
     Wed Mom's Beach Bag Report, Thu Weekend Ahead, Fri Dad's Tide & Fishing Report, Sat Grandma's Porch Postcard,
     Sun sunset with Psalm 118:24. Backgrounds follow the day's forecast (sunny / cloudy / rainy).
     Art is Keith's real art (assets/brief/*.webp cutouts); frames, props and text are drawn here.
     Preview overrides (never used by the daily post): ?day=mon..sun|1..7, ?sky=sunny|cloudy|rainy, ?briefdate=YYYY-MM-DD. */
  var BD_ROOT = ROOT + "assets/brief/";
  var BD_ART = { mom: "mom.webp", dad: "dad.webp", kids: "kids.webp", grandpa: "grandpa.webp", grandma: "grandma.webp",
    family: "family.webp", suitcase: "suitcase.webp", umbrella: "umbrella.webp" };
  var BD_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  var BD_SUN_VERSE = "This is the day which the LORD hath made; we will rejoice and be glad in it.";
  var BD_SUN_REF = "Psalm 118:24 (KJV)";
  var BD_SUN_TAG = "Not just today, but all week!";
  /* Monthly theme: motif drawn beside the characters. Add a month to change it. */
  var BD_SEASONS = {
    1: { name: "January", motif: "snow" },
    2: { name: "February", motif: "heart" }
  };
  var BDNAVY = "#081528", BDTEALDK = "#064e5c", BDSAND = "#fff8ec", BDCORAL = "#e85d4a", BDGOLD = "#f4c430";
  function bdQuery() { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(""); } }
  function bdRgb(c) { return typeof c === "string" ? c : "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")"; }
  function bdRgba(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }

  function bdEtWeekday(ymd) { // 0=Sun..6=Sat for a calendar date
    var p = ymd.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)).getUTCDay();
  }
  function bdAddDays(ymd, n) {
    var p = ymd.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n, 12)).toISOString().slice(0, 10);
  }
  function bdDateParts(ymd) {
    var p = ymd.split("-").map(Number), dt = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
    var wd = dt.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    var mon = dt.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
    var monS = dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    return { y: p[0], m: p[1], d: p[2], weekday: wd, datestr: wd + ", " + mon + " " + p[2] + ", " + p[0], short: monS + " " + p[2] };
  }
  function bdClassify(sky, pop) {
    var s = String(sky || "").toLowerCase();
    pop = pop || 0;
    if (/rain|shower|thunder|drizzle|storm/.test(s) || pop >= 50) return "rainy";
    if (/cloud|overcast|fog/.test(s) && s.indexOf("mostly sunny") < 0 && s.indexOf("partly") < 0) return "cloudy";
    if (s.indexOf("mostly cloudy") >= 0) return "cloudy";
    return "sunny";
  }
  function bdWindMph(s) { var n = String(s || "").match(/\d+/g) || []; return n.length ? Math.max.apply(null, n.map(Number)) : 0; }
  function bdRating(p) {
    var temp = p.temperature, wind = bdWindMph(p.windSpeed);
    var pop = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
    var fc = String(p.shortForecast || "").toLowerCase();
    if (pop == null) pop = /thunderstorm|heavy rain/.test(fc) ? 80 : /rain|shower/.test(fc) ? 50 : fc.indexOf("slight chance") >= 0 ? 20 : 10;
    var s = 3;
    if (pop >= 70 || /thunderstorm|heavy rain/.test(fc)) s -= 2;
    else if (pop >= 50 || fc.indexOf("likely") >= 0) s -= 1;
    else if (pop >= 40 || /rain|shower/.test(fc)) s -= 1;
    if (wind >= 25) s -= 2; else if (wind >= 18) s -= 1;
    if (temp != null && (temp <= 55 || temp >= 98)) s -= 1;
    if (temp != null && temp >= 72 && temp <= 88 && pop < 30 && wind < 15) s += 1;
    return ["", "Poor", "Fair", "Good", "Great"][Math.max(1, Math.min(4, s))];
  }
  function bdUvLabel(v) {
    var n = Number(v); if (!isFinite(n)) return null;
    var name = n < 3 ? "Low" : n < 6 ? "Moderate" : n < 8 ? "High" : n < 11 ? "Very High" : "Extreme";
    return (Math.round(n * 10) / 10).toFixed(1) + " " + name;
  }
  function bdClockHM(hm) { var a = hm.split(":").map(Number); return (a[0] % 12 || 12) + ":" + (a[1] < 10 ? "0" : "") + a[1] + " " + (a[0] >= 12 ? "PM" : "AM"); }

  /* Extra public feeds the designs need: full NWS period list (tonight's low, weekend days), daily UV, tides for the date. */
  function bdExtra(ymd, needWeek, live) {
    var get = function (u, h) { return fetch(u, h ? { headers: h } : undefined).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); };
    var soft = function (p) { return p.then(function (v) { return v; }, function () { return null; }); };
    var jobs = {
      nws: soft(get("https://api.weather.gov/gridpoints/ILM/79,60/forecast", { Accept: "application/geo+json, application/json" })),
      uv: soft(get("https://api.open-meteo.com/v1/forecast?latitude=33.914&longitude=-78.27&daily=uv_index_max&timezone=America%2FNew_York&forecast_days=10"))
    };
    var today = nyParts(new Date()).ymd;
    if (ymd !== today) {
      var b = ymd.replace(/-/g, "");
      ["west", "east"].forEach(function (k) {
        jobs[k] = soft(get("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=HoldenBeachMap&begin_date=" + b +
          "&range=24&datum=MLLW&station=" + (k === "west" ? "8659665" : "8659414") + "&time_zone=lst_ldt&units=english&interval=hilo&format=json"));
      });
    }
    return Promise.all(Object.keys(jobs).map(function (k) { return jobs[k]; })).then(function (vals) {
      var o = {}; Object.keys(jobs).forEach(function (k, i) { o[k] = vals[i]; }); return o;
    });
  }

  function bdPeriodDate(p) { return nyParts(new Date(p.startTime)).ymd; }
  function bdInfo(ymd, live, ex) {
    var dp = bdDateParts(ymd);
    var d = { ymd: ymd, weekday: dp.weekday, datestr: dp.datestr, month: dp.m };
    var periods = (ex.nws && ex.nws.properties && ex.nws.properties.periods) || [];
    var day = null, night = null;
    periods.forEach(function (p) {
      if (bdPeriodDate(p) !== ymd) return;
      if (p.isDaytime && !day) day = p;
      if (!p.isDaytime && !night) night = p;
    });
    var today = nyParts(new Date()).ymd;
    if (!day && ymd === today && live.day) day = live.day;
    if (!night && ymd === today && live.data && live.data.forecast && live.data.forecast.night) night = live.data.forecast.night;
    if (day) {
      d.temp = day.temperature; d.sky = day.shortForecast || "";
      d.wind = ((day.windDirection || "") + " " + (day.windSpeed || "")).trim();
      d.pop = (day.probabilityOfPrecipitation && day.probabilityOfPrecipitation.value) || 0;
      d.rating = bdRating(day);
    } else if (ymd === today && live.observed) {
      d.temp = live.observed.high; d.sky = live.observed.sky || ""; d.wind = live.observed.wind || ""; d.pop = 0;
      d.rating = bdRating({ temperature: d.temp, windSpeed: d.wind, shortForecast: d.sky });
    } else {
      d.temp = null; d.sky = "Forecast not available"; d.wind = "n/a"; d.pop = 0; d.rating = "n/a";
    }
    d.low = night ? night.temperature : null;
    d.uv = null;
    try {
      var uv = ex.uv.daily, i = uv.time.indexOf(ymd);
      if (i >= 0) d.uv = bdUvLabel(uv.uv_index_max[i]);
    } catch (e) { /* ignore */ }
    if (!d.uv && ymd === today && live.uv) d.uv = live.uv;
    ["west", "east"].forEach(function (k) {
      var preds = (ymd === today) ? live.stations[k] : (ex[k] && ex[k].predictions);
      d["tides_" + k] = (preds || []).filter(function (p) { return p.t.split(" ")[0] === ymd; })
        .map(function (p) { return { type: p.type === "H" ? "High" : "Low", time: clock(p.t), v: Number(p.v), hm: p.t.split(" ")[1] }; });
    });
    d.fish = d.tides_west.map(function (t) {
      var a = t.hm.split(":").map(Number), mid = a[0] * 60 + a[1];
      return minsClock(mid - 60) + " - " + minsClock(mid + 60);
    });
    var rip = live.rip || {};
    d.rip = rip.level ? rip.level : (rip.offSeason || !(dp.m >= 5 && dp.m <= 9)) ? "Off-season (not issued daily)" : "See NWS surf zone forecast";
    d.periods = periods;
    return d;
  }
  function bdDayFor(periods, ymd) {
    var day = null;
    (periods || []).forEach(function (p) { if (p.isDaytime && bdPeriodDate(p) === ymd && !day) day = p; });
    return day;
  }
  function bdTideLines(d, k) { return d["tides_" + k].map(function (t) { return t.type + " " + t.time; }); }

  /* ---- drawing helpers (canvas equivalents of the approved mockup code) ---- */
  function bdFontL(s) { return s + 'px "Lilita One", "Arial Black", sans-serif'; }
  function bdFontN(s, w) { return (w || 800) + " " + s + 'px "Nunito", Arial, sans-serif'; }
  function BD(c, imgs) {
    this.c = c; this.imgs = imgs;
    c.textBaseline = "alphabetic";
  }
  BD.prototype.metrics = function (font) {
    this.c.font = font;
    var m = this.c.measureText("Hg");
    var asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
    if (asc == null) { var px = parseFloat(font.match(/(\d+(?:\.\d+)?)px/)[1]); asc = px * 0.9; desc = px * 0.3; }
    return { asc: asc, desc: desc };
  };
  BD.prototype.tw = function (s, font) { this.c.font = font; return this.c.measureText(String(s)).width; };
  /* anchor like PIL: first letter horizontal (l/m/r), second vertical (a=ascender top, m=middle, b=bottom) */
  BD.prototype.text = function (s, x, y, font, fill, anchor, stroke, strokeFill) {
    s = String(s); anchor = anchor || "la";
    var c = this.c, mt = this.metrics(font);
    c.font = font;
    c.textAlign = anchor[0] === "m" ? "center" : anchor[0] === "r" ? "right" : "left";
    var base;
    if (anchor[1] === "m") base = y + (mt.asc - mt.desc) / 2;
    else if (anchor[1] === "b") base = y - mt.desc;
    else base = y + mt.asc;
    if (stroke) {
      c.lineJoin = "round"; c.lineWidth = stroke * 2; c.strokeStyle = bdRgb(strokeFill || "#000");
      c.strokeText(s, x, base);
    }
    c.fillStyle = bdRgb(fill); c.fillText(s, x, base);
    c.textAlign = "left";
  };
  BD.prototype.fit = function (s, maker, size, maxw, minsize) {
    minsize = minsize || 18;
    while (size > minsize && this.tw(s, maker(size)) > maxw) size -= 2;
    return maker(size);
  };
  BD.prototype.sizeOf = function (font) { return parseFloat(font.match(/(\d+(?:\.\d+)?)px/)[1]); };
  BD.prototype.path = function (x0, y0, x1, y1, r) {
    var c = this.c; r = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
    c.beginPath();
    c.moveTo(x0 + r, y0); c.lineTo(x1 - r, y0); c.arcTo(x1, y0, x1, y0 + r, r);
    c.lineTo(x1, y1 - r); c.arcTo(x1, y1, x1 - r, y1, r);
    c.lineTo(x0 + r, y1); c.arcTo(x0, y1, x0, y1 - r, r);
    c.lineTo(x0, y0 + r); c.arcTo(x0, y0, x0 + r, y0, r);
    c.closePath();
  };
  BD.prototype.rr = function (box, r, fill, outline, width) {
    var c = this.c;
    this.path(box[0], box[1], box[2], box[3], r);
    if (fill) { c.fillStyle = bdRgb(fill); c.fill(); }
    if (outline) { c.lineWidth = width || 2; c.strokeStyle = bdRgb(outline); c.stroke(); }
  };
  BD.prototype.rect = function (x0, y0, x1, y1, fill) { this.c.fillStyle = bdRgb(fill); this.c.fillRect(x0, y0, x1 - x0, y1 - y0); };
  BD.prototype.line = function (pts, color, width) {
    var c = this.c; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.strokeStyle = bdRgb(color); c.lineWidth = width; c.stroke();
  };
  BD.prototype.poly = function (pts, fill) {
    var c = this.c; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath(); c.fillStyle = bdRgb(fill); c.fill();
  };
  BD.prototype.ellipse = function (box, fill, outline, width) {
    var c = this.c, cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    c.beginPath(); c.ellipse(cx, cy, Math.abs(box[2] - box[0]) / 2, Math.abs(box[3] - box[1]) / 2, 0, 0, Math.PI * 2);
    if (fill) { c.fillStyle = bdRgb(fill); c.fill(); }
    if (outline) { c.lineWidth = width || 1; c.strokeStyle = bdRgb(outline); c.stroke(); }
  };
  BD.prototype.pill = function (cx, cy, s, font, fill, fg, padx, pady, outline) {
    padx = padx == null ? 26 : padx; pady = pady == null ? 12 : pady;
    var w = this.tw(s, font), mt = this.metrics(font), h = mt.asc + mt.desc;
    var box = [cx - w / 2 - padx, cy - h / 2 - pady, cx + w / 2 + padx, cy + h / 2 + pady];
    this.rr(box, (box[3] - box[1]) / 2, fill, outline, 4);
    this.text(s, cx, cy, font, fg, "mm");
  };
  BD.prototype.wrap = function (s, font, maxw) {
    var words = String(s).split(/\s+/), lines = [], cur = "";
    for (var i = 0; i < words.length; i++) {
      var t = (cur + " " + words[i]).trim();
      if (this.tw(t, font) <= maxw) cur = t; else { if (cur) lines.push(cur); cur = words[i]; }
    }
    if (cur) lines.push(cur);
    return lines;
  };
  BD.prototype.gradient = function (top, bot) {
    var g = this.c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, bdRgb(top)); g.addColorStop(1, bdRgb(bot));
    this.c.fillStyle = g; this.c.fillRect(0, 0, W, H);
  };
  BD.prototype.sunburst = function (c1, c2, cx, cy, rays) {
    this.rect(0, 0, W, H, c1);
    var R = 2 * Math.max(W, H);
    for (var i = 0; i < rays; i++) {
      var a0 = 2 * Math.PI * i / rays, a1 = a0 + Math.PI / rays;
      this.poly([[cx, cy], [cx + R * Math.cos(a0), cy + R * Math.sin(a0)], [cx + R * Math.cos(a1), cy + R * Math.sin(a1)]], c2);
    }
  };
  BD.prototype.rain = function (box, n, color, length, width, seed, alpha) {
    var s = seed >>> 0;
    var rnd = function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (var i = 0; i < n; i++) {
      var x = box[0] + rnd() * (box[2] - box[0]), y = box[1] + rnd() * (box[3] - box[1]);
      this.line([[x, y], [x - length * 0.3, y + length]], bdRgba(color, alpha / 255), width);
    }
  };
  BD.prototype.cloud = function (cx, cy, s, fill, outline, ow) {
    var self = this;
    [[-46, 6, 30], [-14, -16, 40], [26, -6, 34], [56, 10, 26]].forEach(function (p) {
      var r = p[2] * s;
      self.ellipse([cx + p[0] * s - r, cy + p[1] * s - r, cx + p[0] * s + r, cy + p[1] * s + r], fill, outline, ow);
    });
    this.rect(cx - 46 * s, cy + 4 * s, cx + 56 * s, cy + 34 * s, fill);
    if (outline) this.line([[cx - 46 * s, cy + 34 * s], [cx + 56 * s, cy + 34 * s]], outline, ow);
  };
  BD.prototype.snow = function (pts, color) {
    var self = this;
    pts.forEach(function (p) {
      var R = 12 * p[2];
      for (var k = 0; k < 6; k++) { var a = Math.PI * k / 3; self.line([[p[0], p[1]], [p[0] + R * Math.cos(a), p[1] + R * Math.sin(a)]], color, 3); }
    });
  };
  BD.prototype.heart = function (x, y, s, color) {
    this.ellipse([x - s, y - s * 0.6, x, y + s * 0.4], color);
    this.ellipse([x, y - s * 0.6, x + s, y + s * 0.4], color);
    this.poly([[x - s * 0.97, y + 0.05 * s], [x + s * 0.97, y + 0.05 * s], [x, y + s * 1.2]], color);
  };
  BD.prototype.motif = function (season, pts, color) {
    var self = this;
    if (season.motif === "snow") this.snow(pts, color);
    else if (season.motif === "heart") pts.forEach(function (p) { self.heart(p[0], p[1], 12 * p[2], color); });
  };
  BD.prototype.footer = function () {
    this.rect(0, H - 78, W, H, BDTEALDK);
    this.text("holdenbeachfamilymap.com", 40, H - 39, bdFontL(42), BDSAND, "lm");
    this.text("The Holden Beach Family Map", W - 40, H - 39, bdFontN(26, 800), BDGOLD, "rm");
  };
  BD.prototype.header = function (d, title, y, color, subcolor, size) {
    var f = this.fit(title, bdFontL, size, 1000);
    this.text(title, W / 2, y, f, color, "ma");
    this.text(d.datestr + "  |  Holden Beach, NC", W / 2, y + this.sizeOf(f) + 18, bdFontN(32, 800), subcolor, "ma");
  };
  BD.prototype.skyIcon = function (sky, cx, cy, r) {
    var s = String(sky || "").toLowerCase();
    var rainy = s.indexOf("rain") >= 0 || s.indexOf("shower") >= 0;
    var cloudy = s.indexOf("cloud") >= 0 && s.indexOf("mostly sunny") < 0 && s.indexOf("partly") < 0;
    var k;
    if (!cloudy) {
      for (k = 0; k < 12; k++) {
        var a = Math.PI * k / 6;
        this.line([[cx + r * 1.2 * Math.cos(a), cy + r * 1.2 * Math.sin(a)], [cx + r * 1.6 * Math.cos(a), cy + r * 1.6 * Math.sin(a)]], [240, 170, 30], 7);
      }
      this.ellipse([cx - r, cy - r, cx + r, cy + r], BDGOLD, [230, 150, 20], 4);
    }
    if (cloudy || rainy || s.indexOf("partly") >= 0 || s.indexOf("mostly sunny") >= 0) {
      var ox = !cloudy ? cx + r * 0.5 : cx, oy = !cloudy ? cy + r * 0.5 : cy;
      var cc = !rainy ? [245, 247, 250] : [200, 206, 214];
      var self = this;
      [[-r * 0.7, 0, r * 0.55], [0, -r * 0.35, r * 0.75], [r * 0.7, 0, r * 0.55]].forEach(function (p) {
        self.ellipse([ox + p[0] - p[2], oy + p[1] - p[2], ox + p[0] + p[2], oy + p[1] + p[2]], cc, [120, 130, 145], 3);
      });
      this.rect(ox - r * 0.7, oy, ox + r * 0.7, oy + r * 0.5, cc);
      if (rainy) [-r * 0.5, 0, r * 0.5].forEach(function (dx) { self.line([[ox + dx, oy + r * 0.65], [ox + dx - 8, oy + r * 1.05]], [40, 110, 200], 6); });
    }
  };
  /* Place Keith's art scaled uniformly, with the same soft drop shadow as the mockups. anchor: tl, lb, cb, rb */
  BD.prototype.place = function (key, o) {
    var a = this.imgs[key]; if (!a) return null;
    var s = o.height ? o.height / a.height : o.width / a.width;
    var w = Math.max(1, Math.round(a.width * s)), h = Math.max(1, Math.round(a.height * s));
    var x = o.x || 0, y = o.y || 0, an = o.anchor || "tl";
    if (an[0] === "r") x -= w;
    if (an[0] === "c") x -= Math.floor(w / 2);
    if (an[1] === "b") y -= h;
    x = Math.round(x); y = Math.round(y);
    var c = this.c;
    if (o.shadow !== false) {
      c.save();
      c.shadowColor = "rgba(0,0,0,0.35)"; c.shadowBlur = 16; c.shadowOffsetX = 8; c.shadowOffsetY = 10;
      c.drawImage(a, x, y, w, h);
      c.restore();
    } else c.drawImage(a, x, y, w, h);
    return [x, y, x + w, y + h];
  };
  BD.prototype.crayonSun = function (cx, cy, r, color) {
    color = color || [255, 170, 0];
    for (var k = 0; k < 10; k++) {
      var a = Math.PI * k / 5;
      this.line([[cx + r * 1.25 * Math.cos(a), cy + r * 1.25 * Math.sin(a)], [cx + r * 1.7 * Math.cos(a), cy + r * 1.7 * Math.sin(a)]], color, 8);
    }
    this.ellipse([cx - r, cy - r, cx + r, cy + r], null, color, 8);
  };
  BD.prototype.crayonCloud = function (cx, cy, s, color) {
    color = color || [80, 150, 220];
    var c = this.c;
    [[-40, 0, 26], [0, -18, 34], [40, 0, 26]].forEach(function (p) {
      var r = p[2] * s;
      c.beginPath(); c.arc(cx + p[0] * s, cy + p[1] * s, r, 150 * Math.PI / 180, 30 * Math.PI / 180);
      c.strokeStyle = bdRgb(color); c.lineWidth = 7; c.stroke();
    });
    this.line([[cx - 64 * s, cy + 14 * s], [cx + 64 * s, cy + 14 * s]], color, 7);
  };
  BD.prototype.temp = function (d) { return d.temp == null ? "--°" : d.temp + "°"; };

  /* ---- Monday: Grandpa's Forecast ---- */
  function bdMon(g, d, season, SKY) {
    var c = g.c;
    if (SKY === "sunny") g.sunburst([255, 214, 120], [246, 150, 60], 330, 760, 28);
    else if (SKY === "cloudy") g.sunburst([214, 222, 228], [190, 201, 210], 330, 760, 28);
    else g.gradient([120, 138, 156], [176, 190, 202]);
    if (SKY === "cloudy") {
      g.cloud(760, 270, 0.9, [240, 243, 246], [150, 160, 172], 3);
      g.cloud(960, 300, 0.7, [240, 243, 246], [150, 160, 172], 3);
    } else if (SKY === "rainy") g.rain([0, 222, W, 1270], 90, [225, 236, 250], 34, 4, 3, 170);
    g.rect(0, 0, W, 210, BDTEALDK);
    g.rect(0, 210, W, 222, BDGOLD);
    g.header(d, "Grandpa's Forecast", 24, BDSAND, BDGOLD, 92);
    g.motif(season, [[60, 260, 1.2], [1020, 260, 1.2], [1010, 1180, 1]], [255, 255, 255]);
    g.line([[250, 345], [196, 300]], [60, 45, 35], 10);
    g.line([[390, 345], [444, 300]], [60, 45, 35], 10);
    g.rr([40, 340, 600, 1000], 50, [120, 72, 40], [70, 40, 20], 8);
    g.rr([62, 362, 578, 978], 38, [160, 104, 60]);
    var scr = [90, 390, 550, 950];
    g.rr(scr, 60, [190, 225, 232], [50, 35, 25], 8);
    var gp = g.imgs.grandpa;
    if (gp) {
      var s = 540 / gp.height, gw = Math.round(gp.width * s), gx = 320 - Math.floor(gw / 2);
      c.save(); g.path(scr[0], scr[1], scr[2], scr[3], 60); c.clip();
      c.drawImage(gp, gx, 405, gw, 540);
      c.restore();
    }
    g.rr(scr, 60, null, [50, 35, 25], 8);
    g.pill(540, 278, "Grandpa says it's his turn!", bdFontL(52), BDCORAL, "#fff");
    g.poly([[120, 1000], [170, 1000], [160, 1030], [110, 1030]], [70, 40, 20]);
    g.poly([[470, 1000], [520, 1000], [530, 1030], [480, 1030]], [70, 40, 20]);
    var px0 = 624, px1 = 1044;
    g.rr([px0, 340, px1, 1030], 30, BDSAND, [120, 72, 40], 6);
    var cx = (px0 + px1) / 2;
    g.skyIcon(d.sky, cx, 425, 38);
    g.text(g.temp(d), cx, 500, bdFontL(120), BDTEALDK, "ma");
    g.text(d.sky, cx, 640, g.fit(d.sky, function (s) { return bdFontN(s, 800); }, 40, px1 - px0 - 30), BDNAVY, "ma");
    g.text(d.low != null ? "Low " + d.low + "° tonight" : "", cx, 700, bdFontN(30, 800), BDTEALDK, "ma");
    var rows = [["Wind", d.wind], ["Rain", d.pop + "%"], ["UV", d.uv || "n/a"], ["Beach day", d.rating]];
    var y = 756;
    rows.forEach(function (r) {
      g.text(r[0], px0 + 26, y, bdFontN(30, 800), BDTEALDK, "la");
      g.text(r[1], px1 - 26, y, g.fit(String(r[1]), function (s) { return bdFontN(s, 800); }, 30, 230), BDNAVY, "ra");
      y += 46;
      g.line([[px0 + 26, y - 8], [px1 - 26, y - 8]], [222, 214, 198], 2);
    });
    g.rr([40, 1050, 1040, 1252], 26, "#fff", [120, 72, 40], 4);
    g.text("Tides Today (Shallotte Inlet)", 66, 1064, bdFontL(36), BDNAVY);
    g.text(bdTideLines(d, "west").join("    ") || "Tides not available", 66, 1116, bdFontN(30, 800), BDTEALDK);
    var fl = "Fishing windows: " + (d.fish.join(",  ") || "n/a");
    g.text(fl, 66, 1164, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 950), BDNAVY);
    g.text("Rip currents: " + d.rip + ". Check the beach flags.", 66, 1206, bdFontN(26, 700), [70, 80, 95]);
    g.footer();
  }

  /* ---- Tuesday: Kids Take Over ---- */
  function bdTue(g, d, season, SKY) {
    g.rect(0, 0, W, H, [255, 252, 240]);
    for (var y = 250; y < 1260; y += 56) g.line([[0, y], [W, y]], [200, 222, 245], 3);
    g.line([[70, 0], [70, H]], [245, 170, 170], 4);
    var cols = [BDCORAL, BDGOLD, [80, 170, 220], [120, 190, 110]];
    for (var x = 30; x < W; x += 90) g.rect(x, 0, x + 45, 18, cols[Math.floor(x / 90) % 4]);
    g.header(d, "Kids Take Over", 40, [40, 90, 170], BDCORAL, 100);
    g.pill(540, 262, "We're doing the weather today!", bdFontL(52), BDGOLD, BDNAVY);
    if (SKY === "sunny") {
      g.crayonSun(150, 420, 50);
      g.crayonCloud(930, 400, 1.1);
      g.crayonCloud(960, 720, 0.8, [150, 110, 210]);
    } else if (SKY === "cloudy") {
      g.crayonCloud(150, 420, 1.2, [110, 125, 150]);
      g.crayonCloud(930, 400, 1.1, [110, 125, 150]);
      g.crayonCloud(960, 720, 0.8, [150, 110, 210]);
    } else {
      g.crayonCloud(150, 410, 1.2, [80, 100, 140]);
      g.crayonCloud(930, 400, 1.1, [80, 100, 140]);
      g.crayonCloud(960, 700, 0.8, [150, 110, 210]);
      [110, 150, 190].forEach(function (cx) { g.line([[cx, 460], [cx - 10, 490]], [40, 110, 200], 7); });
      [890, 930, 970].forEach(function (cx) { g.line([[cx, 440], [cx - 10, 470]], [40, 110, 200], 7); });
    }
    g.motif(season, [[120, 640, 1.2], [990, 600, 1]], [120, 180, 230]);
    g.place("kids", { height: 680, x: 540, y: 990, anchor: "cb" });
    g.rr([90, 520, 300, 800], 24, "#fff", [40, 90, 170], 5);
    g.text("TODAY", 195, 536, bdFontL(40), [40, 90, 170], "ma");
    g.text(g.temp(d), 195, 590, bdFontL(100), BDCORAL, "ma");
    g.wrap(d.sky, bdFontN(30, 800), 190).forEach(function (ln, i) { g.text(ln, 195, 706 + i * 38, bdFontN(30, 800), BDNAVY, "ma"); });
    g.rr([790, 470, 1050, 800], 24, "#fff", BDCORAL, 5);
    g.text("BEACH DAY", 920, 486, bdFontL(38), BDCORAL, "ma");
    g.text(d.rating, 920, 540, bdFontL(64), BDNAVY, "ma");
    g.text("Rain " + d.pop + "%", 920, 626, bdFontN(32, 800), BDTEALDK, "ma");
    var uv = "UV " + (d.uv || "n/a");
    g.text(uv, 920, 670, g.fit(uv, function (s) { return bdFontN(s, 800); }, 30, 240), BDTEALDK, "ma");
    var wl = "Wind " + d.wind;
    g.text(wl, 920, 714, g.fit(wl, function (s) { return bdFontN(s, 800); }, 30, 240), BDTEALDK, "ma");
    g.text("Low " + (d.low != null ? d.low : "--") + "°", 920, 756, bdFontN(30, 800), BDTEALDK, "ma");
    g.rr([40, 1010, 1040, 1252], 26, [40, 90, 170]);
    g.text("Tides Today", 70, 1026, bdFontL(38), BDGOLD);
    var t1 = "Shallotte Inlet:  " + bdTideLines(d, "west").join("   "), t2 = "Lockwoods Folly:  " + bdTideLines(d, "east").join("   ");
    g.text(t1, 70, 1080, g.fit(t1, function (s) { return bdFontN(s, 800); }, 30, 940), "#fff");
    g.text(t2, 70, 1124, g.fit(t2, function (s) { return bdFontN(s, 800); }, 30, 940), "#fff");
    var fl = "Fishing windows: " + d.fish.join(",  ");
    g.text(fl, 70, 1168, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 940), BDGOLD);
    g.text("Rip currents: " + d.rip + ". Check the beach flags.", 70, 1208, bdFontN(26, 700), [220, 232, 250]);
    g.footer();
  }

  /* ---- Wednesday: Mom's Beach Bag Report ---- */
  function bdBag(g, x, y, w, h, color) {
    var c = g.c; color = color || [222, 170, 110];
    [[x + w * 0.06, y - h * 0.10, x + w * 0.30, y + h * 0.18], [x + w * 0.70, y - h * 0.10, x + w * 0.94, y + h * 0.18]].forEach(function (b) {
      c.beginPath(); c.ellipse((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, (b[2] - b[0]) / 2, (b[3] - b[1]) / 2, 0, Math.PI, Math.PI * 2);
      c.strokeStyle = bdRgb([120, 80, 45]); c.lineWidth = 10; c.stroke();
    });
    g.rr([x, y, x + w, y + h], 26, color, [120, 80, 45], 6);
    g.line([[x, y + h * 0.22], [x + w, y + h * 0.22]], [120, 80, 45], 5);
    for (var i = 1; i < 6; i++) { var xx = x + w * i / 6; g.line([[xx, y + h * 0.3], [xx, y + h * 0.92]], [200, 146, 90], 4); }
  }
  function bdSunscreen(g, x, y, s) {
    g.rr([x, y + 18 * s, x + 50 * s, y + 120 * s], 12, [255, 140, 40], [150, 70, 10], 4);
    g.rect(x + 14 * s, y, x + 36 * s, y + 20 * s, [60, 60, 70]);
    g.text("SPF", x + 25 * s, y + 68 * s, bdFontN(Math.round(18 * s), 900), "#fff", "mm");
  }
  function bdJacket(g, x, y, s) {
    g.poly([[x + 30 * s, y], [x + 70 * s, y], [x + 100 * s, y + 25 * s], [x + 85 * s, y + 50 * s], [x + 78 * s, y + 42 * s],
      [x + 78 * s, y + 110 * s], [x + 22 * s, y + 110 * s], [x + 22 * s, y + 42 * s], [x + 15 * s, y + 50 * s], [x, y + 25 * s]], [40, 110, 180]);
    g.line([[x + 50 * s, y + 12 * s], [x + 50 * s, y + 110 * s]], [200, 225, 250], 4);
  }
  function bdWed(g, d, season, SKY) {
    if (SKY === "sunny") g.gradient([255, 236, 214], [255, 248, 236]);
    else if (SKY === "cloudy") g.gradient([214, 222, 230], [236, 240, 244]);
    else g.gradient([176, 190, 204], [214, 222, 230]);
    if (SKY === "rainy") g.rain([0, 218, W, 1020], 70, [90, 120, 170], 30, 4, 5, 120);
    else if (SKY === "cloudy") g.cloud(980, 560, 0.7, [250, 250, 252], [170, 180, 192], 3);
    g.rect(0, 0, W, 206, BDCORAL);
    g.rect(0, 206, W, 218, BDGOLD);
    g.header(d, "Mom's Beach Bag Report", 20, "#fff", [255, 240, 200], 86);
    var rainy = d.pop >= 40 || /rain|shower/i.test(d.sky);
    var cool = d.temp != null && d.temp <= 70;
    g.place("mom", { height: 800, x: 40, y: 1010, anchor: "lb" });
    g.rr([380, 250, 1040, 520], 28, "#fff", BDCORAL, 5);
    g.skyIcon(d.sky, 460, 345, 34);
    var ts = g.temp(d);
    g.text(ts, 535, 272, bdFontL(110), BDTEALDK, "la");
    var tx = 535 + g.tw(ts, bdFontL(110)) + 30;
    g.text(d.sky, tx, 292, g.fit(d.sky, function (s) { return bdFontN(s, 800); }, 40, 1020 - tx), BDNAVY, "la");
    var wl = "Rain " + d.pop + "%  |  Wind " + d.wind;
    g.text(wl, tx, 356, g.fit(wl, function (s) { return bdFontN(s, 800); }, 28, 1020 - tx), BDTEALDK, "la");
    var bl = "Beach day: " + d.rating + "     UV " + (d.uv || "n/a") + "     Low " + (d.low != null ? d.low : "--") + "°";
    g.text(bl, 710, 444, g.fit(bl, function (s) { return bdFontN(s, 800); }, 32, 620), BDNAVY, "ma");
    bdBag(g, 470, 720, 480, 270);
    var items = [];
    if (rainy) items.push("umbrella");
    items.push("sunscreen");
    if (rainy || cool) items.push("jacket");
    var um = g.imgs.umbrella;
    var widths = { umbrella: um ? 168 * um.width / um.height : 150, sunscreen: 90, jacket: 120 };
    var gap = 30;
    var total = items.reduce(function (a, i) { return a + widths[i]; }, 0) + gap * (items.length - 1);
    var ix = 710 - total / 2;
    items.forEach(function (it) {
      if (it === "umbrella") {
        if (um) g.c.drawImage(um, Math.round(ix), 524, Math.round(widths.umbrella), 168);
      } else if (it === "sunscreen") bdSunscreen(g, ix + 10, 570, 1.0);
      else bdJacket(g, ix, 580, 1.0);
      ix += widths[it] + gap;
    });
    g.text("PACK TODAY", 710, 800, bdFontL(56), [90, 55, 25], "ma");
    var pack = [];
    if (rainy) pack.push("Umbrella or rain jacket");
    else if (cool) pack.push("Light jacket for the breeze");
    pack.push("Sunscreen (UV " + (d.uv || "n/a") + ")");
    if (!rainy) pack.push("Sunglasses & water");
    pack.slice(0, 3).forEach(function (p, i) {
      var t = "- " + p;
      g.text(t, 710, 872 + i * 40, g.fit(t, function (s) { return bdFontN(s, 800); }, 30, 440), [60, 40, 20], "ma");
    });
    g.motif(season, [[1000, 560, 1.1]], [170, 205, 235]);
    g.rr([40, 1026, 1040, 1252], 26, "#fff", BDCORAL, 4);
    g.text("Tides Today (Shallotte Inlet)", 66, 1040, bdFontL(36), BDNAVY);
    g.text(bdTideLines(d, "west").join("    "), 66, 1092, bdFontN(30, 800), BDTEALDK);
    var fl = "Fishing windows: " + d.fish.join(",  ");
    g.text(fl, 66, 1140, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 950), BDNAVY);
    g.text("Rip currents: " + d.rip + ". Check the beach flags.", 66, 1184, bdFontN(26, 700), [70, 80, 95]);
    g.footer();
  }

  /* ---- Thursday: Weekend Ahead ---- */
  function bdThu(g, d, season, SKY, wk) {
    if (SKY === "sunny") g.gradient([120, 200, 230], [255, 244, 214]);
    else if (SKY === "cloudy") g.gradient([168, 182, 196], [226, 228, 226]);
    else g.gradient([112, 128, 148], [190, 198, 206]);
    if (SKY === "cloudy") {
      g.cloud(120, 236, 0.55, [245, 247, 250], [140, 150, 165], 3);
      g.cloud(960, 236, 0.55, [245, 247, 250], [140, 150, 165], 3);
    } else if (SKY === "rainy") g.rain([0, 226, W, 1020], 80, [235, 242, 252], 30, 4, 9, 170);
    g.poly([[60, 40], [1020, 40], [990, 110], [1020, 180], [60, 180], [90, 110]], BDCORAL);
    g.poly([[60, 180], [100, 180], [60, 215]], [160, 50, 40]);
    g.poly([[1020, 180], [980, 180], [1020, 215]], [160, 50, 40]);
    g.text("Weekend Ahead", 540, 110, bdFontL(92), "#fff", "mm");
    g.text("Weekend Countdown  |  " + d.datestr, 540, 200, bdFontN(32, 800), BDTEALDK, "ma");
    g.rr([50, 262, 1030, 640], 30, "#fff", BDTEALDK, 5);
    g.line([[760, 280], [760, 622]], [200, 200, 200], 4);
    [wk.fri, wk.sat, wk.sun].forEach(function (dd, i) {
      var x0 = 70 + i * 230;
      g.text(dd.weekday.toUpperCase(), x0 + 105, 282, bdFontL(40), BDCORAL, "ma");
      g.text(dd.short, x0 + 105, 330, bdFontN(26, 800), BDTEALDK, "ma");
      g.skyIcon(dd.sky, x0 + 105, 410, 28);
      g.text(dd.temp == null ? "--°" : dd.temp + "°", x0 + 105, 470, bdFontL(64), BDTEALDK, "ma");
      g.wrap(dd.sky, bdFontN(24, 800), 210).slice(0, 2).forEach(function (ln, j) { g.text(ln, x0 + 105, 548 + j * 30, bdFontN(24, 800), BDNAVY, "ma"); });
      if (i) g.line([[x0 - 10, 290], [x0 - 10, 612]], [230, 225, 215], 3);
    });
    g.text("BEACH PASS", 895, 290, bdFontL(34), BDTEALDK, "ma");
    g.text("HOLDEN BEACH", 895, 340, bdFontN(26, 900), BDNAVY, "ma");
    g.text("Beach day", 895, 384, bdFontN(26, 800), BDTEALDK, "ma");
    g.text(d.rating, 895, 414, bdFontL(52), BDCORAL, "ma");
    g.text("Rain " + d.pop + "%", 895, 486, bdFontN(28, 800), BDNAVY, "ma");
    var uv = "UV " + (d.uv || "n/a");
    g.text(uv, 895, 524, g.fit(uv, function (s) { return bdFontN(s, 800); }, 26, 250), BDNAVY, "ma");
    g.text("Low " + (d.low != null ? d.low : "--") + "°", 895, 562, bdFontN(28, 800), BDNAVY, "ma");
    g.place("family", { height: 355, x: 40, y: 1018, anchor: "lb" });
    g.place("suitcase", { height: 290, x: 1030, y: 1012, anchor: "rb" });
    g.motif(season, [[1010, 680, 1.1], [60, 680, 1]], [255, 255, 255]);
    g.rr([40, 1030, 1040, 1252], 26, "#fff", BDTEALDK, 4);
    g.text(d.weekday + " Tides (Shallotte Inlet)", 66, 1044, bdFontL(36), BDNAVY);
    g.text(bdTideLines(d, "west").join("    "), 66, 1096, bdFontN(30, 800), BDTEALDK);
    var fl = "Fishing windows: " + d.fish.join(",  ");
    g.text(fl, 66, 1144, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 950), BDNAVY);
    var rl = "Wind " + d.wind + "   |   Rip currents: " + d.rip + ". Check the beach flags.";
    g.text(rl, 66, 1186, g.fit(rl, function (s) { return bdFontN(s, 700); }, 26, 950), [70, 80, 95]);
    g.footer();
  }

  /* ---- Friday: Dad's Tide & Fishing Report ---- */
  function bdFri(g, d, season, SKY) {
    var cols = [[166, 124, 80], [150, 110, 70], [176, 132, 86], [158, 116, 74]], i = 0;
    g.rect(0, 0, W, H, [150, 110, 70]);
    for (var y = 0; y < H; y += 90, i++) {
      g.rect(0, y, W, y + 89, cols[i % 4]);
      g.line([[0, y + 89], [W, y + 89]], [100, 70, 40], 4);
      for (var x = (i * 137) % 300; x < W; x += 330) g.ellipse([x, y + 40, x + 10, y + 50], [90, 65, 40]);
    }
    if (SKY !== "sunny") { var t = SKY === "cloudy" ? [90, 110, 130, 70 / 255] : [50, 70, 100, 110 / 255]; g.c.fillStyle = "rgba(" + t[0] + "," + t[1] + "," + t[2] + "," + t[3] + ")"; g.c.fillRect(0, 0, W, H); }
    g.rr([24, 24, 1056, 1248], 30, [34, 64, 52], [110, 74, 42], 14);
    g.header(d, "Dad's Tide & Fishing Report", 44, [250, 245, 225], BDGOLD, 80);
    g.rr([56, 220, 660, 640], 22, [28, 54, 44], [230, 225, 200], 4);
    g.text("TIDES TODAY", 358, 234, bdFontL(50), BDGOLD, "ma");
    g.text("Shallotte Inlet (West End)", 80, 304, bdFontN(28, 800), [170, 220, 210]);
    var yy = 340;
    d.tides_west.forEach(function (t) {
      g.text(t.type, 90, yy, bdFontN(32, 800), "#fff"); g.text(t.time, 250, yy, bdFontN(32, 900), BDGOLD);
      g.text(t.v.toFixed(1) + " ft", 430, yy, bdFontN(30, 700), [220, 225, 215]); yy += 42;
    });
    g.text("Lockwoods Folly (East End)", 80, yy + 6, bdFontN(28, 800), [170, 220, 210]); yy += 44;
    var el = d.tides_east.map(function (t) { return t.type[0] + " " + t.time; }).join("   ");
    g.text(el, 90, yy, g.fit(el, function (s) { return bdFontN(s, 800); }, 28, 550), "#fff");
    g.rr([56, 664, 660, 920], 22, [28, 54, 44], [230, 225, 200], 4);
    g.text("FISHING WINDOWS", 358, 676, bdFontL(46), BDGOLD, "ma");
    yy = 742;
    d.fish.slice(0, 4).forEach(function (fw) { g.text(fw, 358, yy, bdFontN(34, 800), "#fff", "ma"); yy += 44; });
    g.rr([56, 944, 660, 1224], 22, [28, 54, 44], [230, 225, 200], 4);
    g.text("WEATHER", 80, 958, bdFontL(44), BDGOLD);
    g.skyIcon(d.sky, 610, 984, 20);
    var ws = g.temp(d) + "  " + d.sky;
    g.text(ws, 80, 1016, g.fit(ws, bdFontL, 50, 560), "#fff");
    g.text("Wind " + d.wind + "   |   Rain " + d.pop + "%", 80, 1086, bdFontN(30, 800), [220, 225, 215]);
    g.text("UV " + (d.uv || "n/a") + "   |   Beach day: " + d.rating, 80, 1128, bdFontN(30, 800), [220, 225, 215]);
    var rp = "Rip currents: " + d.rip;
    g.text(rp, 80, 1170, g.fit(rp, function (s) { return bdFontN(s, 700); }, 26, 560), [200, 210, 200]);
    g.place("dad", { height: 880, x: 860, y: 1234, anchor: "cb" });
    g.motif(season, [[1000, 240, 1.1]], [200, 220, 215]);
    g.footer();
  }

  /* ---- Saturday: Grandma's Porch Postcard ---- */
  function bdSat(g, d, season, SKY) {
    g.rect(0, 0, W, H, { sunny: [60, 140, 160], cloudy: [110, 124, 140], rainy: [70, 84, 104] }[SKY]);
    g.rr([20, 20, 1060, 1250], 18, [250, 240, 215]);
    var x, y;
    for (x = 30; x < 1050; x += 40) {
      var c1 = Math.floor(x / 40) % 2 === 0 ? BDCORAL : [40, 90, 140];
      g.rect(x, 26, x + 26, 40, c1); g.rect(x, 1230, x + 26, 1244, c1);
    }
    for (y = 40; y < 1230; y += 40) {
      var c2 = Math.floor(y / 40) % 2 === 0 ? BDCORAL : [40, 90, 140];
      g.rect(26, y, 40, y + 26, c2); g.rect(1040, y, 1054, y + 26, c2);
    }
    g.text("Greetings from", 540, 64, bdFontL(56), BDTEALDK, "ma");
    g.text("HOLDEN BEACH", 540, 126, bdFontL(120), BDCORAL, "ma", 4, [120, 40, 30]);
    g.text("Grandma's Porch Postcard  |  " + d.datestr, 540, 262, bdFontN(30, 800), BDTEALDK, "ma");
    var scene = [60, 320, 640, 1010];
    g.rr(scene, 14, { sunny: [176, 220, 232], cloudy: [196, 204, 212], rainy: [150, 162, 176] }[SKY], [150, 110, 70], 8);
    if (SKY === "sunny") g.ellipse([540, 345, 610, 415], BDGOLD, [230, 150, 20], 3);
    else if (SKY === "cloudy") {
      g.cloud(150, 380, 0.7, [240, 242, 245], [150, 160, 172], 3);
      g.cloud(520, 370, 0.8, [240, 242, 245], [150, 160, 172], 3);
    } else {
      g.cloud(150, 380, 0.7, [200, 206, 214], [110, 120, 135], 3);
      g.cloud(520, 370, 0.8, [200, 206, 214], [110, 120, 135], 3);
      g.rain([70, 420, 630, 740], 45, [70, 110, 190], 26, 4, 11, 200);
    }
    g.rect(60, 880, 640, 1010, [196, 160, 112]);
    for (x = 80; x < 640; x += 40) g.rect(x, 760, x + 12, 880, [245, 240, 225]);
    g.rect(60, 746, 640, 764, [245, 240, 225]);
    g.rect(60, 872, 640, 884, [160, 125, 85]);
    g.place("grandma", { height: 660, x: 350, y: 1004, anchor: "cb" });
    g.rr(scene, 14, null, [150, 110, 70], 8);
    g.rr([664, 320, 1024, 1010], 10, [255, 252, 240], [190, 170, 130], 3);
    g.line([[844, 340], [844, 560]], [200, 185, 150], 3);
    g.rr([880, 346, 1000, 480], 6, "#fff", BDCORAL, 4);
    g.skyIcon(d.sky, 940, 412, 28);
    g.text("Dear", 760, 350, bdFontL(40), BDTEALDK, "ma");
    g.text("Family,", 760, 400, bdFontL(40), BDTEALDK, "ma");
    y = 590;
    for (var yl = y; yl < 1000; yl += 58) g.line([[690, yl + 44], [1000, yl + 44]], [215, 205, 180], 2);
    var lines = ["Today: " + (d.temp != null ? d.temp : "--") + "°, " + String(d.sky).toLowerCase(),
      "Low " + (d.low != null ? d.low : "--") + "° tonight",
      "Wind " + d.wind + ", rain " + d.pop + "%",
      "UV " + (d.uv || "n/a"),
      "Beach day: " + d.rating];
    lines.forEach(function (ln, i) { g.text(ln, 694, y - 4 + i * 58, g.fit(ln, function (s) { return bdFontN(s, 800); }, 32, 300), BDNAVY, "la"); });
    var tl = "Tides today (Shallotte Inlet):  " + bdTideLines(d, "west").join("   ");
    g.text(tl, 540, 1030, g.fit(tl, function (s) { return bdFontN(s, 800); }, 30, 960), BDTEALDK, "ma");
    var fl = "Fishing windows: " + d.fish.join(",  ");
    g.text(fl, 540, 1080, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 960), BDNAVY, "ma");
    g.text("Rip currents: " + d.rip + ". Check the beach flags.", 540, 1126, bdFontN(26, 700), [70, 80, 95], "ma");
    g.motif(season, [[990, 290, 1]], [150, 190, 220]);
    g.footer();
  }

  /* ---- Sunday: sunset + Psalm 118:24 ---- */
  function bdSun(g, d, season, SKY) {
    if (SKY === "sunny") g.gradient([255, 150, 90], [255, 214, 140]);
    else if (SKY === "cloudy") g.gradient([150, 160, 178], [206, 208, 212]);
    else g.gradient([96, 110, 130], [160, 172, 186]);
    if (SKY === "sunny") g.ellipse([540 - 170, 760 - 170, 540 + 170, 760 + 170], [255, 226, 120]);
    else if (SKY === "cloudy") {
      g.ellipse([540 - 150, 760 - 150, 540 + 150, 760 + 150], [236, 232, 214]);
      g.cloud(420, 700, 1.1, [225, 228, 232], [160, 166, 176], 3);
      g.cloud(680, 720, 0.9, [225, 228, 232], [160, 166, 176], 3);
    }
    var ocean = { sunny: [60, 120, 160], cloudy: [80, 110, 135], rainy: [62, 84, 106] }[SKY];
    var glint = { sunny: [255, 200, 130], cloudy: [200, 208, 214], rainy: [150, 168, 186] }[SKY];
    g.rect(0, 790, W, 1010, ocean);
    var i = 0;
    for (var y = 810; y < 1000; y += 36, i++) {
      g.line([[60 + (i % 3) * 40, y], [420 - (i % 2) * 60, y]], glint, 5);
      g.line([[680 + (i % 2) * 50, y], [1000 - (i % 3) * 30, y]], glint, 5);
    }
    if (SKY === "rainy") g.rain([0, 250, W, 780], 70, [220, 230, 245], 30, 4, 13, 160);
    g.rect(0, 1000, W, 1040, [236, 210, 160]);
    var verse = season.sun_verse || BD_SUN_VERSE, ref = season.sun_ref || BD_SUN_REF, tag = season.sun_tag || BD_SUN_TAG;
    var size = 54, vl;
    while (size > 36) { vl = g.wrap(verse, bdFontL(size), 1000); if (vl.length <= 2) break; size -= 2; }
    vl = vl || g.wrap(verse, bdFontL(size), 1000);
    var yy = 14;
    vl.forEach(function (ln) {
      g.text(ln, 540, yy, bdFontL(size), "#fff", "ma", 5, SKY === "sunny" ? [150, 60, 40] : [40, 50, 70]);
      yy += size + 6;
    });
    yy += 4;
    g.text(ref, 540, yy, bdFontN(32, 900), SKY !== "sunny" ? BDGOLD : [255, 244, 200], "ma", 3, SKY === "sunny" ? [120, 50, 35] : [40, 50, 70]);
    yy += 46;
    g.pill(540, yy + 24, tag, bdFontL(38), SKY !== "sunny" ? [40, 50, 70] : [150, 60, 40], BDGOLD);
    yy += 56;
    var top = Math.max(214, Math.floor(yy + 14));
    g.rr([60, top, 1020, top + 214], 28, [255, 250, 240]);
    var o = top - 196;
    g.skyIcon(d.sky, 160, 306 + o, 38);
    g.text(g.temp(d), 240, 222 + o, bdFontL(120), BDTEALDK, "la");
    g.text(d.sky, 420, 222 + o, g.fit(d.sky, bdFontL, 56, 580), BDNAVY, "la");
    var wl = "Wind " + d.wind + "   |   Rain " + d.pop + "%   |   Low " + (d.low != null ? d.low : "--") + "°";
    g.text(wl, 420, 296 + o, g.fit(wl, function (s) { return bdFontN(s, 800); }, 32, 580), BDTEALDK, "la");
    g.text("UV " + (d.uv || "n/a") + "   |   Beach day: " + d.rating, 420, 346 + o, bdFontN(32, 800), BDTEALDK, "la");
    g.text(d.datestr, 1000, top + 8, bdFontN(22, 800), [120, 110, 100], "ra");
    g.place("grandpa", { height: 470, x: 20, y: 1000, anchor: "lb" });
    g.place("family", { height: 500, x: 540, y: 1000, anchor: "cb" });
    g.place("grandma", { height: 470, x: 1060, y: 1000, anchor: "rb" });
    g.motif(season, [[80, 470, 1.1], [1000, 470, 1.1]], [255, 255, 255]);
    g.rr([40, 1050, 1040, 1252], 26, [255, 250, 240]);
    g.text("Sunday Tides (Shallotte Inlet)", 66, 1064, bdFontL(36), BDNAVY);
    g.text(bdTideLines(d, "west").join("    "), 66, 1116, bdFontN(30, 800), BDTEALDK);
    var fl = "Fishing windows: " + d.fish.join(",  ");
    g.text(fl, 66, 1164, g.fit(fl, function (s) { return bdFontN(s, 800); }, 28, 950), BDNAVY);
    g.text("Rip currents: " + d.rip + ". Check the beach flags.", 66, 1206, bdFontN(26, 700), [70, 80, 95]);
    g.footer();
  }

  var BD_DRAW = { mon: bdMon, tue: bdTue, wed: bdWed, thu: bdThu, fri: bdFri, sat: bdSat, sun: bdSun };

  function bdFontsReady() {
    var jobs = [];
    if (document.fonts && document.fonts.load) {
      ['72px "Lilita One"', '800 30px "Nunito"', '700 30px "Nunito"', '900 30px "Nunito"'].forEach(function (f) {
        jobs.push(document.fonts.load(f, "Today's Beach Brief 0123456789°").catch(function () { return null; }));
      });
    }
    // Nunito is not linked from the map page: load it here if it is not already available.
    if (window.FontFace && document.fonts && !(document.fonts.check && document.fonts.check('800 30px "Nunito"'))) {
      [["700", "fonts/nunito-700.woff2"], ["800", "fonts/nunito-800.woff2"], ["900", "plan/postcard/nunito-900.woff"]].forEach(function (p) {
        try {
          var ff = new FontFace("Nunito", "url(" + ROOT + p[1] + ")", { weight: p[0] });
          jobs.push(ff.load().then(function (f) { document.fonts.add(f); }, function () { return null; }));
        } catch (e) { /* ignore */ }
      });
    }
    return Promise.all(jobs);
  }
  function bdLoadArt() {
    var out = {};
    return Promise.all(Object.keys(BD_ART).map(function (k) {
      return loadImg(BD_ROOT + BD_ART[k]).then(function (im) { out[k] = im; }, function () { out[k] = null; });
    })).then(function () { return out; });
  }

  /* Draw today's (Eastern Time) day-of-week design. opts: {day, sky, date} overrides for previews. */
  function drawDayDesign(live, opts) {
    opts = opts || {};
    var q = bdQuery();
    var today = nyParts(new Date()).ymd;
    var ymd = opts.date || q.get("briefdate") || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) ymd = today;
    var wdName = BD_KEYS[bdEtWeekday(ymd)];
    var want = String(opts.day || q.get("day") || "").toLowerCase();
    var map = { "1": "mon", "2": "tue", "3": "wed", "4": "thu", "5": "fri", "6": "sat", "7": "sun", monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun" };
    if (map[want]) want = map[want];
    var key = BD_DRAW[want] ? want : wdName;
    var skyWant = String(opts.sky || q.get("sky") || "").toLowerCase();
    return Promise.all([bdFontsReady(), bdLoadArt(), bdExtra(ymd, key === "thu", live)]).then(function (a) {
      var imgs = a[1], ex = a[2];
      var d = bdInfo(ymd, live, ex);
      var SKY = (skyWant === "sunny" || skyWant === "cloudy" || skyWant === "rainy") ? skyWant : bdClassify(d.sky, d.pop);
      var season = BD_SEASONS[bdDateParts(ymd).m] || { name: "", motif: null };
      var wk = {};
      if (key === "thu") {
        var wd = bdEtWeekday(ymd), toFri = (5 - wd + 7) % 7;
        ["fri", "sat", "sun"].forEach(function (k, i) {
          var dy = bdAddDays(ymd, toFri + i), p = bdDayFor(d.periods, dy), dp = bdDateParts(dy);
          wk[k] = { weekday: dp.weekday, short: dp.short, temp: p ? p.temperature : null, sky: p ? (p.shortForecast || "") : "Forecast not available" };
        });
      }
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var g = new BD(c.getContext("2d"), imgs);
      BD_DRAW[key](g, d, season, SKY, wk);
      c.briefDesign = { day: key, date: ymd, sky: SKY };
      return c;
    });
  }
  /* ===== END day-of-week Beach Brief designs ===== */

  function build() {
    return gather().then(function (d) {
      return Promise.all([drawDayDesign(d).catch(function (e) { try { console.warn("day design failed", e); } catch (x) {} return draw(d); }), signupLines()]).then(function (a) {
        var c = a[0];
        var url = c.toDataURL("image/jpeg", 0.9);
        return { dataUrl: url, base64: url.split(",")[1], caption: withSignup(buildCaption(d), a[1]), canvas: c };
      });
    });
  }

  /* ---- Dialog ---- */
  var el = null, last = null, busy = false;
  function $q(s) { return el.querySelector(s); }
  function ensureDialog() {
    if (el) return;
    el = document.createElement("div");
    el.className = "bbp-overlay"; el.hidden = true;
    el.innerHTML =
      '<div class="bbp-card" role="dialog" aria-modal="true" aria-labelledby="bbp-title">' +
      '<button type="button" class="bbp-x" aria-label="Close">×</button>' +
      '<h2 id="bbp-title">Post today’s Beach Brief</h2>' +
      '<p class="bbp-sub">Enter your PIN to post today’s Beach Brief to the Holden Beach Family Map Facebook Page.</p>' +
      '<form class="bbp-form" autocomplete="off">' +
      '<label for="bbp-pin">PIN</label>' +
      '<input id="bbp-pin" class="bbp-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="Enter PIN">' +
      '<button type="submit" class="bbp-go">Post to Facebook Page</button>' +
      '</form>' +
      '<button type="button" class="bbp-link">Preview the graphic only (nothing is posted)</button>' +
      '<p class="bbp-status" role="status" aria-live="polite"></p>' +
      '<div class="bbp-confirm" hidden><button type="button" class="bbp-again">Post again anyway</button></div>' +
      '<img class="bbp-preview" alt="" hidden>' +
      '</div>';
    document.body.appendChild(el);
    el.addEventListener("click", function (e) { if (e.target === el) close(); });
    $q(".bbp-x").addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && el && !el.hidden) close(); });
    $q(".bbp-form").addEventListener("submit", function (e) { e.preventDefault(); run("post", false); });
    $q(".bbp-link").addEventListener("click", function () { run("preview", false); });
    $q(".bbp-again").addEventListener("click", function () { run("post", true); });
  }
  function status(msg, kind) { var s = $q(".bbp-status"); s.textContent = msg || ""; s.className = "bbp-status" + (kind ? " " + kind : ""); }
  function setBusy(b) { busy = b; ["bbp-go", "bbp-link", "bbp-again"].forEach(function (c) { var n = $q("." + c); if (n) n.disabled = b; }); }
  function open() {
    ensureDialog(); last = null;
    el.hidden = false; status(""); $q(".bbp-confirm").hidden = true; $q(".bbp-preview").hidden = true;
    $q(".bbp-pin").value = ""; setBusy(false);
    setTimeout(function () { try { $q(".bbp-pin").focus(); } catch (e) { /* ignore */ } }, 50);
  }
  function close() { if (el) el.hidden = true; }

  function showPreview(b) { var im = $q(".bbp-preview"); im.src = b.dataUrl; im.alt = "Today's Beach Brief graphic"; im.hidden = false; }

  function run(mode, confirmRepost) {
    if (busy) return;
    var pin = $q(".bbp-pin").value.trim();
    if (mode === "post" && !pin) { status("Enter your PIN first.", "err"); $q(".bbp-pin").focus(); return; }
    setBusy(true); $q(".bbp-confirm").hidden = true;
    var have = last && last.day === nyParts(new Date()).ymd ? Promise.resolve(last) : (status("Gathering today’s conditions…"), build().then(function (b) { b.day = nyParts(new Date()).ymd; last = b; return b; }));
    have.then(function (b) {
      showPreview(b);
      if (mode === "preview") { status("Preview only. Nothing was posted.", "ok"); setBusy(false); return; }
      status("Posting to the Facebook Page…");
      return fetch(API + "/api/brief/post", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pin, caption: b.caption, image: b.base64, confirmRepost: !!confirmRepost })
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
        .then(function (res) {
          setBusy(false);
          if (res.j && res.j.ok && res.j.posted) { status("Posted to the Facebook Page. It may take a minute to appear.", "ok"); $q(".bbp-pin").value = ""; return; }
          if (res.j && res.j.alreadyPosted) {
            status("Today’s Beach Brief was already posted. Post it again?", "err"); $q(".bbp-confirm").hidden = false; return;
          }
          if (res.s === 401) { status("That PIN didn’t work.", "err"); $q(".bbp-pin").select(); return; }
          status((res.j && res.j.error) || "Something went wrong. Nothing was posted.", "err");
        });
    }).catch(function (e) {
      setBusy(false);
      status(mode === "post" ? "Could not post: " + (e && e.message ? e.message : "network problem") + ". Nothing was posted." : "Could not build the graphic: " + (e && e.message || "error"), "err");
    });
  }

  /* Used by the daily automatic post (Cloudflare Worker cron, through a Cloudflare browser): draw the graphic and POST the
     JPEG straight to the Worker's ingest address with its one-time token. Returns the Worker's answer. */
  function sendTo(url, token) {
    return build().then(function (b) {
      return new Promise(function (res) { b.canvas.toBlob(res, "image/jpeg", 0.9); }).then(function (blob) {
        return fetch(url + "?t=" + encodeURIComponent(token) + "&c=" + encodeURIComponent(b.caption), {
          method: "POST", headers: { "Content-Type": "text/plain" }, body: blob
        }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "bad reply" }; }); });
      });
    });
  }

  window.HBBriefPost = { open: open, close: close, build: build, drawDayDesign: function (o) { return gather().then(function (d) { return drawDayDesign(d, o || {}); }); }, sendTo: sendTo, caption: function () { return Promise.all([gather().then(buildCaption), signupLines()]).then(function (a) { return withSignup(a[0], a[1]); }); } };
})();
