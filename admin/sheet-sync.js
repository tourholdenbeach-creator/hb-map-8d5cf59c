/* Map Admin: Business Listing Form links + "Sync New Businesses" (Keith's admin PIN).
   Sync reads the business sheet's rows with "Approved for map" checked (through the Worker, which calls a private
   Apps Script web app), shows a field-by-field preview, and publishes only when Publish is tapped. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var KEY = "hb-admin-pin";
  var FORM = "https://forms.gle/MGnnh8foU57pAg4A9";
  var $ = function (id) { return document.getElementById(id); };
  var btn = $("sync-biz"), panel = $("sync-panel");
  if (!btn || !panel) return;
  var plan = null, geo = {}, busy = false, configured = null;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function call(method, path, body) {
    return fetch(API + path, { method: method, cache: "no-store", credentials: "omit",
      headers: Object.assign({ "X-Admin-Pin": pin() }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function label(t) { btn.querySelector(".lbl").textContent = t; }
  function setBusy(on, t) { busy = on; btn.disabled = on; btn.classList.toggle("busy", on); label(t || (configured === false ? "Sync not set up yet" : "Sync New Businesses")); }
  function msg(html, bad) { panel.hidden = false; panel.innerHTML = '<div class="sync-head"><h2>Sync New Businesses</h2><button type="button" class="ghost" data-sync="close">Close</button></div><p class="' + (bad ? "sync-err" : "muted") + '">' + html + "</p>"; }

  /* ---- local address list fallback (data/addresses.json, Brunswick County address points) ---- */
  var ABBR = { BOULEVARD: "BLVD", ROAD: "RD", DRIVE: "DR", STREET: "ST", AVENUE: "AVE", LANE: "LN", COURT: "CT", CIRCLE: "CIR", PLACE: "PL", TRAIL: "TRL", HIGHWAY: "HWY",
    PARKWAY: "PKWY", TERRACE: "TER", WEST: "W", EAST: "E", NORTH: "N", SOUTH: "S", SOUTHWEST: "SW", SOUTHEAST: "SE", NORTHWEST: "NW", NORTHEAST: "NE" };
  function norm(a) {
    a = String(a || "").split(",")[0].toUpperCase().replace(/[.#]/g, " ").replace(/\s+/g, " ").trim();
    return a.split(" ").map(function (w) { return ABBR[w] || w; }).join(" ");
  }
  var addrIdx = null;
  function addresses() {
    if (addrIdx) return Promise.resolve(addrIdx);
    return fetch("../data/addresses.json", { credentials: "omit" }).then(function (r) { return r.json(); }).then(function (j) {
      addrIdx = {}; (j.a || []).forEach(function (r) { var k = norm(r[0]); if (!addrIdx[k]) addrIdx[k] = [r[1], r[2], r[0]]; }); return addrIdx;
    });
  }
  function localGeocode(items) {
    var need = items.filter(function (x) { return x.needs_geocode && x.status === "new"; });
    if (!need.length) return Promise.resolve();
    return addresses().then(function (idx) {
      need.forEach(function (x) {
        var addr = ""; (x.diffs || []).forEach(function (d) { if (d.field === "address") addr = d["new"]; });
        var hit = idx[norm(addr)];
        if (hit) { geo[x.business_id] = { lat: hit[0], lon: hit[1] }; x._local = hit; }
      });
    }).catch(function () { /* list unavailable: those businesses are skipped */ });
  }

  var FIELD = { name: "Name", category: "Map category", pin: "Pin #", address: "Address", phone: "Phone", website: "Website", aka: "Also known as",
    facebook: "Facebook", instagram: "Instagram", description: "Description", hours: "Hours", location: "Location" };
  function render() {
    var c = plan.counts || {};
    var items = plan.items || [];
    var pub = items.filter(function (x) { return x.status !== "skipped" && (!x.needs_geocode || geo[x.business_id]); });
    var h = '<div class="sync-head"><h2>Sync New Businesses: preview</h2><button type="button" class="ghost" data-sync="close">Cancel</button></div>' +
      '<p class="muted">Nothing is live yet. ' + (c.approved || 0) + ' approved rows in the sheet · <b>' + (c["new"] || 0) + ' new</b> · <b>' + (c.changed || 0) + ' changed</b> · ' + (c.same || 0) + ' already match · ' + (c.skipped || 0) + ' skipped.</p>';
    if (!items.length) h += '<p><b>Everything approved in the sheet already matches the map.</b></p>';
    items.forEach(function (x) {
      var tag = x.status === "new" ? '<span class="sync-tag new">NEW</span>' : x.status === "skipped" ? '<span class="sync-tag skip">SKIPPED</span>' : '<span class="sync-tag chg">CHANGED</span>';
      var rows = (x.diffs || []).map(function (d) {
        return "<tr><td>" + esc(FIELD[d.field] || d.field) + "</td><td>" + esc(d.old || "\u2014") + "</td><td><b>" + esc(d["new"]) + "</b></td></tr>";
      }).join("");
      if (x.needs_geocode) {
        rows += x._local ? '<tr><td>Location</td><td>\u2014</td><td><b>' + esc(x._local[0] + ", " + x._local[1]) + "</b> (county address list: " + esc(x._local[2]) + ")</td></tr>"
          : '<tr><td>Location</td><td colspan="2" class="sync-err">Address not found by the US Census or the county address list. Add Latitude/Longitude in the sheet; this business is skipped for now.</td></tr>';
      }
      h += '<div class="sync-item ' + esc(x.status) + '"><div><b>' + esc(x.name || x.business_id || "(no name)") + "</b> " + tag +
        ' <span class="muted">' + esc(x.business_id || "") + (x.row ? " · sheet row " + esc(x.row) : "") + "</span></div>" +
        (rows ? '<table><tr><th>Field</th><th>Map now</th><th>From the sheet</th></tr>' + rows + "</table>" : "") +
        ((x.warnings || []).length ? '<ul class="sync-warn">' + x.warnings.map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>" : "") + "</div>";
    });
    h += '<div class="sync-acts"><button type="button" class="go" data-sync="publish"' + (pub.length ? "" : " disabled") + ">Publish " + pub.length + (pub.length === 1 ? " business" : " businesses") + "</button>" +
      '<button type="button" class="ghost" data-sync="close">Cancel</button></div><p class="muted">Publish updates the live map within about a minute. A blank cell in the sheet never erases anything on the map.</p>';
    panel.hidden = false; panel.innerHTML = h;
  }

  function preview() {
    if (busy) return;
    if (!pin()) return;
    if (configured === false) { msg("Sync not set up yet. The private sheet connection (Apps Script web app) still needs to be deployed and its address saved in the Worker."); return; }
    setBusy(true, "Checking sheet\u2026"); msg("Reading approved businesses from the sheet\u2026");
    call("POST", "/api/sheet-sync/preview").then(function (j) {
      if (j.not_configured) { configured = false; setBusy(false); msg("Sync not set up yet. The private sheet connection (Apps Script web app) still needs to be deployed and its address saved in the Worker."); return; }
      if (!j.ok) { setBusy(false); msg(esc(j.error || "Couldn't read the sheet."), true); return; }
      plan = j.plan; geo = {};
      return localGeocode(plan.items || []).then(function () { setBusy(false); render(); });
    }).catch(function () { setBusy(false); msg("Couldn't reach the server. Nothing was published.", true); });
  }
  function publish() {
    if (busy || !plan) return;
    if (!confirm("Publish these changes to the live map?")) return;
    setBusy(true, "Publishing\u2026");
    call("POST", "/api/sheet-sync/publish", { plan_id: plan.id, geo: geo }).then(function (j) {
      setBusy(false);
      if (!j.ok) { msg(esc(j.error || "Publish didn't work. Nothing changed."), true); return; }
      plan = null;
      msg("Published: <b>" + j.added + " new</b> and <b>" + j.changed + " updated</b>" + (j.skipped && j.skipped.length ? ". Skipped (no location): " + esc(j.skipped.join(", ")) : "") + ". The live map shows it within about a minute.");
      if (window.HBBizAccess && window.HBBizAccess.reload) window.HBBizAccess.reload();
    }).catch(function () { setBusy(false); msg("Couldn't reach the server. Check whether it went through by tapping Sync again.", true); });
  }

  btn.addEventListener("click", preview);
  panel.addEventListener("click", function (e) {
    var t = e.target.closest("[data-sync]"); if (!t) return;
    var a = t.getAttribute("data-sync");
    if (a === "close") { panel.hidden = true; panel.innerHTML = ""; plan = null; }
    else if (a === "publish") publish();
  });

  function status() {
    return call("GET", "/api/sheet-sync/status").then(function (j) {
      if (j._status === 403) { btn.hidden = true; return; }
      if (!j.ok) return;
      configured = !!j.configured;
      btn.hidden = false; label(configured ? "Sync New Businesses" : "Sync not set up yet");
      btn.classList.toggle("unset", !configured);
    }).catch(function () {});
  }
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = $("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); status(); }
    else if (tries > 600) clearInterval(timer);
  }, 1000);
  window.HBSheetSync = { form: FORM };
})();
