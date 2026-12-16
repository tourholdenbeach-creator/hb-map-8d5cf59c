/* "Share upcoming events" on the events page (Keith, Dec 14 2026; link moved to the Family Map domain Dec 15 2026).
   Shares a LINK, not an image: navigator.share with a title, short text and a dated link
   https://holdenbeachfamilymap.com/events/share/<YYYY-MM-DD>/  (New York date)
   so Facebook shows holdenbeachfamilymap.com. Each dated page is a tiny static page (tools/make-event-share-pages.py) that carries its own
   Open Graph tags (Facebook doesn't run JavaScript), uses the Worker's picture of the current upcoming events for that date,
   and sends people on to /events/. After the last dated page (SHARE_LAST) it falls back to the older Worker link
   https://hb-seashells-api.tourholdenbeach.workers.dev/share/events/<YYYY-MM-DD-HHMM>, so sharing never breaks.
   When someone taps Share, the day's picture is requested once so it is already drawn when Facebook asks for it.
   Without navigator.share (most desktops), the text and link are copied and "Link copied" is shown. */
(function () {
  "use strict";
  var SHARE_SITE = "https://holdenbeachfamilymap.com/events/share/";
  var WORKER_SHARE = "https://hb-seashells-api.tourholdenbeach.workers.dev/share/events/";
  var IMG_SUFFIX = "-v7"; /* keep in step with IMG_SUFFIX in tools/make-event-share-pages.py */
  var SHARE_FIRST = "2026-12-15", SHARE_LAST = "2027-12-31"; /* dated pages that exist */
  function nyNow() {
    var p = {};
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    } catch (e) { var d = new Date(); p = { year: d.getUTCFullYear(), month: ("0" + (d.getUTCMonth() + 1)).slice(-2), day: ("0" + d.getUTCDate()).slice(-2), hour: ("0" + d.getUTCHours()).slice(-2), minute: ("0" + d.getUTCMinutes()).slice(-2) }; }
    p.hour = p.hour === "24" ? "00" : p.hour;
    p.ymd = p.year + "-" + p.month + "-" + p.day;
    return p;
  }
  function hasPage(ymd) { return ymd >= SHARE_FIRST && ymd <= SHARE_LAST; }
  function shareLink() {
    var p = nyNow();
    if (hasPage(p.ymd)) return SHARE_SITE + p.ymd + "/";
    /* no dated page for this date: the Worker link, dated to the New York half hour */
    return WORKER_SHARE + p.ymd + "-" + p.hour + (Number(p.minute) >= 30 ? "30" : "00") + "-v3";
  }
  /* Ask for today's picture now (once per tap) so it is drawn and cached before Facebook asks for it. */
  function warmPicture() {
    try { var p = nyNow(); if (hasPage(p.ymd)) (new Image()).src = WORKER_SHARE + p.ymd + IMG_SUFFIX + ".jpg"; } catch (e) { /* ignore */ }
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
  /* Sign-up deadlines stated by upcoming events (Keith, Dec 15 2026), e.g. "⚠️ SIGN UP BY Fri, Jan 8 – Winter Potluck Social". */
  function shareText() {
    var lines = [];
    try { if (window.HBSignup) lines = window.HBSignup.shareLines(window.HBEventsUpcoming ? window.HBEventsUpcoming() : []); } catch (e) { lines = []; }
    return lines.length ? TEXT + "\n" + lines.join("\n") : TEXT;
  }
  function copyFallback() {
    var full = shareText() + "\n" + shareLink();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(full).then(function () { say("Link copied"); }, function () { say(legacyCopy(full) ? "Link copied" : shareLink()); });
    } else say(legacyCopy(full) ? "Link copied" : shareLink());
  }
  btn.addEventListener("click", function () {
    if (!count()) return;
    say("");
    warmPicture();
    if (navigator.share) {
      navigator.share({ title: TITLE, text: shareText(), url: shareLink() }).then(function () { say(""); }, function (e) {
        if (e && e.name === "AbortError") return;
        copyFallback();
      });
    } else copyFallback();
  });
})();
