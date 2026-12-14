/* Holden Beach Family Map — one shared "tap outside / Escape closes the window" helper.
   Covers the side panels (Layers, Business Directory, Today's Beach Brief, Near My Beach House),
   the phone pin-card sheet, desktop Leaflet pin popups (all pages) and the Share my spot sheet.

   Rules:
   - Only a real tap/click counts. A press that moves more than TAP_SLOP px (map pan, scroll,
     swipe) or involves a second finger (pinch) never closes anything.
   - A press that starts inside a window never closes that window.
   - The button that opens a window counts as part of it (so its own toggle still works).
   - Panels: the outside tap that closes them is swallowed when it landed on the map, so it
     doesn't also open a pin. Pin popups/cards are left to Leaflet when the tap is on the map,
     so tapping another pin still switches popups (Leaflet's own closeOnClick handles the rest).
   - Address-suggestion lists are treated as part of their field, so picking a suggestion works. */
(function () {
  "use strict";

  var TAP_SLOP = 12; /* px; Leaflet's own tap tolerance is 15 */
  var registry = [];

  function isShown(el) {
    if (!el || el.hidden) return false;
    if (!el.isConnected) return false;
    var cs = window.getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  }

  function els(list) {
    var out = [];
    (list || []).forEach(function (x) {
      var el = typeof x === "string" ? document.getElementById(x) : (typeof x === "function" ? x() : x);
      if (el) out.push(el);
    });
    return out;
  }

  function containsAny(list, target) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] === target || (list[i].contains && list[i].contains(target))) return true;
    }
    return false;
  }

  /* Register a window.
     { id, isOpen(), close(), inside: [ids/elements/functions], triggers: [...],
       swallowMapTap: bool, closeOnMapTap: bool (default true) } */
  function register(def) {
    registry.push(def);
  }

  function openWindows() {
    return registry.filter(function (d) {
      try { return !!d.isOpen(); } catch (e) { return false; }
    });
  }

  function insideWindow(d, target) {
    if (!target) return false;
    /* The deal coupon sits on top of everything: taps on it never close the pin card or a panel underneath. */
    if (target.closest && target.closest(".hbd-overlay")) return true;
    if (containsAny(els(d.inside), target)) return true;
    if (containsAny(els(d.triggers), target)) return true;
    /* An address-suggestion list belongs with the field it serves. */
    var sug = target.closest && target.closest(".rental-suggest, .search-results");
    if (sug) {
      var wrap = sug.parentElement;
      var input = wrap && wrap.querySelector("input");
      if (input && (containsAny(els(d.inside), input))) return true;
    }
    return false;
  }

  function mapContainerOf(target) {
    return target && target.closest ? target.closest(".leaflet-container") : null;
  }

  function closeWindow(d) {
    try { d.close(); } catch (e) { /* never break the page */ }
  }

  /* ---------------- tap detection ---------------- */
  var press = null;
  var swallowNextClick = false;
  var swallowTimer = 0;

  function onPointerDown(e) {
    if (press && press.id !== e.pointerId) {
      press.moved = true; /* second finger: pinch/zoom */
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) { press = null; return; }
    var open = openWindows();
    press = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      target: e.target,
      moved: false,
      open: open
    };
  }

  function onPointerMove(e) {
    if (!press || press.id !== e.pointerId) return;
    var dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (dx * dx + dy * dy > TAP_SLOP * TAP_SLOP) press.moved = true;
  }

  function onPointerCancel(e) {
    if (press && press.id === e.pointerId) press = null;
  }

  function onPointerUp(e) {
    if (!press || press.id !== e.pointerId) return;
    var p = press;
    press = null;
    var dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (p.moved || dx * dx + dy * dy > TAP_SLOP * TAP_SLOP) return; /* pan / scroll / drag */
    if (!p.open.length) return;

    var startTarget = p.target;
    var endTarget = e.target;
    var onMap = !!mapContainerOf(endTarget) || !!mapContainerOf(startTarget);
    var swallow = false;
    /* If a pin popup/card was open when the press started, leave the map tap to Leaflet so
       tapping another pin still switches popups (and an empty-map tap closes the popup). */
    var popupWasOpen = p.open.some(function (d) { return d.id === "pin-popup" || d.id === "leaflet-popup"; });
    /* Seashell "tap the beach" mode needs its map click. */
    var st = window.HBMap && window.HBMap.state;
    if (st && st.seashellPick) popupWasOpen = true;

    p.open.forEach(function (d) {
      if (!d.isOpen()) return; /* closed already during the press */
      if (insideWindow(d, startTarget) || insideWindow(d, endTarget)) return;
      if (onMap && d.closeOnMapTap === false) return;
      closeWindow(d);
      if (onMap && d.swallowMapTap && !popupWasOpen) swallow = true;
    });

    if (swallow) {
      swallowNextClick = true;
      clearTimeout(swallowTimer);
      swallowTimer = setTimeout(function () { swallowNextClick = false; }, 700);
    }
  }

  function onClickCapture(e) {
    if (!swallowNextClick) return;
    swallowNextClick = false;
    clearTimeout(swallowTimer);
    if (!mapContainerOf(e.target)) return; /* only swallow taps that landed on the map */
    e.stopPropagation();
    e.preventDefault();
  }

  function onKeyDown(e) {
    if (e.key !== "Escape" && e.key !== "Esc") return;
    openWindows().forEach(closeWindow);
  }

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
  document.addEventListener("pointerup", onPointerUp, true);
  document.addEventListener("pointercancel", onPointerCancel, true);
  document.addEventListener("click", onClickCapture, true);
  document.addEventListener("keydown", onKeyDown);

  /* ---------------- Leaflet popups: consistent closeOnClick ---------------- */
  function normalizeLeaflet() {
    if (!window.L) return;
    if (L.Map && L.Map.mergeOptions) L.Map.mergeOptions({ closePopupOnClick: true });
    if (L.Popup && L.Popup.mergeOptions) L.Popup.mergeOptions({ closeOnClick: true });
  }
  normalizeLeaflet();

  function clickCloseButton(root, selector) {
    var b = root && root.querySelector(selector);
    if (b) { b.click(); return true; }
    return false;
  }

  /* ---------------- windows on the main map page ---------------- */
  function registerMainPage() {
    var layerPanel = document.getElementById("layer-panel");
    if (layerPanel) {
      register({
        id: "layers",
        isOpen: function () { return isShown(layerPanel); },
        close: function () {
          if (!clickCloseButton(layerPanel, "#btn-layers-close")) layerPanel.hidden = true;
        },
        inside: ["layer-panel"],
        triggers: ["btn-layers"],
        swallowMapTap: true
      });
    }

    var dirPanel = document.getElementById("dir-panel");
    if (dirPanel) {
      register({
        id: "directory",
        isOpen: function () { return isShown(dirPanel); },
        close: function () {
          if (!clickCloseButton(dirPanel, "#btn-dir-close")) dirPanel.hidden = true;
        },
        inside: ["dir-panel"],
        triggers: ["btn-dir"],
        swallowMapTap: true
      });
    }

    var briefPanel = document.getElementById("brief-panel");
    if (briefPanel) {
      register({
        id: "brief",
        isOpen: function () { return isShown(briefPanel); },
        close: function () {
          if (window.HBBrief && typeof window.HBBrief.close === "function") window.HBBrief.close();
          else if (!clickCloseButton(briefPanel, "#btn-brief-close")) briefPanel.hidden = true;
        },
        inside: ["brief-panel"],
        triggers: ["btn-brief", "brief-tab"],
        swallowMapTap: true
      });
    }

    var rentalPanel = document.getElementById("rental-panel");
    if (rentalPanel) {
      register({
        id: "rental",
        isOpen: function () { return isShown(rentalPanel); },
        close: function () {
          if (window.HBRental && typeof window.HBRental.close === "function") window.HBRental.close();
          else if (!clickCloseButton(rentalPanel, "#btn-rental-close")) rentalPanel.hidden = true;
        },
        inside: ["rental-panel", "rental-suggest"],
        triggers: ["btn-rental", "rental-chip"],
        swallowMapTap: true
      });
    }

    /* Pin popups (desktop) and the phone pin-card sheet are one Leaflet popup. */
    var sheet = document.getElementById("popup-sheet");
    if (document.getElementById("map")) {
      register({
        id: "pin-popup",
        isOpen: function () {
          var map = window.HBMap && window.HBMap.map;
          if (map && map._popup && map.hasLayer(map._popup)) return true;
          return !!(sheet && isShown(sheet));
        },
        close: function () {
          var map = window.HBMap && window.HBMap.map;
          if (sheet && isShown(sheet) && clickCloseButton(sheet, "#popup-sheet-close")) return;
          if (map) map.closePopup();
        },
        inside: ["popup-sheet", function () {
          var map = window.HBMap && window.HBMap.map;
          return map && map._popup && map.hasLayer(map._popup) ? map._popup.getElement() : null;
        }],
        /* On the map itself Leaflet decides (preclick closes, another pin switches popups). */
        closeOnMapTap: false
      });
    }
  }

  /* ---------------- Leaflet popups on the other pages (events, turtle nests, safety stations) ---------------- */
  function registerGenericPopups() {
    if (document.getElementById("map")) return; /* main page handled above */
    register({
      id: "leaflet-popup",
      isOpen: function () { return !!document.querySelector(".leaflet-popup"); },
      close: function () {
        Array.prototype.forEach.call(document.querySelectorAll(".leaflet-popup .leaflet-popup-close-button"), function (b) {
          b.click();
        });
      },
      inside: [function () { return document.querySelector(".leaflet-popup"); }],
      closeOnMapTap: false
    });
  }

  /* Deal coupon (Escape closes it). */
  function registerDealCoupon() {
    register({
      id: "deal-coupon",
      isOpen: function () { var o = document.getElementById("deal-coupon"); return !!(o && isShown(o)); },
      close: function () { if (window.HBMap && window.HBMap.deals) window.HBMap.deals.closeCoupon(); },
      inside: ["deal-coupon"],
      triggers: []
    });
  }

  /* ---------------- Share my spot sheet ---------------- */
  function registerShareSpot() {
    register({
      id: "share-spot",
      isOpen: function () {
        var m = document.getElementById("share-spot-modal");
        return !!(m && isShown(m));
      },
      close: function () {
        var m = document.getElementById("share-spot-modal");
        clickCloseButton(m, "#share-spot-close");
      },
      inside: [function () {
        var m = document.getElementById("share-spot-modal");
        return m ? m.querySelector(".share-spot-sheet") : null;
      }],
      triggers: []
    });
  }

  function boot() {
    registerMainPage();
    registerGenericPopups();
    registerDealCoupon();
    registerShareSpot();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.HBDismiss = { register: register };
})();
