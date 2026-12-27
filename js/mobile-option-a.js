/* Option A mobile layout (Dec 27, 2026): phones only (max-width 720px, the site's phone breakpoint).
   Moves the existing header buttons into a 3-row top (title + ?, search, Beach Brief / Town Notice / umbrella)
   and a labeled bottom dock (Home, Events, Trip, Directory, Layers) with "Explore Near My Beach Rental" above it.
   The same elements are moved, so every existing click handler keeps working. On wider screens everything is put back. */
(function () {
  "use strict";
  var mq = window.matchMedia("(max-width: 720px)");
  var marks = [];   // [node, parent, nextSibling] original spots
  var dock = null, chips = null, active = false;
  var briefText = null, briefOrig = null;

  function mark(node) {
    if (!node) return;
    for (var i = 0; i < marks.length; i++) if (marks[i][0] === node) return;
    marks.push([node, node.parentNode, node.nextSibling]);
  }
  function $(id) { return document.getElementById(id); }

  function buildDock() {
    if (dock) return dock;
    dock = document.createElement("nav");
    dock.className = "oa-dock";
    dock.id = "oa-dock";
    dock.setAttribute("aria-label", "Main");
    return dock;
  }
  function buildChips() {
    if (chips) return chips;
    chips = document.createElement("div");
    chips.className = "oa-chips";
    chips.id = "oa-chips";
    return chips;
  }

  function fillDock() {
    var labels = ["Home", "Events", "Trip", "Directory", "Layers"];
    var btns = [document.querySelector(".home-btn:not(.events-btn):not(.plan-btn-nav)"), document.querySelector(".events-btn"),
      document.querySelector(".plan-btn-nav"), $("btn-dir"), $("btn-layers")];
    btns.forEach(function (b, i) {
      if (!b) return;
      var it = b.parentNode && b.parentNode.classList && b.parentNode.classList.contains("oa-item") ? b.parentNode : null;
      if (!it) {
        mark(b);
        it = document.createElement("div");
        it.className = "oa-item";
        it.appendChild(b);
        var l = document.createElement("span");
        l.className = "oa-lbl";
        l.setAttribute("aria-hidden", "true");
        l.textContent = labels[i];
        it.appendChild(l);
        it.addEventListener("click", function (e) { if (e.target === it || e.target === l) b.click(); });
      }
      if (it.parentNode !== dock) dock.appendChild(it);
    });
  }

  function placeChips() {
    var topbar = document.querySelector("header.topbar");
    if (!topbar) return;
    var brief = $("btn-brief"), pill = $("tn-pill"), rain = document.querySelector(".rain-fab-wrap");
    if (chips.parentNode !== topbar) topbar.appendChild(chips);
    [brief, pill, rain].forEach(function (n) {
      if (!n) return;
      if (n.parentNode !== chips) { mark(n); chips.appendChild(n); }
    });
    // Keep order: Beach Brief, Town Notice pill, umbrella.
    if (brief && chips.firstChild !== brief) chips.insertBefore(brief, chips.firstChild);
    if (pill && brief && brief.nextSibling !== pill) chips.insertBefore(pill, brief.nextSibling);
    if (rain && chips.lastChild !== rain) chips.appendChild(rain);
    // The expanded unread banner sits right after the pill row.
    var banner = $("tn-banner");
    if (banner && banner.parentNode === topbar && chips.nextSibling !== banner) topbar.insertBefore(banner, chips.nextSibling);
    if (brief && briefText === null) {
      for (var n = brief.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 && /Beach Brief/.test(n.textContent)) { briefText = n; briefOrig = n.textContent; break; }
      }
    }
    if (briefText) briefText.textContent = " Beach Brief ";
  }

  function apply() {
    var app = $("app"), row = document.querySelector(".topbar-row"), tour = $("btn-tour"), rh = document.querySelector(".rental-hero");
    if (!app || !row) return;
    document.body.classList.add("oa-mobile");
    if (tour && tour.parentNode !== row) { mark(tour); row.appendChild(tour); }
    buildChips();
    placeChips();
    if (rh && rh.parentNode !== app) { mark(rh); rh.classList.add("oa-bottom"); app.appendChild(rh); }
    buildDock();
    fillDock();
    if (dock.parentNode !== app) app.appendChild(dock);
    active = true;
  }

  function restore() {
    if (!active) return;
    document.body.classList.remove("oa-mobile");
    // Put nodes back in reverse order of marking so siblings line up.
    for (var i = marks.length - 1; i >= 0; i--) {
      var m = marks[i];
      if (m[1]) m[1].insertBefore(m[0], m[2] && m[2].parentNode === m[1] ? m[2] : null);
    }
    marks = [];
    document.querySelectorAll(".oa-item").forEach(function (it) { if (!it.firstChild) it.remove(); });
    var rh = document.querySelector(".rental-hero");
    if (rh) rh.classList.remove("oa-bottom");
    if (dock && dock.parentNode) dock.parentNode.removeChild(dock);
    if (chips && chips.parentNode) chips.parentNode.removeChild(chips);
    if (briefText) briefText.textContent = briefOrig;
    briefText = null;
    active = false;
  }

  function sync() { if (mq.matches) apply(); else restore(); }

  var queued = false;
  function later() {
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; if (mq.matches) apply(); }, 50);
  }

  function start() {
    sync();
    if (mq.addEventListener) mq.addEventListener("change", sync); else mq.addListener(sync);
    // Town Notice pill/banner and the rainy-day umbrella are created later by their own scripts.
    new MutationObserver(function () { if (mq.matches) later(); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  /* Subpage dock "Directory" links to ../?open=directory: open the business directory once the map is ready. */
  function openDirectoryFromLink() {
    var want = false;
    try { want = new URLSearchParams(location.search).get("open") === "directory"; } catch (e) { want = false; }
    if (!want) return;
    var tries = 0;
    (function wait() {
      var b = document.getElementById("btn-dir"), panel = document.getElementById("dir-panel");
      if (b && panel && window.HBDirectory) { if (panel.hidden) b.click(); return; }
      if (++tries < 60) setTimeout(wait, 150);
    })();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", openDirectoryFromLink); else openDirectoryFromLink();
})();
