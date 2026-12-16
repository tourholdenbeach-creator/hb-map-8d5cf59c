/* Sign-up / registration deadlines for events (Keith, Dec 15 2026).
   Town of Holden Beach events often need an RSVP or sign-up about a week before the event (e.g. the Winter Potluck Social,
   Fri, Jan 15, 2027: "Please RSVP to Christy ... by January 8th"). This reads the deadline ONLY from the event's own text
   (its description, as published from the community calendar / Facebook listing). Nothing is guessed: if no dated deadline
   phrase is found, nothing is shown.
   Phrases: "RSVP ... by January 8th", "register by 1/8", "sign up by Dec. 8", "registration deadline: January 8",
   "registration closes Jan 8", "deadline to sign up is January 8", "RSVP no later than January 8", "RSVP by the 8th".
   Shows a bold red "SIGN UP BY FRI, JAN 8" badge while sign-up is open (through the end of the deadline day, New York time),
   and a gray "Sign-up closed Jan 8" after the deadline if the event hasn't happened yet. Used by the events page, the
   planner's event cards, the map's event pop-ups, the events share picture, the events share text and the Beach Brief caption. */
(function () {
  "use strict";
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var MNAME = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
  var WDAY = "(?:(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\\.?,?\\s+)?";
  var DATE = "(?:" + WDAY + MNAME + "\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:/]\\d)(?:,?\\s+(\\d{4})\\b)?|(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b|" + WDAY + "the\\s+(\\d{1,2})(?:st|nd|rd|th)\\b)";
  var VERB = "(?:rsvp|rsvp'ing|register|registering|registration|registrations|sign[\\s-]?ups?|signing\\s+up|pre[\\s-]?register|pre[\\s-]?registration)";
  var GAP = "(?:[^!?\\n]|\\.(?!\\s)){0,110}?"; /* may cross dots inside emails/abbreviations, not a sentence end */
  var PATTERNS = [
    /* verb ... by / before / no later than / due (by) DATE */
    new RegExp("\\b" + VERB + "\\b" + GAP + "\\b(?:by|before|no\\s+later\\s+than|due(?:\\s+by|\\s+on)?|until)\\s+(?:on\\s+)?" + DATE, "i"),
    /* registration deadline (is) DATE, deadline to register: DATE, RSVP deadline DATE */
    new RegExp("\\b(?:" + VERB + "\\s+deadline|deadline\\s+(?:to|for)\\s+" + VERB + ")\\b\\s*(?:is|:)??\\s*" + DATE, "i"),
    /* registration closes / ends DATE */
    new RegExp("\\b" + VERB + "\\s+(?:closes|close|ends|end)\\b\\s*(?:on\\s+)?" + DATE, "i"),
    /* last day to register: DATE */
    new RegExp("\\blast\\s+day\\s+to\\s+" + VERB + "\\b\\s*(?:is|:)??\\s*" + DATE, "i")
  ];

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function valid(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function dayNum(ymd) { return Math.round(Date.parse(ymd + "T12:00:00Z") / 86400000); }
  function fromDayNum(n) { return new Date(n * 86400000 + 43200000).toISOString().slice(0, 10); }
  function nyToday(now) {
    var p = {};
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(now ? new Date(now) : new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + "-" + p.month + "-" + p.day;
    } catch (e) { return new Date(now || Date.now()).toISOString().slice(0, 10); }
  }
  function eventDay(ev) {
    var s = String((ev && ev.start) || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var t = Date.parse(s);
    if (isNaN(t)) return "";
    return nyToday(t);
  }
  function eventEndDay(ev) {
    var s = String((ev && (ev.end || ev.start)) || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var t = Date.parse(s);
    if (isNaN(t)) return eventDay(ev);
    return nyToday(t);
  }

  /* Returns { ymd, phrase } or null. */
  function parse(ev) {
    if (!ev) return null;
    var text = String(ev.description || "").replace(/\u00a0/g, " ");
    if (!text) return null;
    var start = eventDay(ev);
    if (!start) return null;
    var sy = Number(start.slice(0, 4)), sm = Number(start.slice(5, 7));
    var best = null;
    PATTERNS.forEach(function (re) {
      var m = re.exec(text);
      if (!m) return;
      if (best && m.index >= best.index) return;
      var y, mo, d, explicitYear = false;
      if (m[1]) { mo = MON[m[1].slice(0, 3).toLowerCase()]; d = Number(m[2]); if (m[3]) { y = Number(m[3]); explicitYear = true; } }
      else if (m[4]) { mo = Number(m[4]); d = Number(m[5]); if (m[6]) { y = Number(m[6]); if (y < 100) y += 2000; explicitYear = true; } }
      else if (m[7]) { mo = sm; d = Number(m[7]); }
      else return;
      if (!explicitYear) {
        y = sy;
        /* a month well after the event month belongs to the year before (e.g. "RSVP by Dec 28" for a Jan 3 event) */
        if (mo > sm + 1) y = sy - 1;
      }
      if (!valid(y, mo, d)) return;
      var ymd = y + "-" + pad(mo) + "-" + pad(d);
      /* A deadline after the event starts is not a sign-up deadline we can trust: show nothing. */
      if (ymd > start) return;
      /* Nor one more than ~4 months ahead of the event. */
      if (dayNum(start) - dayNum(ymd) > 120) return;
      best = { index: m.index, ymd: ymd, phrase: m[0] };
    });
    return best ? { ymd: best.ymd, phrase: best.phrase } : null;
  }

  function label(ymd, withYear, todayYmd) {
    var o = { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" };
    if (withYear && todayYmd && ymd.slice(0, 4) !== todayYmd.slice(0, 4)) o.year = "numeric";
    try { return new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", o); } catch (e) { return ymd; }
  }

  /* { ymd, state: "open" | "closed", badge, line } or null. Nothing once the event is over. */
  function info(ev, now) {
    var p = parse(ev);
    if (!p) return null;
    var today = nyToday(now);
    var endDay = eventEndDay(ev);
    if (endDay && endDay < today) return null;
    var closed = today > p.ymd;
    var dl = label(p.ymd, true, today);
    return {
      ymd: p.ymd, state: closed ? "closed" : "open",
      badge: closed ? "Sign-up closed " + dl : "SIGN UP BY " + dl.toUpperCase(),
      line: closed ? "Sign-up closed " + dl : "\u26a0\ufe0f SIGN UP BY " + dl
    };
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var CSS = ".hb-signup{display:inline-block;box-sizing:border-box;max-width:100%;margin:2px 0 8px;padding:6px 12px;border-radius:8px;" +
    "font-family:\"Nunito\",system-ui,sans-serif !important;font-weight:900;font-size:1rem;line-height:1.25;letter-spacing:.03em;" +
    "color:#fff !important;background:#c8102e;border:2px solid #8f0b20;box-shadow:0 1px 0 rgba(0,0,0,.08)}" +
    ".hb-signup.is-closed{background:#eef0f2;border-color:#c9ced4;color:#5b6470 !important;font-weight:800;box-shadow:none}" +
    ".popup .hb-signup,.leaflet-popup .hb-signup{font-size:.92rem;padding:5px 10px;margin:2px 0 6px}";
  function ensureCss() {
    if (typeof document === "undefined" || document.getElementById("hb-signup-css")) return;
    var s = document.createElement("style"); s.id = "hb-signup-css"; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  function badgeHtml(ev, now) {
    var i = info(ev, now);
    if (!i) return "";
    ensureCss();
    return '<p class="hb-signup' + (i.state === "closed" ? " is-closed" : "") + '" data-signup="' + i.state + '" data-deadline="' + i.ymd + '">' + esc(i.badge) + "</p>";
  }
  /* Lines for share text: one per upcoming event that states a deadline. */
  function shareLines(list, now) {
    var out = [];
    (list || []).forEach(function (ev) {
      var i = info(ev, now);
      if (i) out.push(i.line + " \u2013 " + (ev.title || "Event"));
    });
    return out;
  }

  window.HBSignup = { parse: parse, info: info, badgeHtml: badgeHtml, shareLines: shareLines, nyToday: nyToday };
})();
