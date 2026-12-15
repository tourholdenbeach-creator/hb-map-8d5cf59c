/* Admin: Business self-service. Issue a business its access code, approve owner changes,
   pick the listing level (Free / Basic / Featured / Premium), switch Review on or off, undo the last change, turn a code off.
   Uses the PIN already entered on this admin page (sessionStorage "hb-admin-pin"). */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var SITE = "https://holdenbeachfamilymap.com";
  var KEY = "hb-admin-pin";
  /* Business Listing Form (Google Form): prefilled with the business's ID (same ID as the sheet's "Business ID" column). */
  var FORM_PREFILL = "https://docs.google.com/forms/d/e/1FAIpQLSfih1uboQNxV7b9kXW0Ov33Uty0PjnbdEgnuTwHUCYW-qxmlQ/viewform?usp=pp_url&entry.2070691065=";
  function formUrl(id) { return FORM_PREFILL + encodeURIComponent(id || ""); }
  var $ = function (id) { return document.getElementById(id); };
  var sec = $("biz-access");
  if (!sec) return;
  var all = [], data = null, loaded = false, busy = false;
  /* Dec 15, 2026 (Keith): show only the company being worked on; the full list sits behind a toggle, closed by default. */
  var currentId = null, showAll = false;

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
    '<a class="btn ghost" href="https://forms.gle/MGnnh8foU57pAg4A9" target="_blank" rel="noopener noreferrer">Business Listing Form</a> ' +
    '<button type="button" class="ghost" id="ba-reload">Reload</button></div>' +
    '<p class="muted">Give a business its own access code. The owner goes to <b>holdenbeachfamilymap.com/business</b>, enters it, and updates their listing. ' +
    'Changes go live right away unless you switch on "Review first". Levels: <b>Free</b> name, pin, Call, Directions · <b>Basic</b> + Website, Facebook · <b>Featured</b> + description, hours, logo, photo, deal · <b>Premium</b> + full profile (gallery, services, menu), listed first. Billed manually for now.</p>' +
    '<div class="ba-issue"><label for="ba-search"><b>Give a business its code</b></label>' +
    '<input id="ba-search" type="search" autocomplete="off" placeholder="Type a business name or pin #">' +
    '<ul id="ba-results" class="ba-results"></ul><div id="ba-code" class="ba-code" hidden></div></div>' +
    '<div id="ba-current"></div>' +
    '<button type="button" id="ba-clear" class="ba-clear" hidden>Done / Clear</button>' +
    '<div id="ba-pending"></div><div id="ba-msg" class="ba-msg" role="status"></div><div id="ba-list"></div>';

  var LEVELS = [["free", "Free"], ["basic", "Basic"], ["featured", "Featured"], ["premium", "Premium"]];
  var LEVEL_MSG = { free: "Free: name, pin, Call and Directions only.", basic: "Basic: adds Website and Facebook.",
    featured: "Featured: adds description, hours, logo, photo and deal.", premium: "Premium: adds the full profile and lists first." };
  function lvlOf(b) { var l = b && b.level; return LEVEL_MSG[l] ? l : (b && b.featured ? "featured" : "free"); }
  function lvlName(l) { for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i][0] === l) return LEVELS[i][1]; return l; }
  var css = document.createElement("style");
  css.textContent = [
    ".ba-lvl{display:flex;gap:0;margin:8px 0 2px;border:2px solid #0b5d7a;border-radius:12px;overflow:hidden;width:100%;max-width:460px}",
    ".ba-lvl button{flex:1;min-height:44px;margin:0;border:0;border-radius:0;background:#fff;color:#0b5d7a;font-weight:700;padding:6px 4px;box-shadow:none}",
    ".ba-lvl button+button{border-left:1px solid #9bb8c4}.ba-lvl button[aria-pressed=true]{background:#0b5d7a;color:#fff}",
    ".ba-lvl button[data-lv=premium][aria-pressed=true]{background:#d6a92c;color:#3b2a00}",
    ".ba-lvl-k{display:block;font-size:13px;font-weight:700;color:#4f6b78;margin-top:8px}",
    ".ba-tag.prem{background:#f3d36b;color:#3b2a00}",
    "#biz-access .ba-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}#biz-access .ba-head h2{flex:1}",
    ".ba-badge{background:#e8590c;color:#fff;border-radius:999px;padding:3px 10px;font-weight:700}",
    ".ba-issue{background:#f4efe2;border-radius:12px;padding:12px;margin:10px 0}",
    ".ba-issue input{width:100%;font:inherit;font-size:17px;padding:10px 12px;border:2px solid #9bb8c4;border-radius:10px;margin-top:6px}",
    ".ba-results{list-style:none;margin:6px 0 0;padding:0}.ba-results li button{width:100%;text-align:left;background:#fff;color:#12384a;border-radius:10px;margin:4px 0;padding:10px 12px;box-shadow:0 1px 4px rgba(0,0,0,.08)}",
    ".ba-results small{display:block;color:#6b7f88;font-weight:400}",
    ".ba-results .ba-form{display:inline-block;margin:0 0 6px 12px;font-weight:700;font-size:14px;color:#e8590c}",
    ".ba-code{background:#fff;border-radius:12px;padding:14px;margin-top:10px;text-align:center}",
    ".ba-code .code{font:400 34px 'Lilita One',sans-serif;letter-spacing:3px;color:#0b5d7a;margin:6px 0}",
    ".ba-code .qr{display:inline-block;background:#fff;padding:6px}.ba-code .qr img{width:180px;height:180px;image-rendering:pixelated}",
    ".ba-code .acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px}",
    ".ba-card{border:1px solid #ece6d6;border-radius:12px;padding:12px;margin:10px 0;background:#fff}",
    ".ba-card h3{font-size:19px}.ba-card .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}",
    ".ba-tag{display:inline-block;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;background:#e5eef2;color:#0b5d7a;margin-right:4px}",
    ".ba-tag.on{background:#d6b03e;color:#081528}.ba-tag.demo{background:#fff3cd;color:#7a5a00}.ba-tag.off{background:#f6d5d3;color:#8a1c14}",
    ".ba-tog{display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:14px;margin-right:10px}.ba-tog input{width:20px;height:20px}",
    ".ba-views{font-size:14px;margin:6px 0 0;color:#12384a}",
    ".ba-hist{font-size:13px;color:#4f6b78;margin:8px 0 0;padding-left:18px}",
    ".ba-pend{border:2px solid #e8590c;border-radius:12px;padding:12px;margin:10px 0;background:#fff8f2}",
    ".ba-pend table{margin:6px 0}.ba-pend img{max-width:140px;max-height:100px;border-radius:8px;margin:4px 6px 0 0}",
    ".ba-msg{font-weight:700;color:#2a7f62;min-height:1.2em}.ba-msg.err{color:#b3261e}",
    "button.warn{background:#b3261e}button.go{background:#2a7f62}",
".ba-clear{display:block;width:100%;min-height:56px;margin:12px 0 4px;padding:12px 16px;border:0;border-radius:12px;background:#e8590c;color:#fff;font-weight:800;font-size:20px;letter-spacing:.3px;box-shadow:0 2px 6px rgba(0,0,0,.18)}",
".ba-clear[hidden]{display:none}",
".ba-showall{display:block;width:100%;min-height:48px;margin:12px 0 4px;padding:10px 14px;background:#fff;color:#0b5d7a;border:2px solid #0b5d7a;border-radius:12px;font-weight:700;font-size:16px;box-shadow:none}",
"#ba-current .ba-card{border:2px solid #0b5d7a}"
  ].join("\n");
  document.head.appendChild(css);

  function msg(t, bad) { var m = $("ba-msg"); m.textContent = t || ""; m.className = "ba-msg" + (bad ? " err" : ""); }

  /* Business list for the picker comes from the public map file (no invented businesses). */
  fetch("../data/businesses.geojson").then(function (r) { return r.json(); }).then(function (fc) {
    all = (fc.features || []).map(function (f) { return f.properties || {}; });
  }).catch(function () { all = []; });

  $("ba-search").addEventListener("input", function () {
    var q = this.value.trim().toLowerCase();
    if (q) startNew();
    var ul = $("ba-results");
    if (q.length < 2 && !/^\d+$/.test(q)) { ul.innerHTML = ""; return; }
    var hits = all.filter(function (p) {
      return String(p.pin) === q.replace(/^#/, "") || (p.name || "").toLowerCase().indexOf(q) >= 0 || (p.address || "").toLowerCase().indexOf(q) >= 0;
    }).slice(0, 8);
    ul.innerHTML = hits.map(function (p) {
      return '<li><button type="button" data-id="' + esc(p.id) + '"><b>' + esc(p.name) + "</b><small>Pin " + esc(p.pin) + " · " + esc(p.category) + (p.address ? " · " + esc(p.address) : "") + "</small></button>" +
        '<a class="ba-form" href="' + esc(formUrl(p.id)) + '" target="_blank" rel="noopener noreferrer">Fill form for this business</a></li>';
    }).join("") || '<li class="muted">No business on the map matches.</li>';
  });
  $("ba-results").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-id]"); if (!b) return;
    var p = all.filter(function (x) { return x.id === b.getAttribute("data-id"); })[0];
    if (p) issue(p);
  });

  function existing(id) { return data && (data.businesses || []).filter(function (b) { return b.business_id === id; })[0]; }

  /* Dec 15, 2026: starting on another business must clear the last company's access code box
     (name, code, QR, Copy link / Text it link), so the old code can't be copied or texted by mistake. */
  function clearCode() { var box = $("ba-code"); box.hidden = true; box.innerHTML = ""; }
  var cardHtml = null;

  /* Starting on a new company: drop the last company's code box and card, and close the full list. */
  function startNew() { clearCode(); currentId = null; showAll = false; if (loaded) render(); }
  /* "Done / Clear" and Reload: back to just the search box, ready for the next company. */
  function clearAll() {
    clearCode(); currentId = null; showAll = false;
    $("ba-search").value = ""; $("ba-results").innerHTML = ""; msg("");
    if (loaded) render();
  }

  function issue(p) {
    clearCode();
    var ex = existing(p.id);
    if (ex && ex.code_on && !confirm(p.name + " already has a code (ends " + ex.code_hint + "). Make a new one? The old code stops working.")) return;
    /* Dec 15, 2026: a new code can also clear every PIN (lost phone, someone left). */
    var clearPins = !!(ex && ex.pin_people) && confirm("Also clear all " + ex.pin_people + " PIN" + (ex.pin_people === 1 ? "" : "s") + " for " + p.name + "?\n\nOK = everyone is signed out and the owner makes a new PIN with the new code (use this if a phone was lost or someone left).\nCancel = keep their PINs.");
    msg("Making a code…");
    currentId = p.id; showAll = false;
    call("POST", "/biz/admin/code", { business_id: p.id, name: p.name, category: p.category, address: p.address, seed: { phone: p.phone, website: p.website }, clear_pins: clearPins }).then(function (j) {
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
'</div>' +
      '<p class="muted">Shown once. If it\'s lost, make a new one.</p>';
    $("ba-copy").addEventListener("click", function () {
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { msg("Link copied."); }).catch(function () { prompt("Copy this link:", link); });
    });
    if (loaded) paintCards(); else $("ba-clear").hidden = false;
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

  function fieldLabel(f) {
    return ({ deal_type: "deal type", deal_value: "deal amount", deal_what: "deal item", deal_with: "deal with purchase", deal_days: "deal days", deal_times: "deal times",
      deal_title: "deal headline", deal_code: "deal code", deal_fine: "deal fine print", deal_end: "deal last day", deal_photo: "deal photo", deal_url: "old special link", deal: "old special",
      services: "services", menu_url: "menu link", gallery_ids: "gallery" })[f] || f;
  }
  function changeRows(ch) {
    return Object.keys(ch || {}).map(function (f) {
      if (f === "gallery_ids") {
        var n = function (v) { var k = String(v || "").split(",").filter(Boolean).length; return k + (k === 1 ? " photo" : " photos"); };
        return "<tr><td>gallery</td><td>" + esc(n(ch[f][0])) + "</td><td><b>" + esc(n(ch[f][1])) + "</b></td></tr>";
      }
      return "<tr><td>" + esc(fieldLabel(f)) + "</td><td>" + esc(ch[f][0] || "—") + "</td><td><b>" + esc(ch[f][1] || "(removed)") + "</b></td></tr>";
    }).join("");
  }

  /* AI pictures add-on ($30/month, any level): switched on by hand until Stripe is connected; daily limit per business (default 10). */
  function aiRow(b, id) {
    var a = b.ai || { on: false, limit: 10 };
    return '<div class="row ba-ai"><label class="ba-tog"><input type="checkbox" data-aion="' + id + '"' + (a.on ? " checked" : "") + "> AI pictures add-on ($30/month)</label>" +
      '<label class="ba-ailim">Daily limit <input type="number" inputmode="numeric" min="1" max="50" value="' + (Number(a.limit) || 10) + '" data-ailim="' + id + '"></label>' +
      '<span class="ba-aiused">' + (b.ai_used || 0) + " made today</span></div>";
  }
  (function () {
    var st = document.createElement("style");
    st.textContent = ".ba-ai{align-items:center;gap:12px;flex-wrap:wrap;background:#f5f0ff;border-radius:10px;padding:8px 10px;margin:8px 0}" +
      ".ba-ailim{display:flex;align-items:center;gap:6px;font-weight:700}.ba-ailim input{width:72px;font-size:16px;padding:6px 8px;border:2px solid #c9b8f0;border-radius:8px}" +
      ".ba-aiused{color:#5b21b6;font-size:14px}.ba-tag.ai{background:#ede4ff;color:#5b21b6}";
    document.head.appendChild(st);
  })();

  function render() {
    var pend = (data && data.pending) || [];
    var badge = $("ba-badge"); badge.hidden = !pend.length; badge.textContent = pend.length + " waiting";
    $("ba-pending").innerHTML = pend.map(function (p) {
      var imgs = "";
      if (p.logo_id) imgs += '<img data-src="' + esc(p.logo_url) + '" alt="New logo">';
      if (p.photo_id) imgs += '<img data-src="' + esc(p.photo_url) + '" alt="New photo">';
      if (p.deal_photo_id) imgs += '<img data-src="' + esc(p.deal_photo_url) + '" alt="New deal photo">';
      var gch = p.changes && p.changes.gallery_ids;
      if (gch) { var gOld = String(gch[0] || "").split(","); String(gch[1] || "").split(",").filter(function (x) { return x && gOld.indexOf(x) < 0; }).forEach(function (x) { imgs += '<img data-src="' + esc(API + "/biz/img/" + encodeURIComponent(x)) + '" alt="New gallery photo">'; }); }
      return '<div class="ba-pend"><b>' + esc(p.name) + "</b> sent an update · " + esc(et(p.at)) +
        '<table><tr><th>Field</th><th>Was</th><th>New</th></tr>' + changeRows(p.changes) + "</table>" +
        (p.remove_logo ? "<div>Remove logo</div>" : "") + (p.remove_photo ? "<div>Remove photo</div>" : "") + (p.remove_deal_photo ? "<div>Remove deal photo</div>" : "") + imgs +
        '<div class="row"><button type="button" class="go" data-approve="' + esc(p.pid) + '" data-biz="' + esc(p.business_id) + '">Approve · goes live</button>' +
        '<button type="button" class="ghost" data-decline="' + esc(p.pid) + '" data-biz="' + esc(p.business_id) + '">Decline</button></div></div>';
    }).join("");
    /* pending pictures aren't public yet: fetch them with the PIN */
    Array.prototype.forEach.call($("ba-pending").querySelectorAll("img[data-src]"), function (img) {
      fetch(img.getAttribute("data-src"), { headers: { "X-Admin-Pin": pin() }, credentials: "omit" }).then(function (r) { return r.ok ? r.blob() : null; })
        .then(function (b) { if (b) img.src = URL.createObjectURL(b); });
    });
    var list = ((data && data.businesses) || []).slice().sort(function (a, b) { return String(b.updated_at || b.code_created).localeCompare(String(a.updated_at || a.code_created)); });
    cardHtml = function (b) {
      var tags = (b.demo ? '<span class="ba-tag demo">DEMO · hidden from map</span>' : "") + (function (l) { return '<span class="ba-tag' + (l === "premium" ? " prem" : l === "featured" ? " on" : "") + '">' + (l === "premium" ? "★ Premium" : l === "featured" ? "★ Featured" : l === "basic" ? "Basic listing" : "Free listing") + "</span>"; })(lvlOf(b)) +
        (b.code_on ? '<span class="ba-tag">Code ends ' + esc(b.code_hint) + "</span>" : '<span class="ba-tag off">Code off</span>') + (b.review ? '<span class="ba-tag">Review first</span>' : "") +
        (b.pin_owner ? '<span class="ba-tag on">PIN set</span>' : '<span class="ba-tag off">No PIN</span>') +
        (b.ai && b.ai.on ? '<span class="ba-tag ai">AI pictures on</span>' : "") +
        '<span class="ba-tag">' + (b.pin_people || 0) + (b.pin_people === 1 ? " person" : " people") + " with PIN</span>";
      var hasDeal = !!(b.view && b.view.listing && b.view.listing.deal_type), dvw = b.deal_views || { d7: 0, d30: 0 };
      if (hasDeal) tags += '<span class="ba-tag on">Has a deal</span>';
      var viewsLine = (hasDeal || dvw.d30) ? '<div class="ba-views">Deal views: <b>' + (dvw.d7 || 0) + "</b> in the last 7 days · <b>" + (dvw.d30 || 0) + "</b> in the last 30 days</div>" : "";
      var hist = (b.history || []).slice(0, 5).map(function (h) {
        return "<li>" + esc(et(h.at)) + " · " + esc(h.by) + " · " + esc(h.action) + (h.changes && Object.keys(h.changes).length ? " (" + esc(Object.keys(h.changes).map(fieldLabel).join(", ")) + ")" : "") + "</li>";
      }).join("");
      var id = esc(b.business_id);
      return '<div class="ba-card"><h3>' + esc(b.name) + "</h3><div>" + tags + "</div>" + viewsLine +
        '<span class="ba-lvl-k">Listing level</span><div class="ba-lvl" role="group" aria-label="Listing level for ' + esc(b.name) + '">' +
        LEVELS.map(function (L) { return '<button type="button" data-lv="' + L[0] + '" data-lvbiz="' + id + '" aria-pressed="' + (lvlOf(b) === L[0] ? "true" : "false") + '">' + L[1] + "</button>"; }).join("") + "</div>" +
        '<div class="row"><label class="ba-tog"><input type="checkbox" data-review="' + id + '"' + (b.review ? " checked" : "") + "> Review first</label></div>" +
        aiRow(b, id) +
        '<div class="row"><button type="button" data-code="' + id + '">' + (b.code_on ? "New code" : "Make a code") + "</button>" +
        '<button type="button" class="ghost" data-undo="' + id + '">Undo last change</button>' +
        (b.code_on ? '<button type="button" class="ghost" data-revoke="' + id + '">Turn code off</button>' : "") +
        (b.pin_people ? '<button type="button" class="warn" data-pinreset="' + id + '" data-pinn="' + (b.pin_people || 0) + '">Reset PINs</button>' : "") +
        (b.demo ? '<button type="button" class="warn" data-del="' + id + '">Delete</button>' : "") +
        (b.demo ? "" : '<a class="btn ghost" href="' + esc(formUrl(b.business_id)) + '" target="_blank" rel="noopener noreferrer">Fill form for this business</a>') +
        '<button type="button" class="ghost" data-preview="' + id + '">Open their business page</button>' + "</div>" +
        (hist ? '<ul class="ba-hist">' + hist + "</ul>" : "") + "</div>";
    };
    paintCards();
  }

  /* Show only the company being worked on; everything else is behind "Show all businesses with codes (N)". */
  function paintCards() {
    var list = ((data && data.businesses) || []).slice().sort(function (a, b) { return String(b.updated_at || b.code_created).localeCompare(String(a.updated_at || a.code_created)); });
    var cur = currentId ? list.filter(function (b) { return b.business_id === currentId; })[0] : null;
    $("ba-current").innerHTML = cur && !showAll ? cardHtml(cur) : "";
    var n = list.length;
    var toggle = n ? '<button type="button" class="ba-showall" id="ba-showall" aria-expanded="' + (showAll ? "true" : "false") + '">' +
      (showAll ? "Hide all businesses with codes (" + n + ")" : "Show all businesses with codes (" + n + ")") + "</button>" : "";
    $("ba-list").innerHTML = toggle + (showAll ? (n ? list.map(cardHtml).join("") : "") : "");
    var codeShown = !$("ba-code").hidden;
    $("ba-clear").hidden = !(cur || codeShown || showAll || currentId);
  }

  sec.addEventListener("click", function (e) {
    var t = e.target.closest("button"); if (!t) return;
    var g = function (a) { return t.getAttribute(a); };
    if (g("data-lv")) {
      if (t.getAttribute("aria-pressed") === "true") return;
      var lv = g("data-lv"), lb = existing(g("data-lvbiz"));
      if (confirm("Set " + ((lb && lb.name) || "this business") + " to " + lvlName(lv) + "?\n" + LEVEL_MSG[lv])) act("/biz/admin/update", { business_id: g("data-lvbiz"), level: lv }, lvlName(lv) + " set. " + LEVEL_MSG[lv]);
    }
    else if (g("data-approve")) act("/biz/admin/pending", { business_id: g("data-biz"), pid: g("data-approve"), decision: "approve" }, "Approved. It's live on the map.");
    else if (g("data-decline")) act("/biz/admin/pending", { business_id: g("data-biz"), pid: g("data-decline"), decision: "decline" }, "Declined.");
    else if (g("data-undo")) { if (confirm("Undo this business's most recent change?")) act("/biz/admin/undo", { business_id: g("data-undo") }, "Undone."); }
    else if (g("data-pinreset")) {
      var pb = existing(g("data-pinreset")), pn = Number(g("data-pinn")) || 0;
      if (confirm("Reset all PINs for " + ((pb && pb.name) || "this business") + "?\n\nThis removes " + pn + (pn === 1 ? " person" : " people") + " and signs them out everywhere. The owner signs in with the access code and makes a new PIN. Pair it with New code if the code was lost too."))
        act("/biz/admin/pins-reset", { business_id: g("data-pinreset") }, "PINs reset. The owner can make a new PIN with their access code.");
    }
    else if (g("data-revoke")) { if (confirm("Turn this code off? The owner and everyone with a PIN won't be able to sign in until you make a new one.")) act("/biz/admin/revoke", { business_id: g("data-revoke") }, "Code turned off."); }
    else if (g("data-preview")) {
      /* Opens /business/ as this business for 1 hour (helper rights) without touching their code or PINs. */
      var w = window.open("", "_blank");
      call("POST", "/biz/admin/preview", { business_id: g("data-preview") }).then(function (j) {
        if (!j.ok || !j.token) { if (w) w.close(); msg(j.error || "Couldn't open it.", true); return; }
        try { localStorage.setItem("hb-biz-admin-as", j.token); } catch (e2) { /* ignore */ }
        if (w) w.location.href = SITE + "/business/"; else location.href = SITE + "/business/";
      }).catch(function () { if (w) w.close(); msg("Couldn't reach the server.", true); });
    }
    else if (g("data-del")) { if (confirm("Delete this demo business and its pictures?")) act("/biz/admin/delete", { business_id: g("data-del") }, "Deleted."); }
    else if (g("data-code")) {
      var b = existing(g("data-code"));
      var p = all.filter(function (x) { return x.id === g("data-code"); })[0] || (b && { id: b.business_id, name: b.name, category: b.category, address: b.address });
      if (p) issue(p);
    }
  });
  sec.addEventListener("change", function (e) {
    var t = e.target;
    if (t.getAttribute("data-review")) act("/biz/admin/update", { business_id: t.getAttribute("data-review"), review: t.checked }, t.checked ? "Their changes now wait for your OK." : "Their changes go live right away.");
    else if (t.getAttribute("data-aion")) {
      var ab = existing(t.getAttribute("data-aion")), an = (ab && ab.name) || "this business";
      if (!confirm((t.checked ? "Turn ON" : "Turn OFF") + " the AI pictures add-on ($30/month) for " + an + "?")) { t.checked = !t.checked; return; }
      act("/biz/admin/update", { business_id: t.getAttribute("data-aion"), ai_on: t.checked }, t.checked ? "AI pictures are on for " + an + "." : "AI pictures are off for " + an + ".");
    }
    else if (t.getAttribute("data-ailim")) {
      var lim = Math.round(Number(t.value));
      if (!(lim >= 1 && lim <= 50)) { msg("The daily limit must be 1 to 50.", true); return; }
      act("/biz/admin/update", { business_id: t.getAttribute("data-ailim"), ai_limit: lim }, "AI pictures limit set to " + lim + " a day.");
    }
  });
  $("ba-reload").addEventListener("click", function () { clearAll(); load(); });
  $("ba-clear").addEventListener("click", function () { clearAll(); $("ba-search").focus({ preventScroll: true }); });
  sec.addEventListener("click", function (e) {
    var t = e.target.closest("#ba-showall"); if (!t) return;
    showAll = !showAll; render();
  });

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
