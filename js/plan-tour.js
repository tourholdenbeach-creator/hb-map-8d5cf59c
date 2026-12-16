/* Guided tour of Plan My Beach Vacation (/plan/) (Keith, Dec 16 2026). Modelled on the map tour (js/tour.js).
   First visit: a small offer card ("Take the tour" / "Not now"), remembered in localStorage "hb-plan-tour-v1" so it
   never nags. The ? button beside the page title replays it anytime; ?tour=1 starts it straight away.
   Each step dims the page, puts a gold spotlight around the real part of the planner and shows one short tip.
   The tour never clicks, types into or changes anything on the planner: it only scrolls and draws on top.
   Never shown in the shared-trip view or with preview=1. No libraries. */
(function () {
  "use strict";
  var KEY = "hb-plan-tour-v1";
  var STEPS = [
    { id: "name", sel: [".plan-name-card"], title: "Name your trip",
      tip: "Give your trip a name, or tap \u2018Name it for me\u2019. Your family sees this name when you share." },
    { id: "dates", sel: ["section[aria-labelledby='plan-dates-heading']"], title: "Pick your dates",
      tip: "Tap your first day on the calendar, then your last day. Events during your trip show up below." },
    { id: "rental", sel: ["section[aria-labelledby='plan-rental-heading']"], title: "Where you\u2019re staying",
      tip: "Type your rental address to see the closest beach access and how far away places are." },
    { id: "who", sel: ["#plan-groups"], title: "Who\u2019s coming",
      tip: "Family coming from different places? Add each group to see everyone\u2019s drive to Holden Beach." },
    { id: "itin", sel: ["#plan-itin-sec"], title: "Add places to do",
      tip: "Tap \u2018+ Add to itinerary\u2019, or \u2018Add to my itinerary\u2019 on any place or event, to build your list." },
    { id: "postcard", sel: ["#pc-wrap"], title: "Trip postcard",
      tip: "Open \u2018Share your trip postcard\u2019, pick a style and share the picture. It invites others to plan their own trip." },
    { id: "share", sel: ["#plan-share-box"], title: "Share trip details with family",
      tip: "Share trip details with family privately, or share your postcard on social media. Tap ? by the title anytime to see this tour again." }
  ];

  var root = null, spot = null, hand = null, ripple = null, card = null, offerEl = null, helpBtn = null;
  var idx = 0, running = false, steps = [], target = null, source = "", cameFrom = null;

  function $(id) { return document.getElementById(id); }
  function ga(name, params) { try { if (typeof window.gtag === "function") window.gtag("event", name, params || {}); } catch (e) { /* ignore */ } }
  function mark(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } }
  function readMark() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return "x"; } }
  function reduced() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function visible(e) {
    if (!e || e.hidden) return false;
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
  }
  function find(step) {
    for (var i = 0; i < step.sel.length; i++) {
      var e = document.querySelector(step.sel[i]);
      if (visible(e)) return e;
    }
    return null;
  }
  /* Shared trip view (body.sv-on) or the organizer's preview: never show the tour. */
  function sharedNow() {
    if (document.body.classList.contains("sv-on")) return true;
    try { if (new URLSearchParams(location.search).get("preview") === "1") return true; } catch (e) { /* ignore */ }
    return false;
  }
  function syncHelp() {
    if (!helpBtn) return;
    var hide = sharedNow();
    helpBtn.hidden = hide;
  }

  var HAND = '<svg viewBox="0 0 48 56" width="48" height="56" aria-hidden="true"><path fill="#fffbf4" stroke="#081528" stroke-width="2.4" stroke-linejoin="round" d="M17 4.5c2.3 0 4 1.8 4 4.1v15.2l1.2-.2c.3-2 2-3.4 4-3.4 1.9 0 3.5 1.3 3.9 3.1.7-.8 1.8-1.3 3-1.3 2 0 3.6 1.4 4 3.3.7-.5 1.5-.7 2.4-.7 2.3 0 4 1.8 4 4.1V40c0 6.9-5.6 12-12.5 12h-4.8c-4.1 0-7.9-2-10.2-5.4L6.6 35.8c-1.3-1.9-.9-4.4.9-5.8 1.7-1.3 4.2-1.1 5.6.6l.1.1V8.6C13 6.3 14.8 4.5 17 4.5z"/></svg>';

  function build() {
    if (root) return;
    root = el("div", "hpt-root");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "How to plan your trip");
    var catcher = el("div", "hpt-catcher");
    spot = el("div", "hpt-spot");
    ripple = el("div", "hpt-ripple");
    hand = el("div", "hpt-hand", HAND);
    card = el("div", "hpt-card");
    root.appendChild(catcher); root.appendChild(spot); root.appendChild(ripple); root.appendChild(hand); root.appendChild(card);
    window.addEventListener("resize", function () { if (running) place(); });
    window.addEventListener("scroll", function () { if (running) place(); }, { passive: true });
    document.addEventListener("keydown", function (e) {
      if (!running) return;
      if (e.key === "Escape") skip();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    });
  }

  function renderCard() {
    var s = steps[idx], last = idx === steps.length - 1;
    card.innerHTML =
      '<p class="hpt-count">' + (idx + 1) + " of " + steps.length + "</p>" +
      '<h2 class="hpt-title">' + s.title + "</h2>" +
      '<p class="hpt-tip">' + s.tip + "</p>" +
      '<div class="hpt-btns">' +
        (last ? "" : '<button type="button" class="hpt-skip" data-a="skip">Skip</button>') +
        '<span class="hpt-gap"></span>' +
        (idx > 0 ? '<button type="button" class="hpt-back" data-a="back">Back</button>' : "") +
        '<button type="button" class="hpt-next" data-a="next">' + (last ? "Done" : "Next") + "</button>" +
      "</div>";
    card.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.getAttribute("data-a");
        if (a === "skip") skip(); else if (a === "back") back(); else next();
      });
    });
  }

  /* Scroll so the target sits just under the sticky header and phase chips, leaving room for the tip card. */
  function stickyBottom() {
    var b = 0;
    [document.querySelector("header.top"), $("plan-phase-nav")].forEach(function (e) {
      if (!e || !visible(e)) return;
      var p = getComputedStyle(e).position;
      if (p !== "sticky" && p !== "fixed") return;
      var r = e.getBoundingClientRect();
      if (r.top <= b + 2) b = Math.max(b, r.bottom);
    });
    return b;
  }
  function scrollToTarget(t) {
    var r = t.getBoundingClientRect(), vh = window.innerHeight, top = stickyBottom();
    var ch = card.offsetHeight || 170;
    var avail = vh - top - 16;
    var want;
    if (r.height + ch + 28 <= avail) want = top + 12 + Math.max(0, (avail - r.height - ch - 28) / 2);
    else want = top + 12;
    var y = window.scrollY + r.top - want;
    /* The site scrolls smoothly; jump straight there so the spotlight lands on the target right away. */
    try { window.scrollTo({ top: Math.max(0, y), left: 0, behavior: "instant" }); }
    catch (e) { window.scrollTo(0, Math.max(0, y)); }
  }

  function place() {
    var s = steps[idx];
    if (!s) return;
    target = find(s);
    if (!target) { spot.style.visibility = "hidden"; hand.style.visibility = "hidden"; ripple.style.visibility = "hidden"; return; }
    spot.style.visibility = hand.style.visibility = ripple.style.visibility = "";
    var r = target.getBoundingClientRect(), pad = 6, vw = window.innerWidth, vh = window.innerHeight;
    var cw = Math.min(350, vw - 24);
    card.style.width = cw + "px";
    var ch = card.offsetHeight || 170;
    var sb = stickyBottom();
    var top = Math.max(r.top - pad, 4), full = Math.min(r.bottom + pad, vh - 4);
    if (full < top + 20) full = top + 20;
    var bottom = full, ctop, above = false;
    if (full + 18 + ch <= vh - 12) ctop = full + 18;                 /* tip below the target */
    else if (top - 18 - ch >= sb + 8) { ctop = top - 18 - ch; above = true; } /* tip above the target */
    else {
      /* Tall target: light up its top part and put the tip underneath. */
      bottom = Math.max(top + 120, vh - 12 - ch - 18);
      if (bottom > full) bottom = full;
      ctop = Math.min(bottom + 18, vh - ch - 12);
    }
    spot.style.left = (r.left - pad) + "px"; spot.style.top = top + "px";
    spot.style.width = (r.width + pad * 2) + "px"; spot.style.height = (bottom - top) + "px";
    spot.style.borderRadius = target.id === "plan-share-main" ? "14px" : "18px";
    var px = r.width > 200 ? r.left + Math.min(r.width * 0.7, r.width - 40) : r.left + r.width * 0.64;
    var py = Math.min(r.top + (r.height > 200 ? 56 : r.height * 0.55), bottom - 10);
    hand.style.left = (px - 15) + "px"; hand.style.top = (py - 4) + "px";
    ripple.style.left = (px - 22) + "px"; ripple.style.top = (py - 22) + "px";
    /* Keep the pointing hand off the tip card. */
    var hideHand = py + 52 > ctop && py < ctop + ch && !above;
    hand.style.visibility = ripple.style.visibility = hideHand ? "hidden" : "";
    card.style.left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12) + "px";
    card.style.top = ctop + "px";
  }

  function anim() {
    [hand, ripple].forEach(function (x) { x.classList.remove("hpt-anim"); void x.offsetWidth; if (!reduced()) x.classList.add("hpt-anim"); });
  }
  function focusNext() {
    var n = card && card.querySelector(".hpt-next");
    if (n) try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
  }

  function show() {
    if (sharedNow()) { end(); return; }
    var s = steps[idx];
    target = find(s);
    if (!target) { if (idx < steps.length - 1) { idx++; show(); } else finish(); return; }
    if (!root.parentNode) document.body.appendChild(root);
    renderCard();
    scrollToTarget(target);
    place();
    anim();
    focusNext();
    /* Fonts or images can shift the layout a little: place again once it settles. */
    setTimeout(function () { if (running) place(); }, 350);
  }

  function begin(src) {
    if (sharedNow()) return;
    build();
    steps = STEPS.filter(function (s) { return !!find(s); });
    if (!steps.length) return;
    source = src || "button";
    cameFrom = document.activeElement;
    idx = 0; running = true;
    removeOffer();
    mark("started");
    if (!document.body.classList.contains("hb-plan-tour-on")) document.body.classList.add("hb-plan-tour-on");
    ga("plan_tour_start", { source: source });
    show();
  }
  function next() {
    if (!running) return;
    if (idx >= steps.length - 1) { finish(); return; }
    idx++; show();
  }
  function back() { if (!running || idx === 0) return; idx--; show(); }
  function end() {
    running = false; target = null;
    if (root && root.parentNode) root.parentNode.removeChild(root);
    if (document.body.classList.contains("hb-plan-tour-on")) document.body.classList.remove("hb-plan-tour-on");
    /* Back to the top so the visitor starts planning (Keith, Dec 16 2026). Jump instantly: the site scrolls smoothly. */
    try { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); } catch (e) { window.scrollTo(0, 0); }
    /* Put focus on the trip name on computers only; focusing it on a phone would pop up the keyboard. */
    var touch = false;
    try { touch = window.matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints || 0) > 0; } catch (e) { touch = true; }
    var name = $("plan-trip-name");
    var b = !touch && name && visible(name) && !sharedNow() ? name : (helpBtn && visible(helpBtn) ? helpBtn : null);
    if (b) try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    setTimeout(function () { if (window.scrollY > 0) { try { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); } catch (e) { window.scrollTo(0, 0); } } }, 60);
  }
  function finish() { mark("done"); ga("plan_tour_complete", { source: source }); end(); }
  function skip() { mark("skipped"); ga("plan_tour_skip", { source: source, step: steps[idx] ? steps[idx].id : "", step_number: idx + 1 }); end(); }

  /* ---- First-visit offer ---- */
  function removeOffer() {
    if (offerEl && offerEl.parentNode) offerEl.parentNode.removeChild(offerEl);
    offerEl = null;
    if (!running) if (document.body.classList.contains("hb-plan-tour-on")) document.body.classList.remove("hb-plan-tour-on");
  }
  function offer() {
    if (running || offerEl || sharedNow() || readMark()) return;
    /* Don't cover something the visitor already opened (a sheet or pop-up). */
    if (document.querySelector(".pna, .tg-sheet, .sh-overlay:not([hidden]), .tg-savebar:not([hidden])")) return;
    offerEl = el("div", "hpt-offer");
    offerEl.setAttribute("role", "dialog"); offerEl.setAttribute("aria-label", "Take a tour of the trip planner");
    offerEl.innerHTML =
      '<img class="hpt-offer-mark" src="../assets/plan-trip-96.webp" width="48" height="48" alt="">' +
      '<div class="hpt-offer-body">' +
        '<h2 class="hpt-offer-title">New here? Take a quick tour of the trip planner</h2>' +
        '<div class="hpt-offer-btns">' +
          '<button type="button" class="hpt-next hpt-offer-go">Take the tour</button>' +
          '<button type="button" class="hpt-back hpt-offer-no">Not now</button>' +
        "</div>" +
      "</div>";
    offerEl.querySelector(".hpt-offer-go").addEventListener("click", function () { begin("offer"); });
    offerEl.querySelector(".hpt-offer-no").addEventListener("click", function () {
      mark("declined"); ga("plan_tour_declined", {}); removeOffer();
    });
    document.body.appendChild(offerEl);
    if (!document.body.classList.contains("hb-plan-tour-on")) document.body.classList.add("hb-plan-tour-on");
    ga("plan_tour_offer_shown", {});
  }

  function addHelp() {
    var row = document.querySelector(".plan-title-row");
    if (!row || $("plan-tour-btn")) return;
    helpBtn = el("button", "plan-tour-help", "?");
    helpBtn.type = "button"; helpBtn.id = "plan-tour-btn";
    helpBtn.setAttribute("aria-label", "How to plan your trip: take the tour");
    helpBtn.title = "Take the tour";
    helpBtn.addEventListener("click", function () { begin("button"); });
    row.appendChild(helpBtn);
    syncHelp();
    if (window.MutationObserver) {
      new MutationObserver(function () {
        syncHelp();
        if (sharedNow()) { if (running) end(); removeOffer(); }
      }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
  }

  /* Short trip links (?t=CODE) are looked up synchronously before other scripts; if that lookup failed, the code is
     still in the address. Don't start anything on top of a link that was meant to open a shared trip. */
  function unresolvedShort() { return /[?&]t=[0-9A-Za-z]{6,7}(?:&|$)/.test(location.search); }

  function setup() {
    addHelp();
    var force = /[?&]tour=1(?:&|$)/.test(location.search);
    if (force) {
      try {
        var u = new URL(location.href);
        u.searchParams.delete("tour");
        history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
      } catch (e) { /* ignore */ }
    }
    function go() {
      setTimeout(function () {
        if (sharedNow()) return;
        if (force && !unresolvedShort()) begin("url");
        else if (!unresolvedShort()) offer();
      }, 900);
    }
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
  window.HBPlanTour = { start: begin, offer: offer };
})();
