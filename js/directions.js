/* Directions app chooser for the Holden Beach Family Map.
   Tapping any driving "Directions" button (business cards/popups, rental "near my beach house" essentials,
   parking "Driving directions") opens a small sheet: Google Maps, Apple Maps or Waze.
   Walking / biking direction buttons keep opening Google Maps directly (Waze has no walking/biking mode).
   Self-contained: it listens for clicks on the document and changes nothing in map.js / rental.js. */
(function () {
  "use strict";
  if (window.HBDirections) return;
  var STORE_KEY = "hb-directions-app";
  var APPS = {
    google: { name: "Google Maps" },
    apple: { name: "Apple Maps" },
    waze: { name: "Waze" }
  };
  var overlay = null, lastFocus = null, current = null;

  function isAppleDevice() {
    var ua = navigator.userAgent || "";
    var p = navigator.platform || "";
    if (/iPhone|iPad|iPod/.test(ua) || /iPhone|iPad|iPod/.test(p)) return true;
    /* iPadOS 13+ reports itself as a Mac but has a touch screen */
    return /Mac/.test(p) && (navigator.maxTouchPoints || 0) > 1;
  }

  function order() {
    return isAppleDevice() ? ["apple", "google", "waze"] : ["google", "apple", "waze"];
  }

  function lastUsed() {
    try { var v = localStorage.getItem(STORE_KEY); return APPS[v] ? v : ""; } catch (e) { return ""; }
  }
  function remember(app) {
    try { localStorage.setItem(STORE_KEY, app); } catch (e) { /* private mode */ }
  }

  function isDirectionsLink(a) {
    if (!a || a.tagName !== "A") return false;
    var href = a.getAttribute("href") || "";
    if (!/^https:\/\/(www\.)?google\.[a-z.]+\/maps\/dir\//i.test(href)) return false;
    var cls = " " + (a.className || "") + " ";
    if (/ biz-btn /.test(cls) && / dirs /.test(cls)) return true;
    if (/ rental-dirs /.test(cls)) return true;
    if (/ dir-btn /.test(cls) && /driving/i.test(a.textContent || "")) return true;
    return false;
  }

  function clean(s, n) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 80); }

  /* Same idea as click-track's context(): the place whose card/popup the button sits in. */
  function placeName(a) {
    var card = a.closest(".biz-card");
    if (card) {
      var b = card.querySelector("b");
      var pop = a.closest(".popup");
      var kick = pop && pop.querySelector(".popup-kicker");
      var pin = kick ? (kick.textContent.match(/Pin\s+(\d+)/) || [])[1] : "";
      return clean((pin ? "Pin " + pin + ": " : "") + (b ? b.textContent : ""), 90);
    }
    var ess = a.closest(".rental-ess-item");
    if (ess) {
      var t = ess.querySelector(".rental-hit-title");
      return clean(t ? t.textContent : "", 90);
    }
    var popup = a.closest(".popup, .leaflet-popup, #popup-sheet, .popup-sheet");
    if (popup) { var h = popup.querySelector("h2"); return clean(h ? h.textContent : "", 90); }
    return "";
  }

  function parseDest(href) {
    var dest = "", origin = "";
    try {
      var u = new URL(href, location.href);
      dest = u.searchParams.get("destination") || "";
      origin = u.searchParams.get("origin") || "";
    } catch (e) { /* ignore */ }
    var m = dest.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    return { dest: dest, coords: m ? (m[1] + "," + m[2]) : "", origin: origin };
  }

  function buildUrl(app, info, googleHref) {
    var d = info.coords || info.dest;
    if (app === "apple") {
      var url = "https://maps.apple.com/?daddr=" + encodeURIComponent(d) + "&dirflg=d";
      if (info.origin) url += "&saddr=" + encodeURIComponent(info.origin);
      return url;
    }
    if (app === "waze") {
      return info.coords
        ? "https://waze.com/ul?ll=" + encodeURIComponent(info.coords) + "&navigate=yes"
        : "https://waze.com/ul?q=" + encodeURIComponent(info.dest) + "&navigate=yes";
    }
    return googleHref;
  }

  function track(info, app) {
    try {
      if (!window.HBClicks || !window.HBClicks.add) return;
      var appName = APPS[app].name;
      if (info.kind === "rental") window.HBClicks.add("outbound", appName.toLowerCase() + (info.name ? " | " + info.name : ""));
      else if (info.kind === "driving") window.HBClicks.add("popup_link", "driving directions: " + info.name + " | " + appName);
      else window.HBClicks.add("biz_directions", (info.name || "") + (info.name ? " | " : "") + appName);
      /* Per-business analytics (Dec 29, 2026): the chooser stops the click before click-track.js sees it, so count it here. */
      if (info.kind === "biz" && info.src && window.HBClicks.bizAdd && window.HBClicks.bizIdFor) window.HBClicks.bizAdd("biz_tap_directions", window.HBClicks.bizIdFor(info.src));
    } catch (e) { /* never break the map */ }
  }

  function kindOf(a) {
    var cls = " " + (a.className || "") + " ";
    if (/ rental-dirs /.test(cls)) return "rental";
    if (/ dir-btn /.test(cls)) return "driving";
    return "biz";
  }

  function build() {
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.className = "hb-dirs-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="hb-dirs-sheet" role="dialog" aria-modal="true" aria-labelledby="hb-dirs-title">'
      + '<h2 id="hb-dirs-title" class="hb-dirs-title">Get directions</h2>'
      + '<p class="hb-dirs-place"></p>'
      + '<div class="hb-dirs-options"></div>'
      + '<button type="button" class="hb-dirs-cancel">Cancel</button>'
      + "</div>";
    document.body.appendChild(overlay);
    overlay.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "Tab") {
        var f = overlay.querySelectorAll("button");
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    return overlay;
  }

  function open(a, forceChooser) {
    build();
    var href = a.href;
    current = { href: href, info: parseDest(href), kind: kindOf(a), name: placeName(a), src: a };
    lastFocus = a;
    /* Remembered choice: go straight to that app (one tap). First-time visitors, and anyone who taps
       "Change map app", see the chooser. */
    var saved = lastUsed();
    if (saved && !forceChooser) { choose(saved); return; }
    var place = overlay.querySelector(".hb-dirs-place");
    place.textContent = current.name ? "To " + current.name.replace(/^Pin \d+:\s*/, "") : "";
    place.hidden = !place.textContent;
    var last = lastUsed();
    var box = overlay.querySelector(".hb-dirs-options");
    box.innerHTML = "";
    order().forEach(function (app) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "hb-dirs-option hb-dirs-" + app + (app === last ? " last-used" : "");
      b.setAttribute("data-app", app);
      b.innerHTML = '<span class="hb-dirs-name"></span>' + (app === last ? '<span class="hb-dirs-last">Last used</span>' : "");
      b.querySelector(".hb-dirs-name").textContent = APPS[app].name;
      box.appendChild(b);
    });
    overlay.hidden = false;
    var pref = box.querySelector(last ? '[data-app="' + last + '"]' : "button");
    setTimeout(function () { try { pref.focus({ preventScroll: true }); } catch (e) { pref.focus(); } }, 0);
  }

  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    current = null;
    try { if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function choose(app) {
    var c = current;
    if (!c) return;
    var url = buildUrl(app, c.info, c.href);
    remember(app);
    track(c, app);
    close();
    scheduleDecorate();
    var w = null;
    try { w = window.open(url, "_blank"); } catch (e) { w = null; }
    if (w) { try { w.opener = null; } catch (e) { /* ignore */ } }
    else {
      /* Pop-up blocked: fall back to a normal new-tab link click, like the original buttons. */
      var a = document.createElement("a");
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.setAttribute("data-hb-dirs-fallback", "1");
      document.body.appendChild(a); a.click(); a.remove();
    }
  }

  /* "Change map app": a small link next to Directions, shown once an app has been chosen. */
  var decoTimer = 0;
  function containerFor(a) {
    var k = kindOf(a);
    if (k === "rental") return a.closest(".rental-sec") || (a.closest(".rental-ess-item") || a).parentNode;
    if (k === "driving") return a.closest(".popup-dirs") || a.parentNode;
    return a.closest(".biz-actions") || a.parentNode;
  }
  function decorate() {
    decoTimer = 0;
    if (!lastUsed()) return;
    var list = document.querySelectorAll("a.biz-btn.dirs, a.rental-dirs, a.dir-btn");
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!isDirectionsLink(a)) continue;
      var c = containerFor(a);
      if (!c || !c.parentNode) continue;
      if (c.getAttribute("data-hb-dirs-deco")) continue;
      c.setAttribute("data-hb-dirs-deco", "1");
      var b = document.createElement("button");
      b.type = "button"; b.className = "hb-dirs-change"; b.textContent = "Change map app";
      b._hbLink = a;
      c.parentNode.insertBefore(b, c.nextSibling);
    }
  }
  function scheduleDecorate() {
    if (decoTimer || !lastUsed()) return;
    decoTimer = setTimeout(decorate, 120);
  }
  try {
    new MutationObserver(scheduleDecorate).observe(document.body, { childList: true, subtree: true });
  } catch (e) { /* older browsers: the chooser still works from the first-time tap */ }
  scheduleDecorate();

  document.addEventListener("click", function (e) {
    try {
      var chg = e.target && e.target.closest ? e.target.closest(".hb-dirs-change") : null;
      if (chg && chg._hbLink) { e.preventDefault(); e.stopImmediatePropagation(); open(chg._hbLink, true); }
    } catch (x) { /* ignore */ }
  }, true);

  document.addEventListener("click", function (e) {
    try {
      if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var t = e.target;
      var a = t && t.closest ? t.closest("a[href]") : null;
      if (!isDirectionsLink(a)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      open(a);
    } catch (x) { /* let the original Google link work if anything fails */ }
  }, true);


  /* The site's shared "tap outside / Escape closes the window" helper (js/dismiss.js) would also close the
     pin card or rental panel underneath. While the chooser is open, keep pointer events inside it to ourselves. */
  function isOpenNow() { return !!(overlay && !overlay.hidden); }
  ["pointerdown", "pointerup", "pointercancel", "touchstart", "touchend", "mousedown", "mouseup"].forEach(function (type) {
    document.addEventListener(type, function (e) {
      if (isOpenNow() && overlay.contains(e.target)) e.stopImmediatePropagation();
    }, true);
  });

  /* Escape also closes when focus is outside the sheet. */
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.key === "Esc") && isOpenNow()) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);

    /* Capture phase on the document, so the choice click is handled before click-track.js sees it
     (otherwise each choice would also be tallied as a generic "button" tap). */
  document.addEventListener("click", function (e) {
    if (!isOpenNow() || !overlay.contains(e.target)) return;
    e.stopImmediatePropagation();
    if (e.target === overlay) { close(); return; }
    var b = e.target.closest && e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("hb-dirs-cancel")) { close(); return; }
    var app = b.getAttribute("data-app");
    if (app && current) choose(app);
  }, true);

  window.HBDirections = {
    buildUrl: function (app, href) { return buildUrl(app, parseDest(href), href); },
    order: order,
    isOpen: function () { return !!(overlay && !overlay.hidden); }
  };
})();
