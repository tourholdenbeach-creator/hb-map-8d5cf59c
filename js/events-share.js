/* "Share upcoming events" on the events page (Keith, Dec 14 2026).
   Shares a LINK, not an image: navigator.share with a title, short text and https://holdenbeachfamilymap.com/events/.
   Messenger, Facebook and texts then show the page's branded Open Graph preview card, which links back to the site.
   Without navigator.share (most desktops), the text and link are copied and "Link copied" is shown. */
(function () {
  "use strict";
  var PAGE = "https://holdenbeachfamilymap.com/events/";
  var TITLE = "Upcoming Holden Beach events";
  var TEXT = "Upcoming events at Holden Beach";
  var box = document.getElementById("ev-share");
  var btn = document.getElementById("ev-share-btn");
  var msg = document.getElementById("ev-share-msg");
  if (!box || !btn) return;

  function count() {
    var l = window.HBEventsUpcoming ? window.HBEventsUpcoming() : [];
    return (l || []).filter(function (e) { return e && e.title; }).length;
  }
  function refreshButton() {
    var n = count();
    box.hidden = false;
    btn.disabled = !n;
    btn.textContent = n ? "Share upcoming events" : "No upcoming events right now";
  }
  window.addEventListener("hb-events-loaded", refreshButton);
  refreshButton();

  function say(t) { if (msg) msg.textContent = t; }
  function legacyCopy(t) {
    try {
      var ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
      var ok = document.execCommand("copy"); document.body.removeChild(ta); return ok;
    } catch (e) { return false; }
  }
  function copyFallback() {
    var full = TEXT + "\n" + PAGE;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(full).then(function () { say("Link copied"); }, function () { say(legacyCopy(full) ? "Link copied" : PAGE); });
    } else say(legacyCopy(full) ? "Link copied" : PAGE);
  }
  btn.addEventListener("click", function () {
    if (!count()) return;
    say("");
    if (navigator.share) {
      navigator.share({ title: TITLE, text: TEXT, url: PAGE }).then(function () { say(""); }, function (e) {
        if (e && e.name === "AbortError") return;
        copyFallback();
      });
    } else copyFallback();
  });
})();
