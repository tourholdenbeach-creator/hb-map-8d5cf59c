/* "Back to my trip plan" (Keith, Dec 14 2026).
   Pages opened from /plan/ carry from=plan. While that visit lasts (this tab's session), those pages show one small
   sticky "Back to my trip plan" button that returns to the planner with its saved state, and their internal links
   keep from=plan so the button stays. Pages opened any other way are unchanged. */
(function () {
  "use strict";
  if (window.__hbPlanReturn) return;
  window.__hbPlanReturn = true;
  var FLAG = "hb-from-plan", RET = "hb-plan-return", SCROLL = "hb-plan-scroll";
  var isPlan = /\/plan\/?$/.test(location.pathname) || /\/plan\/index\.html$/.test(location.pathname);
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function planUrl() {
    var u = ss(RET);
    if (u && /^[^?#]*\/plan\//.test(u)) return u;
    var pre = /^\/(admin|advertise|business|events|plan|safety-stations|turtle-nests|visit)(\/|$)/.test(location.pathname) || /^\/claim\.html$/.test(location.pathname) ? "../" : "";
    return pre + "plan/";
  }

  if (isPlan) {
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
  var active = fromPlan || ss(FLAG) === "1";
  if (!active) return;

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
  function addBar() {
    if (document.getElementById("hb-plan-back")) return;
    var css = document.createElement("style");
    css.textContent = "#hb-plan-back{position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:10050;display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:8px 14px;border-radius:999px;background:#064e5c;color:#fffbf4;font:800 15px/1.1 'Josefin Sans',system-ui,sans-serif;text-decoration:none;box-shadow:0 3px 12px rgba(0,0,0,.28);border:2px solid #fffbf4}#hb-plan-back:focus-visible{outline:3px solid #e8624a;outline-offset:2px}@media print{#hb-plan-back{display:none}}";
    document.head.appendChild(css);
    var a = document.createElement("a");
    a.id = "hb-plan-back";
    a.href = planUrl();
    a.textContent = "\u2190 Back to my trip plan";
    document.body.appendChild(a);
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
    if (a.id === "hb-plan-back" || a.getAttribute("data-plan-back") === "1") ss(FLAG, null);
    else fixLink(a);
  }, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
