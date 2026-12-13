/* Business owners: sign in with the access code Keith/Bo issued, edit the listing, publish. */
(function () {
  "use strict";
  var API = ((window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev").replace(/\/+$/, "");
  var KEY = "hb-biz-code";
  var FIELDS = ["description", "hours", "phone", "website", "instagram", "facebook", "deal", "deal_url"];
  var $ = function (id) { return document.getElementById(id); };
  var biz = null, code = "", logoData = "", photoData = "", removeLogo = false, removePhoto = false, busy = false;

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
    var chip = $("biz-chip");
    chip.textContent = biz.featured ? "★ Featured listing" : "Free listing";
    chip.classList.toggle("featured", !!biz.featured);
    document.body.classList.toggle("is-featured", !!biz.featured);
    $("feat-note").hidden = !!biz.featured;
    $("demo-banner").hidden = !biz.demo;
    $("pending-banner").hidden = !(biz.pending && biz.pending.length);
    $("btn-save").textContent = biz.review ? "Send to Keith for approval" : "Save & publish";
    FIELDS.forEach(function (f) { $("f-" + f).value = biz.listing[f] || ""; });
    logoData = photoData = ""; removeLogo = removePhoto = false;
    setThumb("logo", biz.listing.logo); setThumb("photo", biz.listing.photo);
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
  function counts() { $("c-description").textContent = $("f-description").value.length; }

  function val(f) { return $("f-" + f).value.trim(); }
  function preview() {
    if (!biz) return;
    var feat = !!biz.featured;
    var photo = photoData || (removePhoto ? "" : biz.listing.photo);
    var logo = logoData || (removeLogo ? "" : biz.listing.logo);
    var g = feat ? "" : " ghosted";
    var h = '<div class="kicker">On the map' + (biz.demo ? " · demo" : "") + "</div>";
    if (photo) h += '<img class="photo' + g + '" src="' + esc(photo) + '" alt="">';
    if (logo) h += '<img class="logo' + g + '" src="' + esc(logo) + '" alt="">';
    h += '<b class="nm">' + esc(biz.name) + "</b>";
    h += '<span class="meta">' + esc([biz.category, biz.address].filter(Boolean).join(" • ")) + "</span>";
    if (val("description")) h += '<p class="desc">' + esc(val("description")) + "</p>";
    if (val("hours")) h += '<p class="hours"><b>Hours</b>' + esc(val("hours")) + "</p>";
    if (val("deal")) h += '<div class="deal' + g + '">Deal: ' + esc(val("deal")) + "</div>";
    h += '<div class="acts">';
    if (val("phone")) h += '<span class="call">Call ' + esc(val("phone")) + "</span>";
    h += "<span>Directions</span>";
    if (val("website")) h += '<span class="web' + g + '">Website</span>';
    if (val("instagram")) h += '<span class="web' + g + '">Instagram</span>';
    if (val("facebook")) h += '<span class="web' + g + '">Facebook</span>';
    h += "</div>";
    if (!feat && (photo || logo || val("deal") || val("website") || val("instagram") || val("facebook"))) {
      h += '<p class="lock">Faded items show once your listing is Featured.</p>';
    }
    $("pcard").innerHTML = h;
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
        if (kind === "logo") { logoData = d; removeLogo = false; } else { photoData = d; removePhoto = false; }
        setThumb(kind, d); preview();
      }).catch(function (e) { toast(e.message); });
    });
    $(kind + "-remove").addEventListener("click", function () {
      if (kind === "logo") { logoData = ""; removeLogo = true; } else { photoData = ""; removePhoto = true; }
      setThumb(kind, ""); preview();
    });
  }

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
    var listing = {}; FIELDS.forEach(function (f) { listing[f] = val(f); });
    var body = { listing: listing };
    if (logoData) body.logo_data = logoData;
    if (photoData) body.photo_data = photoData;
    if (removeLogo) body.remove_logo = true;
    if (removePhoto) body.remove_photo = true;
    api("POST", "/biz/me", body).then(function (j) {
      busy = false; $("btn-save").disabled = false; $("btn-save").textContent = label;
      if (!j.ok) { $("save-err").textContent = j.error || "Couldn't save. Try again."; if (j._status === 401) { forget(); show("screen-signin"); $("signin-err").textContent = j.error; } return; }
      biz = j.business; fill();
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
  onPick("logo"); onPick("photo");
  window.addEventListener("beforeunload", function (e) { if (logoData || photoData) { e.preventDefault(); e.returnValue = ""; } });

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
