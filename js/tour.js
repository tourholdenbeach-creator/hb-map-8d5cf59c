/* Guided tour of the Family Map (Keith, Dec 14 2026). Loaded on demand by js/tour-boot.js.
   Each step dims the page, cuts a spotlight around the real button, points at it and shows one short tip.
   Tapping the lit-up button lets the visitor try it; a "Back to tour" pill brings them back. No libraries. */
(function () {
  "use strict";
  var KEY = "hb-tour-v1";
  var STEPS = [
    { id: "search", sel: ["#search"], title: "Search",
      tip: "Find any business, beach access, park or pin number.", act: "focus" },
    { id: "layers", sel: ["#btn-layers"], title: "Layers",
      tip: "Turn on beach accesses, parking, ADA parking, seashell spots and more.", act: "click" },
    { id: "events", sel: [".events-btn"], title: "Events",
      tip: "See what’s happening on the island, plus local specials.", act: "next" },
    { id: "list", sel: ["#btn-dir"], title: "Business List",
      tip: "Browse every business by pin number or category.", act: "click" },
    { id: "near", sel: ["#btn-rental"], title: "Near My Beach House",
      tip: "Type your rental address, or tap Near Me, to see what’s close by.", act: "click" },
    { id: "brief", sel: ["#btn-brief", "#brief-tab"], title: "Today’s Beach Brief",
      tip: "Tides, weather and rip current info for today.", act: "click" },
    { id: "done", sel: ["#btn-tour"], title: "You’re all set!",
      tip: "Tap ? anytime to see this again.", act: "finish" }
  ];
  var PANELS = [["layer-panel", "btn-layers-close"], ["dir-panel", "btn-dir-close"], ["brief-panel", "btn-brief-close"],
    ["rental-panel", "btn-rental-close"], ["popup-sheet", "popup-sheet-close"]];

  var root = null, spot = null, hand = null, ripple = null, card = null, catcher = null, pill = null, offerEl = null;
  var idx = 0, running = false, steps = [], target = null, source = "";

  function $(id) { return document.getElementById(id); }
  function ga(name, params) { try { if (typeof gtag === "function") gtag("event", name, params || {}); } catch (e) { /* ignore */ } }
  function mark(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } }
  function reduced() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }
  function busy(on, trying) {
    document.body.classList.toggle("hb-tour-on", !!on);
    document.body.classList.toggle("hb-tour-try", !!trying);
  }
  function visible(el) {
    if (!el || el.hidden) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }
  function find(step) {
    for (var i = 0; i < step.sel.length; i++) {
      var el = document.querySelector(step.sel[i]);
      if (visible(el)) return el;
    }
    return null;
  }
  function closePanels() {
    PANELS.forEach(function (p) {
      var panel = $(p[0]), btn = $(p[1]);
      if (panel && !panel.hidden && btn) btn.click();
    });
    var res = $("search-results"), input = $("search");
    if (input && document.activeElement === input) input.blur();
    if (res && !res.hidden) { var c = $("search-clear"); if (c && !c.hidden) c.click(); res.hidden = true; }
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var HAND = '<svg viewBox="0 0 48 56" width="48" height="56" aria-hidden="true"><path fill="#fffbf4" stroke="#081528" stroke-width="2.4" stroke-linejoin="round" d="M17 4.5c2.3 0 4 1.8 4 4.1v15.2l1.2-.2c.3-2 2-3.4 4-3.4 1.9 0 3.5 1.3 3.9 3.1.7-.8 1.8-1.3 3-1.3 2 0 3.6 1.4 4 3.3.7-.5 1.5-.7 2.4-.7 2.3 0 4 1.8 4 4.1V40c0 6.9-5.6 12-12.5 12h-4.8c-4.1 0-7.9-2-10.2-5.4L6.6 35.8c-1.3-1.9-.9-4.4.9-5.8 1.7-1.3 4.2-1.1 5.6.6l.1.1V8.6C13 6.3 14.8 4.5 17 4.5z"/></svg>';

  function build() {
    if (root) return;
    root = el("div", "hbt-root");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "How to use the map");
    catcher = el("div", "hbt-catcher");
    spot = el("div", "hbt-spot");
    ripple = el("div", "hbt-ripple");
    hand = el("div", "hbt-hand", HAND);
    card = el("div", "hbt-card");
    root.appendChild(catcher); root.appendChild(spot); root.appendChild(ripple); root.appendChild(hand); root.appendChild(card);
    catcher.addEventListener("click", function (e) {
      if (!target) return;
      var r = target.getBoundingClientRect();
      if (e.clientX >= r.left - 6 && e.clientX <= r.right + 6 && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6) tryIt();
    });
    window.addEventListener("resize", function () { if (running && root.parentNode) place(); });
    document.addEventListener("keydown", function (e) {
      if (!running) return;
      if (e.key === "Escape") skip();
      else if (root.parentNode && (e.key === "ArrowRight")) next();
      else if (root.parentNode && (e.key === "ArrowLeft")) back();
    });
  }

  function renderCard() {
    var s = steps[idx], last = idx === steps.length - 1;
    card.innerHTML =
      '<p class="hbt-count">' + (idx + 1) + " of " + steps.length + "</p>" +
      '<h2 class="hbt-title">' + s.title + "</h2>" +
      '<p class="hbt-tip">' + s.tip + "</p>" +
      '<div class="hbt-btns">' +
        (last ? "" : '<button type="button" class="hbt-skip" data-a="skip">Skip</button>') +
        '<span class="hbt-gap"></span>' +
        (idx > 0 ? '<button type="button" class="hbt-back" data-a="back">Back</button>' : "") +
        '<button type="button" class="hbt-next" data-a="next">' + (last ? "Done" : "Next") + "</button>" +
      "</div>";
    card.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.getAttribute("data-a");
        if (a === "skip") skip(); else if (a === "back") back(); else next();
      });
    });
  }

  function place() {
    var s = steps[idx];
    target = find(s);
    if (!target) return;
    var r = target.getBoundingClientRect(), pad = 6;
    var vw = window.innerWidth, vh = window.innerHeight;
    spot.style.left = (r.left - pad) + "px"; spot.style.top = (r.top - pad) + "px";
    spot.style.width = (r.width + pad * 2) + "px"; spot.style.height = (r.height + pad * 2) + "px";
    var round = target.id === "btn-tour" ? "50%" : "16px";
    spot.style.borderRadius = round;
    /* Pointer: fingertip on the button. For wide targets aim a little left of centre so the tip text stays readable. */
    var px = r.width > 200 ? r.left + Math.min(r.width * 0.32, 120) : r.left + r.width * 0.64;
    var py = r.width > 200 ? r.top + r.height / 2 : r.bottom - 6; /* small buttons: touch the lower edge so the icon stays visible */
    var cx = r.width > 200 ? px : r.left + r.width / 2, cy = r.top + r.height / 2;
    ripple.style.left = (cx - 22) + "px"; ripple.style.top = (cy - 22) + "px";
    hand.style.left = (px - 15) + "px"; hand.style.top = (py - 4) + "px";
    /* Tip card: below the target when there is room, else above. */
    var cw = Math.min(340, vw - 24);
    card.style.width = cw + "px";
    var ch = card.offsetHeight || 150;
    var below = r.bottom + 64;
    var top = below + ch <= vh - 12 ? below : Math.max(12, r.top - ch - 20);
    var left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12);
    card.style.left = left + "px"; card.style.top = top + "px";
  }

  function show() {
    closePanels();
    if (!root.parentNode) document.body.appendChild(root);
    if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
    busy(true, false);
    renderCard();
    place();
    /* Restart the tap animation on every step. */
    [hand, ripple].forEach(function (x) { x.classList.remove("hbt-anim"); void x.offsetWidth; if (!reduced()) x.classList.add("hbt-anim"); });
    var n = card.querySelector(".hbt-next");
    if (n) try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
  }

  function begin(src) {
    build();
    steps = STEPS.filter(function (s) { return !!find(s); });
    if (!steps.length) return;
    source = src || "button";
    idx = 0; running = true;
    removeOffer();
    if (KEY && !/^(done|skipped|declined)$/.test(readMark())) mark("started");
    ga("tour_start", { source: source });
    show();
  }
  function readMark() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }

  function next() {
    if (!running) return;
    if (idx >= steps.length - 1) { finish(); return; }
    idx++; show();
  }
  function back() { if (!running || idx === 0) return; idx--; show(); }
  function end() {
    running = false; target = null;
    if (root && root.parentNode) root.parentNode.removeChild(root);
    if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
    busy(false, false);
    var b = $("btn-tour"); if (b) try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function finish() { mark("done"); ga("tour_complete", { source: source }); end(); }
  function skip() { mark("skipped"); ga("tour_skip", { source: source, step: steps[idx] ? steps[idx].id : "", step_number: idx + 1 }); end(); }

  /* Let the visitor use the real button, then come back with the pill. */
  function tryIt() {
    var s = steps[idx], t = target;
    if (!t) return;
    if (s.act === "next") { next(); return; }
    if (s.act === "finish") { finish(); return; }
    if (root.parentNode) root.parentNode.removeChild(root);
    busy(true, true);
    if (!pill) {
      pill = el("div", "hbt-pill");
      pill.innerHTML = '<button type="button" class="hbt-pill-go">Back to tour ›</button><button type="button" class="hbt-pill-x" aria-label="End tour">End tour</button>';
      pill.querySelector(".hbt-pill-go").addEventListener("click", function () { if (!running) return; next(); });
      pill.querySelector(".hbt-pill-x").addEventListener("click", function () { if (!running) return; skip(); });
    }
    document.body.appendChild(pill);
    ga("tour_try", { step: s.id });
    if (s.act === "focus") { try { t.focus(); } catch (e) { /* ignore */ } }
    else t.click();
  }

  /* ---- First-visit offer ---- */
  function removeOffer() {
    if (offerEl && offerEl.parentNode) offerEl.parentNode.removeChild(offerEl);
    offerEl = null;
    if (!running) busy(false, false);
  }
  function offer() {
    if (running || offerEl) return;
    /* Don't cover something the visitor already opened. */
    var open = PANELS.some(function (p) { var x = $(p[0]); return x && !x.hidden; }) ||
      document.querySelector(".bbs-overlay:not([hidden]), .hbp-overlay:not([hidden])");
    if (open) return;
    offerEl = el("div", "hbt-offer");
    offerEl.setAttribute("role", "dialog"); offerEl.setAttribute("aria-label", "Take a tour of the map");
    offerEl.innerHTML =
      '<img class="hbt-offer-mark" src="assets/family-mark-80.png" width="48" height="48" alt="">' +
      '<div class="hbt-offer-body">' +
        '<h2 class="hbt-offer-title">New here? Take a 30-second tour</h2>' +
        '<div class="hbt-offer-btns">' +
          '<button type="button" class="hbt-next hbt-offer-go">Start tour</button>' +
          '<button type="button" class="hbt-back hbt-offer-no">No thanks</button>' +
        "</div>" +
      "</div>";
    offerEl.querySelector(".hbt-offer-go").addEventListener("click", function () { begin("offer"); });
    offerEl.querySelector(".hbt-offer-no").addEventListener("click", function () {
      mark("declined"); ga("tour_declined", {}); removeOffer();
    });
    document.body.appendChild(offerEl);
    busy(true, false);
    ga("tour_offer_shown", {});
  }

  window.HBTour = { start: begin, offer: offer, active: function () { return running || !!offerEl; } };
})();
