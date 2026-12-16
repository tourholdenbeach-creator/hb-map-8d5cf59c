/* Trip postcards on /plan/ (Keith approved, Dec 15 2026).
   "Share your trip postcard" in the Share with family area: pick a style (B Family Adventure is the default,
   A Vacation Postcard and C Map Edition are alternates), see a live preview, then share the PNG.
   Each style is one fixed background template (exported from the approved v3 mockups, headlines included).
   Only the per-trip words are drawn here, the same way make_v3.py draws them: trip name (fallback "Our Family"),
   dates (or "Summer <year>"), the year on A's postmark, and C's heart pin only when the shared link includes the rental.
   Templates and the Nunito 900 font load only when the postcard panel is opened. Everything runs in the browser. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var STYLE_KEY = "hb-plan-postcard-style-v1";
  var STYLES = { B: "Family Adventure", A: "Vacation Postcard", C: "Map Edition" };
  var W = 1200, H = 630;
  /* brand colors (advertise/assets/site.css) */
  var TEAL = "#13808a", TEAL_D = "#0d5f68", NAVY = "#12304b", CORAL = "#e2694f", GOLD = "#e8b53e", WHITE = "#ffffff";
  var LIL = '"Lilita One", sans-serif', NUN = '"Nunito Postcard", "Nunito", sans-serif';
  var DIR = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^\/]*$/, "") + "postcard/" : "postcard/";
  })();

  /* ---------- trip data (read the same way plan.js does) ---------- */
  function cleanName(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60); }
  function tripName() {
    try {
      if (window.HBTogether && window.HBTogether.active && window.HBTogether.active()) return cleanName(window.HBTogether.name());
      var q = new URLSearchParams(location.search);
      if (document.body.classList.contains("sv-on")) return cleanName(q.get("tn") || "");
      return cleanName(localStorage.getItem("hb-plan-name-v1") || "");
    } catch (e) { return ""; }
  }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s + "T12:00:00Z")); }
  function tripDates() {
    var q; try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    var from = q.get("from") || "", to = q.get("to") || "";
    if (!isDay(from) && !isDay(to)) return null;
    if (!isDay(from)) from = to;
    if (!isDay(to)) to = from;
    if (to < from) { var x = from; from = to; to = x; }
    return { from: from, to: to };
  }
  function longDay(d, withMonth, withYear) {
    var dt = new Date(d + "T12:00:00Z"), o = { timeZone: "UTC", day: "numeric" };
    if (withMonth) o.month = "long";
    if (withYear) o.year = "numeric";
    return dt.toLocaleDateString("en-US", o);
  }
  /* Same wording as the approved mockups: "June 12\u201319, 2027", "June 26 \u2013 July 3, 2027" */
  function datesText(t) {
    if (!t) return "";
    if (t.from === t.to) return longDay(t.from, true, true);
    if (t.from.slice(0, 4) !== t.to.slice(0, 4)) return longDay(t.from, true, true) + " \u2013 " + longDay(t.to, true, true);
    if (t.from.slice(0, 7) === t.to.slice(0, 7)) return longDay(t.from, true, false) + "\u2013" + longDay(t.to, false, false) + ", " + t.to.slice(0, 4);
    return longDay(t.from, true, false) + " \u2013 " + longDay(t.to, true, false) + ", " + t.to.slice(0, 4);
  }
  function hasRental() {
    try {
      var q = new URLSearchParams(location.search), r = (q.get("r") || "").split(",");
      if (r.length === 2 && r[0] !== "" && r[1] !== "" && isFinite(Number(r[0])) && isFinite(Number(r[1]))) return true;
      var o = JSON.parse(localStorage.getItem("hb-rental-v1") || "null");
      return !!(o && isFinite(Number(o.lat)) && isFinite(Number(o.lng)) && o.lat !== null && o.lng !== null);
    } catch (e) { return false; }
  }
  function rentalIncluded() { var c = $("plan-include"); return (!c || c.checked) && hasRental(); }
  /* People who see the postcard on social media can't tap the picture, so the text also tells them where to plan their own trip. No utm tags. */
  var PLAN_OWN = "Plan your family's beach trip like this family \ud83d\udc49 holdenbeachfamilymap.com/plan";
  function shareText() {
    /* Keith, Dec 16 2026: "<trip name> \u2013 <dates>", with the postcard's own fallbacks "Our Family" / "Summer 2027". */
    var t = tripDates();
    return (tripName() || "Our Family") + " \u2013 " + (t ? datesText(t) : "Summer 2027") + " \ud83c\udfd6\ufe0f\n" + PLAN_OWN;
  }

  /* ---------- assets, loaded on first open ---------- */
  var imgs = {}, fontsReady = null;
  function loadImage(key, file) {
    if (imgs[key]) return imgs[key];
    imgs[key] = new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { imgs[key] = null; reject(new Error("template " + file)); };
      im.src = DIR + file;
    });
    return imgs[key];
  }
  function palette() { try { return window.HBColors ? window.HBColors.id() : "current"; } catch (e) { return "current"; } }
  function templateFor(style) {
    if (style === "A") return loadImage("A", "postcard-a.webp");
    if (style === "B") return loadImage("B", "postcard-b.webp");
    var p = palette();
    if (p === "sunny" || p === "nautical" || p === "beachday") return loadImage("C-" + p, "postcard-c-" + p + ".webp");
    return loadImage("C", "postcard-c.webp");
  }
  function loadFonts() {
    if (fontsReady) return fontsReady;
    fontsReady = (async function () {
      try {
        if (![].some.call(document.fonts, function (f) { return f.family.replace(/"/g, "") === "Nunito Postcard"; })) {
          var ff = new FontFace("Nunito Postcard", 'url("' + DIR + 'nunito-900.woff") format("woff")', { weight: "900" });
          document.fonts.add(await ff.load());
        }
        await Promise.all([document.fonts.load('60px "Lilita One"'), document.fonts.load('900 28px "Nunito Postcard"')]);
      } catch (e) { /* draw with whatever is available */ }
    })();
    return fontsReady;
  }

  /* ---------- drawing helpers that match Pillow ---------- */
  /* Pillow's ascender/descender per size (index = size - 1), used by its text anchors */
  var LIL_M = [[1,1],[2,1],[3,1],[4,1],[5,2],[6,2],[7,2],[8,2],[9,2],[10,3],[11,3],[12,3],[12,3],[13,4],[14,4],[15,4],[16,4],[17,4],[18,5],[19,5],[20,5],[21,5],[22,6],[23,6],[24,6],[24,6],[25,6],[26,7],[27,7],[28,7],[29,7],[30,8],[31,8],[32,8],[33,8],[34,8],[35,9],[36,9],[36,9],[37,9],[38,10],[39,10],[40,10],[41,10],[42,10],[43,11],[44,11],[45,11],[46,11],[47,11],[48,12],[48,12],[49,12],[50,12],[51,13],[52,13],[53,13],[54,13],[55,13],[56,14],[57,14],[58,14],[59,14],[60,15],[60,15],[61,15],[62,15],[63,15],[64,16],[65,16],[66,16],[67,16],[68,17],[69,17],[70,17],[71,17],[72,17],[72,18],[73,18],[74,18],[75,18],[76,19],[77,19],[78,19],[79,19],[80,19],[81,20],[82,20],[83,20],[84,20],[84,21],[85,21],[86,21],[87,21],[88,21],[89,22],[90,22],[91,22],[92,22],[93,22]];
  var NUN_M = [[2,1],[3,1],[4,2],[5,2],[6,2],[7,3],[8,3],[9,3],[10,4],[11,4],[12,4],[13,5],[14,5],[15,5],[16,6],[17,6],[18,6],[19,7],[20,7],[21,8],[22,8],[23,8],[24,9],[25,9],[26,9],[27,10],[28,10],[29,10],[30,11],[31,11],[32,11],[33,12]];
  function lilMetrics(s) { return LIL_M[Math.min(Math.max(s, 1), 100) - 1]; }
  function nunMetrics(s) { return NUN_M[s - 1] || [s + 1, Math.round(s * 0.362)]; }
  function setFont(ctx, kind, size) { ctx.font = (kind === "nun" ? "900 " : "") + size + "px " + (kind === "nun" ? NUN : LIL); }
  /* width Pillow uses for fitting and pill sizes: the glyph bounding box width */
  var mctx = null;
  function tw(kind, size, t) {
    if (!mctx) mctx = document.createElement("canvas").getContext("2d");
    setFont(mctx, kind, size);
    var m = mctx.measureText(t);
    var l = m.actualBoundingBoxLeft || 0, r = m.actualBoundingBoxRight || m.width;
    return Math.max(m.width, l + r) > 0 ? Math.round(l + r) : m.width;
  }
  function fit(kind, t, maxw, hi, lo) {
    for (var s = hi; s >= lo; s--) if (tw(kind, s, t) <= maxw) return s;
    return lo;
  }
  function baseline(kind, size, anchor, y) {
    var m = kind === "nun" ? nunMetrics(size) : lilMetrics(size);
    if (anchor === "la") return y + m[0];
    return y + (m[0] - m[1]) / 2; /* mm */
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function pill(ctx, box, r, fill, shadow) {
    ctx.save();
    if (shadow) { ctx.shadowColor = "rgba(0,0,0," + (shadow[3] / 255) + ")"; ctx.shadowBlur = shadow[2] * 2; ctx.shadowOffsetX = shadow[0]; ctx.shadowOffsetY = shadow[1]; }
    ctx.fillStyle = fill;
    roundRect(ctx, box[0], box[1], box[2] - box[0], box[3] - box[1], r);
    ctx.fill();
    ctx.restore();
  }
  /* text(base, (x,y), t, font, fill, anchor, stroke, sfill, shadow) */
  function text(ctx, x, y, t, kind, size, fill, anchor, stroke, sfill, shadow) {
    setFont(ctx, kind, size);
    ctx.textAlign = anchor === "mm" ? "center" : "left";
    ctx.textBaseline = "alphabetic";
    var by = baseline(kind, size, anchor, y);
    ctx.save();
    ctx.lineJoin = "round";
    if (shadow) {
      /* shadow of the stroked text, on its own layer */
      var lay = document.createElement("canvas"); lay.width = W; lay.height = H;
      var lc = lay.getContext("2d");
      setFont(lc, kind, size); lc.textAlign = ctx.textAlign; lc.textBaseline = "alphabetic"; lc.lineJoin = "round";
      lc.fillStyle = "#000"; lc.strokeStyle = "#000"; lc.lineWidth = stroke * 2;
      if (stroke) lc.strokeText(t, x, by);
      lc.fillText(t, x, by);
      ctx.shadowColor = "rgba(0,0,0," + (shadow[3] / 255) + ")"; ctx.shadowBlur = shadow[2] * 2;
      ctx.drawImage(lay, shadow[0], shadow[1]);
      ctx.restore(); ctx.save(); ctx.lineJoin = "round";
    }
    if (stroke) { ctx.strokeStyle = sfill; ctx.lineWidth = stroke * 2; ctx.strokeText(t, x, by); }
    ctx.fillStyle = fill; ctx.fillText(t, x, by);
    ctx.restore();
  }

  function heartPin(ctx, cx, tipy) {
    var R = 46, cy = tipy - 95, i;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255," + (70 / 255) + ")"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(cx, tipy, 70, 70 * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255," + (110 / 255) + ")";
    ctx.beginPath(); ctx.ellipse(cx, tipy, 50, 50 * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0," + (120 / 255) + ")"; ctx.shadowBlur = 10;
    ctx.fillStyle = "rgba(0,0,0," + (120 / 255) + ")";
    ctx.beginPath(); ctx.ellipse(cx, tipy, 26, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    var lay = document.createElement("canvas"); lay.width = W; lay.height = H;
    var d = lay.getContext("2d");
    d.fillStyle = CORAL;
    d.beginPath(); d.moveTo(cx - R * 0.78, cy + R * 0.62); d.lineTo(cx + R * 0.78, cy + R * 0.62); d.lineTo(cx, tipy); d.closePath(); d.fill();
    d.beginPath(); d.arc(cx, cy, R, 0, Math.PI * 2); d.fill();
    d.strokeStyle = WHITE; d.lineWidth = 5;
    d.beginPath(); d.arc(cx, cy, R, 0, Math.PI * 2); d.stroke();
    d.lineJoin = "miter";
    d.beginPath(); d.moveTo(cx - R * 0.78, cy + R * 0.62); d.lineTo(cx, tipy); d.lineTo(cx + R * 0.78, cy + R * 0.62); d.stroke();
    var hs = R * 0.55;
    d.fillStyle = WHITE;
    d.beginPath(); d.ellipse(cx - hs / 2, cy - hs * 0.275, hs / 2, hs * 0.475, 0, 0, Math.PI * 2); d.fill();
    d.beginPath(); d.ellipse(cx + hs / 2, cy - hs * 0.275, hs / 2, hs * 0.475, 0, 0, Math.PI * 2); d.fill();
    d.beginPath(); d.moveTo(cx - hs * 0.97, cy - hs * 0.15); d.lineTo(cx + hs * 0.97, cy - hs * 0.15); d.lineTo(cx, cy + hs * 0.95); d.closePath(); d.fill();
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0," + (120 / 255) + ")"; ctx.shadowBlur = 12; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 6;
    ctx.drawImage(lay, 0, 0);
    ctx.restore();
  }

  /* ---------- the three styles ---------- */
  function drawA(ctx, fam, year, sub) {
    var ff = fit("lil", fam, 600, 70, 30), yfam = 362;
    text(ctx, 98, yfam, fam, "lil", ff, NAVY, "la", 5, WHITE, [3, 4, 3, 120]);
    var sw = tw("nun", 32, sub) + 44, ytag = yfam + ff + 16;
    pill(ctx, [98, ytag, 98 + sw, ytag + 52], 26, TEAL, [0, 4, 6, 90]);
    text(ctx, 98 + sw / 2, ytag + 26, sub, "nun", 32, WHITE, "mm");
    /* year inside the postmark, which is rotated -8 degrees */
    var th = 8 * Math.PI / 180, rx = -40, ry = -12;
    var px = 808 + 110 + rx * Math.cos(th) - ry * Math.sin(th);
    var py = 408 + 70 + rx * Math.sin(th) + ry * Math.cos(th);
    ctx.save();
    ctx.translate(px, py); ctx.rotate(-th);
    text(ctx, 0, 0, String(year), "lil", 30, "rgba(18,48,75," + (150 / 255) + ")", "mm");
    ctx.restore();
  }
  function drawB(ctx, fam, year, sub) {
    var x = 72, LEFTW = 400;
    var ff = fit("lil", fam, LEFTW, 60, 28);
    var y = 124 + 92 + 34;
    if (ff >= 44) {
      text(ctx, x, y, fam, "lil", ff, TEAL_D, "la", 4, WHITE);
      y += ff + 16;
    } else {
      var words = fam.split(/\s+/), best = null;
      for (var i = 1; i < words.length; i++) {
        var l1 = words.slice(0, i).join(" "), l2 = words.slice(i).join(" ");
        var longer = tw("lil", 50, l1) >= tw("lil", 50, l2) ? l1 : l2;
        var f2 = fit("lil", longer, LEFTW, 52, 26);
        var sc = [f2, -Math.abs(tw("lil", f2, l1) - tw("lil", f2, l2))];
        if (!best || sc[0] > best.sc[0] || (sc[0] === best.sc[0] && sc[1] > best.sc[1])) best = { l1: l1, l2: l2, f2: f2, sc: sc };
      }
      if (!best) { var f1 = fit("lil", fam, LEFTW, 52, 14); best = { l1: fam, l2: "", f2: f1 }; }
      text(ctx, x, y, best.l1, "lil", best.f2, TEAL_D, "la", 4, WHITE);
      y += best.f2 + 6;
      if (best.l2) text(ctx, x, y, best.l2, "lil", best.f2, TEAL_D, "la", 4, WHITE);
      y += best.f2 + 16;
    }
    var sw = tw("nun", 28, sub) + 40;
    pill(ctx, [x, y, x + sw, y + 48], 24, NAVY, [0, 4, 6, 90]);
    text(ctx, x + sw / 2, y + 24, sub, "nun", 28, WHITE, "mm");
  }
  function drawC(ctx, fam, year, sub, pin) {
    if (pin) heartPin(ctx, 640, 368);
    var ff = fit("lil", fam, 470, 56, 26);
    var bw = Math.max(tw("lil", ff, fam), tw("nun", 28, sub)) + 60;
    pill(ctx, [80, 440, 80 + bw, 440 + ff + 84], 22, "rgba(18,48,75," + (240 / 255) + ")", [0, 6, 10, 120]);
    text(ctx, 110, 458, fam, "lil", ff, WHITE, "la");
    text(ctx, 110, 458 + ff + 14, sub, "nun", 28, GOLD, "la");
  }

  async function render(canvas, style, over) {
    var img = await templateFor(style);
    await loadFonts();
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, W, H);
    var t = over ? over.t : tripDates();
    var year = t ? Number(t.from.slice(0, 4)) : 2027;
    var sub = t ? datesText(t) : "Summer " + year;
    var fam = (over ? over.fam : tripName()) || "Our Family";
    if (style === "A") drawA(ctx, fam, year, sub);
    else if (style === "C") drawC(ctx, fam, year, sub, rentalIncluded());
    else drawB(ctx, fam, year, sub);
    return canvas;
  }

  /* ---------- UI ---------- */
  function savedStyle() { try { var s = localStorage.getItem(STYLE_KEY); return STYLES[s] ? s : "B"; } catch (e) { return "B"; } }
  function saveStyle(s) { try { localStorage.setItem(STYLE_KEY, s); } catch (e) { /* private mode */ } }
  var style = "B", built = false, seq = 0;

  function build() {
    if (built) return;
    built = true;
    var box = $("plan-share-box"); if (!box) return;
    style = savedStyle();
    var wrap = document.createElement("div");
    wrap.className = "pc-wrap"; wrap.id = "pc-wrap";
    wrap.innerHTML =
      '<button type="button" class="pc-toggle" id="pc-toggle" aria-expanded="false" aria-controls="pc-panel">Share your trip postcard</button>' +
      '<div class="pc-panel" id="pc-panel" hidden>' +
      '<div class="pc-styles" role="radiogroup" aria-label="Postcard style">' +
      ["B", "A", "C"].map(function (s) {
        return '<button type="button" class="pc-style" role="radio" data-style="' + s + '" aria-checked="false"><b>' + s + '</b> ' + STYLES[s] + "</button>";
      }).join("") +
      "</div>" +
      '<canvas class="pc-canvas" id="pc-canvas" width="1200" height="630" role="img" aria-label="Preview of your trip postcard"></canvas>' +
      '<p class="pc-status" id="pc-status" role="status"></p>' +
      '<div class="plan-actions pc-actions"><button type="button" class="plan-show" id="pc-share">Share postcard</button></div>' +
      "</div>";
    box.appendChild(wrap);
    $("pc-toggle").addEventListener("click", function () {
      var p = $("pc-panel"), open = p.hidden;
      p.hidden = !open;
      $("pc-toggle").setAttribute("aria-expanded", open ? "true" : "false");
      if (open) update();
    });
    wrap.querySelectorAll(".pc-style").forEach(function (b) {
      b.addEventListener("click", function () { style = b.getAttribute("data-style"); saveStyle(style); update(); });
    });
    $("pc-share").addEventListener("click", share);
    ["plan-trip-name", "plan-include"].forEach(function (id) {
      var el = $(id); if (el) { el.addEventListener("input", refreshIfOpen); el.addEventListener("change", refreshIfOpen); }
    });
  }
  function refreshIfOpen() { var p = $("pc-panel"); if (p && !p.hidden) update(); }
  function update() {
    var my = ++seq;
    document.querySelectorAll("#pc-wrap .pc-style").forEach(function (b) {
      var on = b.getAttribute("data-style") === style;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.classList.toggle("pc-on", on);
    });
    var st = $("pc-status"); st.textContent = "Making your postcard\u2026";
    render($("pc-canvas"), style).then(function () { if (my === seq) st.textContent = ""; }, function () { if (my === seq) st.textContent = "The postcard picture couldn\u2019t load. Check your connection and try again."; });
  }
  function fileName() {
    var n = (tripName() || "our-family").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "our-family";
    return "holden-beach-" + n + "-postcard.png";
  }
  function download(blob) {
    var a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    $("pc-status").textContent = "Postcard saved as a picture. Attach it to your text or post, with this text:\n" + PLAN_OWN;
  }
  function share() {
    var btn = $("pc-share"); btn.disabled = true;
    render($("pc-canvas"), style).then(function (cv) {
      cv.toBlob(async function (blob) {
        btn.disabled = false;
        if (!blob) { $("pc-status").textContent = "The postcard couldn\u2019t be made on this browser."; return; }
        var file = null;
        try { file = new File([blob], fileName(), { type: "image/png" }); } catch (e) { file = null; }
        if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], text: shareText(), title: tripName() || "Our Holden Beach trip" }); return; }
          catch (e) { if (e && e.name === "AbortError") return; }
        }
        download(blob);
      }, "image/png");
    }, function () { btn.disabled = false; $("pc-status").textContent = "The postcard picture couldn\u2019t load. Check your connection and try again."; });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
  /* Link preview picture for a shared trip link (Keith, Dec 16 2026): style B with only the trip name and dates
     taken from the link itself (tn, from, to), never the rental, guests, itinerary or notes. JPEG data URL, kept small. */
  function ogImage(qs) {
    var q; try { q = new URLSearchParams(String(qs || "").replace(/^\?/, "")); } catch (e) { q = new URLSearchParams(); }
    var from = q.get("from") || "", to = q.get("to") || "", t = null;
    if (isDay(from) || isDay(to)) {
      if (!isDay(from)) from = to;
      if (!isDay(to)) to = from;
      if (to < from) { var x = from; from = to; to = x; }
      t = { from: from, to: to };
    }
    var cv = document.createElement("canvas");
    return render(cv, "B", { fam: cleanName(q.get("tn") || ""), t: t }).then(function (c) {
      var url = "";
      [0.84, 0.74, 0.62].some(function (qual) { url = c.toDataURL("image/jpeg", qual); return url.length * 0.75 < 240000; });
      return /^data:image\/jpeg;base64,/.test(url) && url.length * 0.75 < 250000 ? url : "";
    });
  }
  window.HBPostcard = { render: render, text: shareText, ogImage: ogImage, share: share }; /* share: used by "Social media (public)" in the share sheet */
})();
