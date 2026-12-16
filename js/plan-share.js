/* One "Share my trip" sheet on /plan/ (Keith, Dec 15 2026).
   Replaces the separate "Share trip", "Print itinerary", "Preview what my family sees" and "Plan together with family"
   buttons with one "Share my trip" button that opens three plain choices:
   1. Invite family to add to the trip (Plan Together)
   2. Send a view-only copy (the existing shared view, with the trip-name prompt when there is no name)
   3. Print or save a clean final copy (with the same name prompt)
   On a shared Plan Together trip (?trip=...) the sheet says so and offers the invite link instead of starting a new one. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  function together() { return !!(window.HBTogether && window.HBTogether.isSharedTrip && window.HBTogether.isSharedTrip()); }
  function close() { var d = $("sh-overlay"); if (d) d.remove(); }
  function openStartForm() {
    close();
    var card = $("plan-together"), form = $("tg-start-form"), btn = $("tg-start");
    if (!card || !form) return;
    card.classList.add("tg-card-open");
    form.hidden = false;
    if (btn) btn.setAttribute("aria-expanded", "true");
    var nm = $("tg-start-trip"), saved = ""; try { saved = localStorage.getItem("hb-plan-name-v1") || ""; } catch (e) { /* ignore */ }
    if (nm && !nm.value) nm.value = saved;
    card.scrollIntoView({ block: "start" });
    try { $("tg-start-name").focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function open() {
    close();
    var shared = together();
    var org = shared && window.HBTogether.isOrganizer();
    var d = document.createElement("div");
    d.id = "sh-overlay"; d.className = "sh-overlay";
    var h = '<div class="sh-sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title"><h2 id="sh-title">Share my trip</h2>';
    if (shared) {
      h += '<p class="sh-shared">This trip is shared with Plan Together. Family with the invite link can add ideas, and the organizer is notified when they save.</p>' +
        '<button type="button" class="sh-opt sh-primary" id="sh-invite"><b>Invite family to add to the trip</b><span>Send the invite link by text, Facebook or email.</span></button>' +
        '<button type="button" class="sh-opt" id="sh-copy"><b>Copy invite link</b><span>Paste it anywhere.</span></button>' +
        '<button type="button" class="sh-opt" id="sh-final"><b>Print or save a clean final copy</b><span>A clean itinerary with who added each item.</span></button>';
    } else {
      h += '<p class="sh-sub">How do you want to share?</p>' +
        '<button type="button" class="sh-opt sh-primary" id="sh-together"><b>1. Invite family to add to the trip</b><span>Plan Together: family can add ideas, every item shows who added it, and the organizer is notified.</span></button>' +
        '<button type="button" class="sh-opt" id="sh-view"><b>2. Send a view-only copy</b><span>Text, Facebook or copy the link. They see the trip with its name, but can\u2019t change your list.</span></button>' +
        '<button type="button" class="sh-opt" id="sh-print"><b>3. Print or save a clean final copy</b><span>Print it, or save it as a PDF to text to family.</span></button>' +
        '<p class="sh-sub"><button type="button" class="plan-textlink" id="sh-preview">Preview what my family sees</button></p>';
    }
    h += '<button type="button" class="sh-close" id="sh-close">Close</button></div>';
    d.innerHTML = h;
    document.body.appendChild(d);
    try { if (!shared && window.HBPlanShare && window.HBPlanShare.prefetch) window.HBPlanShare.prefetch(); } catch (e) { /* long link is the fallback */ }
    d.addEventListener("click", function (e) { if (e.target === d) close(); });
    $("sh-close").addEventListener("click", close);
    var on = function (id, f) { var el = $(id); if (el) el.addEventListener("click", f); };
    on("sh-together", openStartForm);
    on("sh-view", function () { close(); window.HBPlanShare.viewOnly(); });
    on("sh-print", function () { close(); window.HBPlanShare.print(); });
    on("sh-preview", function () { close(); window.HBPlanShare.preview(); });
    on("sh-invite", function () { close(); window.HBTogether.invite(); });
    on("sh-copy", function () { close(); window.HBTogether.copyInvite(); });
    on("sh-final", function () { close(); if (org) window.HBTogether.finalView(); else window.HBPlanShare.print(); });
  }
  window.HBShareSheet = { open: open, close: close };
})();
