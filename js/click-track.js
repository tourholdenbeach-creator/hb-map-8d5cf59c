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
  /* Per-business events have their own cap so they cannot use up the 400-event legacy cap (Dec 30, 2026). */
  var MAX_BIZ_PER_PAGE = 200, MAX_PINS_PER_PAGE = 200;
  var queue = {}, queued = 0, sent = 0;
  var bizQueue = {}, bizQueued = 0, bizSent = 0;
  var pinQueue = {}, pinQueued = 0, pinsSent = 0;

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
      var bizKeys = Object.keys(bizQueue);
      var pins = Object.keys(pinQueue);
      if (!keys.length && !bizKeys.length && !pins.length) return;
      /* Legacy entries go first so per-business events cannot crowd them out of a batch. */
      var takeLegacy = keys.slice(0, MAX_ENTRIES);
      var room = MAX_ENTRIES - takeLegacy.length;
      var takeBiz = bizKeys.slice(0, Math.max(0, room));
      var e = takeLegacy.map(function (k) { var p = k.split("\u0001"); return [p[0], p[1], Math.min(50, queue[k])]; });
      takeBiz.forEach(function (k) { var p = k.split("\u0001"); e.push([p[0], p[1], Math.min(50, bizQueue[k])]); });
      takeLegacy.forEach(function (k) { delete queue[k]; });
      takeBiz.forEach(function (k) { delete bizQueue[k]; });
      sent += queued; queued = 0;
      bizSent += bizQueued; bizQueued = 0;
      var pinList = pins.slice(0, 80); /* keep the request under the Worker 8000-character limit */
      pinList.forEach(function (id) { delete pinQueue[id]; });
      pinsSent += pinQueued; pinQueued = 0;
      /* tp = touch points: lets the Worker tell an iPad in desktop mode from a Mac (a number only, nothing identifying) */
      var payload = { e: e, tp: Math.max(0, Math.min(10, navigator.maxTouchPoints | 0)) };
      if (pinList.length) payload.p = pinList;
      var body = JSON.stringify(payload);
      var ok = false;
      if (navigator.sendBeacon) {
        try { ok = navigator.sendBeacon(API, new Blob([body], { type: "text/plain" })); } catch (x) { ok = false; }
      }
      if (!ok && window.fetch) {
        fetch(API, { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(function () {});
      }
      if (Object.keys(queue).length || Object.keys(bizQueue).length || Object.keys(pinQueue).length) setTimeout(flush, 1500);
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


  /* ---- Per-business analytics (Dec 29, 2026) ----
     Anonymous daily counts per business, sent in the same batch as the other taps (same POST /api/track).
     Targets are the business id from the listing data (e.g. "biz-13-mermaids-island-grill"). No visitor ids, no cookies.
     Events: biz_view (a business card was shown in an opened pin card), biz_pin_seen (its numbered pin was drawn on
     the map screen, once per pin per page load), biz_profile (Premium full profile opened), biz_tap_call,
     biz_tap_directions, biz_tap_website, biz_tap_facebook, biz_tap_instagram, biz_tap_menu, biz_tap_other.
     Deal opens were already counted per business as deal_view + business id. The test listing #100 is never counted. */
  var BIZ_ID_RE = /^biz-[a-z0-9][a-z0-9-]{0,90}$/;
  function isTestBiz(id) { return /^biz-100-/.test(id); }
  function bizIdOfCard(card) {
    var k = card && card.getAttribute("data-itin-key") || "";
    if (k.indexOf("b:") !== 0) return "";
    var id = k.slice(2);
    return BIZ_ID_RE.test(id) && !isTestBiz(id) ? id : "";
  }
  function bizAdd(ev, id) {
    try {
      if (!id || !BIZ_ID_RE.test(id) || isTestBiz(id)) return;
      if (ev === "biz_pin_seen") { pinSeen(id); return; }
      if (bizSent + bizQueued >= MAX_BIZ_PER_PAGE) return;
      var k = ev + "\u0001" + clean(id, 100);
      bizQueue[k] = (bizQueue[k] || 0) + 1;
      bizQueued++;
      if (Object.keys(queue).length + Object.keys(bizQueue).length >= MAX_ENTRIES) flush();
    } catch (e) { /* ignore */ }
  }
  function pinSeen(id) {
    if (pinQueue[id] || pinsSent + pinQueued >= MAX_PINS_PER_PAGE) return;
    pinQueue[id] = 1;
    pinQueued++;
  }

  /* Business id for a tapped link/button: its own card, or the open Premium profile sheet. */
  function bizIdFor(el) {
    var card = el.closest(".biz-card");
    if (card) return bizIdOfCard(card);
    var prof = el.closest("#biz-profile");
    if (prof) { var pid = prof.getAttribute("data-biz-id") || ""; return isTestBiz(pid) ? "" : pid; }
    return "";
  }

  function bizTapKind(a) {
    var href = a.getAttribute("href") || "";
    var cls = " " + (a.className || "") + " ";
    var label = clean(a.textContent, 30).toLowerCase();
    if (/^tel:/i.test(href)) return "biz_tap_call";
    if (/ dirs /.test(cls) || (/google\.[a-z.]+\//.test(href) && /\/maps/.test(href))) return "biz_tap_directions";
    if (/^mailto:/i.test(href)) return "biz_tap_other";
    if (!/^https?:/i.test(href)) return "";
    var host = hostOf(href);
    if (label === "facebook" || /(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$/.test(host)) return "biz_tap_facebook";
    if (label === "instagram" || /(^|\.)instagram\.com$/.test(host)) return "biz_tap_instagram";
    if (label === "menu") return "biz_tap_menu";
    if (label === "website") return "biz_tap_website";
    return "biz_tap_other";
  }

  function bizTap(a) {
    try {
      if (!a.closest(".biz-card, #biz-profile")) return;
      if (/\bbiz-claim\b|\bbiz-sample\b/.test(a.className || "")) return; /* owner links, not visitor actions */
      var id = bizIdFor(a);
      if (!id) return;
      var kind = bizTapKind(a);
      if (kind) bizAdd(kind, id);
    } catch (e) { /* ignore */ }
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
      var bizA = t.closest("a[href]");
      if (bizA) bizTap(bizA);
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
        Array.prototype.forEach.call(root.querySelectorAll(".biz-card"), function (card) { bizAdd("biz_view", bizIdOfCard(card)); });
        return;
      }
      if (root.querySelector(".turtle-popup")) return add("turtle_open", title || "nest");
      if (/safety station/i.test(k)) return add("safety_open", title);
      if (/^event/i.test(k)) return add("event_open", title);
      if (/seashell|shark/i.test(k)) return add("seashell_open", /shark/i.test(k) ? "sharktooth spot" : "spot");
      add("place_open", (k ? k + ": " : "") + title);
    } catch (x) { /* ignore */ }
  }


  /* Pin impressions: after the map settles (move/zoom/animation end), each numbered business pin whose icon is
     actually drawn on screen (not hidden inside a cluster bubble, not outside the view) counts once per page load. */
  var seenPins = {}, seenTimer = null;
  function checkPinsSeen() {
    try {
      var H = window.HBMap, m = H && H.map, pins = H && H.state && H.state.pins;
      if (!m || !pins || document.visibilityState === "hidden") return;
      var size = m.getSize();
      Object.keys(pins).forEach(function (k) {
        if (seenPins[k] || Number(k) === 100) return;
        var pin = pins[k], mk = pin.marker;
        if (pin.dealMarker && pin.dealMarker._icon && pin.dealMarker._icon.isConnected) mk = pin.dealMarker;
        var icon = mk && mk._icon;
        if (!icon || !icon.isConnected) return;
        var r = icon.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var mr = m.getContainer().getBoundingClientRect();
        var cx = (r.left + r.right) / 2 - mr.left, cy = (r.top + r.bottom) / 2 - mr.top;
        if (cx < 0 || cy < 0 || cx > size.x || cy > size.y) return;
        seenPins[k] = 1;
        (pin.items || []).forEach(function (it) { bizAdd("biz_pin_seen", it.props && it.props.id); });
      });
    } catch (e) { /* ignore */ }
  }
  function schedulePinsSeen() { clearTimeout(seenTimer); seenTimer = setTimeout(checkPinsSeen, 700); }

  function hookMap() {
    var tries = 0;
    (function wait() {
      var m = window.HBMap && window.HBMap.map;
      if (m && m.on) {
        m.on("popupopen", onPopup);
        m.on("moveend zoomend animationend overlayadd layeradd", schedulePinsSeen);
        schedulePinsSeen();
        setTimeout(schedulePinsSeen, 3000);
        return;
      }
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

  window.HBClicks = { add: add, flush: flush, bizAdd: bizAdd, bizIdFor: bizIdFor };
})();
