/* Town Notices (Public Service Announcements) on the map — Dec 27, 2026.
   Keith: "whenever we get notices like this from the town ... Add it to the map as a public service announcement".
   Reads GET /api/notices from the Holden Beach API worker (active, unexpired notices only). Nothing is drawn when
   there are no notices, when the request fails, or when the visitor dismissed every current notice.
   A dismissal is remembered in localStorage by notice id + updated_at, so an edited or new notice shows again.
   Non-blocking and silent on errors. No analytics are sent. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev/api/notices";
  var KEY = "hb-town-notices-dismissed-v1";
  var SEV = { urgent: "Urgent town alert", weather: "Weather notice", utility: "Water / utility notice", info: "Town notice" };

  function dismissed() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
  function saveDismissed(map) { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) { /* private mode */ } }
  function dkey(n) { return String(n.id) + "@" + String(n.updated_at || ""); }

  var state = { all: [], shown: [], lastFocus: null };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function sevClass(s) { return "tn-sev-" + (SEV[s] ? s : "info"); }

  var MEGA = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 10v4a1 1 0 0 0 1 1h2l1 5h2.2l-.9-5H10l8 4V5l-8 4H4a1 1 0 0 0-1 1zm17 0a2 2 0 0 1 0 4z"/></svg>';

  var banner, overlay, sheet, sheetBody, sheetHead;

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
    badge.appendChild(el("span", "", "PUBLIC SERVICE ANNOUNCEMENT"));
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
    x.setAttribute("aria-label", "Dismiss this announcement");
    banner.appendChild(open);
    banner.appendChild(x);
    topbar.appendChild(banner);
    open.addEventListener("click", openSheet);
    x.addEventListener("click", dismissAll);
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
    var foot = el("div", "tn-sheet-foot");
    var done = el("button", "tn-done", "Close");
    done.type = "button";
    done.id = "tn-done";
    foot.appendChild(done);
    sheet.appendChild(sheetHead);
    sheet.appendChild(sheetBody);
    sheet.appendChild(foot);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    close.addEventListener("click", closeSheet);
    done.addEventListener("click", closeSheet);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeSheet(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && overlay && !overlay.hidden) closeSheet(); });
  }

  function isHeading(line, next) {
    var t = line.trim();
    if (!t || t.length > 48) return false;
    if (/[.!?:;,]$/.test(t)) return false;
    return next !== undefined && next.trim() !== "" && t.split(/\s+/).length <= 6;
  }

  function renderNotice(n) {
    var art = el("article", "tn-notice");
    art.appendChild(el("h2", "", n.title || "Town notice"));
    var meta = [n.source || "Town of Holden Beach", n.notice_date || ""].filter(Boolean).join(" · ");
    art.appendChild(el("p", "tn-meta", meta));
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
    return art;
  }

  function render() {
    if (!banner) return;
    var d = dismissed();
    state.shown = state.all.filter(function (n) { return n && n.id != null && !d[dkey(n)]; });
    if (!state.shown.length) { banner.hidden = true; if (overlay && !overlay.hidden) closeSheet(); return; }
    var top = state.shown[0];
    banner.className = "tn-banner " + sevClass(top.severity);
    banner.querySelector(".tn-title").textContent = top.title || "Town notice";
    banner.querySelector(".tn-summary").textContent = top.summary || "";
    var count = banner.querySelector("#tn-count");
    if (state.shown.length > 1) { count.hidden = false; count.textContent = "1 of " + state.shown.length; }
    else { count.hidden = true; count.textContent = ""; }
    banner.hidden = false;
  }

  function openSheet() {
    if (!state.shown.length) return;
    if (!overlay) buildSheet();
    state.lastFocus = document.activeElement;
    sheetBody.innerHTML = "";
    state.shown.forEach(function (n) { sheetBody.appendChild(renderNotice(n)); });
    sheet.className = "tn-sheet " + sevClass(state.shown[0].severity);
    sheetHead.querySelector(".tn-sheet-kicker").textContent = state.shown.length > 1 ? "Public Service Announcements" : "Public Service Announcement";
    overlay.hidden = false;
    sheetBody.scrollTop = 0;
    var c = document.getElementById("tn-close");
    if (c) c.focus();
  }

  function closeSheet() {
    if (!overlay) return;
    overlay.hidden = true;
    if (state.lastFocus && state.lastFocus.focus) { try { state.lastFocus.focus(); } catch (e) {} }
  }

  function dismissAll() {
    var d = dismissed();
    state.shown.forEach(function (n) { d[dkey(n)] = Date.now(); });
    /* keep the list small */
    var keys = Object.keys(d);
    if (keys.length > 40) keys.sort(function (a, b) { return d[a] - d[b]; }).slice(0, keys.length - 40).forEach(function (k) { delete d[k]; });
    saveDismissed(d);
    if (overlay && !overlay.hidden) closeSheet();
    render();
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
        state.all = j.notices;
        if (!banner) buildBanner();
        render();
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
