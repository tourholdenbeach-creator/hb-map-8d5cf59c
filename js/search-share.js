/* Share a search result list (Keith, Dec 14 2026): one tap shares a LINK, not a picture.
   Facebook on Android drops the text and link when a picture file is shared, so the share sheet now gets only a title, a short
   text and a url. For common searches the url is a small static page (/s/<name>/) whose Open Graph tags give Facebook, Messages
   and others a branded 1200x630 preview card; opening it goes straight to the list (/?q=<search>). Any other search shares
   /?q=<search>, which uses the site's generic preview card. The share pages and card pictures are made by the build script
   noted in advertiser-admin-NOTES.md; SHARE_PAGES below must match its PAGES table.
   If the phone has no share sheet, a small box offers Copy link (and Save image where a card picture exists).
   Loaded on demand by js/map.js the first time a search shows results. */
(function () {
  "use strict";
  var SITE = "https://holdenbeachfamilymap.com";
  /* search text (lower case) -> share page name. Same terms as the build script. */
  var SHARE_PAGES = {
    "rentals": "rentals", "realty": "realty", "water sports": "water-sports", "bikes": "bikes", "bike": "bikes",
    "seafood": "seafood", "ice cream": "ice-cream", "coffee": "coffee", "shopping": "shopping", "pizza": "pizza",
    "mini golf": "mini-golf", "restaurants": "restaurants", "restaurant": "restaurants"
  };

  function clean(q) { return String(q || "").replace(/\s+/g, " ").trim(); }
  function pageFor(q) { var k = clean(q).toLowerCase(); return Object.prototype.hasOwnProperty.call(SHARE_PAGES, k) ? SHARE_PAGES[k] : ""; }
  function titleFor(q) {
    q = clean(q);
    if (/^#?\d+$/.test(q)) return "Pin " + q.replace("#", "") + " on Holden Beach";
    var t = q.replace(/(^|[\s\-\/&])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    if (t.length > 44) t = t.slice(0, 43).replace(/\s+\S*$/, "") + "\u2026";
    return /holden beach/i.test(t) ? t : t + " on Holden Beach";
  }
  function linkFor(q) {
    var p = pageFor(q);
    var u = p ? SITE + "/s/" + p + "/" : SITE + "/?q=" + encodeURIComponent(clean(q));
    return window.HBColors ? window.HBColors.addParam(u) : u; /* Map colors: carry ?palette= */
  }
  function imageFor(q) { var p = pageFor(q); return p ? "assets/share/" + p + ".jpg" : ""; }
  function captionLead(q) { return titleFor(q) + ", from The Holden Beach Family Map. Tap to see the list and contact them."; }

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
  function copyText(text) {
    if (legacyCopy(text)) return Promise.resolve(true);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve(false);
  }
  function copyLink(q) {
    var u = linkFor(q);
    return copyText(u).then(function (ok) { toast(ok ? "Link copied" : "Copy this link: " + u, ok ? 2800 : 8000); return ok; });
  }

  /* ---- box for phones with no share sheet ---- */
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
      '<img class="bbs-img" alt="Preview card for this list" hidden>' +
      '<a class="bbs-btn bbs-save" download hidden>Save image</a>' +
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
    return box;
  }
  function closeBox() { if (box) box.hidden = true; }
  function showBox(q) {
    ensureBox(); boxQ = q;
    var img = box.querySelector(".bbs-img"), save = box.querySelector(".bbs-save"), src = imageFor(q);
    if (src) { img.src = src; img.hidden = false; save.href = src; save.setAttribute("download", "holden-beach-family-map-" + pageFor(q) + ".jpg"); save.hidden = false; }
    else { img.hidden = true; save.hidden = true; }
    box.querySelector(".bbs-sub").textContent = src ? "Save the picture, or copy the link to send." : "Copy the link to send this list.";
    box.querySelector(".bbs-status").textContent = "";
    box.hidden = false;
  }

  /* One tap: the share sheet gets title + text + url (no file). The url's preview card carries the branding. */
  function share(q, rows) {
    if (!rows || !rows.length) return;
    if (!navigator.share) { showBox(q); return; }
    navigator.share({ title: titleFor(q), text: captionLead(q), url: linkFor(q) }).then(function () { /* shared */ }, function (err) {
      if (err && err.name === "AbortError") return; /* visitor closed the share sheet */
      showBox(q);
    });
  }

  /* Kept so js/map.js can call them; there is no picture to pre-draw any more. */
  function update() { /* nothing to prepare */ }
  function cancel() { /* nothing to cancel */ }

  window.HBSearchShare = { update: update, cancel: cancel, share: share, copyLink: copyLink, link: linkFor, title: titleFor, page: pageFor };
})();
