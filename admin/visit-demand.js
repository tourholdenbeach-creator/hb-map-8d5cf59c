/* Map Admin: "Future visit demand" (Keith's admin PIN, checked on the server).
   Counts of anonymous trip-date searches from Plan my visit / Plan My Beach Vacation. Searches, not bookings. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var KEY = "hb-admin-pin";
  var box = document.getElementById("visit-demand");
  if (!box) return;
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function day(d, opts) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", Object.assign({ timeZone: "UTC" }, opts)); } catch (e) { return d; } }
  function monthLabel(m) { return day(m + "-01", { month: "long", year: "numeric" }); }
  function weekLabel(w) {
    var end = new Date(Date.parse(w + "T12:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
    return day(w, { month: "short", day: "numeric" }) + " \u2013 " + day(end, { month: "short", day: "numeric", year: "numeric" });
  }
  function bars(rows, labelFn) {
    if (!rows.length) return '<p class="muted">No searches for upcoming dates yet.</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return r.nights; }));
    return '<div class="bars">' + rows.map(function (r) {
      return '<div class="row"><span>' + esc(labelFn(r)) + '</span><span class="track"><span class="fill" style="width:' + Math.max(2, Math.round(r.nights / max * 100)) + '%"></span></span><span class="val">' + r.nights + '</span></div>';
    }).join("") + "</div>";
  }
  function render(j) {
    var h = '<h2>Future visit demand</h2>' +
      '<p class="muted">Trip-date <b>searches</b> from "Plan my visit" and "Plan My Beach Vacation". These are searches, not bookings. Counted anonymously: dates only, no names or addresses.</p>';
    if (!j || !j.ok) { box.innerHTML = h + '<p class="sync-err">' + esc((j && j.error) || "Couldn\u2019t load the searches.") + "</p>"; return; }
    h += '<div class="grid">' +
      '<div class="stat"><div class="k">Total searches</div><div class="v">' + j.total + '</div></div>' +
      '<div class="stat"><div class="k">Average trip length</div><div class="v">' + j.avgNights + '</div><div class="s">nights</div></div>' +
      '<div class="stat"><div class="k">With a rental set</div><div class="v">' + j.rentalYes + '</div><div class="s">of ' + j.total + ' searches</div></div>' +
      "</div>";
    h += '<h3 style="margin-top:14px">Trip-nights searched, by month (upcoming dates)</h3>' + bars(j.months || [], function (r) { return monthLabel(r.month); });
    h += '<h3 style="margin-top:14px">Top searched weeks (upcoming dates)</h3>';
    if (!(j.topWeeks || []).length) h += '<p class="muted">No searches for upcoming dates yet.</p>';
    else h += '<table><thead><tr><th>Week (Mon\u2013Sun)</th><th class="n">Trip-nights</th></tr></thead><tbody>' + j.topWeeks.map(function (r) { return '<tr><td>' + esc(weekLabel(r.week)) + '</td><td class="n">' + r.nights + '</td></tr>'; }).join("") + '</tbody></table>';
    h += '<p class="muted" style="margin-top:8px">A trip-night is one night of a searched trip that falls in that month or week.</p>';
    h += '<p style="margin-top:10px"><button type="button" class="ghost" id="vd-refresh">Refresh</button></p>';
    box.innerHTML = h;
    document.getElementById("vd-refresh").addEventListener("click", load);
  }
  function load() {
    return fetch(API + "/api/admin/visit-demand", { cache: "no-store", credentials: "omit", headers: { "X-Admin-Pin": pin() } })
      .then(function (r) { return r.json(); }).then(render)
      .catch(function () { render({ ok: false, error: "Couldn\u2019t reach the server." }); });
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = document.getElementById("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); load(); }
    else if (tries > 600) clearInterval(timer);
  }, 1000);
})();
