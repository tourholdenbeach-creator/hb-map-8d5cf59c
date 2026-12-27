/* Town Notices (Public Service Announcements) on the map — Dec 27, 2026.
   Keith: "whenever we get notices like this from the town ... Add it to the map as a public service announcement".
   Reads GET /api/notices from the Holden Beach API worker (active, unexpired notices only). Nothing is drawn when
   there are no notices or when the request fails.

   UNREAD: the full "Public Service Announcement" banner.
   READ / MINIMIZED (Keith, Dec 27 2026: "Can we make it minimize once they've read it"): once the visitor opens the
   full notice and closes it (Close, ×, backdrop, Escape), or taps the × on the banner, the notice is marked read in
   localStorage by notice id + updated_at. The banner then collapses into a small "Town Notice" pill below Today's
   Beach Brief; tapping the pill opens the full notice again. A new or edited notice (new id or updated_at) shows the
   full banner again.
   SHARE (Keith, Dec 27 2026: "And also make it shareable via Facebook"): the notice sheet has a Share on Facebook
   button linking to https://hb-seashells-api.tourholdenbeach.workers.dev/share/notice/<id> (Facebook reads that page's bulletin preview, then people land on /?notice=<id>). Opening /?notice=<id> opens that notice's sheet.
   Non-blocking and silent on errors. No analytics are sent. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev/api/notices";
  var SITE = "https://holdenbeachfamilymap.com/";
  var KEY = "hb-town-notices-dismissed-v1"; /* read/minimized notices, keyed id@updated_at */
  var SEV = { urgent: "Urgent town alert", weather: "Weather notice", utility: "Water / utility notice", info: "Town notice", special: "Special announcement" };

  function readMap() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
  function saveMap(map) { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) { /* private mode */ } }
  function dkey(n) { return String(n.id) + "@" + String(n.updated_at || ""); }

  var state = { all: [], unread: [], modal: [], lastFocus: null, openedFromLink: false, sheetOpen: false };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function sevClass(s) { return "tn-sev-" + (SEV[s] ? s : "info"); }
  function shareVersion(n) {
    var digits = String(n && n.updated_at || "").replace(/[^0-9]/g, "");
    return "sq4-" + (digits ? digits.slice(0, 14) : "20261227l");
  }
  function shareUrl(n) {
    var link = "https://hb-seashells-api.tourholdenbeach.workers.dev/share/notice/" + encodeURIComponent(String(n.id)) + "?v=" + encodeURIComponent(shareVersion(n));
    var quote = String(n.title || "Town notice") + " \u2014 " + String(n.summary || "");
    return "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(link) + "&quote=" + encodeURIComponent(quote.replace(/\s+\u2014\s*$/, ""));
  }
  function linkedId() {
    try {
      var v = new URLSearchParams(window.location.search).get("notice");
      return v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null;
    } catch (e) { return null; }
  }

  var MEGA = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 10v4a1 1 0 0 0 1 1h2l1 5h2.2l-.9-5H10l8 4V5l-8 4H4a1 1 0 0 0-1 1zm17 0a2 2 0 0 1 0 4z"/></svg>';
  var MEGA_SM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M3 10v4a1 1 0 0 0 1 1h2l1 5h2.2l-.9-5H10l8 4V5l-8 4H4a1 1 0 0 0-1 1zm17 0a2 2 0 0 1 0 4z"/></svg>';
  var FB = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.6 1.6-1.6h1.7V4.3c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.4H7.4V14h2.8v8h3.3z"/></svg>';

  var banner, pill, overlay, sheet, sheetBody, sheetHead, sheetFoot, shareSlot;

  function buildBanner() {
    var topbar = document.querySelector("header.topbar");
    if (!topbar) return null;
    banner = el("div", "tn-banner");
    banner.id = "tn-banner";
    banner.hidden = true;
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Public service announcement");
    var open = el("button", "tn-open");
    open.type = "button";
    open.id = "tn-open";
    var ico = el("span", "tn-ico");
    ico.setAttribute("aria-hidden", "true");
    ico.innerHTML = MEGA;
    var text = el("span", "tn-text");
    var badge = el("span", "tn-badge");
    badge.appendChild(el("span", "tn-badge-text", "PUBLIC SERVICE ANNOUNCEMENT"));
    var count = el("span", "tn-count");
    count.id = "tn-count";
    count.hidden = true;
    badge.appendChild(count);
    text.appendChild(badge);
    text.appendChild(el("span", "tn-title"));
    text.appendChild(el("span", "tn-summary"));
    open.appendChild(ico);
    open.appendChild(text);
    open.appendChild(el("span", "tn-read", "Read notice"));
    var x = el("button", "tn-x", "\u00d7");
    x.type = "button";
    x.id = "tn-dismiss";
    x.setAttribute("aria-label", "Minimize this announcement");
    x.title = "Minimize";
    banner.appendChild(open);
    banner.appendChild(x);
    topbar.appendChild(banner);
    open.addEventListener("click", function () { openSheet(state.unread.length ? state.unread : state.all, null); });
    x.addEventListener("click", function () { markRead(state.unread); render(); });

    /* Minimized pill, left-aligned just below the banner's spot (below Today's Beach Brief). */
    pill = el("button", "tn-pill-min");
    pill.type = "button";
    pill.id = "tn-pill";
    pill.hidden = true;
    var pi = el("span", "tn-pill-ico");
    pi.setAttribute("aria-hidden", "true");
    pi.innerHTML = MEGA_SM;
    pill.appendChild(pi);
    pill.appendChild(el("span", "tn-pill-label", "Town Notice"));
    pill.addEventListener("click", function () { openSheet(state.all, null); });
    topbar.appendChild(pill);
    return banner;
  }

  function buildSheet() {
    overlay = el("div", "tn-overlay");
    overlay.id = "tn-overlay";
    overlay.hidden = true;
    sheet = el("div", "tn-sheet");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-labelledby", "tn-sheet-title");
    sheetHead = el("div", "tn-sheet-head");
    var k = el("div", "tn-sheet-kicker", "Public Service Announcement");
    k.id = "tn-sheet-title";
    var close = el("button", "tn-close", "\u00d7");
    close.type = "button";
    close.id = "tn-close";
    close.setAttribute("aria-label", "Close notice");
    sheetHead.appendChild(k);
    sheetHead.appendChild(close);
    sheetBody = el("div", "tn-sheet-body");
    sheetBody.id = "tn-sheet-body";
    sheetFoot = el("div", "tn-sheet-foot");
    shareSlot = el("div", "tn-share-slot");
    shareSlot.id = "tn-share-slot";
    var done = el("button", "tn-done", "Close");
    done.type = "button";
    done.id = "tn-done";
    sheetFoot.appendChild(shareSlot);
    sheetFoot.appendChild(done);
    sheet.appendChild(sheetHead);
    sheet.appendChild(sheetBody);
    sheet.appendChild(sheetFoot);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    close.addEventListener("click", closeSheet);
    done.addEventListener("click", closeSheet);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeSheet(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && overlay && !overlay.hidden) closeSheet(); });
  }

  function shareLink(n, cls) {
    var a = el("a", cls || "tn-share");
    a.href = shareUrl(n);
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("aria-label", "Share on Facebook: " + (n.title || "Town notice"));
    a.innerHTML = FB;
    a.appendChild(el("span", "", "Share on Facebook"));
    return a;
  }

  function isHeading(line, next) {
    var t = line.trim();
    if (!t || t.length > 48) return false;
    if (/[.!?:;,]$/.test(t)) return false;
    return next !== undefined && next.trim() !== "" && t.split(/\s+/).length <= 6;
  }

  function renderNotice(n, withShare) {
    var art = el("article", "tn-notice");
    art.id = "tn-notice-" + n.id;
    art.setAttribute("data-notice-id", String(n.id));
    art.appendChild(el("h2", "", n.title || "Town notice"));
    var src = n.source == null ? "" : String(n.source).trim();
    if (!src && n.severity !== "special") src = "Town of Holden Beach";
    var meta = [src, n.notice_date || ""].filter(Boolean).join(" \u00b7 ");
    if (meta) art.appendChild(el("p", "tn-meta", meta));
    var lines = String(n.body || "").replace(/\r\n?/g, "\n").split("\n");
    var para = [];
    function flush() { if (para.length) { art.appendChild(el("p", "", para.join("\n"))); para = []; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) { flush(); continue; }
      var next;
      for (var j = i + 1; j < lines.length; j++) { if (lines[j].trim()) { next = lines[j]; break; } }
      if (!para.length && isHeading(line, next)) { art.appendChild(el("h3", "", line.trim())); continue; }
      para.push(line.trim());
    }
    flush();
    if (withShare) {
      var row = el("div", "tn-notice-share");
      row.appendChild(shareLink(n, "tn-share tn-share-inline"));
      art.appendChild(row);
    }
    /* Keith, Dec 27 2026: short disclaimer at the bottom of every Town Notice (not Special Announcements). */
    if (n.severity !== "special") {
      art.appendChild(el("p", "tn-disclaimer", "Shared on behalf of the Town of Holden Beach. Not an official Town channel. Check with the Town of Holden Beach for official updates."));
    }
    return art;
  }

  function render() {
    if (!banner) return;
    var d = readMap();
    state.unread = state.all.filter(function (n) { return n && n.id != null && !d[dkey(n)]; });
    if (!state.all.length) {
      banner.hidden = true; pill.hidden = true;
      return;
    }
    if (state.unread.length) {
      var top = state.unread[0];
      banner.className = "tn-banner " + sevClass(top.severity);
      var bt = banner.querySelector(".tn-badge-text");
      if (bt) bt.textContent = top.severity === "special" ? "SPECIAL ANNOUNCEMENT" : "PUBLIC SERVICE ANNOUNCEMENT";
      banner.querySelector(".tn-title").textContent = top.title || "Town notice";
      banner.querySelector(".tn-summary").textContent = top.summary || "";
      var count = banner.querySelector("#tn-count");
      if (state.unread.length > 1) { count.hidden = false; count.textContent = "1 of " + state.unread.length; }
      else { count.hidden = true; count.textContent = ""; }
      banner.hidden = false;
      pill.hidden = true;
    } else {
      banner.hidden = true;
      var t0 = state.all[0];
      pill.className = "tn-pill-min " + sevClass(t0.severity);
      var specialOnly = state.all.every(function (n) { return n.severity === "special"; });
      var label;
      if (state.all.length > 1) label = specialOnly ? "Announcements (" + state.all.length + ")" : "Town Notices (" + state.all.length + ")";
      else label = t0.severity === "special" ? "Announcement" : "Town Notice";
      pill.querySelector(".tn-pill-label").textContent = label;
      pill.setAttribute("aria-label", (state.all.length > 1 ? state.all.length + " town notices" : "Town notice") + ": read again");
      pill.hidden = false;
    }
  }

  function markRead(list) {
    var d = readMap();
    (list || []).forEach(function (n) { d[dkey(n)] = Date.now(); });
    var keys = Object.keys(d);
    if (keys.length > 40) keys.sort(function (a, b) { return d[a] - d[b]; }).slice(0, keys.length - 40).forEach(function (k) { delete d[k]; });
    saveMap(d);
  }

  function openSheet(list, focusId) {
    list = (list && list.length) ? list : state.all;
    if (!list.length) return;
    if (!overlay) buildSheet();
    state.modal = list.slice();
    state.lastFocus = document.activeElement;
    var many = list.length > 1;
    sheetBody.innerHTML = "";
    list.forEach(function (n) { sheetBody.appendChild(renderNotice(n, many)); });
    shareSlot.innerHTML = "";
    if (!many) shareSlot.appendChild(shareLink(list[0]));
    sheet.className = "tn-sheet " + sevClass(list[0].severity);
    var allSpecial = list.every(function (n) { return n.severity === "special"; });
    sheetHead.querySelector(".tn-sheet-kicker").textContent = allSpecial
      ? (many ? "Special Announcements" : "Special Announcement")
      : (many ? "Public Service Announcements" : "Public Service Announcement");
    overlay.hidden = false;
    state.sheetOpen = true;
    sheetBody.scrollTop = 0;
    if (focusId != null) {
      var target = document.getElementById("tn-notice-" + focusId);
      if (target) {
        sheetBody.scrollTop = Math.max(0, target.offsetTop - sheetBody.offsetTop - 6);
        target.classList.add("tn-notice-focus");
        target.setAttribute("tabindex", "-1");
        try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) {} }
        return;
      }
    }
    var c = document.getElementById("tn-close");
    if (c) c.focus();
  }

  function closeSheet() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    state.sheetOpen = false;
    /* Closing the notice means it has been read: collapse to the small pill. */
    markRead(state.modal.length ? state.modal : state.all);
    render();
    var back = (pill && !pill.hidden) ? pill : state.lastFocus;
    if (back && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) { try { back.focus(); } catch (e2) {} } }
  }

  function maybeOpenLinked() {
    if (state.openedFromLink) return;
    var id = linkedId();
    if (id == null) return;
    var found = state.all.filter(function (n) { return Number(n.id) === id; })[0];
    state.openedFromLink = true;
    if (!found) return;
    /* Show every active notice, scrolled to the shared one. */
    var list = state.all.slice();
    if (list.length > 1) {
      list.sort(function (a, b) { return (Number(b.id) === id ? 1 : 0) - (Number(a.id) === id ? 1 : 0); });
    }
    openSheet(list, id);
  }

  function load() {
    if (!window.fetch) return;
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 12000) : null;
    fetch(API, { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (timer) clearTimeout(timer);
        if (!j || !j.ok || !Array.isArray(j.notices)) return;
        state.all = j.notices.filter(function (n) { return n && n.id != null; });
        if (!banner) buildBanner();
        if (!state.sheetOpen) render();
        maybeOpenLinked();
      })
      .catch(function () { if (timer) clearTimeout(timer); });
  }

  function start() {
    /* let the map start first */
    setTimeout(load, 300);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && banner) load(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
