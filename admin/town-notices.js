/* Map Admin: Town Notices (Public Service Announcements) — Dec 27, 2026.
   Keith adds town notices (Mayor's Desk emails, weather/utility alerts) here; live ones show on the map as a
   dismissible "Public Service Announcement" banner. Uses the PIN already entered on this admin page
   (sessionStorage "hb-admin-pin"); the Worker checks it with the same admin check as the rest of /admin/. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var KEY = "hb-admin-pin";
  var $ = function (id) { return document.getElementById(id); };
  var box = $("town-notices");
  if (!box) return;
  var notices = [], editingId = null, busy = false, loaded = false;
  var SEV = [["urgent", "Urgent Alert"], ["weather", "Weather"], ["utility", "Water / Utility"], ["info", "Town Info"], ["special", "Special Announcement"]];
  var DEFAULT_SOURCE = "Town of Holden Beach \u00b7 From the Mayor's Desk";
  var SPECIAL_SOURCE = "The Holden Beach Family Map";

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function call(method, body) {
    return fetch(API + "/api/admin/notices", { method: method, cache: "no-store", credentials: "omit",
      headers: Object.assign({ "X-Admin-Pin": pin() }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); })
      .catch(function () { return { ok: false, error: "Couldn\u2019t reach the server. Check your signal and try again.", _status: 0 }; });
  }
  function todayLabel() {
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "long", day: "numeric" }).format(new Date());
  }
  function sevLabel(s) { for (var i = 0; i < SEV.length; i++) if (SEV[i][0] === s) return SEV[i][1]; return "Town Info"; }
  function fmtWhen(iso) {
    var t = Date.parse(iso || ""); if (!t) return "";
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(t)) + " ET";
  }
  function toLocalInput(iso) {
    var t = Date.parse(iso || ""); if (!t) return "";
    var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
    var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
    return o.year + "-" + o.month + "-" + o.day + "T" + o.hour + ":" + o.minute;
  }
  /* datetime-local value is Eastern wall time; send it with the right Eastern offset so the Worker stores exact UTC. */
  function easternIso(local) {
    if (!local) return "";
    var m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); if (!m) return "";
    var guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    var offName = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "short" }).format(new Date(guess));
    var off = /EDT/.test(offName) ? "-04:00" : "-05:00";
    return local.length === 16 ? local + ":00" + off : local + off;
  }

  function shell() {
    box.innerHTML =
      '<h2>Town Notices &amp; Special Announcements</h2>' +
      '<p class="muted">Paste a notice from the Town (for example a Mayor\u2019s Desk email), or choose <b>Special Announcement</b> to post your own announcement. While it is <b>LIVE</b>, visitors see it on the map as a banner. They can tap it to read the full text, and after they read it the banner shrinks to a small pill.</p>' +
      '<form id="tn-form" class="tn-admin-form" autocomplete="off">' +
        '<label>Title<input id="tn-title" maxlength="160" placeholder="Town Notice: Water Conservation"></label>' +
        '<label>Short banner summary<textarea id="tn-summary" rows="2" maxlength="300" placeholder="One or two short lines shown on the map banner"></textarea></label>' +
        '<label>Full notice text<textarea id="tn-body" rows="9" placeholder="Paste the full notice here"></textarea></label>' +
        '<div class="tn-admin-two">' +
          '<label>Category<select id="tn-sev">' + SEV.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join("") + '</select></label>' +
          '<label>Notice date<input id="tn-date" maxlength="60"></label>' +
        '</div>' +
        '<label>Source<input id="tn-source" maxlength="160" placeholder="Leave blank to show no source"></label>' +
        '<p class="muted" id="tn-source-hint" style="margin:-6px 0 8px">You can edit or clear the source. For a Special Announcement it starts as \u201cThe Holden Beach Family Map\u201d.</p>' +
        '<label>Auto-expire (optional, Eastern Time)<input id="tn-exp" type="datetime-local"></label>' +
        '<p class="muted" style="margin:2px 0 8px">Leave auto-expire empty to keep it up until you turn it off.</p>' +
        '<div class="tn-admin-actions">' +
          '<button type="submit" id="tn-publish">Publish Live Now</button>' +
          '<button type="button" class="ghost" id="tn-cancel" hidden>Cancel edit</button>' +
        '</div>' +
        '<p id="tn-msg" role="status"></p>' +
      '</form>' +
      '<h3 style="margin-top:18px">Current and past notices</h3>' +
      '<div id="tn-list"><p class="muted">Loading\u2026</p></div>';
    $("tn-date").value = todayLabel();
    $("tn-source").value = DEFAULT_SOURCE;
    $("tn-sev").addEventListener("change", onSevChange);
    $("tn-form").addEventListener("submit", onSubmit);
    $("tn-cancel").addEventListener("click", function () { resetForm(); msg(""); });
    $("tn-list").addEventListener("click", onListClick);
  }
  function msg(t, bad) { var m = $("tn-msg"); if (!m) return; m.textContent = t || ""; m.className = bad ? "sync-err" : "tn-ok"; }
  function onSevChange() {
    var src = $("tn-source").value.trim();
    if ($("tn-sev").value === "special") {
      if (!src || src === DEFAULT_SOURCE) $("tn-source").value = SPECIAL_SOURCE;
    } else if (src === SPECIAL_SOURCE) {
      $("tn-source").value = DEFAULT_SOURCE;
    }
  }
  function resetForm() {
    editingId = null;
    $("tn-title").value = ""; $("tn-summary").value = ""; $("tn-body").value = "";
    $("tn-sev").value = "urgent"; $("tn-date").value = todayLabel(); $("tn-source").value = DEFAULT_SOURCE; $("tn-exp").value = "";
    $("tn-publish").textContent = "Publish Live Now";
    $("tn-cancel").hidden = true;
  }
  function shareVersion(n) {
    var digits = String(n && n.updated_at || "").replace(/[^0-9]/g, "");
    return "sq4-" + (digits ? digits.slice(0, 14) : "20261227l");
  }
  function fbShare(n) {
    var link = "https://hb-seashells-api.tourholdenbeach.workers.dev/share/notice/" + encodeURIComponent(String(n.id)) + "?v=" + encodeURIComponent(shareVersion(n));
    var quote = String(n.title || "Town notice") + (n.summary ? " \u2014 " + String(n.summary) : "");
    return "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(link) + "&quote=" + encodeURIComponent(quote);
  }
  function renderList() {
    var list = $("tn-list");
    if (!notices.length) { list.innerHTML = '<p class="muted">No notices yet.</p>'; return; }
    list.innerHTML = notices.map(function (n) {
      var st = n.status || (n.active ? "live" : "off");
      var pill = st === "live" ? "LIVE" : st === "expired" ? "EXPIRED" : "OFF";
      return '<div class="tn-admin-item" data-id="' + n.id + '">' +
        '<div class="tn-admin-top"><span class="tn-pill tn-pill-' + st + '">' + pill + '</span><b>' + esc(n.title) + '</b></div>' +
        '<div class="tn-admin-sum">' + esc(n.summary) + '</div>' +
        '<div class="muted tn-admin-meta">' + esc(sevLabel(n.severity)) + ' \u00b7 ' + esc(n.notice_date) + (n.expires_at ? ' \u00b7 expires ' + esc(fmtWhen(n.expires_at)) : '') + '</div>' +
        '<div class="tn-admin-btns">' +
          '<button type="button" data-a="toggle">' + (n.active ? "Turn Off" : "Turn On") + '</button>' +
          '<button type="button" class="ghost" data-a="edit">Edit</button>' +
          '<button type="button" class="ghost tn-del" data-a="delete">Delete</button>' +
          (st === "live" ? '<a class="tn-admin-fb" target="_blank" rel="noopener" href="' + esc(fbShare(n)) + '">Share on Facebook</a>' : '') +
        '</div></div>';
    }).join("");
  }
  function load() {
    return call("GET").then(function (j) {
      if (!j.ok) { $("tn-list").innerHTML = '<p class="sync-err">' + esc(j.error || "Couldn\u2019t load notices.") + '</p>'; return; }
      loaded = true;
      notices = j.notices || [];
      renderList();
    });
  }
  function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    var payload = {
      title: $("tn-title").value.trim(),
      summary: $("tn-summary").value.trim(),
      body: $("tn-body").value.trim(),
      severity: $("tn-sev").value,
      notice_date: $("tn-date").value.trim(),
      source: $("tn-source").value.trim(),
      expires_at: easternIso($("tn-exp").value)
    };
    if (!payload.title) { msg("Please add a title.", true); $("tn-title").focus(); return; }
    if (!payload.body) { msg("Please paste the full notice text.", true); $("tn-body").focus(); return; }
    busy = true; $("tn-publish").disabled = true;
    var p;
    if (editingId) {
      payload.id = editingId; payload.action = "update";
      msg("Saving\u2026");
      p = call("POST", payload);
    } else {
      payload.active = 1;
      msg("Publishing\u2026");
      p = call("POST", payload);
    }
    p.then(function (j) {
      busy = false; $("tn-publish").disabled = false;
      if (!j.ok) { msg(j.error || "Couldn\u2019t save.", true); return; }
      var wasEdit = !!editingId;
      resetForm();
      msg(wasEdit ? "Saved. The map shows the updated notice." : "Published. It is live on the map now.");
      return load();
    });
  }
  function onListClick(e) {
    var b = e.target.closest("button[data-a]"); if (!b) return;
    var item = b.closest(".tn-admin-item"); var id = Number(item.getAttribute("data-id"));
    var n = notices.filter(function (x) { return x.id === id; })[0]; if (!n) return;
    var a = b.getAttribute("data-a");
    if (a === "toggle") {
      b.disabled = true;
      call("POST", { id: id, action: "toggle", active: n.active ? 0 : 1 }).then(function (j) {
        if (!j.ok) { msg(j.error || "Couldn\u2019t change it.", true); b.disabled = false; return; }
        msg(n.active ? "Turned off. It no longer shows on the map." : "Turned on. It shows on the map again.");
        return load();
      });
    } else if (a === "edit") {
      editingId = id;
      $("tn-title").value = n.title || ""; $("tn-summary").value = n.summary || ""; $("tn-body").value = n.body || "";
      $("tn-sev").value = n.severity || "info"; $("tn-date").value = n.notice_date || todayLabel(); $("tn-source").value = n.source || DEFAULT_SOURCE;
      $("tn-exp").value = toLocalInput(n.expires_at);
      $("tn-publish").textContent = "Save Changes";
      $("tn-cancel").hidden = false;
      msg("Editing \u201c" + n.title + "\u201d. Saving shows the updated notice again to visitors who dismissed it.");
      $("tn-form").scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (a === "delete") {
      if (!window.confirm("Delete \u201c" + n.title + "\u201d? This can\u2019t be undone. To hide it but keep it, use Turn Off instead.")) return;
      b.disabled = true;
      call("POST", { id: id, action: "delete" }).then(function (j) {
        if (!j.ok) { msg(j.error || "Couldn\u2019t delete it.", true); b.disabled = false; return; }
        if (editingId === id) resetForm();
        msg("Deleted.");
        return load();
      });
    }
  }

  shell();
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = $("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); if (!loaded) load(); }
    else if (tries > 900) clearInterval(timer);
  }, 1000);
})();
