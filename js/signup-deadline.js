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
  function badgeHtml(ev, now, opts) {
    var i = info(ev, now);
    if (!i) return "";
    ensureCss();
    var plain = '<p class="hb-signup' + (i.state === "closed" ? " is-closed" : "") + '" data-signup="' + i.state + '" data-deadline="' + i.ymd + '">' + esc(i.badge) + "</p>";
    /* Pictures (share card) and closed sign-ups keep the plain badge. */
    if ((opts && opts.plain) || i.state !== "open" || typeof document === "undefined") return plain;
    var email = contactEmail(ev);
    if (!email) return plain;
    ensureBtnCss();
    var key = "su" + (++regN);
    registry[key] = { ev: ev, email: email };
    return '<span class="hb-signup-wrap"><button type="button" class="hb-signup hb-signup-btn" data-signup="open" data-deadline="' + i.ymd + '" data-su-key="' + key + '" aria-haspopup="dialog">' +
      esc(i.badge) + ' <span class="hb-signup-go">Tap to sign up \u203a</span></button></span>';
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


  /* ===== Sign-up button + email form (Keith, Dec 15 2026) =====
     If sign-up is open AND the event's own text lists a contact email, the red badge becomes a tappable button that opens a
     small form (name, how many, phone, note). "Open email to send" builds a mailto: to that email, which opens the visitor's
     own email app; they send it themselves. The site sends nothing and stores nothing. No Worker change. */
  var EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i;
  function contactEmail(ev) {
    var text = String((ev && ev.description) || "").replace(/\u00a0/g, " ");
    var all = text.match(new RegExp(EMAIL_RE.source, "gi")) || [];
    if (!all.length) return "";
    all = all.map(function (e) { return e.replace(/[.\s]+$/, ""); });
    /* Prefer an email that sits in the sign-up / RSVP sentence. */
    var p = parse(ev);
    if (p && all.length > 1) {
      var at = text.indexOf(p.phrase), end = at + p.phrase.length + 40;
      for (var i = 0; i < all.length; i++) { var k = text.indexOf(all[i]); if (k >= Math.max(0, at - 40) && k <= end) return all[i]; }
    }
    return all[0];
  }
  /* A phone number only if it is written in the text (10 digits, optional +1). */
  function contactPhone(ev) {
    var text = String((ev && ev.description) || "").replace(/\u00a0/g, " ").replace(new RegExp(EMAIL_RE.source, "gi"), " ");
    var m = /(?:\+?1[\s.-]?)?\(?\b(\d{3})\)?[\s.-]?(\d{3})[\s.-](\d{4})\b/.exec(text);
    return m ? { show: m[0].trim(), tel: "+1" + m[1] + m[2] + m[3] } : null;
  }
  var registry = {}, regN = 0;
  function fmtLong(ev) {
    var day = eventDay(ev);
    var d = "";
    try { d = new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); } catch (e) { d = day; }
    return d;
  }
  function fmtShort(ev) {
    var day = eventDay(ev);
    try { return new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }); } catch (e) { return day; }
  }
  function timeText(ev) {
    var w = String((ev && ev.whenLabel) || "");
    var k = w.indexOf("\u2022");
    if (ev && ev.allDay) return "";
    return k >= 0 ? w.slice(k + 1).trim() : "";
  }
  /* The event's own sign-up instructions: sentences of the description that mention RSVP / register / sign up / bring
     (and similar), in their original order and wording. Falls back to the whole description if nothing matches. */
  function instructions(ev) {
    var text = String((ev && ev.description) || "").replace(/\u00a0/g, " ").replace(/^Event:\s*\S+\s*/i, "").trim();
    if (!text) return "";
    var parts = [], buf = "";
    for (var k = 0; k < text.length; k++) {
      var ch = text.charAt(k), nx = text.charAt(k + 1);
      buf += ch;
      if (ch === "\n" || ch === "!" || ch === "?" || (ch === "." && (!nx || /\s/.test(nx)) && !/\b(?:a\.m|p\.m|mr|mrs|ms|st|dr)\.$/i.test(buf.trim()))) { if (buf.trim()) parts.push(buf.trim()); buf = ""; }
    }
    if (buf.trim()) parts.push(buf.trim());
    var kw = /rsvp|regist|sign[\s-]?up|bring|potluck|deadline|include|provide|let\s+(?:us|me)\s+know/i;
    var keep = parts.filter(function (x) { return kw.test(x.replace(new RegExp(EMAIL_RE.source, "gi"), " ")); });
    var out = (keep.length ? keep : parts).join(" ");
    return out.length > 600 ? out.slice(0, 597).replace(/\s+\S*$/, "") + "\u2026" : out;
  }
  /* Extra fields, rule-based on keywords in the event's own text (no AI). */
  var EXTRA_RULES = [
    { key: "bring", re: /potluck|bring(?:ing)?\s+(?:a\s+|your\s+)?(?:favorite\s+)?(?:dish|side|dessert|food|covered\s+dish|snack|appetizer)|what\s+you\s+plan\s+to\s+bring|covered[\s-]dish|dish\s+to\s+(?:share|pass)/i, label: "I'll be bringing:", ph: "a side dish or dessert" },
    { key: "ages", re: /\bages?\b|\bchildren\b|\bkids?\b|\byouth\b/i, label: "Ages of children", ph: "Like 5 and 8" },
    { key: "shirt", re: /t[\s-]?shirt\s+size|shirt\s+size/i, label: "Shirt size", ph: "Like M or Youth L" },
    { key: "team", re: /\bteams?\b/i, label: "Team name", ph: "" },
    { key: "pet", re: /\bdogs?\b|\bpets?\b|\bpup(?:py|pies|s)?\b/i, label: "Pet name", ph: "" }
  ];
  function extraFields(ev) {
    var text = (String((ev && ev.title) || "") + " " + String((ev && ev.description) || "")).replace(/\u00a0/g, " ");
    return EXTRA_RULES.filter(function (r) { return r.re.test(text); });
  }
  function startTime(ev) {
    var t = timeText(ev);
    if (!t) return "";
    var m = /^(\d{1,2}(?::\d{2})?)\s*(AM|PM)?\s*[\u2013-]\s*\d{1,2}(?::\d{2})?\s*(AM|PM)/i.exec(t);
    if (m) return m[1] + " " + (m[2] || m[3]).toUpperCase();
    return t;
  }

  /* Body layout (Keith, Dec 15 2026, after testing in Outlook on Android): the sign-up details first with the name at the top,
     then the greeting sentence, the note, and "Thanks!" signed with the name. Blank optional lines are skipped. */
  function buildMailto(ev, email, f) {
    var title = (ev && ev.title) || "Event";
    var subject = "Sign-up: " + title + " \u2013 " + fmtShort(ev);
    var st = startTime(ev);
    var n = parseInt(f.count, 10) || 1;
    var body = [];
    if (f.name) body.push("Name: " + f.name);
    body.push("Number attending: " + n);
    var bring = "", others = [];
    (f.extras || []).forEach(function (x) {
      if (!x.value) return;
      if (x.key === "bring") bring = x.value.replace(/^i(?:'ll| will)\s+be\s+bringing\s+/i, "").replace(/\.$/, "");
      else others.push(x.label.replace(/:$/, "") + ": " + x.value);
    });
    if (bring) body.push("Bringing: " + bring);
    if (f.phone) body.push("Phone: " + f.phone);
    others.forEach(function (x) { body.push(x); });
    body.push("");
    body.push("Hi, I would like to sign up for the " + title + " on " + fmtShort(ev) + (st ? " at " + st : "") + (ev && ev.location ? " at " + ev.location : "") + ".");
    if (f.note) body.push(f.note);
    body.push("", "Thanks!");
    if (f.name) body.push(f.name);
    body.push("", "(Sent from The Holden Beach Family Map \u2013 holdenbeachfamilymap.com)");
    var bodyText = body.join("\n");
    var href = "mailto:" + email + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(bodyText).replace(/%0A/g, "%0D%0A");
    return { href: href, subject: subject, body: bodyText, to: email };
  }

  var BTN_CSS = ".hb-signup-wrap{display:block;margin:2px 0 8px}" +
    "button.hb-signup-btn{display:flex;width:100%;justify-content:space-between;align-items:center;gap:8px;cursor:pointer;text-align:left;box-shadow:0 3px 0 #8f0b20,0 4px 8px rgba(0,0,0,.15);margin:0}" +
    "button.hb-signup-btn .hb-signup-go{font-weight:800;font-size:.82em;background:rgba(255,255,255,.22);border-radius:999px;padding:2px 8px;letter-spacing:0;white-space:nowrap}" +
    "button.hb-signup-btn:active{transform:translateY(2px);box-shadow:0 1px 0 #8f0b20}" +
    ".hb-signup-wrap .hb-signup{margin:0}" +
    ".hb-su-ov{position:fixed;inset:0;z-index:100000;background:rgba(8,21,40,.6);display:flex;align-items:flex-end;justify-content:center;font-family:\"Nunito\",system-ui,sans-serif}" +
    ".hb-su-ov[hidden]{display:none}" +
    ".hb-su-sheet{box-sizing:border-box;width:100%;max-width:460px;max-height:92vh;overflow:auto;background:#fff;border-radius:18px 18px 0 0;padding:18px 18px 22px;color:#12304b;box-shadow:0 -6px 24px rgba(0,0,0,.25)}" +
    "@media (min-width:600px){.hb-su-ov{align-items:center}.hb-su-sheet{border-radius:18px}}" +
    ".hb-su-sheet h2{margin:0 28px 4px 0;font-family:\"Nunito\",sans-serif !important;font-size:1.25rem;font-weight:900;color:#0b3a4a}" +
    ".hb-su-sheet .hb-su-sub{margin:0 0 10px;font-size:.92rem;color:#46505f;font-weight:700}" +
    ".hb-su-sheet .hb-su-x{position:absolute;right:12px;top:10px;border:0;background:#eef0f2;border-radius:50%;width:36px;height:36px;font-size:1.4rem;line-height:1;cursor:pointer;color:#12304b}" +
    ".hb-su-sheet{position:relative}" +
    ".hb-su-sheet label{display:block;font-weight:800;font-size:.9rem;margin:10px 0 4px}" +
    ".hb-su-sheet label .opt{font-weight:700;color:#6b7280;font-size:.8rem}" +
    ".hb-su-sheet input,.hb-su-sheet textarea{box-sizing:border-box;width:100%;font-family:\"Nunito\",sans-serif;font-size:16px;padding:10px 12px;border:2px solid #d6dbe0;border-radius:10px;color:#12304b;background:#fff}" +
    ".hb-su-sheet input:focus,.hb-su-sheet textarea:focus{outline:none;border-color:#0b6b7a}" +
    ".hb-su-two{display:flex;gap:10px}.hb-su-two>div{flex:1;min-width:0}" +
    ".hb-su-err{color:#c8102e;font-weight:800;font-size:.9rem;margin:8px 0 0;min-height:1.1em}" +
    ".hb-su-send{display:block;box-sizing:border-box;width:100%;margin:8px 0 0;padding:13px 14px;border-radius:12px;background:#c8102e;border:2px solid #8f0b20;color:#fff !important;font-family:\"Nunito\",sans-serif;font-weight:900;font-size:1.05rem;text-align:center;text-decoration:none;cursor:pointer}" +
    ".hb-su-send[aria-disabled=true]{opacity:.55}" +
    ".hb-su-note{font-size:.82rem;color:#46505f;margin:8px 0 0;text-align:center}" +
    ".hb-su-copy{display:block;width:100%;margin:12px 0 0;padding:10px;border-radius:10px;border:2px solid #0b6b7a;background:#fff;color:#0b6b7a;font-family:\"Nunito\",sans-serif;font-weight:800;font-size:.95rem;cursor:pointer}" +
    ".hb-su-copy small{display:block;font-weight:700;color:#46505f;font-size:.8rem;margin-top:2px;word-break:break-all}" +
    ".hb-su-call{display:block;text-align:center;margin:10px 0 0;font-weight:800;color:#0b6b7a}" +
    ".hb-su-instr{background:#fff8ec;border:1px solid #ecdcbd;border-left:5px solid #c8102e;border-radius:10px;padding:8px 12px;margin:6px 0 4px}" +
    ".hb-su-instr[hidden]{display:none}" +
    ".hb-su-instr p{margin:0;font-size:.9rem;line-height:1.4}.hb-su-instr .hb-su-instr-text{color:#12304b}" +
    ".hb-su-instr .hb-su-instr-ask{margin-top:6px;font-weight:800;color:#8f0b20}";
  function ensureBtnCss() {
    ensureCss();
    if (document.getElementById("hb-signup-btn-css")) return;
    var s = document.createElement("style"); s.id = "hb-signup-btn-css"; s.textContent = BTN_CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  var sheet = null, current = null, lastFocus = null;
  function ensureSheet() {
    if (sheet) return sheet;
    sheet = document.createElement("div");
    sheet.className = "hb-su-ov"; sheet.hidden = true;
    sheet.innerHTML = '<div class="hb-su-sheet" role="dialog" aria-modal="true" aria-labelledby="hb-su-title">' +
      '<button type="button" class="hb-su-x" aria-label="Close">\u00d7</button>' +
      '<h2 id="hb-su-title">Sign up</h2><p class="hb-su-sub"></p>' +
      '<div class="hb-su-instr" hidden><p class="hb-su-instr-text"></p><p class="hb-su-instr-ask">Please include the information requested in the event notice.</p></div>' +
      '<form novalidate>' +
      '<label for="hb-su-name">Your name</label><input id="hb-su-name" type="text" autocomplete="name" required>' +
      '<div class="hb-su-two"><div><label for="hb-su-count">How many people</label><input id="hb-su-count" type="number" inputmode="numeric" min="1" max="99" step="1" value="1"></div>' +
      '<div><label for="hb-su-phone">Phone <span class="opt">optional</span></label><input id="hb-su-phone" type="tel" autocomplete="tel"></div></div>' +
      '<div class="hb-su-extras"></div>' +
      '<label for="hb-su-note">Note <span class="opt">optional</span></label><textarea id="hb-su-note" rows="2" placeholder="Anything else the host asked for"></textarea>' +
      '<p class="hb-su-err" role="alert"></p>' +
      '<a class="hb-su-send" href="#" aria-disabled="true">Open email to send</a>' +
      '<p class="hb-su-note">This opens your own email app with the message filled in. You press Send there. Nothing is sent or saved by this site.</p>' +
      '<button type="button" class="hb-su-copy">Copy email address<small></small></button>' +
      '</form><a class="hb-su-call" hidden></a></div>';
    document.body.appendChild(sheet);
    var form = sheet.querySelector("form");
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    form.addEventListener("input", updateSend);
    sheet.querySelector(".hb-su-x").addEventListener("click", closeSheet);
    sheet.addEventListener("click", function (e) { if (e.target === sheet) closeSheet(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && sheet && !sheet.hidden) closeSheet(); });
    sheet.querySelector(".hb-su-send").addEventListener("click", function (e) {
      var f = fields();
      if (!f.name) { e.preventDefault(); sheet.querySelector(".hb-su-err").textContent = "Please type your name."; sheet.querySelector("#hb-su-name").focus(); return; }
      /* let the mailto: open the visitor's email app */
      setTimeout(closeSheet, 800);
    });
    sheet.querySelector(".hb-su-copy").addEventListener("click", function () {
      if (!current) return;
      var em = current.email, btn = sheet.querySelector(".hb-su-copy");
      function done(ok) { btn.firstChild.nodeValue = ok ? "Email address copied " : "Copy this email address: "; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(em).then(function () { done(true); }, function () { done(legacyCopy(em)); });
      else done(legacyCopy(em));
    });
    return sheet;
  }
  function legacyCopy(t) {
    try { var ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); var ok = document.execCommand("copy"); document.body.removeChild(ta); return ok; } catch (e) { return false; }
  }
  function fields() {
    var n = parseInt(sheet.querySelector("#hb-su-count").value, 10);
    var extras = [];
    sheet.querySelectorAll(".hb-su-extras [data-extra]").forEach(function (el) {
      extras.push({ key: el.getAttribute("data-extra"), label: el.getAttribute("data-label"), value: el.value.trim() });
    });
    return {
      name: sheet.querySelector("#hb-su-name").value.trim(),
      count: (n >= 1 ? String(n) : "1"),
      phone: sheet.querySelector("#hb-su-phone").value.trim(),
      note: sheet.querySelector("#hb-su-note").value.trim(),
      extras: extras
    };
  }
  function updateSend() {
    if (!current) return;
    var f = fields(), a = sheet.querySelector(".hb-su-send");
    var m = buildMailto(current.ev, current.email, f);
    a.setAttribute("href", m.href);
    a.setAttribute("aria-disabled", f.name ? "false" : "true");
    sheet.querySelector(".hb-su-err").textContent = "";
    sheet._lastMailto = m;
  }
  function openSheet(key) {
    var r = registry[key];
    if (!r) return;
    ensureBtnCss(); ensureSheet();
    current = r; lastFocus = document.activeElement;
    sheet.querySelector("#hb-su-title").textContent = "Sign up: " + (r.ev.title || "Event");
    var sub = [r.ev.whenLabel || fmtShort(r.ev), r.ev.location || ""].filter(Boolean).join(" \u00b7 ");
    var i = info(r.ev);
    sheet.querySelector(".hb-su-sub").textContent = sub + (i ? " \u00b7 Sign up by " + label(i.ymd, true, nyToday()) : "");
    sheet.querySelector("#hb-su-name").value = "";
    sheet.querySelector("#hb-su-count").value = "1";
    sheet.querySelector("#hb-su-phone").value = "";
    sheet.querySelector("#hb-su-note").value = "";
    var ins = instructions(r.ev), ib = sheet.querySelector(".hb-su-instr");
    ib.hidden = !ins;
    ib.querySelector(".hb-su-instr-text").textContent = ins;
    sheet.querySelector(".hb-su-extras").innerHTML = extraFields(r.ev).map(function (x) {
      var id = "hb-su-x-" + x.key;
      return '<label for="' + id + '">' + esc(x.label) + ' <span class="opt">optional</span></label><input id="' + id + '" type="text" data-extra="' + x.key + '" data-label="' + esc(x.label) + '"' + (x.ph ? ' placeholder="' + esc(x.ph) + '"' : "") + ">";
    }).join("");
    var cp = sheet.querySelector(".hb-su-copy");
    cp.firstChild.nodeValue = "Copy email address";
    cp.querySelector("small").textContent = r.email;
    var call = sheet.querySelector(".hb-su-call");
    var ph = contactPhone(r.ev);
    call.hidden = !ph;
    if (ph) { call.href = "tel:" + ph.tel; call.textContent = "Or call " + ph.show; }
    updateSend();
    sheet.hidden = false;
    try { sheet.querySelector("#hb-su-name").focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function closeSheet() {
    if (!sheet) return;
    sheet.hidden = true; current = null;
    try { if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  if (typeof document !== "undefined") {
    /* Map pop-ups: Leaflet turns taps inside a pop-up into mouse clicks on touch screens in its own way, so also listen for
       pointerup / touchend, and open the form only once per tap. */
    var lastOpen = 0;
    function onTap(e) {
      var b = e.target && e.target.closest ? e.target.closest("button.hb-signup-btn") : null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var now = Date.now();
      if (now - lastOpen < 700) return;
      lastOpen = now;
      openSheet(b.getAttribute("data-su-key"));
    }
    document.addEventListener("click", onTap, true);
    document.addEventListener("touchend", onTap, true);
    document.addEventListener("pointerup", function (e) { if (e.pointerType && e.pointerType !== "mouse") onTap(e); }, true);
  }

  window.HBSignup = { parse: parse, info: info, badgeHtml: badgeHtml, shareLines: shareLines, nyToday: nyToday, contactEmail: contactEmail, buildMailto: buildMailto, instructions: instructions, extraFields: extraFields };
})();
