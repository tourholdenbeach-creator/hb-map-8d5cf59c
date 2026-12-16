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

   BUTTON (Keith, Dec 16 2026: "What if was a small umbrella bouncing on the map in the corner"): on a rainy day the map no longer opens
   the panel by itself. Instead a small round umbrella button floats under the tour ? button at the top right of the map (the one corner
   area free of controls on phones and desktop). Tapping it opens the rainy-day panel (js/rain.js, smaller header). Closing the panel keeps
   the button for the rest of the day. A "Rainy day ideas" label bubble shows beside it the first time it appears on a device, then just
   the icon. It waits until the map has loaded, and hides while the guided tour, a side panel, a business card or another pop-up is open.
   Hidden on non-rainy days. ?rain=1 forces the button for testing (ignores the forecast, shows the label, writes nothing).
   GA: rain_button_show, rain_button_tap.

   ALWAYS-ON ENTRY (Keith, Dec 16 2026): an icon-only umbrella chip sits next to the Deals and Rentals chips in the Near My Beach House
   panel every day ("sitting in the background in case it does rain").
   Tapping it opens the same rainy-day list. ?rainlist=1 (the Plan My Trip page links here) opens the list once the map is ready.
   On a day that is not rainy the list uses the neutral header "Rainy day ideas" / "Indoor fun for your family".
   GA: rain_entry_tap { location: near_panel | planner }.
*/
(function () {
  "use strict";
  var LABEL_KEY = "hb-rain-label-v1", FC_KEY = "hb-rain-fc-v1", BRIEF_KEY = "hb-brief-cache-v2", TOUR_KEY = "hb-tour-v1";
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

  function ga(name, params) { try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (e) { /* ignore */ } }
  function labelSeen() { return ls(LABEL_KEY) === "1"; }

  /* Same test the tour starter uses: a shared link goes straight to what was shared. The button is small, so it may still show there,
     but it never covers anything. */
  var loading = null, hdr = "small", btn = null, info = null, forced = false;

  function loadUi() {
    if (window.HBRain) return Promise.resolve(window.HBRain);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var left = 2, bad = false;
      function one() { if (--left === 0) { if (window.HBRain) res(window.HBRain); else rej(new Error("rain panel missing")); } }
      function fail() { if (!bad) { bad = true; loading = null; rej(new Error("rain panel did not load")); } }
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "css/rain.css?v=5"; l.onload = one; l.onerror = fail; document.head.appendChild(l);
      var sc = document.createElement("script"); sc.src = "js/rain.js?v=5"; sc.async = true; sc.onload = one; sc.onerror = fail; document.head.appendChild(sc);
    });
    return loading;
  }

  /* Keith's own umbrella artwork (Keith, Dec 16 2026: "Looking for something a little bit more lively no circle around it").
     Used as-is, only resized: 140px WebP with a PNG fallback, shown at 66px. No circle, ring or background around it. */
  function umbrellaIcon() {
    return '<picture><source srcset="assets/rain-umbrella-keith.webp" type="image/webp">' +
      '<img class="rain-fab-ico" src="assets/rain-umbrella-keith.png" alt="" width="66" height="66" decoding="async" draggable="false"></picture>';
  }

  /* Sit just under the tour ? button, aligned with its right edge, so it follows the header height on every screen. */
  function place() {
    if (!btn) return;
    var t = document.getElementById("btn-tour"), top = 232, right = 12;
    if (t) {
      var r = t.getBoundingClientRect();
      if (r.width > 0) { top = r.bottom + 12; right = Math.max(8, window.innerWidth - r.right); }
    }
    btn.style.top = Math.round(top) + "px";
    btn.style.right = Math.round(right) + "px";
  }

  function isShown(el) {
    if (!el || el.hidden) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }
  /* Hide the button while a side panel, the tour offer, the install banner or another pop-up covers that part of the map. */
  function watchCover() {
    if (!btn) return;
    place();
    var cover = document.body.classList.contains("hb-tour-on") || isShown(document.querySelector(".hbt-offer")) || isShown(document.getElementById("install-banner"));
    var ids = ["layer-panel", "dir-panel", "brief-panel", "rental-panel"];
    for (var i = 0; i < ids.length && !cover; i++) if (isShown(document.getElementById(ids[i]))) cover = true;
    var ov = document.querySelectorAll(".bbs-overlay, .ride-overlay, .hbd-overlay, .hbp-overlay");
    for (var j = 0; j < ov.length && !cover; j++) if (isShown(ov[j])) cover = true;
    btn.classList.toggle("is-covered", cover);
  }

  function makeButton(withLabel) {
    if (btn) return;
    btn = document.createElement("div");
    btn.className = "rain-fab-wrap";
    btn.innerHTML = (withLabel ? '<span class="rain-fab-label" aria-hidden="true">Rainy day ideas</span>' : "") +
      '<button type="button" class="rain-fab" aria-label="Rainy day ideas: indoor-friendly places for the family" aria-haspopup="dialog">' +
      '<span class="rain-fab-bounce">' + umbrellaIcon() + "</span></button>";
    document.body.appendChild(btn);
    place();
    setInterval(watchCover, 500);
    watchCover();
    window.addEventListener("resize", place);
    window.addEventListener("orientationchange", function () { setTimeout(place, 300); });
    btn.querySelector(".rain-fab").addEventListener("click", function () {
      ga("rain_button_tap", { test: forced ? 1 : 0 });
      var lab = btn.querySelector(".rain-fab-label"); if (lab) lab.hidden = true;
      loadUi().then(function (ui) {
        ui.show({ forced: forced, forecast: info && info.text || "", alt: hdr !== "big", fromButton: true });
      }, function () { /* optional */ });
    });
    if (withLabel) {
      if (!forced) lsSet(LABEL_KEY, "1");
      setTimeout(function () { var lab = btn && btn.querySelector(".rain-fab-label"); if (lab) lab.classList.add("is-leaving"); }, 8000);
      setTimeout(function () { var lab = btn && btn.querySelector(".rain-fab-label"); if (lab) lab.hidden = true; }, 8600);
    }
    ga("rain_button_show", { label: withLabel ? 1 : 0, test: forced ? 1 : 0 });
  }

  /* After the map is ready, show the button (first-time visitors: after the tour offer has had time to appear). */
  function whenReady(withLabel) {
    var t0 = Date.now(), readyAt = 0;
    (function poll() {
      var st = document.documentElement.getAttribute("data-ready");
      if (st === "error" || Date.now() - t0 > WAIT_MAX_MS) return;
      if (st === "1" && !readyAt) readyAt = Date.now();
      var tourMayCome = !forced && !ls(TOUR_KEY) && readyAt && Date.now() - readyAt < TOUR_GRACE_MS;
      if (readyAt && !tourMayCome) {
        loadUi().then(function () { makeButton(withLabel); }, function () { makeButton(withLabel); });
        return;
      }
      setTimeout(poll, 400);
    })();
  }


  /* ---- Always-on umbrella chip in the Near My Beach House panel (Keith, Dec 16 2026: "just put the umbrella icon next to the
     deals and rentals with no explanation ... sitting in the background in case it does rain"). Icon only, same chip style. ---- */
  var ENTRY_CSS = '.rain-chip{padding:4px 10px;min-width:48px;justify-content:center;background:#fffdf5;border-color:var(--gold,#d6b03e)}' +
    '.rain-chip picture{display:block;line-height:0}' +
    '.rain-chip img{display:block;width:32px;height:32px;filter:drop-shadow(0 1px 1px rgba(8,21,40,0.25))}' +
    '.rain-chip:focus-visible{outline:3px solid var(--teal,#0a7080);outline-offset:2px}';
  function umbrellaImg(px, cls) {
    return '<picture><source srcset="assets/rain-umbrella-keith.webp" type="image/webp">' +
      '<img' + (cls ? ' class="' + cls + '"' : '') + ' src="assets/rain-umbrella-keith.png" alt="" width="' + px + '" height="' + px + '" decoding="async" draggable="false"></picture>';
  }
  function addNearEntry() {
    var deals = document.getElementById("rental-deals");
    if (!deals) return;
    if (!document.getElementById("rain-entry-css")) { var st = document.createElement("style"); st.id = "rain-entry-css"; st.textContent = ENTRY_CSS; document.head.appendChild(st); }
    function put() {
      var row = deals.querySelector(".rental-spotchips");
      if (!row || document.getElementById("rain-entry-near")) return;
      var b = document.createElement("button");
      b.type = "button"; b.id = "rain-entry-near"; b.className = "rental-spotchip rain-chip"; b.setAttribute("aria-haspopup", "dialog");
      b.setAttribute("aria-label", "Rainy day ideas"); b.title = "Rainy day ideas";
      b.innerHTML = umbrellaImg(32);
      row.appendChild(b);
      var lab = row.getAttribute("aria-label") || "Deals";
      if (lab.indexOf("rainy day") < 0) row.setAttribute("aria-label", lab + (lab === "Deals" ? ", rentals" : "") + " and rainy day ideas");
      b.addEventListener("click", function () {
        ga("rain_entry_tap", { location: "near_panel" });
        openList();
      });
    }
    put();
    /* rental.js redraws the Deals / Rentals chips (innerHTML), so put the umbrella back whenever that happens. */
    if (window.MutationObserver) new MutationObserver(put).observe(deals, { childList: true, subtree: true });
  }
  /* Open the rainy-day list on request. Rainy wording only when today is rainy (or ?rain=1); otherwise the neutral header. */
  function openList() {
    var rainyDay = forced || !!(info && info.rainy);
    function go(rainy, text) {
      try { if (window.HBRental && window.HBRental.close) window.HBRental.close(); } catch (e) { /* ignore */ }
      loadUi().then(function (ui) {
        ui.show({ forced: forced, forecast: rainy ? (text || "") : "", dry: !rainy, alt: hdr !== "big", fromEntry: true });
      }, function () { /* optional */ });
    }
    if (rainyDay) { go(true, info && info.text); return; }
    forecast().then(function (f) { if (f && f.rainy) info = f; go(!!(f && f.rainy), f && f.text); }, function () { go(false, ""); });
  }
  function whenMapReady(fn) {
    var t0 = Date.now();
    (function poll() {
      var st = document.documentElement.getAttribute("data-ready");
      if (st === "error" || Date.now() - t0 > WAIT_MAX_MS) return;
      if (st === "1") { fn(); return; }
      setTimeout(poll, 300);
    })();
  }

  function setup() {
    hdr = /[?&]rainhdr=big(?:&|$)/.test(location.search) ? "big" : "small"; /* PREVIEW ONLY: ?rainhdr=big shows the larger header */
    forced = /[?&]rain=1(?:&|$)/.test(location.search);
    var openFromLink = /[?&]rainlist=1(?:&|$)/.test(location.search);
    addNearEntry();
    if (openFromLink) {
      try {
        var u2 = new URL(location.href); u2.searchParams.delete("rainlist");
        history.replaceState(history.state, "", u2.pathname + (u2.search || "") + u2.hash);
      } catch (e) { /* ignore */ }
      whenMapReady(openList);
    }
    if (forced) {
      try {
        var u = new URL(location.href); u.searchParams.delete("rain");
        history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
      } catch (e) { /* ignore */ }
      info = { text: "Showers likely" };
      whenReady(true);
      return;
    }
    function go() { forecast().then(function (f) { if (f && f.rainy) { info = f; whenReady(!labelSeen()); } }); }
    if (document.readyState === "complete") go(); else window.addEventListener("load", go);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
