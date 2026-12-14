/* Deals for the Holden Beach Family Map: one small shared helper used by the map (pin card, coupon view, Deals layer)
   and by the business owner page (live preview). Pure functions only: no network, no storage.
   A deal is { type, value, what, with, days, times, title, code, fine, end, photo }. */
(function () {
  "use strict";
  if (window.HBDeal) return;

  var TYPES = [
    { id: "pct", label: "% off" },
    { id: "amt", label: "$ off" },
    { id: "bogo", label: "Buy one, get one" },
    { id: "happy", label: "Happy hour" },
    { id: "free", label: "Free item with purchase" },
    { id: "code", label: "Coupon code" },
    { id: "custom", label: "Custom deal" }
  ];
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var REGISTER_LINE = "Show this code, deal or coupon at the register to get the discount.";

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function t(v) { return String(v == null ? "" : v).trim(); }

  function fmtDays(csv) {
    var on = {};
    t(csv).split(",").forEach(function (d) { d = t(d); if (DAYS.indexOf(d) >= 0) on[d] = 1; });
    var idx = DAYS.map(function (d, i) { return on[d] ? i : -1; }).filter(function (i) { return i >= 0; });
    if (!idx.length) return "";
    if (idx.length === 7) return "Every day";
    var runs = [], start = idx[0], prev = idx[0];
    for (var k = 1; k <= idx.length; k++) {
      if (k < idx.length && idx[k] === prev + 1) { prev = idx[k]; continue; }
      runs.push([start, prev]);
      start = idx[k]; prev = idx[k];
    }
    return runs.map(function (r) {
      if (r[0] === r[1]) return DAYS[r[0]];
      if (r[1] === r[0] + 1) return DAYS[r[0]] + " & " + DAYS[r[1]];
      return DAYS[r[0]] + "\u2013" + DAYS[r[1]];
    }).join(", ");
  }
  function clock(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); if (!m) return null;
    var h = +m[1], mi = +m[2];
    return { h12: (h % 12) || 12, mi: mi, ap: h >= 12 ? "PM" : "AM" };
  }
  function fmtTimes(range) {
    var p = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(t(range)); if (!p) return "";
    var a = clock(p[1]), b = clock(p[2]); if (!a || !b) return "";
    function s(c, withAp) { return c.h12 + (c.mi ? ":" + (c.mi < 10 ? "0" : "") + c.mi : "") + (withAp ? " " + c.ap : ""); }
    return s(a, a.ap !== b.ap) + "\u2013" + s(b, true);
  }
  function fmtEnd(end) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t(end)); if (!m) return "";
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }
  function todayET() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    catch (e) { var n = new Date(); return n.getFullYear() + "-" + ("0" + (n.getMonth() + 1)).slice(-2) + "-" + ("0" + n.getDate()).slice(-2); }
  }
  function money(v) { var s = t(v).replace(/^\$/, ""); return s ? "$" + s : ""; }

  /* { head, sub } for a deal, or null when the template isn't filled in enough to show. */
  function headline(d) {
    if (!d) return null;
    var what = t(d.what), w = t(d.with), title = t(d.title), head = "", sub = "";
    switch (t(d.type)) {
      case "pct": if (!t(d.value)) return null; head = t(d.value) + "% off" + (what ? " " + what : ""); break;
      case "amt": if (!t(d.value)) return null; head = money(d.value) + " off" + (what ? " " + what : ""); break;
      case "bogo": head = "Buy one, get one free"; sub = what; break;
      case "happy": {
        head = "Happy hour" + (what ? ": " + what : "");
        sub = [fmtDays(d.days), fmtTimes(d.times)].filter(Boolean).join(" \u00b7 ");
        if (!what && !sub) return null;
        break;
      }
      case "free": if (!what) return null; head = "Free " + what; sub = w ? "with purchase of " + w : "with purchase"; break;
      case "code": if (!t(d.code)) return null; head = title || "Coupon code"; break;
      case "custom": if (!title) return null; head = title; break;
      default: return null;
    }
    return { head: head, sub: sub };
  }
  function ended(d) { var e = t(d && d.end); return !!(e && /^\d{4}-\d{2}-\d{2}$/.test(e) && todayET() > e); }
  function active(d) { return !!headline(d) && !ended(d); }
  function validThrough(d) { var f = fmtEnd(d && d.end); return f ? "Valid through " + f : ""; }

  /* The coupon: the same markup on the map and in the owner's preview. */
  function couponHtml(d, bizName, opts) {
    opts = opts || {};
    var h = headline(d); if (!h) return "";
    var s = '<div class="hbd-coupon' + (opts.ghost ? " ghosted" : "") + '">';
    s += '<div class="hbd-kicker">Deal</div>';
    if (bizName) s += '<div class="hbd-biz">' + esc(bizName) + "</div>";
    s += '<div class="hbd-head">' + esc(h.head) + "</div>";
    if (h.sub) s += '<div class="hbd-sub">' + esc(h.sub) + "</div>";
    if (d.photo) s += '<img class="hbd-photo" src="' + esc(d.photo) + '" alt="">';
    if (t(d.code)) s += '<div class="hbd-code"><span>Coupon code</span><b>' + esc(t(d.code)) + "</b></div>";
    if (t(d.fine)) s += '<p class="hbd-fine">' + esc(t(d.fine)) + "</p>";
    var vt = validThrough(d);
    if (vt) s += '<p class="hbd-valid">' + esc(vt) + "</p>";
    s += '<p class="hbd-register">' + esc(REGISTER_LINE) + "</p></div>";
    return s;
  }

  window.HBDeal = { TYPES: TYPES, DAYS: DAYS, REGISTER_LINE: REGISTER_LINE, headline: headline, active: active, ended: ended,
    validThrough: validThrough, couponHtml: couponHtml, fmtDays: fmtDays, fmtTimes: fmtTimes, todayET: todayET, esc: esc };
})();
