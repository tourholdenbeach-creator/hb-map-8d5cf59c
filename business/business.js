/* Business owners: sign in with the access code Keith/Bo issued, edit the listing, publish. */
(function () {
  "use strict";
  var API = ((window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev").replace(/\/+$/, "");
  var KEY = "hb-biz-code";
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
  var biz = null, code = "", logoData = "", photoData = "", dealPhotoData = "", removeLogo = false, removePhoto = false, removeDealPhoto = false, busy = false;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function fmtCode(v) {
    var s = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    return s.replace(/(.{4})(?=.)/g, "$1-");
  }
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3200); }
  function show(id) { ["screen-signin", "screen-edit", "screen-done"].forEach(function (s) { $(s).hidden = s !== id; }); $("btn-signout").hidden = id === "screen-signin"; window.scrollTo(0, 0); }
  function savedCode() { try { return localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function keepCode(c, remember) {
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); (remember ? localStorage : sessionStorage).setItem(KEY, c); } catch (e) { /* private mode */ }
  }
  function forget() { try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

  function api(method, path, body) {
    return fetch(API + path, {
      method: method, credentials: "omit", cache: "no-store",
      headers: Object.assign({ "X-Biz-Code": code }, body ? { "Content-Type": "application/json" } : {}),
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
      keepCode(code, remember);
      biz = j.business; fill(); show("screen-edit");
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
      if (!j.ok) { $("save-err").textContent = j.error || "Couldn't save. Try again."; if (j._status === 401) { forget(); show("screen-signin"); $("signin-err").textContent = j.error; } return; }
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

  $("code").addEventListener("input", function () { var p = this.selectionStart === this.value.length; this.value = fmtCode(this.value); if (p) this.selectionStart = this.selectionEnd = this.value.length; });
  $("signin-form").addEventListener("submit", function (e) { e.preventDefault(); signin($("code").value, $("remember").checked); });
  $("btn-save").addEventListener("click", save);
  $("btn-edit-again").addEventListener("click", function () { show("screen-edit"); });
  $("btn-signout").addEventListener("click", function () { forget(); biz = null; code = ""; $("code").value = ""; show("screen-signin"); });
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

  /* #code=XXXX-XXXX-XXXX in a link or QR fills the box (the part after # never reaches any server). */
  var m = /(?:^|[#&])code=([A-Za-z0-9-]{12,16})/.exec(location.hash || "");
  if (m) {
    history.replaceState(null, "", location.pathname);
    $("code").value = fmtCode(m[1]);
    signin(m[1], true);
  } else if (savedCode()) {
    signin(savedCode(), !!(function () { try { return localStorage.getItem(KEY); } catch (e) { return ""; } })(), true);
  } else {
    show("screen-signin");
  }
})();
