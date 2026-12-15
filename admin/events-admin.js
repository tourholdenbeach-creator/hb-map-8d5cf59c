/* Map Admin: Events section (Keith's admin PIN). Sync now, Edit an event, Remove / Restore.
   Every call sends the admin PIN in X-Admin-Pin; the Worker checks it against the salted hash on the server.
   Calendar events are edited as "overrides" so the next calendar sync doesn't overwrite them. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var KEY = "hb-admin-pin";
  var $ = function (id) { return document.getElementById(id); };
  var box = $("events-admin");
  if (!box) return;
  var data = null, editing = null, busy = false, note = "", noteBad = false;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function pin() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function call(method, path, body) {
    return fetch(API + path, { method: method, cache: "no-store", credentials: "omit",
      headers: Object.assign({ "X-Admin-Pin": pin() }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); })
      .catch(function () { return { ok: false, error: "Couldn’t reach the server. Check your signal and try again.", _status: 0 }; });
  }
  function ago(iso) {
    var t = Date.parse(iso || ""); if (!t) return "not yet";
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " hr ago" : Math.round(m / 1440) + " days ago";
  }
  function say(t, bad) { note = t; noteBad = !!bad; var n = $("ev-note"); if (n) { n.textContent = t; n.className = bad ? "sync-err" : "ev-ok"; } }

  function load() {
    return call("GET", "/api/admin-events").then(function (j) {
      if (j._status === 401 || j._status === 403) { box.innerHTML = '<h2>Events</h2><p class="sync-err">' + esc(j.error || "Please sign in again.") + "</p>"; return; }
      if (!j.ok) { say(j.error || "Couldn’t load the events.", true); render(); return; }
      data = j; render();
    });
  }

  function cardHtml(e) {
    var src = e.source === "calendar" ? "Calendar" : e.source === "business" ? "From " + (e.business || "a business") : "Submitted";
    var img = e.imageUrl ? '<img class="ev-thumb" alt="" loading="lazy" src="' + esc(e.imageUrl) + '">' : '<div class="ev-thumb ev-none">No photo</div>';
    return '<div class="ev-row" data-id="' + esc(e.id) + '">' + img + '<div class="ev-main"><b>' + esc(e.title) + '</b>' +
      (e.edited ? ' <span class="sync-tag chg">edited</span>' : "") + ' <span class="sync-tag ev-src">' + src + "</span><br>" +
      '<span class="muted">' + esc(e.whenLabel) + (e.location ? " · " + esc(e.location) : "") + "</span>" +
      '<div class="sync-acts"><button type="button" data-ev="edit" data-id="' + esc(e.id) + '">Edit</button>' +
      '<button type="button" class="ghost ev-rm" data-ev="remove" data-id="' + esc(e.id) + '" data-title="' + esc(e.title) + '">Remove</button></div></div></div>';
  }
  function editHtml(e) {
    var allDay = !!e.allDay, d = String(e.start || "").slice(0, 10), st = allDay ? "" : String(e.start || "").slice(11, 16);
    var ed = String(e.end || "").slice(0, 10) || d, et = allDay ? "" : String(e.end || "").slice(11, 16);
    function f(id, label, val, type, extra) { return '<label class="ev-f"><span>' + label + '</span><input id="ef-' + id + '" type="' + (type || "text") + '" value="' + esc(val) + '" ' + (extra || "") + "></label>"; }
    return '<div class="ev-edit card"><div class="sync-head"><h2>Edit event</h2><button type="button" class="ghost" data-ev="cancel">Cancel</button></div>' +
      '<p class="muted">' + (e.source === "calendar" ? "This one comes from the Community calendar. Your changes are saved on the map site and stay even after the calendar refreshes." : "Submitted through the website.") + "</p>" +
      f("title", "Title", e.title, "text", 'maxlength="200"') +
      '<label class="ev-f"><span>Description</span><textarea id="ef-description" rows="4" maxlength="2000">' + esc(e.description) + "</textarea></label>" +
      '<label class="ev-chk"><input id="ef-allDay" type="checkbox"' + (allDay ? " checked" : "") + '> All day</label>' +
      '<div class="ev-two">' + f("date", "Date", d, "date") + f("endDate", "End date (optional)", ed, "date") + "</div>" +
      '<div class="ev-two" id="ef-times">' + f("startTime", "Starts", st, "time") + f("endTime", "Ends (optional)", et, "time") + "</div>" +
      f("location", "Location (street address works best)", e.location, "text", 'maxlength="200"') +
      f("facebookUrl", "Facebook link", e.facebookUrl, "url", 'inputmode="url" placeholder="Paste the link from Facebook → Share → Copy link"') +
      '<div class="ev-photo">' + (e.imageUrl ? '<img class="ev-thumb big" alt="" src="' + esc(e.imageUrl) + '">' : '<div class="ev-thumb big ev-none">No photo</div>') +
      '<div class="ev-pf">' + f("imageUrl", "Photo link", e.imageUrl, "url", 'inputmode="url" placeholder="Photo web link or a Google Drive photo link"') +
      '<div class="sync-acts"><button type="button" class="ghost" data-ev="fbphoto">Get photo from Facebook link</button><button type="button" class="ghost" data-ev="nophoto">Remove photo</button></div></div></div>' +
      '<p id="ev-edit-note" class="sync-err"></p>' +
      '<div class="sync-acts"><button type="button" class="go" data-ev="save" data-id="' + esc(e.id) + '">Save changes</button>' +
      (e.edited ? '<button type="button" class="ghost" data-ev="reset" data-id="' + esc(e.id) + '">Undo my edits</button>' : "") + "</div></div>";
  }
  function render() {
    var h = '<h2>Events</h2><p class="muted">What shows on the public Events page. Changes appear there within a minute.</p>';
    if (data) {
      var c = data.calendar || {};
      h += '<div class="refresh-bar"><button type="button" class="refresh-btn sync-btn" data-ev="sync"' + (busy ? " disabled" : "") + '><span class="ic" aria-hidden="true">&#8693;</span><span class="lbl">Sync now</span></button>' +
        '<button type="button" class="ghost" data-ev="refresh">Refresh list</button></div>' +
        '<p class="muted">Community calendar: checked ' + esc(ago(c.fetchedAt)) + " · " + (c.count || 0) + " events" + (c.error ? ' · <span class="sync-err">last check had a problem (' + esc(c.error) + ")</span>" : "") + "." +
        (data.pending ? " <b>" + data.pending + " submitted event" + (data.pending > 1 ? "s are" : " is") + " waiting for approval.</b>" : "") + "</p>";
    }
    h += '<p id="ev-note" class="' + (noteBad ? "sync-err" : "ev-ok") + '" role="status">' + esc(note) + "</p>";
    if (editing) { h += editHtml(editing); box.innerHTML = h; return; }
    if (!data) { h += '<p class="muted">Loading…</p>'; box.innerHTML = h; return; }
    h += data.events.length ? data.events.map(cardHtml).join("") : '<p class="muted">No upcoming events right now.</p>';
    if (data.removed && data.removed.length) {
      h += '<details class="ev-removed"><summary>Removed events (' + data.removed.length + ")</summary>" + data.removed.map(function (r) {
        return '<div class="ev-row slim"><div class="ev-main"><b>' + esc(r.title) + '</b> <span class="muted">' + esc(String(r.start || "").slice(0, 10)) + " · " + esc(r.from) + '</span></div><button type="button" class="ghost" data-ev="restore" data-id="' + esc(r.id) + '">Restore</button></div>';
      }).join("") + "</details>";
    }
    box.innerHTML = h;
  }
  function val(id) { var el = $("ef-" + id); return el ? el.value : ""; }
  function find(id) { return (data && data.events || []).filter(function (e) { return e.id === id; })[0]; }
  function failIn(t) { var n = $("ev-edit-note"); if (n) { n.textContent = t; n.scrollIntoView({ block: "center", behavior: "smooth" }); } }

  box.addEventListener("change", function (e) {
    if (e.target && e.target.id === "ef-allDay") $("ef-times").style.display = e.target.checked ? "none" : "";
  });
  box.addEventListener("click", function (e) {
    var t = e.target.closest("[data-ev]"); if (!t || t.disabled) return;
    var a = t.getAttribute("data-ev"), id = t.getAttribute("data-id");
    if (a === "refresh") { say(""); load(); }
    else if (a === "sync") {
      busy = true; say("Checking the calendar…"); render();
      call("POST", "/api/admin-events/sync", {}).then(function (j) {
        busy = false;
        if (j.ok) say("Calendar checked: " + j.count + " events."); else say(j.error || "The calendar check had a problem.", true);
        return load();
      });
    }
    else if (a === "edit") { editing = JSON.parse(JSON.stringify(find(id))); say(""); render(); window.scrollTo({ top: box.offsetTop - 10, behavior: "smooth" }); }
    else if (a === "cancel") { editing = null; render(); }
    else if (a === "remove") {
      if (!window.confirm("Remove “" + t.getAttribute("data-title") + "” from the Events page?\n\nYou can bring it back from the Removed list.")) return;
      t.disabled = true;
      call("POST", "/api/admin-events/remove", { id: id }).then(function (j) { say(j.ok ? "Removed. It stays off the page, even after the calendar syncs." : (j.error || "Couldn’t remove it."), !j.ok); return load(); });
    }
    else if (a === "restore") {
      t.disabled = true;
      call("POST", "/api/admin-events/restore", { id: id }).then(function (j) { say(j.ok ? "Restored." : (j.error || "Couldn’t restore it."), !j.ok); return load(); });
    }
    else if (a === "reset") {
      if (!window.confirm("Undo your edits and go back to what the calendar says?")) return;
      call("POST", "/api/admin-events/reset", { id: id }).then(function (j) { if (j.ok) { editing = null; say("Edits undone."); return load(); } failIn(j.error || "Couldn’t undo."); });
    }
    else if (a === "nophoto") { $("ef-imageUrl").value = ""; }
    else if (a === "fbphoto") {
      var link = val("facebookUrl").trim();
      if (!link) { failIn("Paste the Facebook link first."); return; }
      failIn("Asking Facebook…");
      fetch(API + "/api/facebook-event?url=" + encodeURIComponent(link), { cache: "no-store", credentials: "omit" }).then(function (r) { return r.json(); }).then(function (j) {
        var ev = j && j.event || {};
        if (ev.imageUrl) { $("ef-imageUrl").value = ev.imageUrl; failIn(""); } else failIn("Facebook didn’t share a photo for that link. You can paste a photo link instead.");
      }).catch(function () { failIn("Couldn’t reach Facebook just now."); });
    }
    else if (a === "save") {
      var fields = { title: val("title"), description: val("description"), allDay: $("ef-allDay").checked, date: val("date"), endDate: val("endDate"), startTime: val("startTime"), endTime: val("endTime"), location: val("location"), facebookUrl: val("facebookUrl"), imageUrl: val("imageUrl") };
      if (!fields.title.trim()) { failIn("Please add a title."); return; }
      t.disabled = true; failIn("Saving…");
      call("POST", "/api/admin-events/edit", { id: id, fields: fields }).then(function (j) {
        if (!j.ok) { t.disabled = false; failIn(j.error || "Couldn’t save."); return; }
        editing = null; say("Saved." + (j.note ? " " + j.note : "")); return load();
      });
    }
  });

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var app = $("app");
    if (app && app.style.display === "block" && pin()) { clearInterval(timer); load(); }
    else if (tries > 600) clearInterval(timer);
  }, 1000);
})();
