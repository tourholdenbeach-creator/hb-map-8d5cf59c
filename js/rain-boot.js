/* "Rainy day on Holden Beach?" pop-up starter (Keith, Dec 14 2026: "If the forecast is for rain, have a pop-up on those rainy days:
   what's near me, rainy day activities"). Tiny on purpose; the pop-up itself (js/rain.js + css/rain.css) loads only when it will be shown.

   FORECAST SOURCE: the same National Weather Service forecast the Beach Brief uses (js/brief.js NWS_FORECAST =
   https://api.weather.gov/gridpoints/ILM/79,60/forecast). The Brief only fetches when its panel opens, so a normal page view has no forecast.
   Order of use, so the page makes at most ONE weather request per device per hour and none when it can avoid it:
     1. the Brief's own cache (localStorage "hb-brief-cache-v2", written when someone opened the Brief), if under 1 hour old;
     2. this feature's cache (localStorage "hb-rain-fc-v1"), if under 1 hour old (a failed fetch is cached too, so no retry storm);
     3. one fetch of that same NWS URL, then cached in "hb-rain-fc-v1".
   No new weather service, and nothing goes through the Cloudflare Worker.

   RAINY RULE (the period checked is today's daytime period; if that has already ended (evening), the current period, e.g. "Tonight"):
     rainy = precipitation chance >= 50%
          OR the forecast words say rain, showers, drizzle or thunderstorms without a hedge
             (a hedge is "slight chance", "chance", "isolated", "patchy", "scattered", "few").
     If NWS gives no precipitation chance, the words alone decide: "Showers Likely" counts, "Slight Chance Rain Showers" does not,
     and an unhedged "Rain" or "Thunderstorms" counts.
     So "Chance Rain Showers" at 30% does not pop up, "Showers Likely" (60%) and "Rain" do.

   SHOWN: at most once per day per device (localStorage "hb-rain-v1" = {d: New York date, a: shown|tap|dismiss}); only after the map has
   loaded, never on top of the guided-tour offer or tour, the install banner, the ride pop-up or another pop-up, and not on a shared deep link
   (?q=, a business, a view). ?rain=1 forces it for testing (ignores the forecast and the once-a-day limit and writes nothing). */
(function () {
  "use strict";
  var DAY_KEY = "hb-rain-v1", FC_KEY = "hb-rain-fc-v1", BRIEF_KEY = "hb-brief-cache-v2", TOUR_KEY = "hb-tour-v1";
  var FC_URL = "https://api.weather.gov/gridpoints/ILM/79,60/forecast"; /* same as js/brief.js NWS_FORECAST */
  var TTL_MS = 60 * 60 * 1000;
  var WAIT_MAX_MS = 120000, TOUR_GRACE_MS = 9000;
  var RAIN_WORDS = /\b(rain|showers?|drizzle|thunderstorms?|t-storms?)\b/i;
  var HEDGE = /\b(slight chance|chance|isolated|patchy|scattered|few)\b/i;

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function json(k) { try { return JSON.parse(ls(k) || "null"); } catch (e) { return null; } }
  function nyDay(d) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }

  /* Pick today's daytime period, else the period that is current now. periods: NWS period objects. */
  function pickPeriod(periods, now) {
    var today = nyDay(new Date(now)), day = null, cur = null;
    (periods || []).forEach(function (p) {
      if (!p || !p.startTime) return;
      var s = new Date(p.startTime).getTime(), e = p.endTime ? new Date(p.endTime).getTime() : s + 12 * 3600000;
      if (p.isDaytime && !day && nyDay(new Date(s)) === today && e > now) day = p;
      if (!cur && s <= now && now < e) cur = p;
    });
    return day || cur || null;
  }

  /* The exact rule (see header). period: an NWS forecast period. Returns { rainy, why, text, pop }. */
  function judge(period) {
    if (!period) return { rainy: false, why: "no period" };
    var text = String(period.shortForecast || ""), po = period.probabilityOfPrecipitation;
    var pop = po && typeof po.value === "number" ? po.value : null;
    var words = RAIN_WORDS.test(text), hedged = HEDGE.test(text);
    var eff = pop;
    if (eff == null) eff = /thunderstorm|heavy rain/i.test(text) ? 80 : /slight chance/i.test(text) ? 20 : words ? 50 : 10;
    var rainy = eff >= 50 || (words && !hedged);
    return { rainy: rainy, why: eff >= 50 ? "precip " + eff + "%" : (words && !hedged ? "forecast words" : "below threshold"), text: text, pop: pop };
  }
  window.HBRainRule = { judge: judge, pickPeriod: pickPeriod };

  function fromBriefCache(now) {
    var c = json(BRIEF_KEY);
    if (!c || !c.ts || now - c.ts > TTL_MS || !c.forecast) return null;
    return pickPeriod([c.forecast.day, c.forecast.night].filter(Boolean), now) ? { periods: [c.forecast.day, c.forecast.night].filter(Boolean) } : null;
  }

  /* Resolves { rainy, text } or null (no data). One lightweight request at most, cached for an hour. */
  function forecast() {
    var now = Date.now(), b = fromBriefCache(now);
    if (b) { var jb = judge(pickPeriod(b.periods, now)); return Promise.resolve({ rainy: jb.rainy, text: jb.text }); }
    var c = json(FC_KEY);
    if (c && c.ts && now - c.ts < TTL_MS && c.day === nyDay(new Date(now))) return Promise.resolve(c.fail ? null : { rainy: !!c.rainy, text: c.text || "" });
    return fetch(FC_URL).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (j) {
      var per = pickPeriod((j && j.properties && j.properties.periods) || [], Date.now());
      var o = judge(per);
      lsSet(FC_KEY, JSON.stringify({ ts: Date.now(), day: nyDay(new Date()), rainy: o.rainy, text: o.text, pop: o.pop }));
      return per ? { rainy: o.rainy, text: o.text } : null;
    }).catch(function () {
      lsSet(FC_KEY, JSON.stringify({ ts: Date.now(), day: nyDay(new Date()), fail: true }));
      return null;
    });
  }

  function shownToday() { var d = json(DAY_KEY); return !!(d && d.d === nyDay(new Date())); }

  /* Same test the tour starter uses: a shared link goes straight to what was shared, no pop-up on top of it. */
  function isDeepLink() {
    var deep = false;
    new URLSearchParams(location.search).forEach(function (v, k) { if (!/^(utm_.*|fbclid|gclid|ref|n|tour|rain)$/i.test(k)) deep = true; });
    var h = location.hash || "";
    if (h.length > 1 && !/^#\d{1,2}\/-?\d+\.\d+\/-?\d+\.\d+$/.test(h)) deep = true;
    return deep;
  }

  function visible(el) {
    if (!el || el.hidden) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
  }
  function quiet() {
    if (document.body.classList.contains("hb-tour-on") || document.querySelector(".hbt-offer, .hbt-root")) return false;
    if (visible(document.getElementById("install-banner"))) return false;
    var ov = document.querySelectorAll(".bbs-overlay, .ride-overlay, .hbd-overlay, .rain-overlay");
    for (var i = 0; i < ov.length; i++) if (!ov[i].hidden) return false;
    var panels = ["layer-panel", "dir-panel", "brief-panel", "rental-panel", "popup-sheet"];
    for (var j = 0; j < panels.length; j++) if (visible(document.getElementById(panels[j]))) return false;
    var s = document.getElementById("search");
    if (s && document.activeElement === s) return false;
    return true;
  }

  var loading = null, altHdr = false;
  function loadUi() {
    if (window.HBRain) return Promise.resolve(window.HBRain);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var left = 2, bad = false;
      function one() { if (--left === 0) { if (window.HBRain) res(window.HBRain); else rej(new Error("rain prompt missing")); } }
      function fail() { if (!bad) { bad = true; loading = null; rej(new Error("rain prompt did not load")); } }
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "css/rain.css?v=1"; l.onload = one; l.onerror = fail; document.head.appendChild(l);
      var s = document.createElement("script"); s.src = "js/rain.js?v=1"; s.async = true; s.onload = one; s.onerror = fail; document.head.appendChild(s);
    });
    return loading;
  }

  /* After the map is ready, wait (up to 2 minutes) until nothing else is asking for attention, then show. */
  function whenQuiet(force, info) {
    var t0 = Date.now(), readyAt = 0, calm = 0;
    (function poll() {
      var st = document.documentElement.getAttribute("data-ready");
      if (st === "error" || Date.now() - t0 > WAIT_MAX_MS) return;
      if (st === "1" && !readyAt) readyAt = Date.now();
      /* a first-time visitor's tour offer appears a second or two after the map is ready: give it time to show itself first */
      var tourMayCome = !force && !ls(TOUR_KEY) && readyAt && Date.now() - readyAt < TOUR_GRACE_MS;
      if (readyAt && !tourMayCome && quiet()) calm++; else calm = 0;
      if (calm >= 2) {
        if (!force && shownToday()) return; /* another tab got there first */
        loadUi().then(function (ui) {
          if (!quiet()) { setTimeout(poll, 700); return; }
          if (!force) lsSet(DAY_KEY, JSON.stringify({ d: nyDay(new Date()), a: "shown" }));
          ui.show({ forced: force, forecast: info && info.text || "", alt: altHdr });
        }, function () { /* optional */ });
        return;
      }
      setTimeout(poll, 500);
    })();
  }

  function setup() {
    altHdr = /[?&]rainhdr=alt(?:&|$)/.test(location.search); /* PREVIEW ONLY: alternate smaller header */
    var force = /[?&]rain=1(?:&|$)/.test(location.search);
    if (force) {
      try {
        var u = new URL(location.href); u.searchParams.delete("rain");
        history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
      } catch (e) { /* ignore */ }
      whenQuiet(true, { text: "Showers likely" });
      return;
    }
    if (shownToday() || isDeepLink()) return;
    function go() { forecast().then(function (f) { if (f && f.rainy) whenQuiet(false, f); }); }
    if (document.readyState === "complete") go(); else window.addEventListener("load", go);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
