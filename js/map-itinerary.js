/* Map pop-ups opened from the trip planner (?from=plan, kept for the visit by js/plan-return.js) get a small
   "Add to my itinerary" chip that saves to the same list as /plan/. Normal map pop-ups are unchanged. */
(function () {
  "use strict";
  function fromPlan() {
    try { if (new URLSearchParams(location.search).get("from") === "plan") return true; } catch (e) { /* ignore */ }
    try { return sessionStorage.getItem("hb-from-plan") === "1"; } catch (e) { return false; }
  }
  var cssDone = false;
  function css() {
    if (cssDone) return; cssDone = true;
    var st = document.createElement("style");
    st.textContent = ".rental-itin{display:inline-flex;align-items:center;justify-content:center;flex:none;align-self:center;min-height:36px;margin:4px 6px 4px 0;padding:4px 10px;border-radius:999px;border:1.5px solid #0b5d7a;background:#fff;color:#0b5d7a;font:inherit;font-size:.8rem;font-weight:800;cursor:pointer;white-space:nowrap}.rental-itin.is-in{background:#e3f2ea;border-color:#2a7f62;color:#1f6b50}.rental-list > li,.rental-ess-item{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.rental-list > li > .rental-itin{margin-left:auto}.rental-list li>.rental-hit{flex:1;min-width:0}.itin-add{display:inline-flex;align-items:center;min-height:32px;margin:6px 0 2px;padding:3px 10px;border-radius:999px;border:1.5px solid #0b5d7a;background:#fff;color:#0b5d7a;font:inherit;font-size:.82rem;font-weight:800;cursor:pointer;line-height:1.2}.itin-add.is-in{background:#e3f2ea;border-color:#2a7f62;color:#1f6b50}";
    document.head.appendChild(st);
  }
  function label(b, on) {
    b.classList.toggle("is-in", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    var short = b.classList.contains("itin-add-near");
    b.textContent = on ? "\u2713 In itinerary" : (short ? "+ Itinerary" : "Add to my itinerary");
  }
  /* Pop-up opened by tapping a row in Near My Beach House / What's Near Me Now (Keith, Dec 14 2026). */
  function nearPending() {
    var p = window.HBNearItinPending;
    return p && Date.now() - p.at < 8000 ? p : null;
  }
  function decorate(root, near) {
    if (!root || !window.HBItinerary || !(fromPlan() || near)) return;
    var els = root.querySelectorAll("[data-itin-key]");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.querySelector(":scope > .itin-add")) continue;
      css();
      var b = document.createElement("button");
      b.type = "button";
      b.className = "itin-add";
      b.setAttribute("data-itin", el.getAttribute("data-itin-key"));
      b.setAttribute("data-n", el.getAttribute("data-itin-name") || "");
      b.setAttribute("data-t", el.getAttribute("data-itin-type") || "");
      if (near && !fromPlan()) { b.classList.add("itin-add-near"); }
      label(b, window.HBItinerary.has(b.getAttribute("data-itin")));
      var anchor = el.querySelector(":scope > .biz-actions, :scope > .popup-dirs");
      if (anchor) el.insertBefore(b, anchor); else el.appendChild(b);
    }
  }
  function scan() {
    var near = !!nearPending() && fromPlan();
    decorate(document.getElementById("popup-sheet-body"), near);
    var pops = document.querySelectorAll(".leaflet-popup-content");
    for (var i = 0; i < pops.length; i++) decorate(pops[i], near);
  }
  /* Forget the near-list pop-up once it closes, so later map pop-ups stay unchanged. */
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("#popup-sheet-close, .leaflet-popup-close-button")) setTimeout(function () { window.HBNearItinPending = null; scan(); }, 0);
  }, true);
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".itin-add[data-itin]");
    if (!b || !window.HBItinerary || !b.closest("#popup-sheet-body, .leaflet-popup-content")) return;
    e.preventDefault();
    var on = window.HBItinerary.toggle({ k: b.getAttribute("data-itin"), n: b.getAttribute("data-n") || "", t: b.getAttribute("data-t") || "" });
    var key = b.getAttribute("data-itin");
    var all = document.querySelectorAll('.itin-add[data-itin="' + key.replace(/"/g, "") + '"]');
    for (var i = 0; i < all.length; i++) label(all[i], on);
  });
  function start() {
    css(); /* row layout for the Near My Beach House toggles */
    if (!window.MutationObserver) return;
    var pending = false;
    new MutationObserver(function () {
      if (pending) return; pending = true;
      setTimeout(function () { pending = false; scan(); }, 50);
    }).observe(document.body, { childList: true, subtree: true });
    scan();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
