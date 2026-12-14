/* Map Admin: "Plan My Vacation data" (Keith's admin PIN, checked on the server).
   Combines the anonymous planner data from Plan My Beach Vacation: add-on and arrival-help choices, rental addresses
   checked, where visitors travel from, approximate driving miles, trip month and nights. Planner data, not bookings. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var KEY = "hb-admin-pin";
  var box = document.getElementById("plan-data");
  if (!box) return;
  var ITEMS = [
    { id: "linens", name: "Linens & towels", match: function (p, t) { return /linen/.test(t); } },
    { id: "bikes", name: "Bikes", match: function (p) { return (p.rents || []).indexOf("bike") >= 0; } },
    { id: "grill", name: "Grill", match: function (p, t) { return /grill rental|rentals?.*grill/.test(t) && p.category === "Rentals & Water Sports"; } },
    { id: "kayaks", name: "Kayaks/paddleboards", match: function (p, t) { return p.category === "Rentals & Water Sports" && /watercraft|water sports|kayak|paddle/.test(t); } },
    { id: "chairs", name: "Beach chairs and umbrellas", match: function (p, t) { return /beach chair|umbrella/.test(t); } },
    { id: "cart", name: "Beach cart", match: function (p) { return (p.rents || []).indexOf("beachcart") >= 0; } },
    { id: "crib", name: "Crib/high chair", match: function (p, t) { return /\bcrib|high chair|baby equipment/.test(t); } },
    { id: "golf", name: "Golf cart", match: function (p, t) { return /golf cart/.test(t); } }
  ];
  var LUGGAGE = { id: "luggage", name: "Luggage / unloading help", match: function (p, t) { return /concierge|luggage|porter|bell ?hop/.test(t); } };
  var providers = null;
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function pct(n, d) { return d ? Math.round(n / d * 100) + "%" : "0%"; }
  function monthLabel(m) { try { return new Date(m + "-01T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }); } catch (e) { return m; } }
  function loadProviders() {
    if (providers) return Promise.resolve(providers);
    return fetch("../data/businesses.geojson", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var biz = (d.features || []).map(function (f) { return f.properties || {}; });
      providers = {};
      ITEMS.concat([LUGGAGE]).forEach(function (it) {
        var seen = {};
        providers[it.id] = biz.filter(function (p) { var k = p.id || p.name; if (seen[k]) return false; if (!it.match(p, String(p.name || "").toLowerCase())) return false; seen[k] = true; return true; }).map(function (p) { return p.name; });
      });
      return providers;
    }).catch(function () { return null; });
  }
  function seg(label, n, total, cls) {
    return '<div class="row"><span>' + label + '</span><span class="track"><span class="fill ' + cls + '" style="width:' + (total ? Math.max(n ? 2 : 0, Math.round(n / total * 100)) : 0) + '%"></span></span><span class="val">' + n + ' (' + pct(n, total) + ')</span></div>';
  }
  function countBars(rows, empty) {
    if (!rows || !rows.length) return '<p class="muted">' + empty + '</p>';
    var max = Math.max.apply(null, rows.map(function (r) { return r.count; }));
    return '<div class="bars">' + rows.map(function (r) { return '<div class="row"><span>' + esc(r.name || r.label) + '</span><span class="track"><span class="fill" style="width:' + Math.max(2, Math.round(r.count / max * 100)) + '%"></span></span><span class="val">' + r.count + '</span></div>'; }).join("") + '</div>';
  }
  function table(rows, head, empty) {
    if (!rows || !rows.length) return '<p class="muted">' + empty + '</p>';
    return '<table><thead><tr><th>' + head + '</th><th class="n">Count</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td class="n">' + r.count + '</td></tr>'; }).join("") + '</tbody></table>';
  }
  var HEAD = '<h2>Add-ons, rentals and origins</h2><p class="muted">Anonymous <b>planner data</b> from "Plan My Beach Vacation" (and rental addresses checked on the map). This is planner data, not bookings. No notes, names, contact info or IP addresses are stored. The section above, Future visit demand, is part of this area.</p>';
  function render(j, prov) {
    if (!j || !j.ok) { box.innerHTML = HEAD + '<p class="sync-err">' + esc((j && j.error) || "Couldn\u2019t load the planner data.") + "</p>"; return; }
    var items = j.items || {}, lg = j.luggage || { y: 0, n: 0 }, gr = j.grocery || {}, mi = j.miles || { buckets: [] };
    var h = HEAD;
    h += '<div class="grid">' +
      '<div class="stat"><div class="k">Trip plans counted</div><div class="v">' + j.total + '</div></div>' +
      '<div class="stat"><div class="k">With trip dates</div><div class="v">' + (j.withDates || 0) + '</div><div class="s">average ' + (j.avgNights || 0) + ' nights</div></div>' +
      '<div class="stat"><div class="k">With a rental address</div><div class="v">' + (j.withRental || 0) + '</div></div>' +
      '<div class="stat"><div class="k">Avg. drive to Holden Beach</div><div class="v">' + (mi.avg || 0) + '</div><div class="s">approx. miles, ' + (mi.counted || 0) + ' groups</div></div>' +
      '</div>';
    h += '<p style="margin-top:10px"><button type="button" class="primary" id="pd-csv">Download CSV</button> <button type="button" class="ghost" id="pd-refresh">Refresh</button></p>';

    h += '<h3 style="margin-top:16px">Add-on demand</h3><p class="muted">Rental add-on and arrival-help planner choices.</p>';
    var opps = [];
    if (!j.total) h += '<p class="muted">No planner choices yet.</p>';
    ITEMS.forEach(function (it) {
      var c = items[it.id] || { i: 0, n: 0, o: 0 }, t = c.i + c.n + c.o;
      var names = prov ? prov[it.id] : null, none = names && !names.length;
      if (none && c.n > 0) opps.push(it.name + ": " + c.n + " need to rent, no local provider listed");
      h += '<div style="margin:10px 0 4px"><b>' + esc(it.name) + '</b> <span class="muted">(' + t + ' answered' + (names ? (none ? ' &middot; <span style="color:#b3261e;font-weight:700">No local providers listed</span>' : ' &middot; providers on the map: ' + esc(names.join(", "))) : "") + ')</span></div>' +
        '<div class="bars">' + seg("Need to rent", c.n, t, "alt") + seg("Included", c.i, t, "") + seg("Bringing own", c.o, t, "") + '</div>';
    });
    var lgNames = prov ? prov.luggage : null;
    if (lgNames && !lgNames.length && lg.y > 0) opps.push("Luggage / unloading help: " + lg.y + " said yes, no local provider listed");
    h += '<h3 style="margin-top:14px">Arrival help</h3><div class="bars">' +
      seg("Luggage help: yes", lg.y || 0, (lg.y || 0) + (lg.n || 0), "alt") + seg("Luggage help: no", lg.n || 0, (lg.y || 0) + (lg.n || 0), "") + '</div>' +
      '<p class="muted">Luggage help providers on the map: ' + (lgNames ? (lgNames.length ? esc(lgNames.join(", ")) : '<span style="color:#b3261e;font-weight:700">No local providers listed</span>') : "not checked") + '</p>' +
      '<div class="bars">' + seg("Groceries: Food Lion", gr.foodLion || 0, gr.any || 0, "") + seg("Groceries: Walmart", gr.walmart || 0, gr.any || 0, "alt") + '</div>' +
      '<p class="muted">A family can pick both stores, so grocery picks can add up to more than the families who chose groceries.</p>';
    h += '<h3 style="margin-top:14px">Sales opportunities</h3>';
    h += opps.length ? '<ul>' + opps.map(function (o) { return '<li><b>' + esc(o) + '</b></li>'; }).join("") + '</ul>' : '<p class="muted">' + (j.total ? "No item has rental demand without a local provider listed." : "Nothing yet. Items families need to rent that have no local provider listed will show here.") + '</p>';
    h += '<h3 style="margin-top:14px">"Need to rent" by trip month</h3>';
    var months = j.months || [];
    if (!months.length) h += '<p class="muted">No trip plans with dates yet.</p>';
    else h += '<div style="overflow-x:auto"><table><thead><tr><th>Trip month</th><th class="n">Plans</th>' + ITEMS.map(function (it) { return '<th class="n">' + esc(it.name) + '</th>'; }).join("") + '</tr></thead><tbody>' +
      months.map(function (m) { return '<tr><td>' + esc(monthLabel(m.month)) + '</td><td class="n">' + m.total + '</td>' + ITEMS.map(function (it) { return '<td class="n">' + ((m.need || {})[it.id] || 0) + '</td>'; }).join("") + '</tr>'; }).join("") + '</tbody></table></div>';

    h += '<h3 style="margin-top:16px">Rental addresses checked</h3>';
    h += '<p class="muted">Most-checked streets</p>' + table(j.topStreets, "Street", "No rental addresses checked yet.");
    h += '<p class="muted" style="margin-top:8px">Most-checked addresses</p>' + table(j.topAddresses, "Address", "No rental addresses checked yet.");

    var gp = j.groups || { tripsWithGroups: 0, multiGroupTrips: 0, groupsCounted: 0, avgGroups: 0 };
    h += '<h3 style="margin-top:16px">Where they&rsquo;re coming from</h3>';
    h += '<p class="muted">Counts each traveling group from &ldquo;Who&rsquo;s coming?&rdquo; (city/state only, never group names). If a trip has no groups, its approximate location from the connection is counted instead. ' + (j.typedOrigin || 0) + ' trips typed where they are coming from.</p>';
    h += '<div class="grid"><div class="stat"><div class="k">Traveling groups counted</div><div class="v">' + (gp.groupsCounted || 0) + '</div><div class="s">from ' + (gp.tripsWithGroups || 0) + ' trips</div></div>' +
      '<div class="stat"><div class="k">Multi-group trips</div><div class="v">' + (gp.multiGroupTrips || 0) + '</div><div class="s">trips with 2 or more groups</div></div>' +
      '<div class="stat"><div class="k">Average groups per trip</div><div class="v">' + (gp.avgGroups || 0) + '</div><div class="s">trips with an origin</div></div></div>';
    h += '<p class="muted">Top states</p>' + countBars(j.topStates, "No origins yet.");
    h += '<p class="muted" style="margin-top:8px">Top cities</p>' + table(j.topCities, "City", "No origins yet.");

    h += '<h3 style="margin-top:16px">Approx. driving miles from origin</h3><p class="muted">Straight-line distance &times; 1.2, approximate.</p>';
    h += countBars((mi.buckets || []).map(function (b) { return { name: b.label, count: b.count }; }), "No distances yet.");
    if (mi.counted) h += '<p class="muted">Average: about ' + mi.avg + ' mi (' + mi.counted + ' groups).</p>';
    box.innerHTML = h;
    document.getElementById("pd-refresh").addEventListener("click", load);
    document.getElementById("pd-csv").addEventListener("click", downloadCsv);
  }
  function downloadCsv() {
    fetch(API + "/api/admin/plan-vacation?csv=1", { cache: "no-store", credentials: "omit", headers: { "X-Admin-Pin": pin() } })
      .then(function (r) { if (!r.ok) throw new Error("csv"); return r.blob(); })
      .then(function (b) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = "plan-my-vacation-data.csv";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      }).catch(function () { alert("Couldn\u2019t download the CSV."); });
  }
  function load() {
    return Promise.all([
      fetch(API + "/api/admin/plan-vacation", { cache: "no-store", credentials: "omit", headers: { "X-Admin-Pin": pin() } }).then(function (r) { return r.json(); }),
      loadProviders()
    ]).then(function (a) { render(a[0], a[1]); }).catch(function () { render({ ok: false, error: "Couldn\u2019t reach the server." }); });
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = document.getElementById("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); load(); }
    else if (tries > 600) clearInterval(timer);
  }, 1000);
})();
