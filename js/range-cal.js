/* Shared trip-date range calendar for /plan/ and the /events "Plan my visit" filter (Keith, Dec 14 2026).
   Tap the first day, then the last day; the days in between highlight. One month at a time with prev/next arrows
   or swipe, big tap targets, the selected range as text, Clear and Done. Past days are disabled.
   Tapping a new day after a full range starts a new range. Vanilla JS, no library.
   Usage: HBRangeCal.attach({ mount, from, to, onDone(from, to), onClear() })
   The hidden inputs "from"/"to" keep the existing form logic working. */
(function () {
  "use strict";
  if (window.HBRangeCal) return;
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var DOW = ["S", "M", "T", "W", "T", "F", "S"];
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function todayNY() {
    try {
      var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      return p;
    } catch (e) { return ymd(new Date()); }
  }
  function parse(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null; }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function shortLabel(s) { var d = parse(s); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; }
  function nights(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  function rangeText(a, b) {
    if (!a) return "Tap your first day, then your last day.";
    if (!b || b === a) return shortLabel(a) + " · tap your last day";
    var n = nights(a, b);
    return shortLabel(a) + " – " + shortLabel(b) + " · " + n + (n === 1 ? " night" : " nights");
  }
  var cssDone = false;
  function css() {
    if (cssDone) return; cssDone = true;
    var st = document.createElement("style");
    st.textContent = [
      ".plan-dates .hrc,.hrc{width:100%;box-sizing:border-box}",
      ".hrc{border:2px solid #9bb8c4;border-radius:14px;background:#fff;padding:10px;max-width:420px}",
      ".hrc-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}",
      ".hrc-title{font-family:'Lilita One','Arial Rounded MT Bold',sans-serif;font-weight:400;font-size:1.25rem;color:#12304b;text-align:center;flex:1}",
      ".hrc-nav{width:44px;height:44px;border-radius:50%;border:2px solid #0b5d7a;background:#fff;color:#0b5d7a;font-size:22px;line-height:1;cursor:pointer;flex:none}",
      ".hrc-nav[disabled]{opacity:.35;cursor:default}",
      ".hrc-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;touch-action:pan-y}",
      ".hrc-dow{text-align:center;font-weight:800;font-size:.8rem;color:#5d7079;padding:4px 0}",
      ".hrc-day{min-height:44px;border:0;border-radius:10px;background:transparent;font:inherit;font-size:16px;font-weight:700;color:#12304b;cursor:pointer;padding:0}",
      ".hrc-day[disabled]{color:#b7c3c9;cursor:default}",
      ".hrc-day.hrc-in{background:#d6ecef;border-radius:0}",
      ".hrc-day.hrc-start,.hrc-day.hrc-end{background:#0b5d7a;color:#fff}",
      ".hrc-day.hrc-today{box-shadow:inset 0 0 0 2px #e2694f}",
      ".hrc-range{margin:8px 2px 4px;font-weight:800;color:#0b5d7a;min-height:1.4em}",
      ".hrc-actions{display:flex;gap:8px;margin-top:6px}",
      ".hrc-actions button{min-height:44px;padding:8px 18px;border-radius:10px;border:0;font:inherit;font-weight:800;cursor:pointer}",
      ".hrc-done{background:#e2694f;color:#fff}",
      ".hrc-clear{background:#e5eef2;color:#0b5d7a}",
      ".hrc-hint{font-size:.82rem;color:#5d7079;margin:4px 2px 0}"
    ].join("\n");
    document.head.appendChild(st);
  }
  function attach(opts) {
    css();
    var mount = typeof opts.mount === "string" ? document.getElementById(opts.mount) : opts.mount;
    var fromIn = typeof opts.from === "string" ? document.getElementById(opts.from) : opts.from;
    var toIn = typeof opts.to === "string" ? document.getElementById(opts.to) : opts.to;
    if (!mount || !fromIn || !toIn) return null;
    fromIn.type = "hidden"; toIn.type = "hidden";
    if (fromIn.parentElement && fromIn.parentElement.tagName === "LABEL") fromIn.parentElement.style.display = "none";
    if (toIn.parentElement && toIn.parentElement.tagName === "LABEL") toIn.parentElement.style.display = "none";
    var start = fromIn.value || "", end = toIn.value || "";
    var today = todayNY();
    var view = parse(start || today); view.setDate(1);
    var root = document.createElement("div");
    root.className = "hrc";
    mount.appendChild(root);
    function sync() { fromIn.value = start; toIn.value = end || ""; }
    function render() {
      today = todayNY();
      var y = view.getFullYear(), m = view.getMonth();
      var first = new Date(y, m, 1, 12), lead = first.getDay(), days = new Date(y, m + 1, 0).getDate();
      var canPrev = ymd(new Date(y, m, 0, 12)) >= today;
      var h = '<div class="hrc-head"><button type="button" class="hrc-nav" data-nav="-1" aria-label="Previous month"' + (canPrev ? "" : " disabled") + '>&#8249;</button>' +
        '<div class="hrc-title" aria-live="polite">' + MON[m] + " " + y + '</div>' +
        '<button type="button" class="hrc-nav" data-nav="1" aria-label="Next month">&#8250;</button></div>';
      h += '<div class="hrc-grid" role="grid">';
      DOW.forEach(function (d) { h += '<div class="hrc-dow" aria-hidden="true">' + d + "</div>"; });
      for (var i = 0; i < lead; i++) h += "<div></div>";
      for (var d = 1; d <= days; d++) {
        var s = y + "-" + pad(m + 1) + "-" + pad(d);
        var cls = "hrc-day";
        if (start && s === start) cls += " hrc-start";
        if (end && s === end && end !== start) cls += " hrc-end";
        if (start && end && s > start && s < end) cls += " hrc-in";
        if (s === today) cls += " hrc-today";
        var label = parse(s).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
        h += '<button type="button" class="' + cls + '" data-d="' + s + '" aria-label="' + label + '"' + (s < today ? " disabled" : "") + (start && (s === start || s === end) ? ' aria-pressed="true"' : "") + ">" + d + "</button>";
      }
      h += "</div>";
      h += '<p class="hrc-range">' + rangeText(start, end) + "</p>";
      h += '<div class="hrc-actions">' + (opts.noDone ? "" : '<button type="button" class="hrc-done">Done</button>') + (opts.noClear ? "" : '<button type="button" class="hrc-clear">Clear</button>') + (opts.noDone && opts.noClear ? "" : '</div>');
      h += '<p class="hrc-hint">Tap your first day, then your last day. Swipe or use the arrows to change months.</p>';
      root.innerHTML = h;
    }
    function pick(s) {
      if (!start || (start && end)) { start = s; end = ""; }
      else if (s < start) { end = start; start = s; }
      else { end = s; }
      sync(); render();
    }
    function move(n) {
      var nv = new Date(view.getFullYear(), view.getMonth() + n, 1, 12);
      if (n < 0 && ymd(new Date(nv.getFullYear(), nv.getMonth() + 1, 0, 12)) < today) return;
      view = nv; render();
    }
    root.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || !root.contains(b)) return;
      if (b.hasAttribute("data-nav")) { move(Number(b.getAttribute("data-nav"))); return; }
      if (b.hasAttribute("data-d")) {
        if (b.disabled) return;
        pick(b.getAttribute("data-d"));
        /* noDone (Keith, Dec 14 2026): finishing a range applies it right away, as Done used to. */
        if (opts.noDone && start && end && typeof opts.onDone === "function") opts.onDone(start, end);
        return;
      }
      if (b.classList.contains("hrc-clear")) {
        start = ""; end = ""; sync(); render();
        if (typeof opts.onClear === "function") opts.onClear();
        return;
      }
      if (b.classList.contains("hrc-done")) {
        if (!start) return;
        if (!end) end = start;
        sync(); render();
        if (typeof opts.onDone === "function") opts.onDone(start, end);
      }
    });
    var tx = null, ty = null;
    root.addEventListener("touchstart", function (e) { var t = e.changedTouches[0]; tx = t.clientX; ty = t.clientY; }, { passive: true });
    root.addEventListener("touchend", function (e) {
      if (tx == null) return;
      var t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
      tx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
    }, { passive: true });
    render();
    return {
      set: function (f, t) {
        start = f || ""; end = f ? (t || f) : "";
        var v = parse(start || todayNY()); v.setDate(1); view = v;
        sync(); render();
      }
    };
  }
  window.HBRangeCal = { attach: attach, rangeText: rangeText };
})();
