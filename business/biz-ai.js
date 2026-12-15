/* Business page add-ons (Dec 15, 2026):
   - Premium "Add an event": goes into the same review queue as /events/ submissions; once Keith or Bo approve it,
     it shows on the events page and the map by itself.
   - "AI pictures" add-on ($30/month, any level, switched on by Keith or Bo): the AI draws the scene only;
     the words are drawn here in code (Lilita One title, Nunito lines). Download saves the full 1080 x 1080 picture.
   Uses window.HBBiz from business.js. Everything is checked again on the server. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  function H() { return window.HBBiz; }
  var TZ = "America/New_York", SIZE = 1080;
  var ai = { on: false, limit: 10, used: 0, left: 0 }, recent = [];
  var scene = null, sceneText = "", purpose = "event", evPic = "", geo = null, curId = "", busy = false;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function toast(m) { if (H()) H().toast(m); }
  var fontsP = null;
  function fonts() {
    if (!fontsP) fontsP = (document.fonts && document.fonts.load ? Promise.all([document.fonts.load('96px "Lilita One"'), document.fonts.load('800 44px "Nunito"'), document.fonts.load('700 38px "Nunito"')]) : Promise.resolve()).catch(function () {});
    return fontsP;
  }

  /* ---- New York time (same math as the events page) ---- */
  function tzOffsetIso(date) {
    var parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(date), name = "";
    for (var i = 0; i < parts.length; i++) if (parts[i].type === "timeZoneName") name = parts[i].value;
    var m = name.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    return m ? m[1] + ("0" + m[2]).slice(-2) + ":" + (m[3] || "00") : "-05:00";
  }
  function offsetMs(o) { var s = o.charAt(0) === "-" ? -1 : 1; return s * ((parseInt(o.slice(1, 3), 10) || 0) * 60 + (parseInt(o.slice(4, 6), 10) || 0)) * 60000; }
  function toNYISO(ymd, hm) {
    if (!ymd || !hm) return "";
    var wall = ymd + "T" + hm + ":00", g = new Date(wall + "Z");
    if (isNaN(g.getTime())) return "";
    var off = tzOffsetIso(g), inst = new Date(g.getTime() - offsetMs(off));
    off = tzOffsetIso(inst); inst = new Date(g.getTime() - offsetMs(off));
    return wall + tzOffsetIso(inst);
  }
  function todayNY() { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  function hm12(hm) { var p = /^(\d\d):(\d\d)$/.exec(hm || ""); if (!p) return ""; var h = +p[1], ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return h + (p[2] === "00" ? "" : ":" + p[2]) + " " + ap; }
  function whenText() {
    var d = $("ev-date").value, s = $("ev-start").value, e = $("ev-end").value;
    if (!d) return "";
    var day = new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
    var t = hm12(s); if (t && hm12(e)) { var a = t.split(" "), b = hm12(e).split(" "); t = a[1] === b[1] ? a[0] + "\u2013" + b[0] + " " + b[1] : t + "\u2013" + hm12(e); }
    return day + (t ? " \u00b7 " + t : "");
  }

  /* ---- picture making (scene from the AI + words drawn here) ---- */
  function wrap(ctx, text, maxW) {
    var words = String(text).split(/\s+/).filter(Boolean), lines = [], cur = "";
    words.forEach(function (w) { var t = cur ? cur + " " + w : w; if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } });
    if (cur) lines.push(cur);
    return lines;
  }
  function words() { return { label: $("ai-label").value.trim(), title: $("ai-title").value.trim(), l2: $("ai-l2").value.trim(), l3: $("ai-l3").value.trim() }; }
  function compose() {
    var c = document.createElement("canvas"); c.width = c.height = SIZE;
    var x = c.getContext("2d");
    x.fillStyle = "#0b5d7a"; x.fillRect(0, 0, SIZE, SIZE);
    if (scene) { var s = Math.max(SIZE / scene.naturalWidth, SIZE / scene.naturalHeight), w = scene.naturalWidth * s, h = scene.naturalHeight * s; x.drawImage(scene, (SIZE - w) / 2, (SIZE - h) / 2, w, h); }
    var W = words(), pad = 64, maxW = SIZE - pad * 2;
    if (W.title || W.l2 || W.l3) {
      var g = x.createLinearGradient(0, SIZE * 0.38, 0, SIZE);
      g.addColorStop(0, "rgba(8,21,40,0)"); g.addColorStop(0.45, "rgba(8,21,40,.55)"); g.addColorStop(1, "rgba(8,21,40,.92)");
      x.fillStyle = g; x.fillRect(0, SIZE * 0.38, SIZE, SIZE * 0.62);
    }
    x.textBaseline = "alphabetic"; x.textAlign = "left";
    x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 14; x.shadowOffsetY = 3;
    var y = SIZE - pad;
    function line(text, font, color, lh) {
      x.font = font; x.fillStyle = color;
      var ls = wrap(x, text, maxW).slice(0, 2);
      for (var i = ls.length - 1; i >= 0; i--) { x.fillText(ls[i], pad, y); y -= lh; }
    }
    if (W.l3) { line(W.l3, '700 38px "Nunito", sans-serif', "#ffffff", 48); }
    if (W.l2) { line(W.l2, '800 46px "Nunito", sans-serif', "#f2e09c", 56); }
    if (W.title) {
      y -= 8;
      var size = 112, ls;
      for (; size >= 54; size -= 6) { x.font = size + 'px "Lilita One", sans-serif'; ls = wrap(x, W.title, maxW); if (ls.length <= 2 && ls.every(function (t) { return x.measureText(t).width <= maxW; })) break; }
      x.font = size + 'px "Lilita One", sans-serif'; x.fillStyle = "#ffffff";
      ls = wrap(x, W.title, maxW).slice(0, 3);
      for (var i = ls.length - 1; i >= 0; i--) { x.fillText(ls[i], pad, y); y -= Math.round(size * 1.02); }
    }
    if (W.label) {
      x.shadowBlur = 0; x.shadowOffsetY = 0;
      x.font = '800 30px "Nunito", sans-serif';
      var lw = Math.min(maxW, x.measureText(W.label).width + 44);
      x.fillStyle = "rgba(8,21,40,.78)";
      var r = 30, X = pad - 8, Y = pad - 16, Hh = 60;
      x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + lw, Y, X + lw, Y + Hh, r); x.arcTo(X + lw, Y + Hh, X, Y + Hh, r); x.arcTo(X, Y + Hh, X, Y, r); x.arcTo(X, Y, X + lw, Y, r); x.closePath(); x.fill();
      x.fillStyle = "#f2e09c"; x.save(); x.beginPath(); x.rect(X, Y, lw, Hh); x.clip(); x.fillText(W.label, X + 22, Y + 41); x.restore();
    }
    return c;
  }
  var canvas = null;
  function repaint() {
    if (!scene) return;
    fonts().then(function () { canvas = compose(); $("ai-result").src = canvas.toDataURL("image/jpeg", 0.9); $("ai-result-box").hidden = false; });
  }
  function jpeg(c, maxBytes) {
    var side = SIZE, q = 0.9, out = "";
    for (var i = 0; i < 9; i++) {
      var k = document.createElement("canvas"); k.width = k.height = side; k.getContext("2d").drawImage(c, 0, 0, side, side);
      out = k.toDataURL("image/jpeg", q);
      if (out.length * 0.75 <= maxBytes) return out;
      if (q > 0.62) q -= 0.08; else side = Math.round(side * 0.85);
    }
    return out;
  }
  function slug(s) { return String(s || "picture").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "picture"; }

  function paintAi() {
    var b = H() && H().biz(); if (!b) return;
    $("ai-locked").hidden = ai.on; $("ai-on").hidden = !ai.on;
    $("ai-mail").href = "mailto:tourholdenbeach@gmail.com?subject=" + encodeURIComponent("AI pictures add-on for " + b.name);
    $("ai-left").textContent = ai.left + " of " + ai.limit + " pictures left today";
    $("ai-go").disabled = busy || !ai.left; $("ai-regen").disabled = busy || !ai.left || !sceneText;
    $("ev-pic-ai").hidden = false;
    $("ev-pic-ai-lock").hidden = ai.on;
    var lv = H().lvl();
    var useLbl = purpose === "event" ? (lv >= 3 ? "Use for my event" : "") : purpose === "deal" ? (lv >= 2 ? "Use as my deal photo" : "") : (lv >= 2 ? "Use as my listing photo" : "");
    $("ai-use").hidden = !useLbl; $("ai-use").textContent = useLbl;
    $("ai-use-note").hidden = !!useLbl;
    $("ai-use-note").textContent = purpose === "event" ? "Adding events comes with Premium. You can still download the picture." : "Listing and deal photos show on Featured and Premium. You can still download the picture.";
    $("ai-recent").innerHTML = recent.length ? '<span class="lbl">Your recent AI scenes (tap to reuse, free)</span><div class="ai-strip">' + recent.map(function (r, i) {
      return '<button type="button" class="ai-rc" data-ri="' + i + '" style="background-image:url(&quot;' + esc(r.url) + '&quot;)" aria-label="Reuse scene ' + (i + 1) + '"></button>'; }).join("") + "</div>" : "";
  }
  function loadStatus() {
    H().api("GET", "/biz/ai/status").then(function (j) { if (j && j.ok) { ai = j.ai; recent = j.recent || []; paintAi(); } });
  }
  function prefill(p) {
    var b = H().biz(); purpose = p; $("ai-purpose").value = p;
    if (p === "event") { $("ai-label").value = b.name; $("ai-title").value = $("ev-title").value.trim(); $("ai-l2").value = whenText(); $("ai-l3").value = $("ev-location").value.trim(); }
    else if (p === "deal") { $("ai-label").value = b.name; $("ai-title").value = H().dealHeadline() || ""; $("ai-l2").value = ""; $("ai-l3").value = ""; }
    else { $("ai-label").value = ""; $("ai-title").value = ""; $("ai-l2").value = ""; $("ai-l3").value = ""; }
    paintAi(); repaint();
  }
  function useScene(src, text) {
    return new Promise(function (res, rej) {
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { scene = im; if (text != null) sceneText = text; res(); };
      im.onerror = function () { rej(new Error("That picture couldn't be opened.")); };
      im.src = src;
    });
  }
  function generate() {
    var t = $("ai-scene").value.trim();
    if (t.length < 3) { $("ai-err").textContent = "Describe the picture first, like \u201cfamilies flying kites on the beach at sunset\u201d."; $("ai-scene").focus(); return; }
    if (busy) return; busy = true; $("ai-err").textContent = ""; paintAi();
    $("ai-wait").hidden = false;
    H().api("POST", "/biz/ai/generate", { scene: t, purpose: purpose }).then(function (j) {
      busy = false; $("ai-wait").hidden = true;
      if (j.ai) ai = j.ai;
      if (!j.ok) { $("ai-err").textContent = j.error || "Couldn't make the picture. Try again."; if (j._status === 401) H().signedOut(j.error); paintAi(); return; }
      if (j.url) recent.unshift({ id: j.id, url: j.url, scene: purpose + ": " + t });
      recent = recent.slice(0, 8);
      return useScene(j.image, t).then(function () { paintAi(); repaint(); var r = $("ai-result-box"); if (r.scrollIntoView) r.scrollIntoView({ block: "center", behavior: "smooth" }); });
    }).catch(function () { busy = false; $("ai-wait").hidden = true; $("ai-err").textContent = "Couldn't reach the map server. Try again."; paintAi(); });
  }
  function download() {
    if (!canvas) return;
    var name = slug(words().title || (H().biz() && H().biz().name)) + "-" + todayNY() + ".jpg";
    canvas.toBlob(function (blob) {
      if (!blob) return;
      var u = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
      toast("Saved to your Downloads.");
    }, "image/jpeg", 0.92);
  }
  function usePic() {
    if (!canvas) return;
    if (purpose === "event") { setEvPic(jpeg(canvas, 600 * 1024)); openEv(true); var f = $("ev-form"); if (f.scrollIntoView) f.scrollIntoView({ block: "start", behavior: "smooth" }); toast("Picture added to your event."); }
    else H().usePicture(purpose === "deal" ? "dealphoto" : "photo", jpeg(canvas, 340 * 1024));
  }

  /* ---- events ---- */
  function openEv(on) { $("ev-form").hidden = !on; $("ev-add").hidden = on; }
  function setEvPic(d) { evPic = d || ""; $("ev-pic-img").src = evPic || ""; $("ev-pic-img").hidden = !evPic; $("ev-pic-none").hidden = !!evPic; $("ev-pic-remove").hidden = !evPic; }
  function shrinkFile(file) {
    return new Promise(function (res, rej) {
      if (!file || !/^image\//.test(file.type || "image/")) { rej(new Error("Pick a picture file.")); return; }
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        URL.revokeObjectURL(u);
        var side = 1400, q = 0.86, out = "";
        for (var i = 0; i < 9; i++) {
          var s = Math.min(1, side / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
          var c = document.createElement("canvas"); c.width = w; c.height = h; var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
          out = c.toDataURL("image/jpeg", q);
          if (out.length * 0.75 <= 600 * 1024) return res(out);
          if (q > 0.62) q -= 0.08; else side = Math.round(side * 0.85);
        }
        rej(new Error("That picture is too big. Try another one."));
      };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("That picture couldn't be opened. Try a JPG or PNG.")); };
      im.src = u;
    });
  }
  function bizGeo(b) {
    if (geo) return Promise.resolve(geo);
    return fetch("../data/businesses.geojson", { cache: "force-cache" }).then(function (r) { return r.json(); }).then(function (g) {
      var f = (g.features || []).filter(function (x) { return x && x.properties && x.properties.id === b.business_id; })[0];
      geo = f && f.geometry && f.geometry.coordinates ? { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } : {};
      return geo;
    }).catch(function () { geo = {}; return geo; });
  }
  function loadEvents() {
    H().api("GET", "/biz/events").then(function (j) {
      var box = $("ev-mine"); if (!j || !j.ok) { box.innerHTML = ""; return; }
      box.innerHTML = (j.events || []).length ? '<span class="lbl">Your events</span><ul class="ev-list">' + j.events.map(function (e) {
        return '<li>' + (e.imageUrl ? '<img src="' + esc(e.imageUrl) + '" alt="">' : '<span class="noimg"></span>') + '<div><b>' + esc(e.title) + '</b><small>' + esc(e.whenLabel || "") + '</small>' +
          '<span class="evst ' + (e.status === "published" ? "on" : "wait") + '">' + (e.status === "published" ? "On the calendar" : "Waiting for Keith's OK") + "</span>" +
          (e.status === "pending" ? ' <button type="button" class="link" data-withdraw="' + esc(e.id) + '">Take it back</button>' : "") + "</div></li>";
      }).join("") + "</ul>" : "";
    });
  }
  function sendEvent() {
    var b = H().biz(); if (!b || busy) return;
    var err = $("ev-err"), title = $("ev-title").value.trim(), d = $("ev-date").value, s = $("ev-start").value, e = $("ev-end").value, loc = $("ev-location").value.trim();
    if (!title) { err.textContent = "Add the event name."; $("ev-title").focus(); return; }
    if (!d || !s) { err.textContent = "Add the date and start time."; return; }
    if (!loc) { err.textContent = "Add where it is."; $("ev-location").focus(); return; }
    if (e && e <= s) { err.textContent = "The end time needs to be after the start time."; return; }
    busy = true; err.textContent = "Sending\u2026"; $("ev-send").disabled = true;
    bizGeo(b).then(function (g) {
      var body = { title: title, start: toNYISO(d, s), end: e ? toNYISO(d, e) : "", location: loc, description: $("ev-desc").value.trim() };
      if (loc === (b.address || "") && g && g.lat != null) { body.lat = g.lat; body.lng = g.lng; }
      if (evPic) body.image_data = evPic;
      return H().api("POST", "/biz/event", body);
    }).then(function (j) {
      busy = false; $("ev-send").disabled = false;
      if (!j.ok) { err.textContent = j.error || "Couldn't send it. Try again."; if (j._status === 401) H().signedOut(j.error); return; }
      err.textContent = "";
      ["ev-title", "ev-date", "ev-start", "ev-end", "ev-desc"].forEach(function (id) { $(id).value = ""; });
      setEvPic(""); openEv(false); loadEvents();
      toast("Sent! Keith or Bo will check it, then it shows on the events calendar.");
    }).catch(function () { busy = false; $("ev-send").disabled = false; err.textContent = "Couldn't reach the map server. Try again."; });
  }

  function render(b) {
    if (!b) return;
    if (b.business_id !== curId) {
      curId = b.business_id; scene = null; sceneText = ""; canvas = null; recent = []; evPic = ""; geo = null;
      $("ai-result-box").hidden = true; setEvPic(""); openEv(false); $("ev-location").value = b.address || ""; $("ai-scene").value = "";
      $("ev-date").min = todayNY();
      ai = { on: !!(b.ai && b.ai.on), limit: (b.ai && b.ai.limit) || 10, used: 0, left: (b.ai && b.ai.limit) || 10 };
      if (ai.on) loadStatus();
      if (H().lvl() >= 3) loadEvents(); else $("ev-mine").innerHTML = "";
      prefill("event");
    } else {
      var was = ai.on; ai.on = !!(b.ai && b.ai.on); ai.limit = (b.ai && b.ai.limit) || ai.limit;
      if (ai.on && !was) loadStatus();
    }
    paintAi();
  }

  function wire() {
    $("ev-add").addEventListener("click", function () { openEv(true); $("ev-title").focus(); });
    $("ev-cancel").addEventListener("click", function () { openEv(false); });
    $("ev-send").addEventListener("click", sendEvent);
    $("ev-pic-file").addEventListener("change", function () {
      var f = this.files && this.files[0]; this.value = ""; if (!f) return;
      shrinkFile(f).then(setEvPic).catch(function (e) { toast(e.message); });
    });
    $("ev-pic-remove").addEventListener("click", function () { setEvPic(""); });
    $("ev-pic-ai").addEventListener("click", function () {
      if (!ai.on) { $("ev-pic-ai-lock").hidden = false; var c = $("ai-card"); if (c.scrollIntoView) c.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
      prefill("event"); var c2 = $("ai-card"); if (c2.scrollIntoView) c2.scrollIntoView({ block: "start", behavior: "smooth" });
      setTimeout(function () { $("ai-scene").focus({ preventScroll: true }); }, 400);
    });
    $("ev-mine").addEventListener("click", function (e) {
      var t = e.target.closest("button[data-withdraw]"); if (!t) return;
      if (!confirm("Take this event back? It won't go on the calendar.")) return;
      H().api("POST", "/biz/event/withdraw", { id: t.getAttribute("data-withdraw") }).then(function (j) { if (!j.ok) { toast(j.error || "Couldn't take it back."); return; } toast("Event taken back."); loadEvents(); });
    });
    $("ai-purpose").addEventListener("change", function () { prefill(this.value); });
    ["ai-label", "ai-title", "ai-l2", "ai-l3"].forEach(function (id) { $(id).addEventListener("input", function () { clearTimeout(repaint.t); repaint.t = setTimeout(repaint, 150); }); });
    $("ai-fill").addEventListener("click", function () { prefill(purpose); });
    $("ai-go").addEventListener("click", generate);
    $("ai-regen").addEventListener("click", function () { if (sceneText) $("ai-scene").value = sceneText; generate(); });
    $("ai-download").addEventListener("click", download);
    $("ai-use").addEventListener("click", usePic);
    $("ai-recent").addEventListener("click", function (e) {
      var t = e.target.closest("button[data-ri]"); if (!t) return;
      var r = recent[Number(t.getAttribute("data-ri"))]; if (!r) return;
      useScene(r.url, String(r.scene || "").replace(/^(event|deal|photo): /, "")).then(function () { paintAi(); repaint(); }).catch(function (er) { toast(er.message); });
    });
  }
  wire();
  window.HBBizAI = { render: render };
})();
