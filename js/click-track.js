/* Private click tally for the Holden Beach Family Map.
   Counts meaningful taps (event + target, e.g. "biz_call" + "Pin 12: Ocean Side Grill") and sends them in small
   batches to our own Worker (POST /api/track) every ~60 s (1 minute) and when the page is hidden. Per-day totals only.
   Never sends typed text, addresses, house numbers, or locations. Never sent to Google Analytics.
   Everything is wrapped so a logging failure can never break the map. */
(function () {
  "use strict";
  if (window.HBClicks) return;
  var API = ((window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev").replace(/\/+$/, "") + "/api/track";
  var FLUSH_MS = 60000, MAX_PER_PAGE = 400, MAX_ENTRIES = 60;
  var queue = {}, queued = 0, sent = 0;

  function clean(s, max) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 80);
  }

  function add(ev, target) {
    try {
      if (!ev || sent + queued >= MAX_PER_PAGE) return;
      var k = ev + "\u0001" + clean(target, 100);
      queue[k] = (queue[k] || 0) + 1;
      queued++;
      if (Object.keys(queue).length >= MAX_ENTRIES) flush();
    } catch (e) { /* ignore */ }
  }

  function flush() {
    try {
      var keys = Object.keys(queue);
      if (!keys.length) return;
      var e = keys.slice(0, MAX_ENTRIES).map(function (k) { var p = k.split("\u0001"); return [p[0], p[1], Math.min(50, queue[k])]; });
      keys.slice(0, MAX_ENTRIES).forEach(function (k) { delete queue[k]; });
      sent += queued; queued = 0;
      /* tp = touch points: lets the Worker tell an iPad in desktop mode from a Mac (a number only, nothing identifying) */
      var body = JSON.stringify({ e: e, tp: Math.max(0, Math.min(10, navigator.maxTouchPoints | 0)) });
      var ok = false;
      if (navigator.sendBeacon) {
        try { ok = navigator.sendBeacon(API, new Blob([body], { type: "text/plain" })); } catch (x) { ok = false; }
      }
      if (!ok && window.fetch) {
        fetch(API, { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(function () {});
      }
    } catch (x) { /* ignore */ }
  }

  function pagePath() {
    var p = location.pathname.replace(/\/index\.html$/, "/");
    return clean(p || "/", 60);
  }

  function txt(el, max) { return el ? clean(el.getAttribute("aria-label") || el.textContent, max || 40) : ""; }

  /* Name of the place whose popup/card the tap happened in. */
  function context(el) {
    var card = el.closest(".biz-card");
    if (card) {
      var b = card.querySelector("b");
      var pop = el.closest(".popup");
      var kick = pop && pop.querySelector(".popup-kicker");
      var pin = kick ? (kick.textContent.match(/Pin\s+(\d+)/) || [])[1] : "";
      return clean((pin ? "Pin " + pin + ": " : "") + (b ? b.textContent : ""), 90);
    }
    var popup = el.closest(".popup, .leaflet-popup, #popup-sheet, .popup-sheet");
    if (popup) {
      var h = popup.querySelector("h2");
      return clean(h ? h.textContent : "", 90);
    }
    return "";
  }

  function hostOf(href) { try { return new URL(href, location.href).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function pathOf(href) { try { var u = new URL(href, location.href); return u.pathname + (u.hash && u.hash.length < 30 ? u.hash : ""); } catch (e) { return ""; } }

  function onLink(a) {
    var href = a.getAttribute("href") || "";
    var ctx = context(a);
    var cls = a.className || "";
    if (a.hasAttribute("data-track")) return;
    if (/^tel:/i.test(href)) return add(ctx ? "biz_call" : "link", ctx || "phone");
    if (/^mailto:/i.test(href)) return add("link", "email");
    if (/\bbiz-btn\b.*\bdirs\b|\bdirs\b.*\bbiz-btn\b/.test(cls)) return add("biz_directions", ctx);
    if (/\bbiz-btn\b.*\bweb\b/.test(cls)) return add("biz_website", ctx);
    if (/\bbiz-deal\b/.test(cls)) return add("biz_deal", ctx);
    if (/\bbiz-claim\b/.test(cls)) return add("biz_claim", ctx);
    if (/\bbiz-sample\b/.test(cls)) return add("biz_sample_ad", ctx);
    if (/\bshare-spot-fb\b/.test(cls)) return add("share", "facebook_link");
    if (/\bdir-btn\b/.test(cls)) return add("popup_link", (/\bbike\b/.test(cls) ? "biking" : "walking") + " directions: " + ctx);
    if (a.closest(".leaflet-control-zoom")) return add("control", /in/.test(cls) ? "zoom_in" : "zoom_out");
    if (a.closest(".leaflet-control-attribution")) return add("outbound", "attribution");
    var host = hostOf(href);
    if (host && host !== location.hostname.replace(/^www\./, "")) {
      if (/google\.[a-z.]+$/.test(host) && /\/maps/.test(href)) return add(ctx ? "biz_directions" : "outbound", ctx || "google maps");
      return add("outbound", host + (ctx ? " | " + ctx : ""));
    }
    if (ctx) return add("popup_link", pathOf(href) + " | " + ctx);
    add("nav", pathOf(href) || "/");
  }

  var BTN = {
    "btn-dir": ["control", "directory"], "btn-dir-close": ["control", "directory_close"],
    "btn-layers": ["control", "layers_menu"], "btn-layers-close": ["control", "layers_close"],
    "btn-island": ["control", "whole_island"], "btn-locate": ["near_me", "locate_button"],
    "btn-rental": ["rental_open", "header_button"], "btn-rental-close": ["rental_open", "close"],
    "rental-submit": ["rental_lookup", "submit"], "rental-locate": ["rental_locate", "use_my_location"],
    "rental-chip-open": ["rental_open", "view_list"], "btn-brief": ["brief", "open"], "brief-tab": ["brief", "tab"],
    "btn-brief-close": ["brief", "close"], "btn-drop-seashell": ["control", "drop_seashell"], "btn-drop-sharktooth": ["control", "drop_sharktooth"],
    "spot-choose-seashell": ["control", "hold_drop_seashell"], "spot-choose-sharktooth": ["control", "hold_drop_sharktooth"], "spot-choose-cancel": ["control", "hold_drop_cancel"],
    "btn-seashell-cancel": ["control", "seashell_cancel"], "install-action": ["install", "add_to_phone"],
    "install-dismiss": ["install", "dismiss"], "popup-sheet-close": ["control", "popup_close"], "search-clear": ["control", "search_clear"]
  };

  function onButton(b) {
    var id = b.id || "";
    if (BTN[id]) return add(BTN[id][0], BTN[id][1]);
    if (b.hasAttribute("data-share-spot")) return add("share", "open");
    if (/^share-spot-/.test(id)) return add("share", id.replace(/^share-spot-/, ""));
    if (b.hasAttribute("data-tide-day")) return add("brief", "tides_" + clean(b.getAttribute("data-tide-day"), 12));
    if (b.closest("#brief-panel")) return add("brief", txt(b, 40) || id);
    if (b.closest("#dir-cats")) return add("control", "directory_category: " + txt(b, 40));
    var ctx = context(b);
    add("button", (id || txt(b, 40)) + (ctx ? " | " + ctx : ""));
  }

  function onClick(e) {
    try {
      var t = e.target;
      if (!t || !t.closest) return;
      var tr = t.closest("[data-track]");
      if (tr) {
        var v = String(tr.getAttribute("data-track") || "");
        var i = v.indexOf(":");
        add(i > 0 ? v.slice(0, i) : "button", i > 0 ? v.slice(i + 1) : v);
        return;
      }
      var inp = t.closest("input");
      if (inp) {
        var type = (inp.type || "").toLowerCase();
        if (type === "radio" && inp.name === "basemap") return add("basemap", inp.value);
        if (type === "checkbox" && inp.closest("#layer-panel")) {
          /* click fires after the box flips */
          return add(inp.checked ? "layer_on" : "layer_off", (inp.id || "").replace(/^ly-/, ""));
        }
        if (type === "checkbox" || type === "radio") return add("button", (inp.id || inp.name || type) + (inp.checked ? ":on" : ":off"));
        return; /* text boxes: never read what people type */
      }
      if (t.closest("label") && t.closest("#layer-panel")) return; /* the label click re-fires on its input */
      var li = t.closest("#search-results li, #search-results [role=option]");
      if (li) return add("search_pick", txt(li, 80));
      var dl = t.closest("#dir-list li, #dir-list button, #dir-list a, #dir-list [data-id]");
      if (dl && !t.closest("a[href^='tel:']")) return add("directory_pick", txt(dl.querySelector("b, strong") || dl, 80));
      var a = t.closest("a[href]");
      if (a) return onLink(a);
      var b = t.closest("button, [role=button], summary");
      if (b) return onButton(b);
    } catch (x) { /* never break the page */ }
  }

  /* Marker / pin popups on the main map. */
  function onPopup(ev) {
    try {
      var el = ev.popup && ev.popup.getElement && ev.popup.getElement();
      var root = (el && el.querySelector(".popup")) ? el : (document.getElementById("popup-sheet") || el || document);
      var kick = root.querySelector(".popup-kicker");
      var h2 = root.querySelector("h2");
      var k = kick ? clean(kick.textContent, 60) : "";
      var title = clean(h2 ? h2.textContent : "", 80);
      var pin = (k.match(/^Pin\s+(\d+)/) || [])[1];
      if (pin) {
        var names = Array.prototype.map.call(root.querySelectorAll(".biz-card b"), function (b) { return clean(b.textContent, 40); });
        add("biz_open", "Pin " + pin + ": " + names.join(" / "));
        return;
      }
      if (root.querySelector(".turtle-popup")) return add("turtle_open", title || "nest");
      if (/safety station/i.test(k)) return add("safety_open", title);
      if (/^event/i.test(k)) return add("event_open", title);
      if (/seashell|shark/i.test(k)) return add("seashell_open", /shark/i.test(k) ? "sharktooth spot" : "spot");
      add("place_open", (k ? k + ": " : "") + title);
    } catch (x) { /* ignore */ }
  }

  function hookMap() {
    var tries = 0;
    (function wait() {
      var m = window.HBMap && window.HBMap.map;
      if (m && m.on) { m.on("popupopen", onPopup); return; }
      if (++tries < 120) setTimeout(wait, 500);
    })();
  }

  try {
    document.addEventListener("click", onClick, true);
    add("page_view", pagePath());
    setTimeout(flush, 4000);
    setInterval(flush, FLUSH_MS);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
    if (document.getElementById("map")) hookMap();
  } catch (x) { /* ignore */ }

  window.HBClicks = { add: add, flush: flush };
})();
