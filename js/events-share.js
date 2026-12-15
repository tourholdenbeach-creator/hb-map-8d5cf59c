/* "Share upcoming events" on the events page (Keith, Dec 14 2026).
   Draws a branded 1080x1350 image on a canvas from the events the page already loaded, then shares it
   with navigator.share (image file + short text + link). Falls back to sharing/copying the text and link
   and offers "Download image". No new API, Worker or database. */
(function () {
  "use strict";
  var W = 1080, H = 1350;
  var PAGE = "https://holdenbeachfamilymap.com/events/";
  var PAGE_SHORT = "holdenbeachfamilymap.com/events";
  var TEAL = "#064e5c", CREAM = "#fffbf4", GOLD = "#e8b53e", INK = "#12304b", MUTED = "#4d6169";
  var box = document.getElementById("ev-share");
  var btn = document.getElementById("ev-share-btn");
  if (!box || !btn) return;
  var panel = document.getElementById("ev-share-panel");
  var preview = document.getElementById("ev-share-img");
  var dl = document.getElementById("ev-share-download");
  var msg = document.getElementById("ev-share-msg");
  var blobUrl = null, blob = null, building = null;

  function events() {
    var l = window.HBEventsUpcoming ? window.HBEventsUpcoming() : [];
    return (l || []).filter(function (e) { return e && e.title; });
  }
  function refreshButton() {
    var n = events().length;
    box.hidden = false;
    btn.disabled = !n;
    btn.textContent = n ? "Share upcoming events" : "No upcoming events right now";
  }
  window.addEventListener("hb-events-loaded", refreshButton);
  refreshButton();

  function loadImg(src) {
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
  }
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['72px "Lilita One"', '400 30px "Josefin Sans"', '700 30px "Josefin Sans"'].map(function (f) { return document.fonts.load(f).catch(function () {}); }));
  }
  function roundRect(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function fit(x, s, max) {
    s = String(s || "");
    if (x.measureText(s).width <= max) return s;
    while (s.length > 1 && x.measureText(s + "\u2026").width > max) s = s.slice(0, -1);
    return s.replace(/\s+$/, "") + "\u2026";
  }
  function wrap(x, s, max, lines) {
    var words = String(s || "").split(/\s+/), out = [], cur = "";
    words.forEach(function (w) {
      var t = cur ? cur + " " + w : w;
      if (x.measureText(t).width <= max) cur = t; else { if (cur) out.push(cur); cur = w; }
    });
    if (cur) out.push(cur);
    if (out.length > lines) { out = out.slice(0, lines); out[lines - 1] = fit(x, out[lines - 1] + " \u2026", max); }
    return out;
  }
  var L = function (s) { return s + 'px "Lilita One", "Arial Black", sans-serif'; };
  var J = function (w, s) { return w + " " + s + 'px "Josefin Sans", "Nunito", Arial, sans-serif'; };

  function draw(list) {
    return Promise.all([loadImg("../assets/family-mark.png"), fontsReady()]).then(function (r) {
      var logo = r[0];
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var x = c.getContext("2d");
      x.fillStyle = CREAM; x.fillRect(0, 0, W, H);
      /* header */
      x.fillStyle = TEAL; x.fillRect(0, 0, W, 250);
      x.fillStyle = GOLD; x.fillRect(0, 250, W, 12);
      x.save(); x.beginPath(); x.arc(140, 125, 86, 0, Math.PI * 2); x.fillStyle = CREAM; x.fill(); x.clip();
      x.drawImage(logo, 54, 39, 172, 172); x.restore();
      x.fillStyle = CREAM; x.font = L(74); x.fillText("The Holden Beach", 262, 118);
      x.fillText("Family Map", 262, 196);
      x.fillStyle = "#f2d27a"; x.font = J(700, 36); x.fillText("A Map for Every Generation", 264, 236 - 2 + 0);
      /* title */
      x.fillStyle = INK; x.font = L(66); x.fillText(fit(x, "Upcoming Holden Beach Events", 960), 64, 372);
      var top = 410, bottom = 1210;
      var n = Math.min(list.length, 8);
      /* Lay out rows at a given scale; title up to 2 lines, then date/time and place as shown on the page. */
      function layout(count, sc) {
        var rows = [], y = top;
        for (var i = 0; i < count; i++) {
          var ev = list[i];
          x.font = L(Math.round(48 * sc));
          var tl = wrap(x, ev.title || "Event", 860, 2);
          var pad = Math.round(22 * sc);
          var h = pad + tl.length * Math.round(54 * sc) + (ev.whenLabel ? Math.round(44 * sc) : 0) + (ev.location ? Math.round(40 * sc) : 0) + pad + Math.round(16 * sc);
          rows.push({ ev: ev, tl: tl, y: y, h: h, pad: pad });
          y += h;
        }
        return { rows: rows, end: y, scale: sc };
      }
      var lay = null;
      outer:
      for (var count = n; count >= 1; count--) {
        for (var sc = 1; sc >= 0.6; sc -= 0.05) { var t = layout(count, sc); if (t.end <= bottom) { lay = t; break outer; } }
      }
      var s = lay ? lay.scale : 1;
      (lay ? lay.rows : []).forEach(function (row, i) {
        var ev = row.ev, y = row.y, cardH = row.h - Math.round(16 * s);
        x.fillStyle = "#ffffff"; roundRect(x, 48, y, 984, cardH, 24); x.fill();
        x.strokeStyle = "#d5e1e6"; x.lineWidth = 3; x.stroke();
        x.fillStyle = TEAL; x.beginPath(); x.arc(104, y + cardH / 2, Math.round(30 * s), 0, Math.PI * 2); x.fill();
        x.fillStyle = CREAM; x.font = L(Math.round(34 * s)); x.textAlign = "center"; x.fillText(String(i + 1), 104, y + cardH / 2 + Math.round(12 * s)); x.textAlign = "left";
        var ty = y + row.pad + Math.round(42 * s);
        x.fillStyle = INK; x.font = L(Math.round(48 * s));
        row.tl.forEach(function (line) { x.fillText(line, 156, ty); ty += Math.round(54 * s); });
        ty -= Math.round(42 * s);
        if (ev.whenLabel) { ty += Math.round(42 * s); x.fillStyle = "#b5502f"; x.font = J(700, Math.round(34 * s)); x.fillText(fit(x, ev.whenLabel, 860), 156, ty); }
        if (ev.location) { ty += Math.round(40 * s); x.fillStyle = MUTED; x.font = J(400, Math.round(31 * s)); x.fillText(fit(x, ev.location, 860), 156, ty); }
      });
      var shown = lay ? lay.rows.length : 0;
      /* footer */
      x.fillStyle = TEAL; x.fillRect(0, 1232, W, 118);
      x.fillStyle = CREAM; x.font = L(46); x.fillText("See all events and specials", 64, 1290);
      x.fillStyle = "#f2d27a"; x.font = J(700, 38); x.fillText(PAGE_SHORT, 64, 1334);
      if (list.length > shown) { x.fillStyle = MUTED; x.font = J(700, 30); x.textAlign = "right"; x.fillText("+ " + (list.length - shown) + " more on the events page", 1016, 1226); x.textAlign = "left"; }
      return new Promise(function (res) { c.toBlob(function (b) { res(b); }, "image/png"); });
    });
  }

  function shareText() { return "Upcoming Holden Beach events \ud83c\udfd6\ufe0f"; }
  function say(t) { if (msg) msg.textContent = t; }

  function build() {
    if (building) return building;
    building = draw(events()).then(function (b) {
      blob = b;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      blobUrl = URL.createObjectURL(b);
      if (preview) { preview.src = blobUrl; preview.hidden = false; }
      if (dl) { dl.href = blobUrl; dl.download = "holden-beach-upcoming-events.png"; }
      return b;
    });
    building.catch(function () { building = null; });
    return building;
  }
  function fileOf(b) { return new File([b], "holden-beach-upcoming-events.png", { type: "image/png" }); }

  function fallbackShare() {
    var text = shareText(), data = { title: "Upcoming Holden Beach events", text: text, url: PAGE };
    if (navigator.share) {
      navigator.share(data).then(function () { say("Shared. You can also download the image below."); }, function () { say("Download the image below to share it."); });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + "\n" + PAGE).then(function () { say("Link copied. Download the image below to share it."); }, function () { say("Download the image below to share it."); });
    } else say("Download the image below to share it.");
  }

  btn.addEventListener("click", function () {
    if (!events().length) return;
    panel.hidden = false;
    say("Making your image\u2026");
    build().then(function (b) {
      var f = fileOf(b);
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], text: shareText(), url: PAGE, title: "Upcoming Holden Beach events" })
          .then(function () { say("Shared."); }, function (e) { if (e && e.name === "AbortError") say(""); else fallbackShare(); });
      } else fallbackShare();
    }, function () { say("Sorry, the image could not be made."); });
  });
  var close = document.getElementById("ev-share-close");
  if (close) close.addEventListener("click", function () { panel.hidden = true; btn.focus(); });
  /* for testing */
  window.HBEventsShareImage = function () { return build(); };
})();
