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
  function build() {
    return gather().then(function (d) {
      return Promise.all([draw(d), signupLines()]).then(function (a) {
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

  window.HBBriefPost = { open: open, close: close, build: build, sendTo: sendTo, caption: function () { return Promise.all([gather().then(buildCaption), signupLines()]).then(function (a) { return withSignup(a[0], a[1]); }); } };
})();
