/* "Share upcoming events" on the events page (Keith, Dec 14 2026).
   Shares a LINK, not an image: navigator.share with a title, short text and a dated link
   https://hb-seashells-api.tourholdenbeach.workers.dev/share/events/<YYYY-MM-DD-HH> (New York date and hour).
   That link serves a preview card with a fresh picture of the current upcoming events, and opens the events on the map.
   Without navigator.share (most desktops), the text and link are copied and "Link copied" is shown. */
(function () {
  "use strict";
  var SHARE_BASE = "https://hb-seashells-api.tourholdenbeach.workers.dev/share/events/";
  /* Dated to the New York half hour (YYYY-MM-DD-HHMM-v3, MM = 00 or 30), so each share gets a fresh preview URL. */
  function shareLink() {
    var p = {};
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    } catch (e) { var d = new Date(); p = { year: d.getUTCFullYear(), month: ("0" + (d.getUTCMonth() + 1)).slice(-2), day: ("0" + d.getUTCDate()).slice(-2), hour: ("0" + d.getUTCHours()).slice(-2), minute: ("0" + d.getUTCMinutes()).slice(-2) }; }
    var hh = p.hour === "24" ? "00" : p.hour;
    var mm = Number(p.minute) >= 30 ? "30" : "00";
    return SHARE_BASE + p.year + "-" + p.month + "-" + p.day + "-" + hh + mm + "-v3"; /* -v3: picture design of Dec 15 2026, a fresh address for Facebook */
  }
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
    var full = TEXT + "\n" + shareLink();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(full).then(function () { say("Link copied"); }, function () { say(legacyCopy(full) ? "Link copied" : shareLink()); });
    } else say(legacyCopy(full) ? "Link copied" : shareLink());
  }
  btn.addEventListener("click", function () {
    if (!count()) return;
    say("");
    if (navigator.share) {
      navigator.share({ title: TITLE, text: TEXT, url: shareLink() }).then(function () { say(""); }, function (e) {
        if (e && e.name === "AbortError") return;
        copyFallback();
      });
    } else copyFallback();
  });
})();
