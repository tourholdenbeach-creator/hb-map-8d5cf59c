/* Business owners: sign in with the access code Keith/Bo issued, edit the listing, publish. */
(function () {
  "use strict";
  var API = ((window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev").replace(/\/+$/, "");
  var KEY = "hb-biz-code", KEY_S = "hb-biz-session";
  var FIELDS = ["description", "hours", "phone", "website", "instagram", "facebook", "services", "menu_url"];
  /* Listing levels (cumulative). Keith sets the level on /admin/; the owner sees it read-only and edits what it includes. */
  var LEVELS = ["free", "basic", "featured", "premium"], LEVEL_NAMES = ["Free", "Basic", "Featured", "Premium"];
  var NEED = { phone: 0, website: 1, facebook: 1, description: 2, instagram: 2, hours: 2, services: 3, menu_url: 3 };
  var MAX_GALLERY = 6;
  var gal = [], galNew = [], galRemoved = [];
  function lvl() { var n = LEVELS.indexOf(biz && biz.level); return n >= 0 ? n : (biz && biz.featured ? 2 : 0); }
  var DEAL_FIELDS = ["deal_type", "deal_value", "deal_what", "deal_with", "deal_days", "deal_times", "deal_title", "deal_code", "deal_fine", "deal_end"];
  /* Which deal fields each template uses, and how its labels read. */
  var DEAL_UI = {
    pct:    { use: ["deal_value", "deal_what"], vLabel: "Percent off", vPh: "20", wLabel: "On what? (optional)", wPh: "any entr\u00e9e" },
    amt:    { use: ["deal_value", "deal_what"], vLabel: "Dollars off", vPh: "5", wLabel: "On what? (optional)", wPh: "a purchase of $25 or more" },
    bogo:   { use: ["deal_what"], wLabel: "On what? (optional)", wPh: "any smoothie" },
    happy:  { use: ["deal_what", "deal_days", "deal_times"], wLabel: "What's included? (optional)", wPh: "drafts and appetizers" },
    free:   { use: ["deal_what", "deal_with"], wLabel: "Free item", wPh: "cookie" },
    code:   { use: ["deal_code", "deal_title"], tLabel: "What the code gets them (optional)", tPh: "10% off your order" },
    custom: { use: ["deal_title"], tLabel: "Deal headline", tPh: "Free sprinkles with any cone" }
  };
  var dealOn = false, dealDays = {};
  var $ = function (id) { return document.getElementById(id); };
  var session = "", pinInfo = null;
  var biz = null, code = "", logoData = "", photoData = "", dealPhotoData = "", removeLogo = false, removePhoto = false, removeDealPhoto = false, busy = false;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function fmtCode(v) {
    var s = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    return s.replace(/(.{4})(?=.)/g, "$1-");
  }
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3200); }
  function show(id) { ["screen-signin", "screen-edit", "screen-done", "screen-pincreate", "screen-people"].forEach(function (s) { $(s).hidden = s !== id; }); $("btn-signout").hidden = id === "screen-signin"; window.scrollTo(0, 0); }
  function savedCode() { try { return localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function keepCode(c, remember) {
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); (remember ? localStorage : sessionStorage).setItem(KEY, c); } catch (e) { /* private mode */ }
  }
  function forget() { try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); localStorage.removeItem(KEY_S); sessionStorage.removeItem(KEY_S); sessionStorage.removeItem(KEY_ADM); localStorage.removeItem(KEY_ADM_IN); } catch (e) { /* ignore */ } }
  /* Admin preview (Dec 15, 2026): /admin/ "Open their business page" hands over a 1-hour token through localStorage (same site);
     it is moved to this tab's sessionStorage right away and never replaces the owner's own saved code or PIN sign-in. */
  var KEY_ADM = "hb-biz-admin-session", KEY_ADM_IN = "hb-biz-admin-as";

  function api(method, path, body) {
    return fetch(API + path, {
      method: method, credentials: "omit", cache: "no-store",
      headers: Object.assign(code ? { "X-Biz-Code": code } : session ? { "X-Biz-Session": session } : {}, body ? { "Content-Type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }

  function mapUrl() { return biz && !biz.demo ? "../?biz=" + encodeURIComponent(biz.business_id) : ""; }

  function fill() {
    $("biz-name").textContent = biz.name;
    $("biz-sub").textContent = [biz.category, biz.address].filter(Boolean).join(" · ");
    /* Business Listing Form (Google Form), prefilled with this business's ID */
    var fl = $("biz-form-link");
    if (fl) { fl.hidden = !!biz.demo; fl.href = "https://docs.google.com/forms/d/e/1FAIpQLSfih1uboQNxV7b9kXW0Ov33Uty0PjnbdEgnuTwHUCYW-qxmlQ/viewform?usp=pp_url&entry.2070691065=" + encodeURIComponent(biz.business_id || ""); }
    var n = lvl();
    var chip = $("biz-chip");
    chip.textContent = (n >= 2 ? "★ " : "") + LEVEL_NAMES[n] + " listing";
    chip.classList.toggle("featured", n >= 2);
    chip.classList.toggle("premium", n >= 3);
    $("lv-name").textContent = LEVEL_NAMES[n];
    Array.prototype.forEach.call($("lv-steps").children, function (li) { var k = Number(li.getAttribute("data-lv")); li.className = k === n ? "now" : k < n ? "inc" : ""; });
    $("lv-help").hidden = n >= 3;
    Array.prototype.forEach.call(document.querySelectorAll(".lvsec"), function (sec) {
      var locked = Number(sec.getAttribute("data-need")) > n;
      sec.classList.toggle("locked", locked);
      Array.prototype.forEach.call(sec.querySelectorAll("input,textarea,select,button"), function (el) { el.disabled = locked; });
      Array.prototype.forEach.call(sec.querySelectorAll("label.btn"), function (el) { el.classList.toggle("disabled", locked); });
    });
    $("demo-banner").hidden = !biz.demo;
    $("pending-banner").hidden = !(biz.pending && biz.pending.length);
    $("btn-save").textContent = biz.review ? "Send to Keith for approval" : "Save & publish";
    FIELDS.forEach(function (f) { $("f-" + f).value = biz.listing[f] || ""; });
    fillDeal();
    logoData = photoData = dealPhotoData = ""; removeLogo = removePhoto = removeDealPhoto = false;
    setThumb("logo", biz.listing.logo); setThumb("photo", biz.listing.photo); setThumb("dealphoto", biz.listing.deal_photo);
    gal = (biz.listing.gallery || []).slice(); galNew = []; galRemoved = []; paintGallery();
    var m = mapUrl();
    ["view-map", "done-map"].forEach(function (id) { var a = $(id); a.hidden = !m; if (m) a.href = m; });
    counts(); preview();
    if (window.HBBizAI) window.HBBizAI.render(biz);
  }
  function setThumb(kind, url) {
    var t = $(kind + "-thumb");
    t.style.backgroundImage = url ? "url(\"" + String(url).replace(/"/g, "%22") + "\")" : "";
    t.classList.toggle("has", !!url);
    $(kind + "-remove").hidden = !url;
  }
  /* ---- deal editor ---- */
  function setDealOpen(on) { dealOn = on; $("deal-empty").hidden = on; $("deal-form").hidden = !on; }
  function fillDeal() {
    var L = biz.listing || {};
    DEAL_FIELDS.forEach(function (f) { var el = $("f-" + f); if (el) el.value = L[f] || ""; });
    $("f-deal_type").value = L.deal_type || "pct";
    var tm = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(L.deal_times || "");
    $("f-deal_start").value = tm ? tm[1] : ""; $("f-deal_stop").value = tm ? tm[2] : "";
    dealDays = {}; String(L.deal_days || "").split(",").forEach(function (d) { if (d) dealDays[d] = 1; });
    paintDays();
    setDealOpen(!!L.deal_type);
    dealType();
    var v = biz.deal_views;
    var dv = $("deal-views");
    dv.hidden = !(L.deal_type && v);
    if (v) dv.textContent = "Deal views: " + (v.d7 || 0) + " in the last 7 days, " + (v.d30 || 0) + " in the last 30 days.";
  }
  function paintDays() {
    Array.prototype.forEach.call($("deal-days").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", dealDays[b.getAttribute("data-day")] ? "true" : "false"); });
  }
  function dealType() {
    var t = $("f-deal_type").value, ui = DEAL_UI[t] || DEAL_UI.custom;
    Array.prototype.forEach.call(document.querySelectorAll("#deal-form .dfield"), function (el) { el.hidden = (el.getAttribute("data-for") || "").split(" ").indexOf(t) < 0; });
    if (ui.vLabel) { $("l-deal_value").textContent = ui.vLabel; $("f-deal_value").placeholder = ui.vPh; }
    if (ui.wLabel) { $("l-deal_what").textContent = ui.wLabel; $("f-deal_what").placeholder = ui.wPh; }
    if (ui.tLabel) { $("l-deal_title").textContent = ui.tLabel; $("f-deal_title").placeholder = ui.tPh; }
  }
  /* The deal as the map will receive it ({type, value, ...}), or null when there isn't one. Only fields the template uses are kept. */
  function dealValues() {
    if (!dealOn) return null;
    var t = $("f-deal_type").value, ui = DEAL_UI[t] || DEAL_UI.custom, d = { type: t };
    ui.use.forEach(function (f) {
      var k = f.replace(/^deal_/, "");
      if (f === "deal_days") d.days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].filter(function (x) { return dealDays[x]; }).join(",");
      else if (f === "deal_times") { var a = $("f-deal_start").value, b = $("f-deal_stop").value; d.times = a && b ? a + "-" + b : ""; }
      else d[k] = val(f);
    });
    d.fine = val("deal_fine"); d.end = $("f-deal_end").value || "";
    if (d.value) d.value = d.value.replace(/[$%\s]/g, "");
    if (d.code) d.code = d.code.toUpperCase().replace(/[^A-Z0-9_\-]/g, "");
    return d;
  }
  function dealPhotoNow() { return dealPhotoData || (removeDealPhoto ? "" : (biz && biz.listing.deal_photo) || ""); }

  function counts() { $("c-description").textContent = $("f-description").value.length; }

  function val(f) { return $("f-" + f).value.trim(); }
  function preview() {
    if (!biz) return;
    var n = lvl(), feat = n >= 2;
    var photo = feat ? photoData || (removePhoto ? "" : biz.listing.photo) : "";
    var logo = feat ? logoData || (removeLogo ? "" : biz.listing.logo) : "";
    var g = "";
    var h = '<div class="kicker">On the map · ' + LEVEL_NAMES[n] + (biz.demo ? " · demo" : "") + "</div>";
    if (photo) h += '<img class="photo" src="' + esc(photo) + '" alt="">';
    if (logo) h += '<img class="logo" src="' + esc(logo) + '" alt="">';
    h += '<b class="nm">' + esc(biz.name) + "</b>" + (n >= 3 ? ' <span class="prem">Premium</span>' : "");
    if (n >= 1) h += '<span class="meta">' + esc([biz.category, biz.address].filter(Boolean).join(" • ")) + "</span>";
    if (feat && val("description")) h += '<p class="desc">' + esc(val("description")) + "</p>";
    var dv = feat ? dealValues() : null;
    var dealShown = !!(dv && window.HBDeal && HBDeal.headline(dv));
    h += '<div class="acts">';
    if (dealShown) h += '<span class="dealb">Deal</span>';
    if (val("phone")) h += '<span class="call">Call ' + esc(val("phone")) + "</span>";
    h += "<span>Directions</span>";
    if (n >= 1 && val("website")) h += '<span class="web">Website</span>';
    if (feat && val("instagram")) h += '<span class="web">Instagram</span>';
    if (n >= 1 && val("facebook")) h += '<span class="web">Facebook</span>';
    h += "</div>";
    if (n >= 3) h += '<span class="profb">See full profile</span>';
    $("pcard").innerHTML = h;
    var cp = $("coupon-preview");
    cp.hidden = !dealShown;
    if (dealShown) {
      var dd = Object.assign({}, dv, { photo: dealPhotoNow() });
      var note = HBDeal.ended(dd) ? '<p class="ended">This deal has ended, so it is hidden from the map. Change the last day to bring it back.</p>' : "";
      $("coupon-box").innerHTML = note + HBDeal.couponHtml(dd, biz.name, { ghost: !feat });
    } else if (dv && !HBDeal.headline(dv)) {
      /* started but not filled in enough to show */
    }
  }

  /* Resize on the device: logo ≤600 px, photo ≤1200 px, JPEG on white, shrink until under the size cap. */
  function shrink(file, maxSide, maxBytes) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || "image/")) { reject(new Error("Pick a picture file.")); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var side = maxSide, q = 0.85, out = "";
        for (var i = 0; i < 8; i++) {
          var s = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
          var c = document.createElement("canvas"); c.width = w; c.height = h;
          var ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
          out = c.toDataURL("image/jpeg", q);
          if (out.length * 0.75 <= maxBytes) break;
          if (q > 0.6) q -= 0.1; else side = Math.round(side * 0.8);
        }
        if (out.length * 0.75 > maxBytes) reject(new Error("That picture is too big. Try another one."));
        else resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("That picture couldn't be opened. Try a JPG or PNG.")); };
      img.src = url;
    });
  }
  function onPick(kind) {
    var input = $(kind + "-file");
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      shrink(f, kind === "logo" ? 600 : 1200, kind === "logo" ? 200 * 1024 : 350 * 1024).then(function (d) {
        if (kind === "logo") { logoData = d; removeLogo = false; } else if (kind === "dealphoto") { dealPhotoData = d; removeDealPhoto = false; } else { photoData = d; removePhoto = false; }
        setThumb(kind, d); preview();
      }).catch(function (e) { toast(e.message); });
    });
    $(kind + "-remove").addEventListener("click", function () {
      if (kind === "logo") { logoData = ""; removeLogo = true; } else if (kind === "dealphoto") { dealPhotoData = ""; removeDealPhoto = true; } else { photoData = ""; removePhoto = true; }
      setThumb(kind, ""); preview();
    });
  }

  /* ---- Premium gallery ---- */
  function paintGallery() {
    var box = $("gallery"); if (!box) return;
    var h = "";
    gal.forEach(function (g, i) { h += '<div class="gthumb" style="background-image:url(&quot;' + esc(g.url) + '&quot;)"><button type="button" class="grm" data-gk="0" data-gi="' + i + '" aria-label="Remove photo ' + (i + 1) + '">×</button></div>'; });
    galNew.forEach(function (d, i) { h += '<div class="gthumb new" style="background-image:url(&quot;' + d + '&quot;)"><button type="button" class="grm" data-gk="1" data-gi="' + i + '" aria-label="Remove new photo">×</button><span>New</span></div>'; });
    box.innerHTML = h || '<p class="hint">No gallery photos yet.</p>';
    var total = gal.length + galNew.length;
    $("gallery-count").textContent = total + " of " + MAX_GALLERY + " photos" + (galNew.length || galRemoved.length ? " · tap Save to publish changes" : "");
    var full = total >= MAX_GALLERY, locked = lvl() < 3;
    $("gallery-file").disabled = full || locked;
    $("gallery-add-btn").classList.toggle("disabled", full || locked);
  }
  $("gallery").addEventListener("click", function (e) {
    var b = e.target.closest("button.grm"); if (!b || lvl() < 3) return;
    var i = Number(b.getAttribute("data-gi"));
    if (b.getAttribute("data-gk") === "1") galNew.splice(i, 1);
    else { var g = gal.splice(i, 1)[0]; if (g) galRemoved.push(g.id); }
    paintGallery();
  });
  $("gallery-file").addEventListener("change", function () {
    var files = Array.prototype.slice.call(this.files || []);
    this.value = "";
    var room = MAX_GALLERY - gal.length - galNew.length;
    if (files.length > room) toast("Up to " + MAX_GALLERY + " gallery photos. Added the first " + Math.max(0, room) + ".");
    files.slice(0, Math.max(0, room)).reduce(function (p, f) {
      return p.then(function () { return shrink(f, 1200, 300 * 1024).then(function (d) { galNew.push(d); paintGallery(); }); });
    }, Promise.resolve()).catch(function (e) { toast(e.message); });
  });

  function signin(c, remember, quiet) {
    code = fmtCode(c);
    if (code.replace(/-/g, "").length !== 12) { if (!quiet) $("signin-err").textContent = "Codes have 12 letters and numbers."; return Promise.resolve(); }
    $("btn-signin").disabled = true; $("signin-err").textContent = quiet ? "" : "Checking…";
    return api("POST", "/biz/signin").then(function (j) {
      $("btn-signin").disabled = false;
      if (!j.ok) {
        $("signin-err").textContent = j.error || "Couldn't sign in. Try again.";
        if (j._status === 401) forget();
        show("screen-signin");
        return;
      }
      $("signin-err").textContent = "";
      session = ""; try { localStorage.removeItem(KEY_S); sessionStorage.removeItem(KEY_S); } catch (e) { /* ignore */ }
      keepCode(code, remember);
      biz = j.business; pinInfo = j.pin || { via: "code", role: "owner", owner_set: true }; afterSignin();
    }).catch(function () { $("btn-signin").disabled = false; $("signin-err").textContent = "Couldn't reach the map server. Check your connection."; show("screen-signin"); });
  }

  function save() {
    if (busy || !biz) return;
    busy = true; $("btn-save").disabled = true; $("save-err").textContent = "";
    var label = $("btn-save").textContent; $("btn-save").textContent = "Saving…";
    var n = lvl();
    var listing = {}; FIELDS.forEach(function (f) { if (NEED[f] <= n) listing[f] = val(f); });
    var dv = n >= 2 ? dealValues() : null;
    if (n >= 2) DEAL_FIELDS.forEach(function (f) { listing[f] = dv ? (dv[f.replace(/^deal_/, "")] || "") : ""; });
    var body = { listing: listing };
    if (n >= 3 && (galNew.length || galRemoved.length)) { body.gallery_add = galNew.slice(0, MAX_GALLERY - gal.length); body.gallery_remove = galRemoved.slice(); }
    if (n < 2) { logoData = photoData = dealPhotoData = ""; removeLogo = removePhoto = removeDealPhoto = false; }
    if (logoData) body.logo_data = logoData;
    if (photoData) body.photo_data = photoData;
    if (dealPhotoData && dv) body.deal_photo_data = dealPhotoData;
    if (removeLogo) body.remove_logo = true;
    if (removePhoto) body.remove_photo = true;
    if (n >= 2 && (removeDealPhoto || (!dv && biz.listing.deal_photo))) body.remove_deal_photo = true;
    api("POST", "/biz/me", body).then(function (j) {
      busy = false; $("btn-save").disabled = false; $("btn-save").textContent = label;
      if (!j.ok) { $("save-err").textContent = j.error || "Couldn't save. Try again."; if (j._status === 401) { signedOut(j.error); } return; }
      var oldViews = biz.deal_views;
      biz = j.business; biz.deal_views = j.business.deal_views || oldViews; fill();
      if (j.unchanged) { toast("Nothing changed."); return; }
      if (j.live) {
        $("done-title").textContent = biz.demo ? "Saved (demo)" : "You're live!";
        $("done-msg").textContent = biz.demo ? "This demo business never shows on the public map. A real business's changes go live on the map right away." :
          "Your changes are on the map now. Visitors see them the next time they open it, usually within a minute.";
      } else {
        $("done-title").textContent = "Sent for approval";
        $("done-msg").textContent = "Keith or Bo will OK it with one tap, then it shows on the map.";
      }
      show("screen-done");
    }).catch(function () { busy = false; $("btn-save").disabled = false; $("btn-save").textContent = label; $("save-err").textContent = "Couldn't reach the map server. Your edits are still here; tap Save again."; });
  }


  /* ---------- Dec 15, 2026: PIN sign-in, Create your PIN, People with access ----------
     The Worker hands back a signed session token after a PIN sign-in; only that token is kept on the device
     (localStorage when "Keep me signed in" is on, otherwise sessionStorage). PINs are never stored here. */
  var LAST = "hb-biz-last", SKIP = "hb-biz-pinskip", RESET = "hb-biz-reset", pcMode = "create";
  var bizList = null, picked = null, people = [];
  function savedSession() { try { return localStorage.getItem(KEY_S) || sessionStorage.getItem(KEY_S) || ""; } catch (e) { return ""; } }
  function keepSession(t, remember) {
    try { localStorage.removeItem(KEY_S); sessionStorage.removeItem(KEY_S); (remember ? localStorage : sessionStorage).setItem(KEY_S, t); } catch (e) { /* private mode */ }
  }
  function lastBiz() { try { return JSON.parse(localStorage.getItem(LAST) || "null"); } catch (e) { return null; } }
  function keepLast(o) { try { localStorage.setItem(LAST, JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function skipped() { try { return sessionStorage.getItem(SKIP) === (biz && biz.business_id); } catch (e) { return false; } }
  function fmtDay(iso) { try { return iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""; } catch (e) { return ""; } }
  function digits(el) { el.addEventListener("input", function () { var v = this.value.replace(/\D/g, "").slice(0, 8); if (v !== this.value) this.value = v; }); }
  function pinProblem(p, p2) {
    if (!/^\d{6,8}$/.test(p)) return "PINs are 6 to 8 numbers.";
    if (p2 != null && p !== p2) return "The two PINs don't match.";
    return "";
  }

  function paintWho() {
    var p = pinInfo || {};
    $("whoami").textContent = p.via === "admin" ? "Admin preview: " + p.name + " (1 hour)" : p.via === "pin" ? "Signed in as " + p.name + (p.role === "owner" ? " (owner)" : " (helper)") : "Signed in with your access code";
    $("btn-people").hidden = p.via === "admin";
    $("pin-nudge").hidden = p.via !== "code";
    $("nudge-text").textContent = p.owner_set ? "You're signed in as the owner with your access code. Your PIN still works as before." : "Make a PIN so you can sign in on any phone or computer without the code.";
    $("btn-nudge").textContent = p.owner_set ? "Change PIN" : "Create my PIN";
    $("pin-nudge").classList.toggle("calm", !!p.owner_set);
  }
  function wantsReset() { try { return sessionStorage.getItem(RESET) === "1"; } catch (e) { return false; } }
  function afterSignin() {
    fill(); paintWho();
    var viaCode = pinInfo && pinInfo.via === "code";
    if (viaCode && pinInfo.owner_set && wantsReset()) showPinCreate("reset");
    else if (viaCode && !pinInfo.owner_set && !skipped()) showPinCreate("create");
    else show("screen-edit");
  }

  /* --- sign-in tabs --- */
  function setTab(which) {
    var pinTab = which === "pin";
    $("tab-code").setAttribute("aria-selected", pinTab ? "false" : "true");
    $("tab-pin").setAttribute("aria-selected", pinTab ? "true" : "false");
    $("signin-form").hidden = pinTab; $("pin-form").hidden = !pinTab;
    if (pinTab) loadBizList();
  }
  function loadBizList() {
    if (bizList) return Promise.resolve(bizList);
    return fetch("../data/businesses.geojson").then(function (r) { return r.json(); }).then(function (fc) {
      bizList = (fc.features || []).map(function (f) { return f.properties || {}; }).filter(function (p) { return p.id && p.name; });
      return bizList;
    }).catch(function () { bizList = []; return bizList; });
  }
  function paintPicked() {
    var box = $("pin-biz-picked");
    if (picked) {
      box.innerHTML = "<div><b>" + esc(picked.name) + "</b><small>" + (picked.pin ? "Pin " + esc(picked.pin) : "") + (picked.category ? " · " + esc(picked.category) : "") + '</small></div><button type="button" class="btn ghost small" id="pin-biz-change">Change</button>';
      box.hidden = false; $("pin-biz").hidden = true; $("pin-biz-results").innerHTML = "";
    } else { box.hidden = true; box.innerHTML = ""; $("pin-biz").hidden = false; }
  }
  $("tab-code").addEventListener("click", function () { setTab("code"); });
  $("tab-pin").addEventListener("click", function () { setTab("pin"); });
  $("pin-biz").addEventListener("input", function () {
    var q = this.value.trim().toLowerCase(), ul = $("pin-biz-results");
    if (q.length < 2 && !/^#?\d+$/.test(q)) { ul.innerHTML = ""; return; }
    loadBizList().then(function (list) {
      var n = q.replace(/^#/, "");
      var hits = list.filter(function (p) { return String(p.pin) === n || (p.name || "").toLowerCase().indexOf(q) >= 0; }).slice(0, 6);
      ul.innerHTML = hits.map(function (p) {
        return '<li><button type="button" data-bid="' + esc(p.id) + '"><b>' + esc(p.name) + "</b><small>Pin " + esc(p.pin) + (p.category ? " · " + esc(p.category) : "") + (p.address ? " · " + esc(p.address) : "") + "</small></button></li>";
      }).join("") || '<li class="none">No business on the map matches. Try fewer letters or your pin #.</li>';
    });
  });
  $("pin-biz-results").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-bid]"); if (!b) return;
    var p = (bizList || []).filter(function (x) { return x.id === b.getAttribute("data-bid"); })[0]; if (!p) return;
    picked = { id: p.id, name: p.name, pin: p.pin, category: p.category || "" }; paintPicked();
    $("pin-biz").value = ""; $("pin-name").focus();
  });
  $("pin-biz-picked").addEventListener("click", function (e) {
    if (!e.target.closest("#pin-biz-change")) return;
    picked = null; paintPicked(); $("pin-biz").focus();
  });
  digits($("pin-pin")); digits($("pc-pin")); digits($("pc-pin2")); digits($("pp-pin")); digits($("pm-pin")); digits($("pm-pin2"));
  $("pin-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("pin-err"), nm = $("pin-name").value.trim(), pn = $("pin-pin").value.trim(), remember = $("pin-remember").checked;
    if (!picked) { err.textContent = "Pick your business first."; $("pin-biz").focus(); return; }
    if (!nm) { err.textContent = "Type your name."; $("pin-name").focus(); return; }
    var bad = pinProblem(pn); if (bad) { err.textContent = bad; $("pin-pin").focus(); return; }
    err.textContent = "Checking…"; $("btn-pin-signin").disabled = true;
    fetch(API + "/biz/pin/signin", { method: "POST", credentials: "omit", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ business_id: picked.id, name: nm, pin: pn, remember: remember }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); })
      .then(function (j) {
        $("btn-pin-signin").disabled = false; $("pin-pin").value = "";
        if (!j.ok) { err.textContent = j.error || "Couldn't sign in. Try again."; return; }
        err.textContent = "";
        code = ""; try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch (e2) { /* ignore */ }
        session = j.token; keepSession(j.token, remember);
        keepLast({ id: picked.id, name: picked.name, pin: picked.pin, category: picked.category, person: nm });
        biz = j.business; pinInfo = j.pin; afterSignin();
      }).catch(function () { $("btn-pin-signin").disabled = false; err.textContent = "Couldn't reach the map server. Check your connection."; });
  });
  function resumeSession(t) {
    session = t; code = "";
    return api("GET", "/biz/me").then(function (j) {
      if (!j.ok) { forget(); session = ""; setTab("pin"); $("pin-err").textContent = j._status === 401 ? "Your sign-in ended. Please sign in again." : (j.error || ""); show("screen-signin"); return; }
      biz = j.business; pinInfo = j.pin; afterSignin();
    }).catch(function () { setTab("pin"); $("pin-err").textContent = "Couldn't reach the map server. Check your connection."; show("screen-signin"); });
  }

  /* --- Create your PIN (first sign-in with the access code) --- */
  /* mode "create": first owner PIN. mode "reset": Forgot your PIN (signed in with the code) -> the new PIN replaces the old owner PIN. */
  function showPinCreate(mode) {
    pcMode = mode === "reset" || (mode !== "create" && pinInfo && pinInfo.owner_set) ? "reset" : "create";
    var reset = pcMode === "reset";
    $("pc-err").textContent = ""; $("pc-pin").value = ""; $("pc-pin2").value = "";
    var fromForgot = wantsReset();
    $("pc-title").textContent = reset ? (fromForgot ? "Set a new PIN" : "Change PIN") : "Create your PIN";
    $("pc-intro").innerHTML = reset ? "You're signed in with your access code, so you're the owner. Your new PIN <b>replaces your old one</b>, and any phone still signed in with the old PIN is signed out." :
      "Pick a PIN once and you won't need the QR code again. Next time, choose <b>Sign in with PIN</b> on any phone or computer and enter your business, your name and this PIN. Your access code still works as a backup.";
    $("btn-pc").textContent = reset ? "Save new PIN" : "Save my PIN";
    $("btn-pc-skip").textContent = reset ? "Cancel" : "Skip for now";
    $("btn-pc-skip").nextElementSibling.hidden = reset;
    show("screen-pincreate");
    if (reset) {
      var l = lastBiz(); if (l && l.id === (biz && biz.business_id) && l.person) $("pc-name").value = l.person;
      api("GET", "/biz/pin/people").then(function (j) {
        var owners = ((j && j.people) || []).filter(function (p) { return p.role === "owner"; });
        if (owners.length === 1 && !$("pc-name").value) $("pc-name").value = owners[0].name;
      }).catch(function () { /* ignore */ });
    }
    setTimeout(function () { $(reset ? "pc-pin" : "pc-name").focus(); }, 50);
  }
  $("pc-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("pc-err"), nm = $("pc-name").value.trim(), p1 = $("pc-pin").value.trim(), p2 = $("pc-pin2").value.trim();
    if (!nm) { err.textContent = "Type your name. You'll use it to sign in."; $("pc-name").focus(); return; }
    var bad = pinProblem(p1, p2); if (bad) { err.textContent = bad; return; }
    err.textContent = "Saving…"; $("btn-pc").disabled = true;
    var reset = pcMode === "reset";
    api("POST", reset ? "/biz/pin/owner-reset" : "/biz/pin/people", { name: nm, pin: p1, role: "owner" }).then(function (j) {
      $("btn-pc").disabled = false;
      if (!j.ok) { err.textContent = j.error || "Couldn't save your PIN. Try again."; return; }
      $("pc-pin").value = ""; $("pc-pin2").value = ""; err.textContent = "";
      pinInfo = Object.assign({}, pinInfo, j.pin || {}, { owner_set: true });
      keepLast({ id: biz.business_id, name: biz.name, pin: "", category: biz.category || "", person: nm });
      try { sessionStorage.removeItem(RESET); } catch (e2) { /* ignore */ }
      paintWho(); show("screen-edit");
      toast(reset ? "New PIN saved. Your old PIN no longer works." : "PIN saved. Next time tap Sign in with PIN.");
    }).catch(function () { $("btn-pc").disabled = false; err.textContent = "Couldn't reach the map server. Try again."; });
  });
  $("btn-pc-skip").addEventListener("click", function () { try { sessionStorage.removeItem(RESET); if (pcMode === "create") sessionStorage.setItem(SKIP, biz.business_id); } catch (e) { /* ignore */ } show("screen-edit"); });
  $("btn-nudge").addEventListener("click", function () { showPinCreate(pinInfo && pinInfo.owner_set ? "reset" : "create"); });
  $("btn-forgot").addEventListener("click", function () { var f = $("forgot-help"); f.hidden = !f.hidden; this.setAttribute("aria-expanded", f.hidden ? "false" : "true"); });
  $("btn-forgot-code").addEventListener("click", function () {
    try { sessionStorage.setItem(RESET, "1"); } catch (e) { /* ignore */ }
    setTab("code"); $("signin-err").textContent = "Enter your access code (or scan your QR code). You'll go straight to Set a new PIN."; $("code").focus();
  });

  /* --- People with access --- */
  function paintPeople() {
    var max = (pinInfo && pinInfo.max_people) || 5;
    $("pp-list").innerHTML = people.map(function (p) {
      var meta = "Added " + fmtDay(p.created_at) + (p.last_signin ? " · last signed in " + fmtDay(p.last_signin) : " · hasn't signed in yet");
      return '<li data-pid="' + esc(p.id) + '"><div class="row1"><span class="nm">' + esc(p.name) + (p.me ? " (you)" : "") + '</span><span class="role' + (p.role === "owner" ? " owner" : "") + '">' + (p.role === "owner" ? "Owner" : "Helper") + "</span></div>" +
        '<p class="meta">' + esc(meta) + "</p>" +
        '<div class="acts"><button type="button" class="btn ghost" data-newpin="' + esc(p.id) + '">Set new PIN</button>' +
        (p.me ? "" : '<button type="button" class="btn danger" data-remove="' + esc(p.id) + '">Remove</button>') + "</div>" +
        '<div class="setpin" data-setpin="' + esc(p.id) + '" hidden><input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="new-password" placeholder="New PIN" aria-label="New PIN for ' + esc(p.name) + '"><button type="button" class="btn" data-savepin="' + esc(p.id) + '">Save</button></div></li>';
    }).join("") || '<li class="meta">Nobody has a PIN yet. Add yourself first so you can sign in without the code.</li>';
    $("pp-count").textContent = people.length + " of " + max + " people.";
    var full = people.length >= max;
    $("btn-pp-add").disabled = full;
    $("pp-err").textContent = full ? "That's the most for one business. Remove someone to add another." : "";
    $("pp-co").checked = !people.some(function (p) { return p.role === "owner"; });
  }
  function openPeople() {
    var owner = pinInfo && pinInfo.role === "owner", viaPin = pinInfo && pinInfo.via === "pin";
    $("pp-owner-card").hidden = !owner; $("pp-add-card").hidden = !owner;
    $("pp-mine-card").hidden = !viaPin; $("pp-helper-note").hidden = owner;
    $("pp-mine-who").textContent = viaPin ? "Signed in as " + pinInfo.name + "." : "";
    ["pp-name", "pp-pin", "pm-pin", "pm-pin2"].forEach(function (id) { $(id).value = ""; });
    $("pm-err").textContent = ""; $("pp-err").textContent = "";
    show("screen-people");
    if (!owner) return;
    $("pp-list").innerHTML = '<li class="meta">Loading…</li>';
    api("GET", "/biz/pin/people").then(function (j) {
      if (!j.ok) { $("pp-list").innerHTML = '<li class="meta">' + esc(j.error || "Couldn't load.") + "</li>"; if (j._status === 401) signedOut(j.error); return; }
      people = j.people || []; if (j.pin) pinInfo = Object.assign({}, pinInfo, j.pin); paintPeople();
    }).catch(function () { $("pp-list").innerHTML = '<li class="meta">Couldn\'t reach the map server.</li>'; });
  }
  function signedOut(msg) { forget(); session = ""; code = ""; biz = null; setTab(pinInfo && pinInfo.via === "pin" ? "pin" : "code"); show("screen-signin"); $(pinInfo && pinInfo.via === "pin" ? "pin-err" : "signin-err").textContent = msg || "Please sign in again."; }
  $("btn-people").addEventListener("click", openPeople);
  $("btn-pp-back").addEventListener("click", function () { paintWho(); show("screen-edit"); });
  $("btn-pp-add").addEventListener("click", function () {
    var err = $("pp-err"), nm = $("pp-name").value.trim(), pn = $("pp-pin").value.trim();
    if (!nm) { err.textContent = "Type their name, like Sarah (clerk)."; $("pp-name").focus(); return; }
    var bad = pinProblem(pn); if (bad) { err.textContent = bad; $("pp-pin").focus(); return; }
    err.textContent = "Adding…"; this.disabled = true; var btn = this;
    api("POST", "/biz/pin/people", { name: nm, pin: pn, role: $("pp-co").checked ? "owner" : "helper" }).then(function (j) {
      btn.disabled = false;
      if (!j.ok) { err.textContent = j.error || "Couldn't add them."; if (j._status === 401) signedOut(j.error); return; }
      $("pp-name").value = ""; $("pp-pin").value = ""; err.textContent = "";
      people = j.people || people; if (j.pin) pinInfo = Object.assign({}, pinInfo, j.pin); paintPeople(); paintWho();
      toast(j.person.name + " can sign in now.");
    }).catch(function () { btn.disabled = false; err.textContent = "Couldn't reach the map server."; });
  });
  $("pp-list").addEventListener("click", function (e) {
    var t = e.target.closest("button"); if (!t) return;
    var np = t.getAttribute("data-newpin"), rm = t.getAttribute("data-remove"), sp = t.getAttribute("data-savepin");
    if (np) { var row = $("pp-list").querySelector('[data-setpin="' + np + '"]'); row.hidden = !row.hidden; if (!row.hidden) { digits(row.querySelector("input")); row.querySelector("input").focus(); } }
    else if (sp) {
      var inp = $("pp-list").querySelector('[data-setpin="' + sp + '"] input'), bad = pinProblem(inp.value.trim());
      if (bad) { toast(bad); inp.focus(); return; }
      api("POST", "/biz/pin/change", { person_id: sp, pin: inp.value.trim() }).then(function (j) {
        inp.value = "";
        if (!j.ok) { toast(j.error || "Couldn't change it."); return; }
        inp.parentNode.hidden = true;
        if (j.token) { session = j.token; keepSession(j.token, !!(function () { try { return localStorage.getItem(KEY_S); } catch (e3) { return ""; } })()); toast("Your new PIN is saved. Other devices are signed out."); }
        else toast("New PIN saved. Tell them, and they're signed out everywhere until they use it.");
      }).catch(function () { toast("Couldn't reach the map server."); });
    }
    else if (rm) {
      var who = people.filter(function (p) { return p.id === rm; })[0];
      if (!confirm("Remove " + ((who && who.name) || "this person") + "? They won't be able to sign in anymore, on any device.")) return;
      api("POST", "/biz/pin/remove", { person_id: rm }).then(function (j) {
        if (!j.ok) { toast(j.error || "Couldn't remove them."); return; }
        people = j.people || []; if (j.pin) pinInfo = Object.assign({}, pinInfo, j.pin); paintPeople(); paintWho();
        toast(((who && who.name) || "They") + " can't sign in anymore.");
      }).catch(function () { toast("Couldn't reach the map server."); });
    }
  });
  $("btn-pm").addEventListener("click", function () {
    var err = $("pm-err"), bad = pinProblem($("pm-pin").value.trim(), $("pm-pin2").value.trim());
    if (bad) { err.textContent = bad; return; }
    err.textContent = "Saving…"; var btn = this; btn.disabled = true;
    api("POST", "/biz/pin/change", { pin: $("pm-pin").value.trim() }).then(function (j) {
      btn.disabled = false; $("pm-pin").value = ""; $("pm-pin2").value = "";
      if (!j.ok) { err.textContent = j.error || "Couldn't change your PIN."; if (j._status === 401) signedOut(j.error); return; }
      if (j.token) { var rem = !!(function () { try { return localStorage.getItem(KEY_S); } catch (e3) { return ""; } })(); session = j.token; keepSession(j.token, rem); }
      err.textContent = ""; toast("Your new PIN is saved. Other devices are signed out.");
    }).catch(function () { btn.disabled = false; err.textContent = "Couldn't reach the map server."; });
  });
  (function prefillLast() {
    var l = lastBiz(); if (!l || !l.id) return;
    picked = { id: l.id, name: l.name, pin: l.pin || "", category: l.category || "" }; paintPicked();
    if (l.person) $("pin-name").value = l.person;
  })();

  $("code").addEventListener("input", function () { var p = this.selectionStart === this.value.length; this.value = fmtCode(this.value); if (p) this.selectionStart = this.selectionEnd = this.value.length; });
  $("signin-form").addEventListener("submit", function (e) { e.preventDefault(); signin($("code").value, $("remember").checked); });
  $("btn-save").addEventListener("click", save);
  $("btn-edit-again").addEventListener("click", function () { show("screen-edit"); });
  $("btn-signout").addEventListener("click", function () { var wasPin = !!session; forget(); biz = null; code = ""; session = ""; pinInfo = null; $("code").value = ""; setTab(wasPin ? "pin" : "code"); show("screen-signin"); });
  FIELDS.forEach(function (f) { $("f-" + f).addEventListener("input", function () { if (f === "description") counts(); preview(); }); });
  DEAL_FIELDS.concat(["deal_start", "deal_stop"]).forEach(function (f) {
    var el = $("f-" + f); if (!el) return;
    el.addEventListener("input", function () { preview(); });
    el.addEventListener("change", function () { if (f === "deal_type") dealType(); preview(); });
  });
  $("deal-days").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-day]"); if (!b) return;
    var d = b.getAttribute("data-day"); if (dealDays[d]) delete dealDays[d]; else dealDays[d] = 1;
    paintDays(); preview();
  });
  $("deal-add").addEventListener("click", function () { setDealOpen(true); dealType(); preview(); var el = $("f-deal_type"); if (el && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" }); });
  $("deal-remove").addEventListener("click", function () {
    DEAL_FIELDS.forEach(function (f) { var el = $("f-" + f); if (el) el.value = ""; });
    $("f-deal_start").value = ""; $("f-deal_stop").value = ""; dealDays = {}; paintDays();
    dealPhotoData = ""; removeDealPhoto = !!(biz && biz.listing.deal_photo); setThumb("dealphoto", "");
    $("f-deal_type").value = "pct"; setDealOpen(false); preview();
    toast("Deal removed. Tap Save & publish to take it off the map.");
  });
  onPick("logo"); onPick("photo"); onPick("dealphoto");
  window.addEventListener("beforeunload", function (e) { if (logoData || photoData || dealPhotoData || galNew.length) { e.preventDefault(); e.returnValue = ""; } });

  /* Shared with biz-ai.js (events + AI pictures). */
  window.HBBiz = {
    api: api, biz: function () { return biz; }, lvl: lvl, toast: toast, signedOut: function (m2) { signedOut(m2); },
    dealHeadline: function () { var dv = dealValues(); return dv && window.HBDeal ? (HBDeal.headline(dv) || "") : ""; },
    usePicture: function (kind, d) {
      if (lvl() < 2) { toast("Photos show on Featured and Premium listings."); return; }
      if (kind === "dealphoto") { if (!dealOn) { setDealOpen(true); dealType(); } dealPhotoData = d; removeDealPhoto = false; }
      else { photoData = d; removePhoto = false; }
      setThumb(kind, d); preview();
      var t = $(kind + "-thumb"); if (t && t.scrollIntoView) t.scrollIntoView({ block: "center", behavior: "smooth" });
      toast("Picture added. Tap " + $("btn-save").textContent + " to put it on the map.");
    }
  };
  var admIn = ""; try { admIn = localStorage.getItem(KEY_ADM_IN) || ""; localStorage.removeItem(KEY_ADM_IN); if (admIn) sessionStorage.setItem(KEY_ADM, admIn); else admIn = sessionStorage.getItem(KEY_ADM) || ""; } catch (e) { admIn = ""; }

  /* #code=XXXX-XXXX-XXXX in a link or QR fills the box (the part after # never reaches any server). */
  var m = /(?:^|[#&])code=([A-Za-z0-9-]{12,16})/.exec(location.hash || "");
  if (admIn && !m) {
    resumeSession(admIn);
  } else if (m) {
    history.replaceState(null, "", location.pathname);
    $("code").value = fmtCode(m[1]);
    signin(m[1], true);
  } else if (/(?:^|[#&])pin\b/.test(location.hash || "")) {
    history.replaceState(null, "", location.pathname);
    setTab("pin"); show("screen-signin");
  } else if (savedCode()) {
    signin(savedCode(), !!(function () { try { return localStorage.getItem(KEY); } catch (e) { return ""; } })(), true);
  } else if (savedSession()) {
    resumeSession(savedSession());
  } else {
    if (lastBiz()) setTab("pin");
    show("screen-signin");
  }
})();
