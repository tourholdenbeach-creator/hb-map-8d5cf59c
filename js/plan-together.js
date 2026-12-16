/* "Plan together with family" (Keith, Dec 15 2026).
   Opt-in live trip shared by family groups in different cities. The solo planner (localStorage) and the snapshot
   share links are unchanged; this only runs its live mode on /plan/?trip=<id>.
   - "Plan together with family" turns the current trip into a shared trip (copies the items and the trip name;
     this phone's own saved trip is left as it is).
   - People join with a name and, if they want, an email for update alerts. Emails are never shown to others and
     never sent to analytics. Every item shows "Added by <name>".
   - The organizer (organizer key, kept on their phone and in a private organizer link) can remove or reorder anything,
     rename the trip, change its dates and send everyone a clean final copy. Others can remove their own items.
   - Data lives on the Worker (D1). Alert emails are an hourly digest sent by the Worker. Texts are planned later. */
(function () {
  "use strict";
  if (window.HBTogether) return;
  var BASE = ((window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev").replace(/\/+$/, "") + "/api/trip";
  var LS = "hb-together-v1";
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ""); }
  var q; try { q = new URLSearchParams(location.search); } catch (e) { q = { get: function () { return null; } }; }
  var tripId = /^[A-Za-z0-9_-]{20,32}$/.test(q.get("trip") || "") ? q.get("trip") : "";
  var wantFinal = q.get("final") === "1";

  function store() { try { var o = JSON.parse(localStorage.getItem(LS) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function keys(id) { return store()[id] || {}; }
  function saveKeys(id, patch) {
    var s = store(), o = s[id] || {};
    for (var k in patch) if (patch[k] === null) delete o[k]; else o[k] = patch[k];
    s[id] = o;
    try { localStorage.setItem(LS, JSON.stringify(s)); } catch (e) { /* private mode */ }
  }
  /* Organizer link: /plan/?trip=<id>#org=<key>. The key stays in the fragment (never sent to a server or analytics). */
  if (tripId) {
    var hm = /[#&]org=([A-Za-z0-9_-]{20,64})/.exec(location.hash || "");
    if (hm) {
      saveKeys(tripId, { ok: hm[1] });
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* ignore */ }
    }
  }

  function api(path, method, body) {
    var k = keys(tripId), h = {};
    if (body) h["Content-Type"] = "application/json";
    if (k.mk) h["X-Trip-Key"] = k.mk;
    if (k.ok) h["X-Trip-Org"] = k.ok;
    return fetch(BASE + path, { method: method || "GET", headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store", credentials: "omit" })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok || j.ok === false) { var e = new Error(j.error || "Couldn\u2019t reach the trip. Check your connection and try again."); e.status = r.status; e.data = j; throw e; }
          return j;
        });
      }, function () { throw new Error("Couldn\u2019t reach the trip. Check your connection and try again."); });
  }

  /* ---------- toast ---------- */
  var toastT = 0;
  function toast(msg) {
    var t = $("tg-toast");
    if (!t) { t = document.createElement("div"); t.id = "tg-toast"; t.className = "tg-toast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite"); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 4200);
  }

  /* ---------- state ---------- */
  var state = null, items = [], serverItems = [], me = null, org = false, loadErr = "";
  /* Members (not the organizer) keep their changes on this phone until they tap "Save my changes" (Keith, Dec 15 2026).
     pending = [{ op: "add", item } | { op: "remove", k } | { op: "day", k, d }], in the order they were made. */
  var pending = [];
  function memberMode() { return !!tripId && !!me && !org; }
  function pendKey() { return "hb-together-pending-" + tripId; }
  function loadPending() { try { var a = JSON.parse(sessionStorage.getItem(pendKey()) || "[]"); pending = Array.isArray(a) ? a : []; } catch (e) { pending = []; } }
  function savePending() { try { if (pending.length) sessionStorage.setItem(pendKey(), JSON.stringify(pending)); else sessionStorage.removeItem(pendKey()); } catch (e) { /* ignore */ } }
  function cp(x) { var o = {}; for (var k in x) o[k] = x[k]; return o; }
  function rebuild() {
    var out = serverItems.map(cp);
    if (memberMode()) pending.forEach(function (p) {
      var key = p.op === "add" ? p.item.k : p.k, i = -1;
      out.forEach(function (x, n) { if (x.k === key) i = n; });
      if (p.op === "add") { if (i < 0) { var o = cp(p.item); o.by = me.name; o.byId = me.id; o.canRemove = true; o.id = ""; o.unsaved = true; out.push(o); } }
      else if (p.op === "remove") { if (i >= 0) out.splice(i, 1); }
      else if (p.op === "day" && i >= 0) { if (p.d) out[i].d = p.d; else delete out[i].d; out[i].unsaved = true; }
    });
    else if (pending.length) { pending = []; savePending(); }
    items = out;
  }
  function pendingChanged() { savePending(); rebuild(); if (window.HBItinerary) window.HBItinerary.changed(); renderSaveBar(); }
  function organizerName() {
    if (!state) return "";
    var o = state.members.filter(function (m) { return m.organizer; })[0];
    return o ? o.name : "";
  }
  function inviteUrl() {
    var u = location.origin + location.pathname + "?trip=" + encodeURIComponent(tripId);
    var t = state && state.trip;
    if (t && t.from) u += "&from=" + t.from + "&to=" + (t.to || t.from);
    if (window.HBColors && window.HBColors.id() !== "current") u += "&palette=" + window.HBColors.id(); /* Map colors */
    return u;
  }
  function orgUrl() { return inviteUrl() + "#org=" + (keys(tripId).ok || ""); }

  window.HBTogether = {
    active: function () { return !!tripId; },
    name: function () { return state && state.trip ? state.trip.name || "" : ""; },
    isOrganizer: function () { return org; },
    joinUrl: function () { return inviteUrl(); },
    isSharedTrip: function () { return !!tripId; },
    tripReady: function () { return !!state; },
    invite: function () { shareInvite(); },
    copyInvite: function () { copy(inviteUrl(), "Invite link copied."); },
    finalView: function () { if (state) showFinal(); },
    unsaved: function () { return memberMode() ? pending.length : 0; },
    nameInput: function (v) {
      if (!org) return;
      clearTimeout(nameT);
      nameT = setTimeout(function () { api("/" + tripId + "/rename", "POST", { name: v }).then(apply).catch(function (e) { toast(e.message); }); }, 900);
    }
  };
  var nameT = 0;

  function apply(j) {
    if (!j || j.same) return;
    state = j; serverItems = (j.items || []).slice(); me = j.me; org = !!j.organizer;
    rebuild();
    document.body.classList.toggle("tg-guest", !org);
    if (me && me.name) saveKeys(tripId, { name: me.name });
    if (window.HBItinerary) window.HBItinerary.changed();
    if (window.HBPlan && window.HBPlan.renderItinerary) window.HBPlan.renderItinerary();
    var f = $("plan-trip-name");
    if (f) {
      f.readOnly = !org;
      f.title = org ? "" : "Only the trip organizer can rename the trip";
      if (document.activeElement !== f) f.value = state.trip.name || "";
    }
    renderCard(); renderBanner();
    if (wantFinal && !finalShown) { finalShown = true; showFinal(); }
  }
  var finalShown = false;

  /* ---------- live list for HBItinerary ---------- */
  function findK(k) { for (var i = 0; i < items.length; i++) if (items[i].k === k) return items[i]; return null; }
  var pendingAdd = null;
  var adapter = {
    items: function () { return items; },
    add: function (o) {
      if (!state) return false;
      if (!me) { pendingAdd = o; openJoin(); return false; }
      if (memberMode()) {
        var rm = pending.filter(function (p) { return p.op === "remove" && p.k === o.k; })[0];
        if (rm) pending = pending.filter(function (p) { return p !== rm; });
        else pending.push({ op: "add", item: cp(o) });
        pendingChanged(); return true;
      }
      var tmp = {}; for (var k in o) tmp[k] = o[k];
      tmp.by = me.name; tmp.canRemove = true; tmp.id = "";
      items.push(tmp); window.HBItinerary.changed();
      api("/" + tripId + "/add", "POST", { item: o }).then(apply).catch(function (e) {
        items = items.filter(function (x) { return x !== tmp; }); window.HBItinerary.changed(); toast(e.message);
        if (e.data && e.data.needJoin) openJoin();
      });
      return true;
    },
    remove: function (k) {
      var it = findK(k); if (!it) return;
      if (it.canRemove === false) { toast("Only " + (it.by || "the person who added it") + " or the trip organizer can remove this."); window.HBItinerary.changed(); return; }
      if (memberMode()) {
        var wasNew = pending.filter(function (p) { return p.op === "add" && p.item.k === k; })[0];
        if (wasNew) pending = pending.filter(function (p) { return p !== wasNew; });
        else { pending = pending.filter(function (p) { return !(p.op === "day" && p.k === k); }); pending.push({ op: "remove", k: k }); }
        pendingChanged(); return;
      }
      items = items.filter(function (x) { return x !== it; }); window.HBItinerary.changed();
      api("/" + tripId + "/remove", "POST", { id: it.id, k: it.k }).then(apply).catch(function (e) { toast(e.message); refresh(true); });
    },
    setDay: function (k, d) {
      var it = findK(k); if (!it) return;
      if (memberMode()) {
        var isNew = pending.filter(function (p) { return p.op === "add" && p.item.k === k; })[0];
        if (isNew) { if (d) isNew.item.d = d; else delete isNew.item.d; }
        else { pending = pending.filter(function (p) { return !(p.op === "day" && p.k === k); }); pending.push({ op: "day", k: k, d: d, id: it.id }); }
        pendingChanged(); return;
      }
      api("/" + tripId + "/day", "POST", { id: it.id, k: k, d: d }).then(apply).catch(function (e) { toast(e.message); });
    },
    fill: function (k, info) {
      var o = findK(k); if (!o) return false; var ch = false;
      ["n", "t", "ad", "ed"].forEach(function (f) { if (!o[f] && info[f]) { o[f] = info[f]; ch = true; } });
      return ch;
    }
  };

  /* Organizer: move up/down */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-tg-move]");
    if (!b || !org) return;
    var k = b.getAttribute("data-tg-move"), dir = Number(b.getAttribute("data-dir"));
    var i = -1; items.forEach(function (x, n) { if (x.k === k) i = n; });
    var j = i + dir; if (i < 0 || j < 0 || j >= items.length) return;
    var t = items[i]; items[i] = items[j]; items[j] = t; window.HBItinerary.changed();
    api("/" + tripId + "/order", "POST", { ids: items.map(function (x) { return x.id; }) }).then(apply).catch(function (er) { toast(er.message); refresh(true); });
  });

  var inflight = false;
  function refresh(full) {
    if (inflight) return Promise.resolve();
    inflight = true;
    return api("/" + tripId + (state && !full ? "?rev=" + state.trip.rev : ""), "GET").then(function (j) { inflight = false; apply(j); }, function (e) {
      inflight = false;
      if (!state) { loadErr = e.message; renderCard(); renderBanner(); }
    });
  }


  /* ---------- "Save my changes" bar for members (Keith, Dec 15 2026) ---------- */
  var saving = false;
  function renderSaveBar() {
    var bar = $("tg-savebar");
    if (!memberMode() || !pending.length) { if (bar) bar.hidden = true; document.body.classList.remove("tg-savebar-on"); return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "tg-savebar"; bar.className = "tg-savebar plan-noprint"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Save my changes");
      bar.innerHTML = '<p class="tg-savebar-count" id="tg-savebar-count" role="status"></p>' +
        '<button type="button" class="tg-savebar-btn" id="tg-savebar-save">Save my changes</button>' +
        '<p class="tg-savebar-note">This will notify the organizer of your changes or additions to the itinerary.</p>';
      document.body.appendChild(bar);
      $("tg-savebar-save").addEventListener("click", saveMine);
    }
    bar.hidden = false; document.body.classList.add("tg-savebar-on");
    var n = pending.length;
    $("tg-savebar-count").textContent = n + (n === 1 ? " unsaved change" : " unsaved changes");
  }
  async function saveMine() {
    if (saving || !pending.length) return;
    saving = true;
    var btn = $("tg-savebar-save"); if (btn) { btn.disabled = true; btn.textContent = "Saving\u2026"; }
    var todo = pending.slice(), done = 0, err = null;
    for (var i = 0; i < todo.length; i++) {
      var p = todo[i];
      try {
        if (p.op === "add") await api("/" + tripId + "/add", "POST", { item: p.item });
        else if (p.op === "remove") await api("/" + tripId + "/remove", "POST", { k: p.k });
        else if (p.op === "day") await api("/" + tripId + "/day", "POST", { k: p.k, d: p.d });
        done++;
      } catch (e) {
        if (p.op === "add" && e.status === 409) { done++; continue; } /* someone already added it: nothing left to save */
        if (p.op === "remove" && e.status === 404) { done++; continue; }
        err = e; break;
      }
    }
    pending = pending.slice(done); savePending();
    saving = false;
    if (btn) { btn.disabled = false; btn.textContent = "Save my changes"; }
    await refresh(true);
    rebuild(); if (window.HBItinerary) window.HBItinerary.changed(); renderSaveBar();
    /* One "save" signal per tap, so the organizer gets one email for the whole save, not one per item. */
    var alertRes = "";
    if (done > 0) { try { var sj = await api("/" + tripId + "/save", "POST", {}); alertRes = (sj && sj.organizerAlert) || ""; if (sj && sj.trip) state = sj; } catch (e) { /* saved anyway; the 10-minute check or hourly digest still emails the organizer */ } }
    if (err) { toast((done ? "Some changes were saved. " : "") + (err.message || "Couldn\u2019t save. Please try again.")); if (err.data && err.data.needJoin) openJoin(); return; }
    var on = state && state.trip && state.trip.name, who = organizerName();
    var emailOn = !!(state && state.alerts && state.alerts.enabled);
    var orgEmail = !(state && state.alerts && state.alerts.organizer === false) && alertRes !== "noemail";
    toast(emailOn && who && orgEmail ? "Saved! " + who + " will get an email about your changes." : "Saved! The organizer will be notified.");
  }
  window.addEventListener("beforeunload", function (e) {
    if (memberMode() && pending.length && !saving) { e.preventDefault(); e.returnValue = "You have unsaved changes. Tap \u201cSave my changes\u201d before you leave."; return e.returnValue; }
  });

  /* ---------- join screen ---------- */
  function openJoin() {
    if ($("tg-join")) { $("tg-join").hidden = false; try { $("tg-join-name").focus(); } catch (e) { /* ignore */ } return; }
    var t = state ? state.trip : {};
    var names = state ? state.members.map(function (m) { return m.name; }) : [];
    var d = document.createElement("div");
    d.id = "tg-join"; d.className = "tg-overlay"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "tg-join-title");
    d.innerHTML = '<form class="tg-sheet" id="tg-join-form" novalidate>' +
      '<p class="tg-kicker">Family trip \u00b7 planning together</p>' +
      '<h2 id="tg-join-title">Add your changes</h2>' +
      '<p class="tg-sub">' + esc(t.name || "Holden Beach family trip") + '</p>' +
      (names.length ? '<p class="tg-sub">Planning so far: ' + esc(names.slice(0, 6).join(", ")) + (names.length > 6 ? " and " + (names.length - 6) + " more" : "") + '</p>' : "") +
      '<label class="tg-label" for="tg-join-name">Your name</label>' +
      '<input id="tg-join-name" class="tg-input" type="text" maxlength="40" autocomplete="given-name" placeholder="e.g. Aunt Lisa" required>' +
      '<label class="tg-label" for="tg-join-email">Email me when the trip changes <span class="tg-opt">(optional)</span></label>' +
      '<input id="tg-join-email" class="tg-input" type="email" maxlength="254" autocomplete="email" inputmode="email" placeholder="you@example.com">' +
      '<p class="tg-fine">At most one email an hour, only about this trip. The rest of the family never sees your email.' + (state && state.alerts && !state.alerts.enabled ? " <b>Email alerts are coming soon</b> \u2014 add your email now and they\u2019ll start on their own." : "") + '</p>' +
      '<p class="tg-err" id="tg-join-err" role="alert"></p>' +
      '<div class="tg-btns"><button type="submit" class="plan-show" id="tg-join-go">Join the trip</button><button type="button" class="plan-cancel" id="tg-join-later">Just look for now</button></div>' +
      '</form>';
    document.body.appendChild(d);
    $("tg-join-later").addEventListener("click", function () { d.hidden = true; pendingAdd = null; });
    $("tg-join-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("tg-join-name").value.trim(), email = $("tg-join-email").value.trim();
      if (!name) { $("tg-join-err").textContent = "Please add your name so the family knows who added what."; $("tg-join-name").focus(); return; }
      $("tg-join-go").disabled = true;
      api("/" + tripId + "/join", "POST", { name: name, email: email }).then(function (j) {
        saveKeys(tripId, { mk: j.memberKey }); delete j.memberKey;
        d.hidden = true; $("tg-join-go").disabled = false;
        apply(j);
        toast("You\u2019re in! Add anything you\u2019d like to do.");
        if (pendingAdd) { var p = pendingAdd; pendingAdd = null; adapter.add(p); }
      }).catch(function (er) { $("tg-join-go").disabled = false; $("tg-join-err").textContent = er.message; });
    });
    try { $("tg-join-name").focus(); } catch (e) { /* ignore */ }
  }

  /* ---------- final copy view (clean, printable) ---------- */
  function dayLabel(d) { var t = new Date(d + "T12:00:00Z"); return isNaN(t) ? d : t.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }); }
  function datesText(t) { return t && t.from ? (t.to && t.to !== t.from ? dayLabel(t.from) + " \u2013 " + dayLabel(t.to) : dayLabel(t.from)) : ""; }
  function showFinal() {
    var old = $("tg-final"); if (old) old.remove();
    var t = state.trip, groups = {}, order = [];
    items.forEach(function (it) { var d = it.d || ""; if (!groups[d]) { groups[d] = []; order.push(d); } groups[d].push(it); });
    order.sort(function (a, b) { return a === "" ? 1 : b === "" ? -1 : a < b ? -1 : 1; });
    var h = '<div class="tg-sheet tg-final-sheet"><p class="tg-kicker">The Holden Beach Family Map \u00b7 final itinerary</p><h2 id="tg-final-title">' + esc(t.name || "Our Holden Beach trip") + '</h2>' +
      (datesText(t) ? '<p class="tg-sub">' + esc(datesText(t)) + '</p>' : "");
    if (!items.length) h += '<p>The list is empty right now.</p>';
    order.forEach(function (d) {
      var head = d ? dayLabel(d) : (order.length > 1 ? "Any day" : "");
      if (head) h += '<h3 class="tg-final-day">' + esc(head) + '</h3>';
      h += '<ul class="tg-final-list">' + groups[d].map(function (it) { return '<li><b>' + esc(it.n || "Item") + '</b>' + (it.t ? ' <span class="tg-final-type">' + esc(it.t) + '</span>' : "") + '<br><span class="tg-by">Added by ' + esc(it.by || "someone") + '</span></li>'; }).join("") + '</ul>';
    });
    h += '<div class="tg-btns"><button type="button" class="plan-show" id="tg-final-print">Print</button><button type="button" class="plan-cancel" id="tg-final-close">Open the trip</button></div></div>';
    var d = document.createElement("div");
    d.id = "tg-final"; d.className = "tg-overlay"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-labelledby", "tg-final-title");
    d.innerHTML = h; document.body.appendChild(d);
    $("tg-final-close").addEventListener("click", function () { d.remove(); });
    $("tg-final-print").addEventListener("click", function () { d.remove(); if (window.HBPlan && window.HBPlan.print) window.HBPlan.print(); else window.print(); });
  }

  /* ---------- the "Plan together" card ---------- */
  function shareInvite() {
    var url = inviteUrl(), nm = state && state.trip.name;
    var text = "Join our family beach trip" + (nm ? " \u201c" + nm + "\u201d" : "") + " and add what you\u2019d like to do:";
    if (navigator.share) { navigator.share({ title: nm || "Our Holden Beach trip", text: text, url: url }).catch(function () { /* cancelled */ }); return; }
    copy(url, "Invite link copied. Paste it in a text or Facebook message.");
  }
  function copy(s, msg) {
    var done = function () { toast(msg); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(done, function () { window.prompt("Copy this link:", s); });
    else window.prompt("Copy this link:", s);
  }
  function renderBanner() {
    var b = $("tg-banner");
    if (!b) { b = document.createElement("div"); b.id = "tg-banner"; b.className = "tg-banner plan-noprint"; var main = document.querySelector("main") || document.body; main.insertBefore(b, main.firstChild); }
    if (!state) { b.innerHTML = loadErr ? '<b>' + esc(loadErr) + '</b> <a href="./">Back to my own plan</a>' : "Loading the family trip\u2026"; return; }
    var n = state.members.length;
    b.innerHTML = '<span class="tg-banner-k">Family trip</span> <b>' + esc(state.trip.name || "Holden Beach trip") + '</b> \u00b7 planning together with ' + n + (n === 1 ? " person" : " people") +
      ' <a href="#plan-together">' + (me ? "Invite &amp; settings" : "Join") + '</a>';
  }
  function renderCard() {
    var c = $("plan-together"); if (!c) return;
    var body = $("plan-together-body");
    if (!tripId) return; /* solo: the static card with the start button stays */
    if (!state) { body.innerHTML = '<p class="lead">' + (loadErr ? esc(loadErr) + ' <a href="./">Back to my own plan</a>' : "Loading the family trip\u2026") + '</p>'; return; }
    var t = state.trip, a = state.alerts || {};
    var h = '<p class="tg-trip"><b>' + esc(t.name || "Holden Beach family trip") + '</b>' + (datesText(t) ? ' \u00b7 ' + esc(datesText(t)) : "") + '</p>';
    h += '<p class="tg-who"><b>Who\u2019s in:</b> ' + state.members.map(function (m) { return esc(m.name) + (m.organizer ? ' <span class="tg-badge">organizer</span>' : "") + (me && m.id === me.id ? " (you)" : ""); }).join(", ") + '</p>';
    if (!me) {
      h += '<p>You\u2019re looking at this trip. Join to add things you want to do.</p><div class="tg-btns"><button type="button" class="plan-show" id="tg-join-open">Join the trip</button></div>';
    } else {
      h += '<div class="tg-btns"><button type="button" class="plan-show" id="tg-invite">Invite family</button><button type="button" class="plan-cancel" id="tg-copy">Copy invite link</button></div>';
      h += '<div class="tg-alerts"><h3>Email alerts</h3>';
      if (!a.enabled) h += '<p class="tg-soon"><b>Email alerts are coming soon.</b> Everything else works now; once they\u2019re on, emails start on their own.</p>';
      if (me.notify) h += '<p>We\u2019ll email <b>' + esc(me.email) + '</b> when someone else changes the trip (at most once an hour). <button type="button" class="plan-textlink" id="tg-alert-off">Turn off</button></p>';
      else if (me.email) h += '<p>Emails to ' + esc(me.email) + ' are off. <button type="button" class="plan-textlink" id="tg-alert-on">Turn on</button></p>';
      else h += '<form id="tg-email-form" class="tg-inline" novalidate><label class="tg-label" for="tg-email">Email me when the trip changes <span class="tg-opt">(optional)</span></label><div class="tg-row"><input id="tg-email" class="tg-input" type="email" maxlength="254" autocomplete="email" inputmode="email" placeholder="you@example.com"><button type="submit" class="plan-cancel">Save</button></div></form>';
      h += '<p class="tg-fine">The rest of the family never sees your email.</p></div>';
      if (org) {
        h += '<div class="tg-org"><h3>Organizer tools</h3><p class="tg-fine">You can remove or move anything (\u2191 \u2193 on the list), rename the trip in \u201cName your trip\u201d, and change the dates above.</p>' +
          '<div class="tg-btns"><button type="button" class="plan-show" id="tg-final-send">Send final copy</button><button type="button" class="plan-cancel" id="tg-final-view">Final copy view / print</button></div>' +
          '<div class="tg-confirm" id="tg-final-confirm" hidden><p>Email the clean itinerary to everyone who asked for emails?</p><button type="button" class="plan-show" id="tg-final-yes">Yes, send it</button> <button type="button" class="plan-cancel" id="tg-final-no">Not yet</button></div>' +
          (t.finalAt ? '<p class="tg-fine">Final copy last sent ' + esc(new Date(t.finalAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + '.</p>' : "") +
          (a.queued ? '<p class="tg-fine" id="tg-queued">' + a.queued + (a.queued === 1 ? " person has" : " people have") + ' updates waiting for the next alert email.</p>' : "") +
          '<p class="tg-fine"><button type="button" class="plan-textlink" id="tg-org-copy">Copy my organizer link</button> \u2014 keep it private; it lets you manage the trip from another phone.</p></div>';
      } else {
        h += '<p class="tg-fine">Only the organizer can rename the trip, change the dates, reorder the list or send the final copy. You can remove anything you added.</p>';
      }
    }
    h += '<p class="tg-fine"><a href="./" id="tg-leave">Back to my own plan</a> (your own plan on this phone wasn\u2019t changed).</p>';
    body.innerHTML = h;
    var on = function (id, f) { var el = $(id); if (el) el.addEventListener("click", f); };
    on("tg-join-open", openJoin);
    on("tg-invite", shareInvite);
    on("tg-copy", function () { copy(inviteUrl(), "Invite link copied."); });
    on("tg-org-copy", function () { copy(orgUrl(), "Organizer link copied. Keep it private."); });
    on("tg-alert-off", function () { api("/" + tripId + "/me", "POST", { notify: false }).then(function (j) { apply(j); toast("Email alerts are off for you."); }).catch(function (e) { toast(e.message); }); });
    on("tg-alert-on", function () { api("/" + tripId + "/me", "POST", { notify: true }).then(function (j) { apply(j); toast("Email alerts are on."); }).catch(function (e) { toast(e.message); }); });
    on("tg-final-view", showFinal);
    on("tg-final-send", function () { $("tg-final-confirm").hidden = false; });
    on("tg-final-no", function () { $("tg-final-confirm").hidden = true; });
    on("tg-final-yes", function () {
      $("tg-final-yes").disabled = true;
      api("/" + tripId + "/final", "POST", {}).then(function (j) {
        apply(j);
        var f = j.final || {};
        toast(f.emailOff ? "Final copy saved. Email alerts are coming soon, so send the family the invite link for now." : "Final copy sent to " + f.sent + (f.sent === 1 ? " person." : " people."));
        showFinal();
      }).catch(function (e) { toast(e.message); var y = $("tg-final-yes"); if (y) y.disabled = false; });
    });
    var ef = $("tg-email-form");
    if (ef) ef.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = $("tg-email").value.trim(); if (!v) return;
      api("/" + tripId + "/me", "POST", { email: v, notify: true }).then(function (j) { apply(j); toast("Saved. We\u2019ll email you when the trip changes."); }).catch(function (er) { toast(er.message); });
    });
  }

  /* ---------- solo: "Plan together with family" ---------- */
  function setupStart() {
    var btn = $("tg-start"), form = $("tg-start-form");
    if (!btn || !form) return;
    btn.addEventListener("click", function () {
      form.hidden = !form.hidden; btn.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) {
        var nm = $("tg-start-trip"), saved = ""; try { saved = localStorage.getItem("hb-plan-name-v1") || ""; } catch (e) { /* ignore */ }
        if (nm && !nm.value) nm.value = saved;
        var prev = store(), last = ""; for (var k in prev) if (prev[k] && prev[k].name) last = prev[k].name;
        if (last && !$("tg-start-name").value) $("tg-start-name").value = last;
        try { $("tg-start-name").focus(); } catch (e) { /* ignore */ }
      }
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("tg-start-name").value.trim(), email = $("tg-start-email").value.trim(), tn = $("tg-start-trip").value.trim();
      var err = $("tg-start-err");
      if (!name) { err.textContent = "Please add your name so the family knows who added what."; $("tg-start-name").focus(); return; }
      var from = "", to = "";
      try { var u = new URLSearchParams(location.search); from = isDay(u.get("from")) ? u.get("from") : ""; to = isDay(u.get("to")) ? u.get("to") : from; } catch (x) { /* ignore */ }
      var list = window.HBItinerary ? window.HBItinerary.list() : [];
      $("tg-start-go").disabled = true; err.textContent = "";
      fetch(BASE + "/create", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", body: JSON.stringify({ name: tn, from: from, to: to, items: list, member: { name: name, email: email } }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || "Couldn\u2019t start the shared trip. Please try again."); return j; }); })
        .then(function (j) {
          saveKeys(j.trip.id, { mk: j.memberKey, ok: j.orgKey, name: name });
          var url = "./?trip=" + encodeURIComponent(j.trip.id) + (j.trip.from ? "&from=" + j.trip.from + "&to=" + (j.trip.to || j.trip.from) : "") + "#plan-together";
          location.href = url;
        })
        .catch(function (er) { $("tg-start-go").disabled = false; err.textContent = er.message || "Couldn\u2019t reach the trip service. Check your connection and try again."; });
    });
  }

  if (!tripId) { setupStart(); return; }

  /* ---------- live mode ---------- */
  document.body.classList.add("tg-on");
  if (window.HBItinerary && window.HBItinerary.setRemote) window.HBItinerary.setRemote({ pending: true, items: function () { return []; } });
  renderBanner(); renderCard();
  loadPending();
  refresh(true).then(function () {
    if (!state) { if (window.HBItinerary) window.HBItinerary.setRemote({ pending: true, items: function () { return []; } }); return; }
    /* Everyone sees the trip's dates: fix the URL once if it doesn't match. */
    var t = state.trip, uf = q.get("from") || "", ut = q.get("to") || "";
    if (t.from && (uf !== t.from || ut !== (t.to || t.from))) {
      var flag = "tg-datefix-" + tripId;
      var done = false; try { done = sessionStorage.getItem(flag) === "1"; sessionStorage.setItem(flag, "1"); } catch (e) { /* ignore */ }
      if (!done) { location.replace(inviteUrl() + (wantFinal ? "&final=1" : "") + location.hash); return; }
    }
    if (window.HBItinerary) window.HBItinerary.setRemote(adapter);
    apply(state);
    rebuild(); if (window.HBItinerary) window.HBItinerary.changed();
    renderSaveBar();
    if (!me && !org && !wantFinal) openJoin();
    if (location.hash === "#plan-together") { var c = $("plan-together"); if (c) setTimeout(function () { c.scrollIntoView({ block: "start" }); }, 300); }
    /* Organizer: the date picker on this page changes the trip's dates. */
    setInterval(function () {
      if (!org || !state) return;
      var u; try { u = new URLSearchParams(location.search); } catch (e) { return; }
      var f = isDay(u.get("from")) ? u.get("from") : "", to = isDay(u.get("to")) ? u.get("to") : f;
      if (f && (f !== state.trip.from || to !== (state.trip.to || state.trip.from))) {
        state.trip.from = f; state.trip.to = to;
        api("/" + tripId + "/rename", "POST", { from: f, to: to }).then(apply).catch(function (e) { toast(e.message); });
      }
    }, 3000);
    /* Live updates: a tiny check every 20 seconds while the page is open (full reload only when something changed). */
    setInterval(function () { if (document.visibilityState === "visible") refresh(false); }, 20000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") refresh(false); });
  });
})();
