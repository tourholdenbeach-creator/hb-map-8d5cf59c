/* "Back to my trip plan" (Keith, Dec 14 2026).
   Pages opened from /plan/ carry from=plan. While that visit lasts (this tab's session), those pages show one small
   sticky "Back to my trip plan" button that returns to the planner with its saved state, and their internal links
   keep from=plan so the button stays. Pages opened any other way are unchanged. */
(function () {
  "use strict";
  if (window.__hbPlanReturn) return;
  window.__hbPlanReturn = true;
  var FLAG = "hb-from-plan", RET = "hb-plan-return", SCROLL = "hb-plan-scroll", HIDE = "hb-plan-back-hidden";
  var isPlan = /\/plan\/?$/.test(location.pathname) || /\/plan\/index\.html$/.test(location.pathname);
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function planUrl() {
    var u = ss(RET);
    if (u && /^[^?#]*\/plan\//.test(u)) return u;
    var pre = /^\/(admin|advertise|business|events|plan|safety-stations|turtle-nests|visit)(\/|$)/.test(location.pathname) || /^\/claim\.html$/.test(location.pathname) ? "../" : "";
    return pre + "plan/";
  }

  if (isPlan) {
    ss(HIDE, null); /* back on the trip: the next trip to the map may show the return button once more */
    /* Remember the planner URL (dates, rental, groups...) so returning lands on the same plan. */
    ss(FLAG, null);
    var saveUrl = function () { ss(RET, location.pathname + location.search); };
    saveUrl();
    window.HBPlanReturnSave = saveUrl;
    var y = parseInt(ss(SCROLL) || "", 10);
    if (!isNaN(y) && y > 0) {
      ss(SCROLL, null);
      var tries = 0, restore = function () {
        window.scrollTo(0, y); tries++;
        if (tries < 8 && Math.abs(window.scrollY - y) > 4) setTimeout(restore, 250);
      };
      setTimeout(restore, 150);
    }
    var tagPlanLinks = function () {
      var as = document.querySelectorAll("a[href]");
      for (var i = 0; i < as.length; i++) {
        var a = as[i];
        if (a.target === "_blank" || !isInternal(a)) continue;
        try {
          var u = new URL(a.href, location.href);
          if (u.pathname === location.pathname) continue;
          if (u.searchParams.get("from") !== "plan") {
            u.searchParams.set("from", "plan");
            var raw = a.getAttribute("href") || "";
            a.setAttribute("href", /^https?:/i.test(raw) ? u.href : u.pathname + u.search + u.hash);
          }
        } catch (e) { /* ignore */ }
      }
    };
    window.HBPlanTagLinks = tagPlanLinks;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tagPlanLinks); else tagPlanLinks();
    if (window.MutationObserver) {
      var tp = false;
      var startObs = function () { new MutationObserver(function () { if (tp) return; tp = true; setTimeout(function () { tp = false; tagPlanLinks(); }, 80); }).observe(document.body, { childList: true, subtree: true }); };
      if (document.body) startObs(); else document.addEventListener("DOMContentLoaded", startObs);
    }
    var saveScroll = function () { ss(SCROLL, String(Math.round(window.scrollY))); saveUrl(); };
    window.addEventListener("pagehide", saveScroll);
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      if (a && !a.target && isInternal(a)) saveScroll();
    }, true);
    return;
  }

  function isInternal(a) {
    var h = a.getAttribute("href") || "";
    if (!h || h.charAt(0) === "#" || /^(mailto:|tel:|javascript:|sms:)/i.test(h)) return false;
    try { var u = new URL(a.href, location.href); return u.origin === location.origin && /^https?:$/.test(u.protocol); } catch (e) { return false; }
  }
  function isPlanLink(a) {
    try { var u = new URL(a.href, location.href); return /\/plan\/?$/.test(u.pathname) || /\/plan\/index\.html$/.test(u.pathname); } catch (e) { return false; }
  }
  var fromPlan = false;
  try { fromPlan = new URLSearchParams(location.search).get("from") === "plan"; } catch (e) { /* ignore */ }
  if (fromPlan) ss(FLAG, "1");
  /* Dec 15, 2026 (Keith): the "Back to my trip plan" button and the rewritten Plan links only on pages opened
     straight from the planner (from=plan). Before, the session flag kept showing the button on the map after reloads
     and on later visits in the same tab, which kept pulling people back to the trip. The Plan button still returns to
     the saved plan for the rest of the visit. */
  var active = fromPlan;
  try { var nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0]; if (nav && nav.type === "reload") active = false; } catch (e) { /* ignore */ }
  if (!active && ss(FLAG) === "1") {
    var planLinks = function () {
      var u = ss(RET);
      if (!u || !/^[^?#]*\/plan\//.test(u)) return;
      var as = document.querySelectorAll("a[href]");
      for (var i = 0; i < as.length; i++) {
        if (isPlanLink(as[i]) && !as[i].target) { as[i].setAttribute("href", u); as[i].setAttribute("data-plan-back", "1"); }
      }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", planLinks); else planLinks();
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      if (a && a.getAttribute("data-plan-back") === "1") ss(FLAG, null);
    }, true);
    return;
  }
  if (!active) return;
  if (ss(HIDE) === "1") { /* dismissed or used: stay hidden for the rest of this visit away from the trip */
    var pl = function () { var u = ss(RET); if (!u || !/^[^?#]*\/plan\//.test(u)) return; var as = document.querySelectorAll("a[href]"); for (var i = 0; i < as.length; i++) if (isPlanLink(as[i]) && !as[i].target) { as[i].setAttribute("href", u); as[i].setAttribute("data-plan-back", "1"); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pl); else pl();
    return;
  }

  function fixLink(a) {
    if (!isInternal(a) || a.hasAttribute("download")) return;
    if (isPlanLink(a)) {
      /* Links that open the planner (Plan button, "Plan My Beach Vacation") go back to the existing plan instead of a fresh one. */
      a.setAttribute("href", planUrl());
      a.setAttribute("data-plan-back", "1");
      return;
    }
    try {
      var u = new URL(a.href, location.href);
      if (u.searchParams.get("from") !== "plan") {
        u.searchParams.set("from", "plan");
        a.setAttribute("href", u.pathname.replace(location.origin, "") + u.search + u.hash);
        if (/^https?:/i.test(a.getAttribute("href") || "")) a.setAttribute("href", u.href);
      }
    } catch (e) { /* ignore */ }
  }
  function fixAll(root) {
    var as = (root || document).querySelectorAll("a[href]");
    for (var i = 0; i < as.length; i++) fixLink(as[i]);
  }
  function historyFlagOff() {
    try { var u = new URL(location.href); if (u.searchParams.get("from") === "plan") { u.searchParams.delete("from"); history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash); } } catch (e) { /* ignore */ }
  }
  /* Stack the return button above "Refresh map" so the two never overlap (Keith, Dec 15 2026). */
  function placeBar() {
    var a = document.getElementById("hb-plan-back"), x = document.getElementById("hb-plan-back-x");
    if (!a) return;
    var bottom = 10;
    var rf = document.getElementById("refresh-map-wrap") || document.getElementById("btn-refresh-map");
    if (rf && getComputedStyle(rf).visibility !== "hidden" && rf.getClientRects().length) {
      var rr = rf.getBoundingClientRect();
      if (rr.height) bottom = Math.max(bottom, Math.round(window.innerHeight - rr.top + 10));
    }
    a.style.bottom = "calc(" + bottom + "px + env(safe-area-inset-bottom,0px))";
    if (x) { x.style.bottom = a.style.bottom; x.style.left = Math.round(a.getBoundingClientRect().right + 6) + "px"; }
  }
  window.addEventListener("resize", placeBar);
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    var again = false; try { again = new URLSearchParams(location.search).get("from") === "plan"; } catch (er) { /* ignore */ }
    if (ss(HIDE) === "1" || !again) { ["hb-plan-back", "hb-plan-back-x"].forEach(function (id) { var el = document.getElementById(id); if (el) el.remove(); }); }
  });

  function addBar() {
    if (document.getElementById("hb-plan-back")) return;
    var css = document.createElement("style");
    css.textContent = "#hb-plan-back{position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:10050;display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:8px 14px;border-radius:999px;background:#064e5c;color:#fffbf4;font:800 15px/1.1 'Josefin Sans',system-ui,sans-serif;text-decoration:none;box-shadow:0 3px 12px rgba(0,0,0,.28);border:2px solid #fffbf4}#hb-plan-back-x:focus-visible{outline:3px solid #e8624a;outline-offset:2px}#hb-plan-back:focus-visible{outline:3px solid #e8624a;outline-offset:2px}@media print{#hb-plan-back,#hb-plan-back-x{display:none}}";
    document.head.appendChild(css);
    var a = document.createElement("a");
    a.id = "hb-plan-back";
    a.href = planUrl();
    a.textContent = "\u2190 Back to my trip plan";
    document.body.appendChild(a);
    /* Dismiss (x): hides the button for the rest of this visit away from the trip (Keith, Dec 15 2026). */
    var x = document.createElement("button");
    x.type = "button"; x.id = "hb-plan-back-x"; x.setAttribute("aria-label", "Hide \u201cBack to my trip plan\u201d");
    x.textContent = "\u00d7";
    x.style.cssText = "position:fixed;left:calc(10px + var(--hb-back-w, 190px) + 6px);bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:10051;width:40px;height:40px;border-radius:50%;border:0;background:#064e5c;color:#fff;font:700 22px/1 sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)";
    x.addEventListener("click", function () { ss(HIDE, "1"); historyFlagOff(); a.remove(); x.remove(); });
    document.body.appendChild(x);
    placeBar(); setTimeout(placeBar, 600); setTimeout(placeBar, 2000);
    setTimeout(function () { document.documentElement.style.setProperty("--hb-back-w", Math.round(a.getBoundingClientRect().width) + "px"); x.style.left = Math.round(a.getBoundingClientRect().right + 6) + "px"; }, 0);
  }
  function start() {
    addBar();
    fixAll(document);
    if (window.MutationObserver) {
      var pending = false;
      new MutationObserver(function () {
        if (pending) return; pending = true;
        setTimeout(function () { pending = false; fixAll(document); }, 60);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    if (a.id === "hb-plan-back" || a.getAttribute("data-plan-back") === "1") { ss(FLAG, null); ss(HIDE, "1"); historyFlagOff(); }
    else fixLink(a);
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
