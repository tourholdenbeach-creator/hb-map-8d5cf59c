/* Admin: Business self-service. Issue a business its access code, approve owner changes,
   switch Featured / Review on or off, undo the last change, turn a code off.
   Uses the PIN already entered on this admin page (sessionStorage "hb-admin-pin"). */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var SITE = "https://holdenbeachfamilymap.com";
  var KEY = "hb-admin-pin";
  var $ = function (id) { return document.getElementById(id); };
  var sec = $("biz-access");
  if (!sec) return;
  var all = [], data = null, loaded = false, busy = false;
  /* The practice / test listing: #100 "Holden Beach Family Map" (public test listing, Keith Dec 13, 2026). */
  var TEST_ID = "biz-100-holden-beach-family-map";

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function et(iso) { try { return new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET"; } catch (e) { return iso || ""; } }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function call(method, path, body) {
    return fetch(API + path, { method: method, cache: "no-store", credentials: "omit",
      headers: Object.assign({ "X-Admin-Pin": pin() }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }

  sec.innerHTML =
    '<div class="ba-head"><h2>Business self-service</h2><span class="ba-badge" id="ba-badge" hidden></span>' +
    '<button type="button" class="ghost" id="ba-reload">Reload</button></div>' +
    '<div class="ba-practice" id="ba-practice"><b>Practice business:</b> listing <b>#100 Holden Beach Family Map</b> (causeway). ' +
    'Practice on it freely: its changes show on the public map, so reset it afterwards. ' +
    '<span id="ba-practice-acts"></span></div>' +
    '<p class="muted">Give a business its own access code. The owner goes to <b>holdenbeachfamilymap.com/business</b>, enters it, and updates their listing. ' +
    'Changes go live right away unless you switch on "Review first". Featured (logo, photo, special, links on the map) is billed manually for now; online payments are coming soon.</p>' +
    '<div class="ba-issue"><label for="ba-search"><b>Give a business its code</b></label>' +
    '<input id="ba-search" type="search" autocomplete="off" placeholder="Type a business name or pin #">' +
    '<ul id="ba-results" class="ba-results"></ul><div id="ba-code" class="ba-code" hidden></div></div>' +
    '<div id="ba-pending"></div><div id="ba-msg" class="ba-msg" role="status"></div><div id="ba-list"></div>';

  var css = document.createElement("style");
  css.textContent = [
    "#biz-access .ba-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}#biz-access .ba-head h2{flex:1}",
    ".ba-badge{background:#e8590c;color:#fff;border-radius:999px;padding:3px 10px;font-weight:700}",
    ".ba-issue{background:#f4efe2;border-radius:12px;padding:12px;margin:10px 0}",
    ".ba-issue input{width:100%;font:inherit;font-size:17px;padding:10px 12px;border:2px solid #9bb8c4;border-radius:10px;margin-top:6px}",
    ".ba-results{list-style:none;margin:6px 0 0;padding:0}.ba-results li button{width:100%;text-align:left;background:#fff;color:#12384a;border-radius:10px;margin:4px 0;padding:10px 12px;box-shadow:0 1px 4px rgba(0,0,0,.08)}",
    ".ba-results small{display:block;color:#6b7f88;font-weight:400}",
    ".ba-code{background:#fff;border-radius:12px;padding:14px;margin-top:10px;text-align:center}",
    ".ba-code .code{font:400 34px 'Lilita One',sans-serif;letter-spacing:3px;color:#0b5d7a;margin:6px 0}",
    ".ba-code .qr{display:inline-block;background:#fff;padding:6px}.ba-code .qr img{width:180px;height:180px;image-rendering:pixelated}",
    ".ba-code .acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px}",
    ".ba-card{border:1px solid #ece6d6;border-radius:12px;padding:12px;margin:10px 0;background:#fff}",
    ".ba-card h3{font-size:19px}.ba-card .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}",
    ".ba-tag{display:inline-block;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;background:#e5eef2;color:#0b5d7a;margin-right:4px}",
    ".ba-tag.on{background:#d6b03e;color:#081528}.ba-tag.demo{background:#fff3cd;color:#7a5a00}.ba-tag.off{background:#f6d5d3;color:#8a1c14}.ba-tag.test{background:#e7f0ff;color:#1c4e9c}",
    ".ba-tog{display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:14px;margin-right:10px}.ba-tog input{width:20px;height:20px}",
    ".ba-hist{font-size:13px;color:#4f6b78;margin:8px 0 0;padding-left:18px}",
    ".ba-pend{border:2px solid #e8590c;border-radius:12px;padding:12px;margin:10px 0;background:#fff8f2}",
    ".ba-pend table{margin:6px 0}.ba-pend img{max-width:140px;max-height:100px;border-radius:8px;margin:4px 6px 0 0}",
    ".ba-practice{background:#e7f0ff;border-radius:12px;padding:10px 12px;margin:8px 0}.ba-practice button{margin-left:6px;padding:8px 12px}",
    ".ba-msg{font-weight:700;color:#2a7f62;min-height:1.2em}.ba-msg.err{color:#b3261e}",
    "button.warn{background:#b3261e}button.go{background:#2a7f62}"
  ].join("\n");
  document.head.appendChild(css);

  function msg(t, bad) { var m = $("ba-msg"); m.textContent = t || ""; m.className = "ba-msg" + (bad ? " err" : ""); }

  /* Business list for the picker comes from the public map file (no invented businesses). */
  fetch("../data/businesses.geojson").then(function (r) { return r.json(); }).then(function (fc) {
    all = (fc.features || []).map(function (f) { return f.properties || {}; });
  }).catch(function () { all = []; });

  $("ba-search").addEventListener("input", function () {
    var q = this.value.trim().toLowerCase();
    var ul = $("ba-results");
    if (q.length < 2 && !/^\d+$/.test(q)) { ul.innerHTML = ""; return; }
    var hits = all.filter(function (p) {
      return String(p.pin) === q.replace(/^#/, "") || (p.name || "").toLowerCase().indexOf(q) >= 0 || (p.address || "").toLowerCase().indexOf(q) >= 0;
    }).slice(0, 8);
    ul.innerHTML = hits.map(function (p) {
      return '<li><button type="button" data-id="' + esc(p.id) + '"><b>' + esc(p.name) + "</b><small>Pin " + esc(p.pin) + " · " + esc(p.category) + (p.address ? " · " + esc(p.address) : "") + "</small></button></li>";
    }).join("") || '<li class="muted">No business on the map matches.</li>';
  });
  $("ba-results").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-id]"); if (!b) return;
    var p = all.filter(function (x) { return x.id === b.getAttribute("data-id"); })[0];
    if (p) issue(p);
  });

  function existing(id) { return data && (data.businesses || []).filter(function (b) { return b.business_id === id; })[0]; }

  function issue(p) {
    var ex = existing(p.id);
    if (ex && ex.code_on && !confirm(p.name + " already has a code (ends " + ex.code_hint + "). Make a new one? The old code stops working.")) return;
    msg("Making a code…");
    call("POST", "/biz/admin/code", { business_id: p.id, name: p.name, category: p.category, address: p.address, seed: { phone: p.phone, website: p.website } }).then(function (j) {
      if (!j.ok) { msg(j.error || "Couldn't make a code.", true); return; }
      msg("");
      showCode(j.name, j.code);
      $("ba-results").innerHTML = ""; $("ba-search").value = "";
      load();
    }).catch(function () { msg("Couldn't reach the server.", true); });
  }

  function showCode(name, code) {
    var link = SITE + "/business/#code=" + code;
    var qr = "";
    if (window.qrcode) { try { var q = window.qrcode(0, "M"); q.addData(link); q.make(); qr = q.createDataURL(6, 2); } catch (e) { qr = ""; } }
    var box = $("ba-code");
    box.hidden = false;
    box.innerHTML = '<div class="muted">Access code for</div><h3>' + esc(name) + '</h3><div class="code" id="ba-code-text">' + esc(code) + "</div>" +
      (qr ? '<div class="qr"><img src="' + qr + '" alt="QR code that opens the sign-in page with this code"></div><div class="muted">Owner scans this with their phone camera to sign in.</div>' : "") +
      '<div class="acts"><button type="button" id="ba-copy">Copy link</button><a class="btn ghost" href="sms:?&body=' + encodeURIComponent("Your Holden Beach Family Map listing: " + link) + '">Text it</a>' +
      '<button type="button" class="ghost" id="ba-hide">Done</button></div>' +
      '<p class="muted">Shown once. If it\'s lost, make a new one.</p>';
    $("ba-copy").addEventListener("click", function () {
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { msg("Link copied."); }).catch(function () { prompt("Copy this link:", link); });
    });
    $("ba-hide").addEventListener("click", function () { box.hidden = true; box.innerHTML = ""; });
    box.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function act(path, body, okText) {
    if (busy) return; busy = true; msg("Working…");
    call("POST", path, body).then(function (j) {
      busy = false;
      if (!j.ok) { msg(j.error || "Didn't work.", true); return; }
      msg(okText); load();
    }).catch(function () { busy = false; msg("Couldn't reach the server.", true); });
  }

  function fieldLabel(f) { return ({ deal_url: "special link", deal: "special" })[f] || f; }
  function changeRows(ch) {
    return Object.keys(ch || {}).map(function (f) {
      return "<tr><td>" + esc(fieldLabel(f)) + "</td><td>" + esc(ch[f][0] || "—") + "</td><td><b>" + esc(ch[f][1] || "(removed)") + "</b></td></tr>";
    }).join("");
  }

  function render() {
    var pend = (data && data.pending) || [];
    var badge = $("ba-badge"); badge.hidden = !pend.length; badge.textContent = pend.length + " waiting";
    $("ba-pending").innerHTML = pend.map(function (p) {
      var imgs = "";
      if (p.logo_id) imgs += '<img data-src="' + esc(p.logo_url) + '" alt="New logo">';
      if (p.photo_id) imgs += '<img data-src="' + esc(p.photo_url) + '" alt="New photo">';
      return '<div class="ba-pend"><b>' + esc(p.name) + "</b> sent an update · " + esc(et(p.at)) +
        '<table><tr><th>Field</th><th>Was</th><th>New</th></tr>' + changeRows(p.changes) + "</table>" +
        (p.remove_logo ? "<div>Remove logo</div>" : "") + (p.remove_photo ? "<div>Remove photo</div>" : "") + imgs +
        '<div class="row"><button type="button" class="go" data-approve="' + esc(p.pid) + '" data-biz="' + esc(p.business_id) + '">Approve · goes live</button>' +
        '<button type="button" class="ghost" data-decline="' + esc(p.pid) + '" data-biz="' + esc(p.business_id) + '">Decline</button></div></div>';
    }).join("");
    /* pending pictures aren't public yet: fetch them with the PIN */
    Array.prototype.forEach.call($("ba-pending").querySelectorAll("img[data-src]"), function (img) {
      fetch(img.getAttribute("data-src"), { headers: { "X-Admin-Pin": pin() }, credentials: "omit" }).then(function (r) { return r.ok ? r.blob() : null; })
        .then(function (b) { if (b) img.src = URL.createObjectURL(b); });
    });
    var list = ((data && data.businesses) || []).slice().sort(function (a, b) { return String(b.updated_at || b.code_created).localeCompare(String(a.updated_at || a.code_created)); });
    var t = list.filter(function (b) { return b.business_id === TEST_ID; })[0];
    var pa = $("ba-practice-acts");
    if (pa) pa.innerHTML = t ? '<button type="button" data-code="' + TEST_ID + '">' + (t.code_on ? "New code for #100" : "Make a code for #100") + "</button>" : "";
    list.sort(function (a, b) { return (b.business_id === TEST_ID ? 1 : 0) - (a.business_id === TEST_ID ? 1 : 0); });
    $("ba-list").innerHTML = list.length ? list.map(function (b) {
      var tags = (b.business_id === TEST_ID ? '<span class="ba-tag test">TEST #100 · practice listing · public</span>' : "") + (b.demo ? '<span class="ba-tag demo">DEMO · hidden from map</span>' : "") + (b.featured ? '<span class="ba-tag on">★ Featured</span>' : '<span class="ba-tag">Free listing</span>') +
        (b.code_on ? '<span class="ba-tag">Code ends ' + esc(b.code_hint) + "</span>" : '<span class="ba-tag off">Code off</span>') + (b.review ? '<span class="ba-tag">Review first</span>' : "");
      var hist = (b.history || []).slice(0, 5).map(function (h) {
        return "<li>" + esc(et(h.at)) + " · " + esc(h.by) + " · " + esc(h.action) + (h.changes && Object.keys(h.changes).length ? " (" + esc(Object.keys(h.changes).map(fieldLabel).join(", ")) + ")" : "") + "</li>";
      }).join("");
      var id = esc(b.business_id);
      return '<div class="ba-card"><h3>' + esc(b.name) + "</h3><div>" + tags + "</div>" +
        '<div class="row"><label class="ba-tog"><input type="checkbox" data-feat="' + id + '"' + (b.featured ? " checked" : "") + "> Featured</label>" +
        '<label class="ba-tog"><input type="checkbox" data-review="' + id + '"' + (b.review ? " checked" : "") + "> Review first</label></div>" +
        '<div class="row"><button type="button" data-code="' + id + '">' + (b.code_on ? "New code" : "Make a code") + "</button>" +
        '<button type="button" class="ghost" data-undo="' + id + '">Undo last change</button>' +
        (b.code_on ? '<button type="button" class="ghost" data-revoke="' + id + '">Turn code off</button>' : "") +
        (b.demo ? '<button type="button" class="warn" data-del="' + id + '">Delete</button>' : "") + "</div>" +
        (hist ? '<ul class="ba-hist">' + hist + "</ul>" : "") + "</div>";
    }).join("") : '<p class="muted">No businesses have codes yet.</p>';
  }

  sec.addEventListener("click", function (e) {
    var t = e.target.closest("button"); if (!t) return;
    var g = function (a) { return t.getAttribute(a); };
    if (g("data-approve")) act("/biz/admin/pending", { business_id: g("data-biz"), pid: g("data-approve"), decision: "approve" }, "Approved. It's live on the map.");
    else if (g("data-decline")) act("/biz/admin/pending", { business_id: g("data-biz"), pid: g("data-decline"), decision: "decline" }, "Declined.");
    else if (g("data-undo")) { if (confirm("Undo this business's most recent change?")) act("/biz/admin/undo", { business_id: g("data-undo") }, "Undone."); }
    else if (g("data-revoke")) { if (confirm("Turn this code off? The owner won't be able to sign in until you make a new one.")) act("/biz/admin/revoke", { business_id: g("data-revoke") }, "Code turned off."); }
    else if (g("data-del")) { if (confirm("Delete this demo business and its pictures?")) act("/biz/admin/delete", { business_id: g("data-del") }, "Deleted."); }
    else if (g("data-code")) {
      var b = existing(g("data-code"));
      var p = all.filter(function (x) { return x.id === g("data-code"); })[0] || (b && { id: b.business_id, name: b.name, category: b.category, address: b.address });
      if (p) issue(p);
    }
  });
  sec.addEventListener("change", function (e) {
    var t = e.target;
    if (t.getAttribute("data-feat")) act("/biz/admin/update", { business_id: t.getAttribute("data-feat"), featured: t.checked }, t.checked ? "Featured on. Logo, photo, special and links show on the map." : "Featured off. Free listing.");
    if (t.getAttribute("data-review")) act("/biz/admin/update", { business_id: t.getAttribute("data-review"), review: t.checked }, t.checked ? "Their changes now wait for your OK." : "Their changes go live right away.");
  });
  $("ba-reload").addEventListener("click", load);

  function load() {
    if (!pin()) return Promise.resolve();
    return call("GET", "/biz/admin").then(function (j) {
      if (j._status === 401 || j._status === 429) { msg(j.error || "PIN problem.", true); return; }
      if (!j.ok) { msg("Couldn't load businesses.", true); return; }
      data = j; loaded = true; render();
    }).catch(function () { msg("Couldn't reach the server.", true); });
  }
  /* Load once the admin page is unlocked (the main script shows #app after the PIN works). */
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = $("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); load(); }
    else if (tries > 600) clearInterval(timer);
  }, 1000);
  window.HBBizAccess = { reload: load };
})();
