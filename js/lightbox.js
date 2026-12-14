/* Full-screen photo viewer (lightbox) for listing photos.
   Tap a listing photo in the pin popup, a Premium profile gallery photo, or a photo on the
   business owner page's live preview, and it opens full screen on a dark backdrop.
   Close: tap the photo or backdrop, the X button, or the phone's Back button.
   Galleries: swipe left/right (or the arrows / left and right arrow keys) to move between photos.
   No libraries. Used by index.html (js/map.js renders the photos) and business/index.html. */
(function () {
  "use strict";
  var box = null, imgEl = null, countEl = null, prevBtn = null, nextBtn = null;
  var list = [], idx = 0, open = false, pushed = false, lastFocus = null;

  function el(tag, cls, html) { var e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function closest(t, sel) { return t && t.closest ? t.closest(sel) : null; }

  function build() {
    if (box) return;
    box = el("div", "hb-lightbox");
    box.hidden = true;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Photo, full screen");
    imgEl = el("img", "hb-lb-img");
    imgEl.alt = "";
    imgEl.draggable = false;
    var close = el("button", "hb-lb-close", "&times;");
    close.type = "button"; close.setAttribute("aria-label", "Close photo");
    prevBtn = el("button", "hb-lb-nav hb-lb-prev", "&#8249;");
    prevBtn.type = "button"; prevBtn.setAttribute("aria-label", "Previous photo");
    nextBtn = el("button", "hb-lb-nav hb-lb-next", "&#8250;");
    nextBtn.type = "button"; nextBtn.setAttribute("aria-label", "Next photo");
    countEl = el("div", "hb-lb-count");
    box.appendChild(imgEl); box.appendChild(close); box.appendChild(prevBtn); box.appendChild(nextBtn); box.appendChild(countEl);
    document.body.appendChild(box);

    /* Tap anywhere closes, unless it was a swipe. */
    var sx = 0, sy = 0, st = 0, moved = false, suppressClick = false;
    box.addEventListener("touchstart", function (e) {
      suppressClick = false;
      if (e.touches.length !== 1) { moved = true; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); moved = false;
    }, { passive: true });
    box.addEventListener("touchmove", function (e) {
      if (e.touches.length !== 1) { moved = true; return; }
      var dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) moved = true;
    }, { passive: true });
    box.addEventListener("touchend", function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (list.length > 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - st < 800) {
        show(idx + (dx < 0 ? 1 : -1));
        suppressClick = true;
        return;
      }
      if (moved) suppressClick = true; /* a drag that isn't a swipe neither moves nor closes */
    }, { passive: true });
    box.addEventListener("click", function (e) {
      if (suppressClick) { suppressClick = false; return; }
      var b = closest(e.target, "button");
      if (b === prevBtn) { show(idx - 1); return; }
      if (b === nextBtn) { show(idx + 1); return; }
      closeLb(false);
    });
    document.addEventListener("keydown", function (e) {
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeLb(false); }
      else if (e.key === "ArrowLeft" && list.length > 1) show(idx - 1);
      else if (e.key === "ArrowRight" && list.length > 1) show(idx + 1);
    }, true);
    /* Android Back (and browser Back) closes the photo instead of leaving the map. */
    window.addEventListener("popstate", function () {
      if (open) { pushed = false; closeLb(true); }
    });
  }

  function show(i) {
    if (!list.length) return;
    idx = (i + list.length) % list.length;
    imgEl.src = list[idx];
    var many = list.length > 1;
    countEl.textContent = many ? (idx + 1) + " / " + list.length : "";
    countEl.hidden = !many;
    prevBtn.hidden = nextBtn.hidden = !many;
    if (many) [idx + 1, idx - 1].forEach(function (j) { var im = new Image(); im.src = list[(j + list.length) % list.length]; });
  }

  function openLb(urls, start) {
    urls = (urls || []).filter(function (u) { return typeof u === "string" && /^(https?:\/\/|data:image\/|blob:|[\w.][\w.\/-]*$)/i.test(u); });
    if (!urls.length) return false;
    build();
    list = urls;
    lastFocus = document.activeElement;
    show(start || 0);
    box.hidden = false;
    open = true;
    document.documentElement.classList.add("hb-lb-lock");
    if (!pushed) {
      try { history.pushState({ hbLightbox: 1 }, ""); pushed = true; } catch (e) { pushed = false; }
    }
    var c = box.querySelector(".hb-lb-close"); if (c && c.focus) c.focus({ preventScroll: true });
    return true;
  }

  function closeLb(fromPop) {
    if (!open) return;
    open = false;
    box.hidden = true;
    imgEl.removeAttribute("src");
    document.documentElement.classList.remove("hb-lb-lock");
    if (!fromPop && pushed) { pushed = false; try { history.back(); } catch (e) {} }
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
  }

  function bgUrl(node) {
    var s = (node && (node.style.backgroundImage || getComputedStyle(node).backgroundImage)) || "";
    var m = /^url\((['"]?)(.*)\1\)$/.exec(s.trim());
    return m ? m[2].replace(/%22/g, '"') : "";
  }

  /* One capture-phase click listener for the whole page, so photos added later work too. */
  document.addEventListener("click", function (e) {
    var t = e.target, i, k;
    var ph = closest(t, "img.biz-photo");
    if (ph) { e.preventDefault(); e.stopPropagation(); openLb([ph.currentSrc || ph.src], 0); return; }
    var g = closest(t, ".hbp-gallery img");
    if (g) {
      var all = g.parentNode.querySelectorAll("img"), gl = [], at = 0;
      for (i = 0; i < all.length; i++) { gl.push(all[i].currentSrc || all[i].src); if (all[i] === g) at = i; }
      e.preventDefault(); e.stopPropagation();
      openLb(gl, at);
      return;
    }
    var pp = closest(t, "#pcard img.photo");
    if (pp) { e.preventDefault(); openLb([pp.currentSrc || pp.src], 0); return; }
    var th = closest(t, "#photo-thumb.has, #dealphoto-thumb.has");
    if (th) { var bu = bgUrl(th); if (bu) { e.preventDefault(); openLb([bu], 0); } return; }
    var gt = closest(t, "#gallery .gthumb");
    if (gt && !closest(t, "button.grm")) {
      var ths = gt.parentNode.querySelectorAll(".gthumb"), tl = [], gi = 0;
      for (k = 0; k < ths.length; k++) { var gu = bgUrl(ths[k]); if (gu) { if (ths[k] === gt) gi = tl.length; tl.push(gu); } }
      if (tl.length) { e.preventDefault(); openLb(tl, gi); }
    }
  }, true);

  window.HBLightbox = { open: openLb, close: function () { closeLb(false); }, isOpen: function () { return open; } };
})();
