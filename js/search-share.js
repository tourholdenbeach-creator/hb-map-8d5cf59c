/* Share a search result list (Keith, Dec 14 2026).
   Draws a branded 1080x1350 picture of the businesses in the current search results (same look as the Beach Brief picture:
   the illustrated map strip, the Family Map mark, Lilita One headings) and shares it as an image file through the phone's
   share sheet, with a caption and a link (https://holdenbeachfamilymap.com/?q=<search>) that opens the map with the same
   list already showing. If the phone cannot share image files, the link is shared. If there is no share sheet at all, a small
   box offers to save the image and copy the link. The share sheet only opens straight after a tap, so the picture is drawn
   ahead of time, a moment after the results appear. Only what is in the results is drawn: names, pin numbers and phone numbers
   exactly as the map has them. Loaded on demand by js/map.js the first time a search shows results. */
(function () {
  "use strict";
  var SITE = "https://holdenbeachfamilymap.com";
  var W = 1080, H = 1350;
  var NAVY = "#081528", TEAL = "#0b5c6a", TEALDK = "#064e5c", SAND = "#fff8ec", GOLD = "#f4c430", GREY = "#46505f";
  var LIST_TOP = 548, LIST_H = 628, CAP = 8;

  var ROOT = (function () {
    try { var src = document.currentScript && document.currentScript.src; if (src) return src.replace(/js\/search-share\.js(?:\?.*)?$/, ""); } catch (e) { /* ignore */ }
    return "";
  })();

  /* ---------- text helpers ---------- */
  function titleFor(q) {
    q = String(q || "").replace(/\s+/g, " ").trim();
    if (/^#?\d+$/.test(q)) return "Pin " + q.replace("#", "") + " on Holden Beach";
    var t = q.replace(/(^|[\s\-\/&])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    if (t.length > 44) t = t.slice(0, 43).replace(/\s+\S*$/, "") + "\u2026";
    return /holden beach/i.test(t) ? t : t + " on Holden Beach";
  }
  function linkFor(q) { return SITE + "/?q=" + encodeURIComponent(String(q || "").replace(/\s+/g, " ").trim()); }
  function captionLead(q) { return titleFor(q) + ", from The Holden Beach Family Map. Tap to see the list and contact them:"; }
  function captionFor(q) { return captionLead(q) + " " + linkFor(q); }
  function slug(q) { return String(q || "search").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "search"; }

  function toast(msg, ms) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, ms || 2800);
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      var ok = document.execCommand && document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  /* Writes the clipboard straight away, inside the tap, with the older copy command (synchronous, so it cannot use up
     the tap that the share sheet needs). If that did not work, the newer clipboard call is tried. Never throws. */
  function copyNow(text) {
    if (legacyCopy(text)) return Promise.resolve(true);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve(false);
  }
  function copyText(text) {
    return copyNow(text);
  }
  var COPIED_MSG = "Link copied. Paste it in your post.";
  /* Share also puts the list link on the clipboard (Keith, Dec 14 2026): some apps, like Facebook, keep only the
     picture and drop the text, so the link can then be pasted into the post. */
  var linkCopied = false;
  function copyLinkForShare(q) {
    linkCopied = false;
    try {
      copyNow(linkFor(q)).then(function (ok) { linkCopied = !!ok; if (ok) toast(COPIED_MSG, 4000); }, function () { /* silent */ });
    } catch (e) { /* silent */ }
  }
  /* After "Preparing…" the toast is hidden; if the link was copied, leave the copied message up instead. */
  function endPreparingToast() {
    var t = document.getElementById("toast"); if (t) t.hidden = true;
    if (linkCopied) toast(COPIED_MSG, 4000);
  }

  /* ---------- the picture ---------- */
  function loadImg(src) {
    if (ROOT && !/^(?:[a-z]+:)?\/\//i.test(src) && src.charAt(0) !== "/") src = ROOT + src;
    return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src; });
  }
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['72px "Lilita One"', '400 30px "Josefin Sans"', '700 30px "Josefin Sans"'].map(function (f) { return document.fonts.load(f, "Rentals 0123"); })).catch(function () {});
  }

  function draw(q, rows) {
    return Promise.all([loadImg("assets/search-share-header.jpg"), loadImg("assets/family-mark.png"), fontsReady()]).then(function (a) {
      var hdr = a[0], mark = a[1];
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var x = c.getContext("2d");
      var L = function (s) { return s + 'px "Lilita One", "Arial Black", sans-serif'; };
      var J = function (s, bold) { return (bold ? "700 " : "400 ") + s + 'px "Josefin Sans", Arial, sans-serif'; };
      function width(s, font) { x.font = font; return x.measureText(s).width; }
      function text(s, px, py, font, color, align) {
        x.font = font; x.fillStyle = color; x.textAlign = align || "left"; x.textBaseline = "top";
        x.fillText(s, px, font.indexOf("Lilita") >= 0 ? py + parseInt(font, 10) * 0.12 : py);
        x.textAlign = "left";
      }
      function rr(rx, ry, rw, rh, r, fill, stroke) {
        x.beginPath(); x.roundRect(rx, ry, rw, rh, r);
        if (fill) { x.fillStyle = fill; x.fill(); }
        if (stroke) { x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); }
      }
      function clip(s, font, maxW) {
        if (width(s, font) <= maxW) return s;
        while (s.length > 1 && width(s + "\u2026", font) > maxW) s = s.slice(0, -1);
        return s.replace(/\s+$/, "") + "\u2026";
      }
      function wrap(s, font, maxW) {
        var words = s.split(" "), lines = [], cur = "";
        words.forEach(function (w) {
          var t = cur ? cur + " " + w : w;
          if (cur && width(t, font) > maxW) { lines.push(cur); cur = w; } else cur = t;
        });
        if (cur) lines.push(cur);
        return lines;
      }

      x.fillStyle = SAND; x.fillRect(0, 0, W, H);
      if (hdr) x.drawImage(hdr, 0, 0, W, 360);
      else { x.fillStyle = TEAL; x.fillRect(0, 0, W, 360); }
      x.fillStyle = TEALDK; x.fillRect(0, 330, W, 190);
      x.fillStyle = SAND; x.beginPath(); x.arc(40 + 83, 342 + 83, 83, 0, Math.PI * 2); x.fill();
      if (mark) x.drawImage(mark, 48, 350, 150, 150);

      /* Title: one line if it fits, otherwise two smaller lines. */
      var title = titleFor(q), tw = W - 228 - 40, size = 72, lines;
      var sizes = [72, 64, 56, 50, 44, 40];
      for (var s = 0; s < sizes.length; s++) {
        size = sizes[s]; lines = wrap(title, L(size), tw);
        if (lines.length <= (size >= 56 ? 1 : 2)) break;
      }
      if (lines.length > 2) lines = lines.slice(0, 2);
      lines.forEach(function (ln, i) { text(clip(ln, L(size), tw), 228, (lines.length === 1 ? 352 : 344) + i * (size + 4), L(size), SAND); });
      text("The Holden Beach Family Map", 230, lines.length === 1 ? 440 : 346 + 2 * (size + 4) + 8, J(32, true), GOLD);

      /* The businesses, in the same order as the list on the map. */
      var total = rows.length, more = 0, shown = rows;
      if (total > CAP) { shown = rows.slice(0, CAP - 1); more = total - shown.length; }
      var slots = shown.length + (more ? 1 : 0);
      var P = Math.max(78, Math.min(slots <= 3 ? 150 : 112, Math.floor(LIST_H / Math.max(slots, 1))));
      var big = P >= 100, huge = P >= 130, nameSize = huge ? 44 : big ? 36 : 32, subSize = huge ? 36 : big ? 30 : 27;
      var top0 = LIST_TOP + Math.max(0, Math.floor((LIST_H - slots * P) / 2) - 10); /* short lists sit in the middle of the space */
      shown.forEach(function (r, i) {
        var y0 = top0 + i * P, h = P - 10, cy = y0 + h / 2;
        rr(40, y0, W - 80, h, 22, "#fff", "#ded6c6");
        var rad = Math.min(huge ? 40 : 30, Math.floor(h / 2) - 10), bx = 40 + 18 + rad;
        x.beginPath(); x.arc(bx, cy, rad, 0, Math.PI * 2);
        if (r.pin != null && r.pin !== "") {
          x.fillStyle = TEAL; x.fill();
          var ps = String(r.pin), pf = L(ps.length > 2 ? (huge ? 34 : 26) : (huge ? 42 : 32));
          text(ps, bx, cy - parseInt(pf, 10) * 0.5 - 1, pf, "#fff", "center");
        } else {
          x.fillStyle = SAND; x.fill(); x.strokeStyle = TEAL; x.lineWidth = 4; x.stroke();
        }
        var right = String(r.phone || r.sub || ""), rf = J(subSize, true);
        var rw = right ? Math.min(width(right, rf), 330) : 0;
        var nx = bx + rad + 20, nmax = (W - 40 - 24) - nx - (rw ? rw + 20 : 0);
        var nf = J(nameSize, true), nsz = nameSize;
        while (nsz > 24 && width(r.name, J(nsz, true)) > nmax) nsz -= 2;
        nf = J(nsz, true);
        text(clip(r.name, nf, nmax), nx, cy - nsz * 0.62, nf, NAVY);
        if (right) text(clip(right, rf, 330), W - 40 - 24, cy - subSize * 0.62, rf, r.phone ? TEALDK : GREY, "right");
      });
      if (more) {
        var my = top0 + shown.length * P;
        rr(40, my, W - 80, P - 10, 22, TEAL);
        text("+ " + more + " more on the map", W / 2, my + (P - 10) / 2 - 20, L(38), SAND, "center");
      }

      /* Call to action + footer */
      rr(40, 1184, W - 80, 64, 20, NAVY);
      text("Tap the link to see this list and contact them", W / 2, 1184 + 16, J(28, true), SAND, "center");
      x.fillStyle = TEALDK; x.fillRect(0, H - 84, W, 84);
      text("holdenbeachfamilymap.com", 40, H - 68, L(44), SAND);
      var tag = "A Map for Every Generation", tf = J(26, true);
      if (40 + width("holdenbeachfamilymap.com", L(44)) + 30 + width(tag, tf) < W - 40) text(tag, W - 40, H - 56, tf, GOLD, "right");
      return c;
    });
  }

  /* ---------- prepared picture ---------- */
  var cur = null;       /* { key, file, url, promise } */
  var timer = null;
  function keyOf(q, rows) { return JSON.stringify([String(q || "").trim().toLowerCase(), rows.map(function (r) { return [r.pin, r.name, r.phone, r.sub]; })]); }

  function prepare(q, rows) {
    var key = keyOf(q, rows);
    if (cur && cur.key === key) return cur.promise;
    if (cur && cur.url) { try { URL.revokeObjectURL(cur.url); } catch (e) { /* ignore */ } }
    var me = { key: key, file: null, url: "", q: q };
    me.promise = draw(q, rows).then(function (c) {
      return new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.9); });
    }).then(function (blob) {
      if (!blob) throw new Error("Could not make the picture.");
      try { me.file = new File([blob], "holden-beach-family-map-" + slug(q) + ".jpg", { type: "image/jpeg" }); } catch (e) { me.file = null; }
      me.url = URL.createObjectURL(blob);
      me.blob = blob;
      return me;
    });
    me.promise.catch(function () { if (cur === me) cur = null; });
    cur = me;
    return me.promise;
  }
  /* Called each time the results change: draw after a short pause so typing does not redraw on every letter. */
  function update(q, rows) {
    clearTimeout(timer);
    if (!rows || !rows.length) return;
    timer = setTimeout(function () { prepare(q, rows).catch(function () { /* share will fall back to the link */ }); }, 350);
  }
  function cancel() { clearTimeout(timer); }

  /* ---------- sharing ---------- */
  function canShareFiles(g) {
    if (!g || !g.file || !navigator.share || !navigator.canShare) return false;
    try { return !!navigator.canShare({ files: [g.file] }); } catch (e) { return false; }
  }
  function linkShare(q) {
    var data = { title: titleFor(q), text: captionLead(q), url: linkFor(q) };
    if (navigator.share) {
      navigator.share(data).then(function () { /* shared */ }, function (err) {
        if (err && err.name === "AbortError") return;
        copyLink(q);
      });
      return;
    }
    copyLink(q);
  }
  function copyLink(q) {
    var u = linkFor(q);
    return copyText(u).then(function (ok) { toast(ok ? "Link copied" : "Copy this link: " + u, ok ? 2800 : 8000); return ok; });
  }

  var box = null, boxQ = "";
  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "bbs-overlay"; box.hidden = true;
    box.innerHTML =
      '<div class="bbs-card" role="dialog" aria-modal="true" aria-labelledby="sss-title">' +
      '<button type="button" class="bbs-x" aria-label="Close">\u00d7</button>' +
      '<h2 id="sss-title">Share this list</h2>' +
      '<p class="bbs-sub"></p>' +
      '<img class="bbs-img" alt="Search results from the Holden Beach Family Map" hidden>' +
      '<button type="button" class="bbs-btn bbs-share" hidden>Share</button>' +
      '<a class="bbs-btn bbs-save" download>Save image</a>' +
      '<button type="button" class="bbs-btn alt bbs-copy">Copy link</button>' +
      '<p class="bbs-status" role="status" aria-live="polite"></p>' +
      '</div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) { if (e.target === box) closeBox(); });
    box.querySelector(".bbs-x").addEventListener("click", closeBox);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) closeBox(); });
    box.querySelector(".bbs-copy").addEventListener("click", function () {
      var u = linkFor(boxQ);
      copyText(u).then(function (ok) { box.querySelector(".bbs-status").textContent = ok ? "Link copied" : "Copy this link: " + u; });
    });
    box.querySelector(".bbs-share").addEventListener("click", function () {
      closeBox();
      copyLinkForShare(boxQ);
      if (cur && cur.file && cur.q === boxQ) doShare(cur, boxQ); else linkShare(boxQ);
    });
    return box;
  }
  function closeBox() { if (box) box.hidden = true; }
  function showBox(g, q, opts) {
    opts = opts || {};
    ensureBox(); boxQ = q;
    var img = box.querySelector(".bbs-img"), save = box.querySelector(".bbs-save");
    if (g && g.url) { img.src = g.url; img.hidden = false; save.href = g.url; save.setAttribute("download", g.file ? g.file.name : "holden-beach-family-map-" + slug(q) + ".jpg"); save.hidden = false; }
    else { img.hidden = true; save.hidden = true; }
    box.querySelector(".bbs-share").hidden = !opts.offerShare;
    box.querySelector(".bbs-sub").textContent = opts.sub || (g && g.url ? "Save this picture of the list, or copy the link." : "Copy the link to this list.");
    box.querySelector(".bbs-status").textContent = "";
    box.hidden = false;
  }

  /* Called straight from a tap (or from the box's Share button, also a tap). */
  function doShare(g, q) {
    if (canShareFiles(g)) {
      navigator.share({ files: [g.file], title: titleFor(q), text: captionFor(q) }).then(function () { /* shared */ }, function (err) {
        if (err && err.name === "AbortError") return; /* visitor closed the share sheet */
        if (err && err.name === "NotAllowedError") { showBox(g, q, { offerShare: true, sub: "Tap Share to open your phone\u2019s share sheet." }); return; }
        linkShare(q);
      });
      return;
    }
    if (!navigator.share) { showBox(g, q); return; }
    linkShare(q);
  }

  function share(q, rows) {
    if (!rows || !rows.length) return;
    copyLinkForShare(q);
    var key = keyOf(q, rows);
    clearTimeout(timer);
    if (cur && cur.key === key && cur.file) { doShare(cur, q); return; }
    toast("Preparing your list\u2026", 15000);
    prepare(q, rows).then(function (g) {
      endPreparingToast();
      /* The tap is a moment old now; try the sheet, and if the browser refuses, offer a fresh Share tap. */
      if (canShareFiles(g)) {
        navigator.share({ files: [g.file], title: titleFor(q), text: captionFor(q) }).then(function () { /* shared */ }, function (err) {
          if (err && err.name === "AbortError") return;
          showBox(g, q, { offerShare: true, sub: "Your list picture is ready. Tap Share to send it." });
        });
        return;
      }
      doShare(g, q);
    }, function () {
      endPreparingToast();
      if (!navigator.share) { copyLink(q); return; }
      linkShare(q);
    });
  }

  window.HBSearchShare = { update: update, cancel: cancel, share: share, copyLink: copyLink, link: linkFor, caption: captionFor, title: titleFor };
})();
