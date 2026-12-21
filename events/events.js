/* Events & Specials page. Reads calendar-config.json so Keith can
   connect a Google Calendar, set a submission inbox, and swap the
   sponsor banner without changing this file. Also talks to the Family
   Map Worker for Facebook prefill, public pending submissions, staff
   Happenings posts, and the published event list. */
(function () {
  "use strict";

  var CONFIG_URL = "calendar-config.json";
  var GITHUB_CONFIG = "https://github.com/tourholdenbeach-creator/hb-map-8d5cf59c/blob/main/events/calendar-config.json";
  var PHONE_MQ = window.matchMedia("(max-width: 820px)");
  var TZ = "America/New_York";
  var API = (window.HB_CONFIG && window.HB_CONFIG.seashellsApiUrl) || "https://hb-seashells-api.tourholdenbeach.workers.dev";
  var VOL_TOKEN_RE = /^vs_[A-Za-z0-9_-]{43}$/;
  var AUTH_KEY = "hb-events-volunteer-auth";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MAP_CENTER = [33.9139, -78.2708];
  var FB_FAIL = "Couldn't read details from Facebook, please fill in the rest.";

  var DEFAULTS = {
    calendarId: "",
    timezone: TZ,
    calendarTitle: "Holden Beach Events & Specials",
    submitEmail: "",
    submitFormUrl: "",
    banner: {
      enabled: true,
      image: "",
      headline: "Feature your Holden Beach business here",
      subtext: "A simple, tasteful banner on this calendar reaches visitors as they plan their day in town.",
      linkUrl: "../advertise/",
      ctaLabel: "Get on the map"
    }
  };

  var config = DEFAULTS;
  var currentMode = "MONTH";
  var evMap = null, evMarker = null, locSource = "";
  var adminAuth = "";
  var editingId = "";
  var fbTimer = null;

  function trim(v) {
    return (v == null ? "" : String(v)).trim();
  }

  function merge(base, over) {
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    if (over && typeof over === "object") {
      Object.keys(over).forEach(function (k) {
        if (k === "banner" && over.banner && typeof over.banner === "object") {
          out.banner = merge(base.banner || {}, over.banner);
        } else {
          out[k] = over[k];
        }
      });
    }
    return out;
  }

  function $(id) { return document.getElementById(id); }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function field(id) {
    var el = $(id);
    return el ? trim(el.value) : "";
  }

  function setField(id, value) {
    var el = $(id);
    if (el) el.value = value == null ? "" : String(value);
  }

  /* ----------------------------- timezone ----------------------------- */
  function tzOffsetIso(date) {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      timeZoneName: "longOffset"
    }).formatToParts(date);
    var name = "";
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === "timeZoneName") name = parts[i].value;
    }
    var m = name.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (!m) return "-05:00";
    return m[1] + ("0" + m[2]).slice(-2) + ":" + (m[3] || "00");
  }

  function offsetMs(isoOffset) {
    var sign = isoOffset.charAt(0) === "-" ? -1 : 1;
    var hh = parseInt(isoOffset.slice(1, 3), 10) || 0;
    var mm = parseInt(isoOffset.slice(4, 6), 10) || 0;
    return sign * (hh * 60 + mm) * 60000;
  }

  function toNYISO(ymd, hm) {
    if (!ymd) return "";
    var time = hm && hm.length ? hm : "00:00";
    if (time.length === 5) time += ":00";
    var wall = ymd + "T" + time;
    var utcGuess = new Date(wall + "Z");
    if (isNaN(utcGuess.getTime())) return "";
    var off = tzOffsetIso(utcGuess);
    var instant = new Date(utcGuess.getTime() - offsetMs(off));
    off = tzOffsetIso(instant);
    instant = new Date(utcGuess.getTime() - offsetMs(off));
    return wall + tzOffsetIso(instant);
  }

  function partsInNY(date) {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short"
    }).formatToParts(date);
    var o = {};
    parts.forEach(function (p) { if (p.type !== "literal") o[p.type] = p.value; });
    return o;
  }

  function nowNY() {
    return partsInNY(new Date());
  }

  function formatDay(ymd) {
    if (!ymd) return "";
    var iso = toNYISO(ymd, "12:00");
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) {
      var p = ymd.split("-");
      return MONTHS[Number(p[1]) - 1] + " " + Number(p[2]);
    }
    var o = partsInNY(d);
    return o.weekday + ", " + MONTHS[Number(o.month) - 1] + " " + Number(o.day);
  }

  function formatTime(hm) {
    if (!hm) return "";
    var parts = hm.split(":");
    var h = Number(parts[0]), m = Number(parts[1] || 0);
    var ampm = h >= 12 ? "PM" : "AM";
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ":" + (m < 10 ? "0" : "") + m + " " + ampm;
  }

  function sameAmpm(a, b) {
    return (Number(a.split(":")[0]) >= 12) === (Number(b.split(":")[0]) >= 12);
  }

  function formatWhen(model) {
    if (!model || !model.startDate) return "";
    if (model.allDay) {
      if (model.endDate && model.endDate !== model.startDate) {
        return formatDay(model.startDate) + " – " + formatDay(model.endDate);
      }
      return formatDay(model.startDate);
    }
    if (!model.startTime) return formatDay(model.startDate);
    var startDay = formatDay(model.startDate);
    var startT = formatTime(model.startTime);
    if (!model.endTime) return startDay + " • " + startT;
    var endDate = model.endDate || model.startDate;
    var endT = formatTime(model.endTime);
    if (endDate === model.startDate) {
      if (sameAmpm(model.startTime, model.endTime)) {
        return startDay + " • " + startT.replace(/ [AP]M$/, "") + "–" + endT;
      }
      return startDay + " • " + startT + " – " + endT;
    }
    return startDay + ", " + startT + " – " + formatDay(endDate) + ", " + endT;
  }

  function splitISO(iso) {
    if (!iso) return { date: "", time: "" };
    var s = String(iso);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { date: s, time: "" };
    var d = new Date(s);
    if (isNaN(d.getTime())) {
      var m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
      return m ? { date: m[1], time: m[2] } : { date: "", time: "" };
    }
    var o = partsInNY(d);
    return { date: o.year + "-" + o.month + "-" + o.day, time: o.hour + ":" + o.minute };
  }

  /* ----------------------------- when fields ----------------------------- */
  function whenModel() {
    var allDay = !!($("ev-allday-toggle") && $("ev-allday-toggle").checked);
    return {
      allDay: allDay,
      startDate: field("ev-start-date"),
      startTime: allDay ? "" : field("ev-start-time"),
      endDate: field("ev-end-date"),
      endTime: allDay ? "" : field("ev-end-time")
    };
  }

  function startMs(model) {
    if (!model.startDate) return null;
    if (model.allDay) return Date.parse(toNYISO(model.startDate, "00:00"));
    if (!model.startTime) return null;
    return Date.parse(toNYISO(model.startDate, model.startTime));
  }

  function endMs(model) {
    if (model.allDay) {
      if (!model.endDate) return startMs(model);
      return Date.parse(toNYISO(model.endDate, "23:59"));
    }
    if (!model.endTime && !model.endDate) return null;
    if (!model.endTime) return null;
    return Date.parse(toNYISO(model.endDate || model.startDate, model.endTime));
  }

  function validateWhen() {
    var model = whenModel();
    var err = $("when-error");
    var startDateEl = $("ev-start-date");
    var startTimeEl = $("ev-start-time");
    var endDateEl = $("ev-end-date");
    var endTimeEl = $("ev-end-time");
    [startDateEl, startTimeEl, endDateEl, endTimeEl].forEach(function (el) {
      if (el) el.setCustomValidity("");
    });
    if (err) { err.hidden = true; err.textContent = ""; }
    if (!model.startDate) return true;
    if (!model.allDay && !model.startTime) {
      if (startTimeEl) startTimeEl.setCustomValidity("Choose a start time, or mark this as an all-day event.");
      return false;
    }
    var s = startMs(model);
    var e = endMs(model);
    if (e != null && s != null && e <= s) {
      var msg = "The end needs to be after the start.";
      if (err) { err.hidden = false; err.textContent = msg; }
      if (endTimeEl && !model.allDay) endTimeEl.setCustomValidity(msg);
      else if (endDateEl) endDateEl.setCustomValidity(msg);
      return false;
    }
    return true;
  }

  function syncWhenFields() {
    var model = whenModel();
    var block = $("when-block");
    if (block) block.classList.toggle("is-allday", model.allDay);
    var startTime = $("ev-start-time");
    if (startTime) {
      if (model.allDay) startTime.removeAttribute("required");
      else startTime.setAttribute("required", "required");
    }
    setField("ev-allday", model.allDay ? "true" : "false");
    if (model.allDay) {
      setField("ev-start", model.startDate || "");
      setField("ev-end", model.endDate && model.endDate !== model.startDate ? model.endDate : "");
    } else {
      setField("ev-start", model.startDate && model.startTime ? toNYISO(model.startDate, model.startTime) : "");
      var endDate = model.endDate || model.startDate;
      setField("ev-end", model.endTime && endDate ? toNYISO(endDate, model.endTime) : "");
    }
    setField("ev-when", formatWhen(model));
    if (endDate) {
      var endEl = $("ev-end-date");
      if (endEl && model.startDate) endEl.min = model.startDate;
    }
    validateWhen();
    updatePreview();
  }

  function applyWhenDefaults() {
    if (field("ev-start-date")) return;
    var n = nowNY();
    var hour = Number(n.hour);
    var minute = Number(n.minute);
    var y = Number(n.year), m = Number(n.month), d = Number(n.day);
    hour += 1;
    if (hour >= 24) {
      hour = 0;
      var dt = new Date(Date.UTC(y, m - 1, d + 1));
      y = dt.getUTCFullYear();
      m = dt.getUTCMonth() + 1;
      d = dt.getUTCDate();
    }
    var ymd = y + "-" + ("0" + m).slice(-2) + "-" + ("0" + d).slice(-2);
    var startH = ("0" + hour).slice(-2) + ":00";
    var endH = ("0" + ((hour + 1) % 24)).slice(-2) + ":00";
    var endYmd = ymd;
    if (hour + 1 >= 24) {
      var dt2 = new Date(Date.UTC(y, m - 1, d + 1));
      endYmd = dt2.getUTCFullYear() + "-" + ("0" + (dt2.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + dt2.getUTCDate()).slice(-2);
    }
    setField("ev-start-date", ymd);
    setField("ev-start-time", startH);
    setField("ev-end-date", endYmd);
    setField("ev-end-time", endH);
  }

  function preferredMode() {
    return PHONE_MQ.matches ? "AGENDA" : "MONTH";
  }

  function embedSrc(calendarId, timezone, mode) {
    var params = new URLSearchParams({
      src: calendarId,
      ctz: timezone || TZ,
      mode: mode,
      showTitle: "0",
      showPrint: "0",
      showCalendars: "0",
      showTz: "0",
      showTabs: "0",
      showNav: "1",
      showDate: "1"
    });
    return "https://calendar.google.com/calendar/embed?" + params.toString();
  }

  function subscribeUrl(calendarId) {
    return "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(calendarId);
  }

  function renderBanner(banner) {
    var host = $("sponsor-banner");
    if (!host) return;
    if (!banner || banner.enabled === false) {
      host.hidden = true;
      host.innerHTML = "";
      return;
    }

    var href = trim(banner.linkUrl) || "../advertise/";
    var headline = trim(banner.headline) || "Feature your Holden Beach business here";
    var subtext = trim(banner.subtext);
    var cta = trim(banner.ctaLabel) || "Get on the map";
    var image = trim(banner.image);
    var hasCustom = !!(image || (headline && headline !== DEFAULTS.banner.headline));

    host.hidden = false;
    host.href = href;
    host.className = "sponsor-banner" + (image ? " has-image" : "");
    host.setAttribute("aria-label", headline + (cta ? " — " + cta : ""));

    var img = image
      ? '<img class="sponsor-art" src="' + escapeHtml(image) + '" alt="">'
      : '<span class="sponsor-mark" aria-hidden="true">' +
          '<svg viewBox="0 0 48 48" width="48" height="48">' +
            '<circle cx="34" cy="12" r="6" fill="#e8b53e"/>' +
            '<path d="M4 34c6-8 12-8 18 0s12 8 18 0 12-8 18 0" fill="none" stroke="#9fd6ea" stroke-width="3" stroke-linecap="round"/>' +
            '<path d="M4 40c6-8 12-8 18 0s12 8 18 0 12-8 18 0" fill="none" stroke="#13808a" stroke-width="3" stroke-linecap="round"/>' +
          "</svg>" +
        "</span>";

    host.innerHTML =
      img +
      '<span class="sponsor-copy">' +
        '<span class="sponsor-kicker">' + (hasCustom ? "Sponsored" : "Advertising") + "</span>" +
        "<strong>" + escapeHtml(headline) + "</strong>" +
        (subtext ? "<span class=\"sponsor-sub\">" + escapeHtml(subtext) + "</span>" : "") +
      "</span>" +
      '<span class="sponsor-cta">' + escapeHtml(cta) + "</span>";
  }

  function setMode(mode, calendarId, timezone) {
    currentMode = mode;
    var frame = $("calendar-frame");
    if (frame) {
      frame.src = embedSrc(calendarId, timezone, mode);
      frame.title = (config.calendarTitle || "Holden Beach Events & Specials") + " (" + mode.toLowerCase() + " view)";
    }
    document.querySelectorAll(".mode-btn").forEach(function (btn) {
      var on = btn.getAttribute("data-mode") === mode;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderCalendar() {
    /* No calendar widget on this page: events come from the site's own list (the Google Calendar is only a behind-the-scenes source). */
    document.title = (config.calendarTitle || DEFAULTS.calendarTitle) + " — The Holden Beach Family Map";
  }

  /* ----------------------------- Facebook URLs ----------------------------- */
  /* Accepts what Facebook's Share and Copy link buttons produce: facebook.com/share/e/TOKEN (and /share/p|r|v/TOKEN,
     /share/TOKEN), fb.me/e/TOKEN, m./web./touch. hosts, facebook.com/events/ID and /events/s/name/ID, l.facebook.com
     wrappers, and pasted text that has words around the link. The Worker resolves share links to the real event. */
  var FB_HOST_RE = /^(?:www\.|m\.|mobile\.|touch\.|web\.|mbasic\.|l\.|lm\.)?(?:facebook\.com|fb\.com|fb\.me)$/i;
  function fbLinkFromText(raw) {
    var s = trim(raw);
    if (!s) return "";
    var found = s.match(/https?:\/\/[^\s<>"']+/gi) || [];
    for (var i = 0; i < found.length; i++) {
      var c = found[i].replace(/[)\].,;!]+$/, "");
      try { if (FB_HOST_RE.test(new URL(c).hostname)) return c; } catch (e) { /* try the next one */ }
    }
    var bare = s.match(/(?:^|[\s(])((?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.me|fb\.com)\/[^\s<>"']+)/i);
    if (bare) return bare[1].replace(/[)\].,;!]+$/, "");
    if (found.length) return found[0];
    return /\s/.test(s) ? "" : s;
  }

  function parseFbUrl(raw, depth) {
    var s = fbLinkFromText(raw);
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    var host = u.hostname.toLowerCase();
    if (!FB_HOST_RE.test(host)) return null;
    host = host.replace(/^www\./, "");
    var path = u.pathname || "";
    if (/^l(?:m)?\.facebook\.com$/.test(host) && /^\/l\.php/i.test(path) && !depth) {
      var inner = u.searchParams.get("u");
      return inner ? parseFbUrl(inner, 1) : null;
    }
    var idm = path.match(/\/events\/(?:[^/]+\/)*?(\d{6,})(?=\/|$)/i);
    var eventId = idm ? idm[1] : "";
    var isEvent = !!eventId || /^\/e\/[^/]+/i.test(path) || /^\/event_invite\/[^/]+/i.test(path);
    var isGroup = /\/groups\//i.test(path);
    var isShare = false;
    var sm = path.match(/^\/share\/(?:([a-z])\/)?([A-Za-z0-9_-]{4,})/);
    if (sm) {
      if (sm[1] === "e") isEvent = true;
      else if (sm[1] === "g") isGroup = true;
      else isShare = true;
    }
    var short = host === "fb.me" || host === "fb.com";
    if (short && !isEvent && !isGroup && /^\/[^/]+/.test(path)) isShare = true;
    if (!isEvent && !isGroup && !isShare) return null;
    var href = eventId ? "https://www.facebook.com/events/" + eventId + "/"
      : "https://" + (short ? host : "www.facebook.com") + path;
    /* a share link can't be told apart from a post until Facebook answers, so it counts as an event link for now */
    return { href: href, isEvent: isEvent || isShare, isGroup: isGroup, isShare: isShare, eventId: eventId };
  }

  function isPublicEventLink(raw) {
    var p = parseFbUrl(raw);
    return !!(p && p.isEvent);
  }

  function isHappeningsLink(raw) {
    var p = parseFbUrl(raw);
    return !!(p && (p.isGroup || p.isEvent));
  }

  /* ----------------------------- preview card ----------------------------- */
  function eventPayload() {
    var model = whenModel();
    var lat = parseFloat(field("ev-lat"));
    var lng = parseFloat(field("ev-lng"));
    return {
      title: field("ev-title"),
      business: field("ev-business"),
      description: field("ev-description"),
      location: field("ev-location"),
      lat: isFinite(lat) ? lat : null,
      lng: isFinite(lng) ? lng : null,
      start: field("ev-start"),
      end: field("ev-end"),
      allDay: model.allDay,
      whenLabel: formatWhen(model),
      facebookUrl: field("ev-facebook"),
      imageUrl: field("ev-image"),
      contact: field("ev-contact"),
      source: adminAuth ? (parseFbUrl(field("ev-facebook")) && parseFbUrl(field("ev-facebook")).isGroup ? "happenings" : (field("ev-source") || "admin")) : "public",
      honeypot: field("ev-website"),
      id: field("ev-edit-id") || editingId,
      /* Dec 20, 2026 (audit #3): send the chosen Action (add / update / delete) with the submission. */
      action: requestAction().action,
      actionLabel: requestAction().label
    };
  }

  function requestAction() {
    var picked = document.querySelector('.action-picks input[name="action"]:checked');
    var label = (picked && picked.value) || field("ev-action") || "Add new event / special";
    var action = /^update/i.test(label) ? "update" : (/^delete/i.test(label) ? "delete" : "add");
    return { action: action, label: label };
  }

  function fillCard(el, ev, opts) {
    opts = opts || {};
    if (!el) return;
    var img = el.querySelector(".card-img") || el.querySelector("img");
    var source = el.querySelector(".source-tag");
    var biz = el.querySelector(".biz");
    var title = el.querySelector("h3");
    var whenText = el.querySelector(".when span") || el.querySelector(".when");
    var where = el.querySelector(".where");
    var blurb = el.querySelector(".blurb");
    var fb = el.querySelector(".fb-link");
    var hasWhen = !!(ev && ev.whenLabel);
    el.classList.toggle("is-placeholder", !opts.live && !(ev && ev.title));
    if (img) {
      if (ev && ev.imageUrl) { img.src = ev.imageUrl; img.hidden = false; }
      else { img.removeAttribute("src"); img.hidden = true; }
    }
    if (source) {
      if (ev && ev.source === "happenings") {
        source.hidden = false;
        source.textContent = "Holden Beach Happenings";
      } else {
        source.hidden = true;
        source.textContent = "";
      }
    }
    if (biz) biz.textContent = (ev && ev.business) || "";
    if (title) title.textContent = (ev && ev.title) || "Your event or special";
    if (whenText) whenText.textContent = hasWhen ? ev.whenLabel : (opts.placeholderWhen || "Choose a date and time");
    if (where) {
      var loc = ev && (ev.location || ev.address) || "";
      where.hidden = !loc;
      where.textContent = loc;
    }
    if (blurb) {
      blurb.hidden = !(ev && ev.description);
      blurb.textContent = (ev && ev.description) || "";
    }
    if (fb) {
      if (ev && ev.facebookUrl) {
        fb.hidden = false;
        fb.href = ev.facebookUrl;
        fb.textContent = "View on Facebook";
      } else {
        fb.hidden = true;
        fb.removeAttribute("href");
      }
    }
  }

  function updatePreview() {
    syncWhenFields.updating = true;
    fillCard($("event-card"), eventPayload());
  }

  /* ----------------------------- map picker ----------------------------- */
  function eventIcon() {
    var svg = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
    return L.divIcon({
      className: "hb-divicon",
      html: '<div class="hb-rental-pin" title="Event location">' + svg + "</div>",
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      popupAnchor: [0, -18]
    });
  }

  function markerPopupHtml() {
    var ev = eventPayload();
    var title = ev.title || "Event location";
    var when = ev.whenLabel ? "<p>" + escapeHtml(ev.whenLabel) + "</p>" : "";
    var loc = ev.location ? "<p>" + escapeHtml(ev.location) + "</p>" : "";
    return '<div class="popup"><div class="popup-kicker">Event</div><h2>' + escapeHtml(title) + "</h2>" + when + loc + "</div>";
  }

  function setLocStatus(msg, ok) {
    var el = $("ev-loc-status");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.className = "loc-status" + (ok ? " ok" : "");
    el.textContent = msg;
  }

  /* Leaflet loads on first use of the location map (Dec 16, 2026), not on every page view. */
  var leafletLoading = null;
  function loadLeaflet() {
    if (typeof L !== "undefined") return Promise.resolve(true);
    if (leafletLoading) return leafletLoading;
    leafletLoading = new Promise(function (resolve) {
      if (!document.querySelector('link[href="../vendor/leaflet/leaflet.css"]')) {
        var css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "../vendor/leaflet/leaflet.css";
        document.head.appendChild(css);
      }
      var js = document.createElement("script");
      js.src = "../vendor/leaflet/leaflet.js";
      js.onload = function () { resolve(typeof L !== "undefined"); };
      js.onerror = function () { leafletLoading = null; resolve(false); };
      document.head.appendChild(js);
    });
    return leafletLoading;
  }

  function showEventMap() {
    var wrap = $("ev-map-wrap");
    if (wrap) wrap.hidden = false;
    if (evMap) {
      setTimeout(function () { evMap.invalidateSize(); }, 50);
      return evMap;
    }
    if (typeof L === "undefined") return null;
    evMap = L.map("ev-map", {
      center: MAP_CENTER,
      zoom: 15,
      minZoom: 12,
      maxZoom: 18,
      scrollWheelZoom: true,
      attributionControl: true
    });
    var pal = window.HBColors ? window.HBColors.current() : null; /* Map colors (js/map-colors.js) */
    evMap.getContainer().style.background = pal ? pal.water : "#66a6a5";
    L.tileLayer((window.HBColors ? window.HBColors.tileDir("illustrated", "../tiles/") : "../tiles/illustrated") + "/{z}/{x}/{y}.webp", {
      minZoom: 12,
      maxZoom: 18,
      minNativeZoom: 11,
      maxNativeZoom: 17,
      noWrap: true,
      errorTileUrl: "../tiles/clear.png",
      attribution: 'Illustrated map: The Holden Beach Family Map'
    }).addTo(evMap);
    evMap.on("click", function (e) {
      placeEventMarker(e.latlng.lat, e.latlng.lng, { reverse: true, pan: false });
    });
    setTimeout(function () { evMap.invalidateSize(); }, 80);
    return evMap;
  }

  function placeEventMarker(lat, lng, opts) {
    opts = opts || {};
    if (!isFinite(lat) || !isFinite(lng)) return;
    setField("ev-lat", Number(lat).toFixed(6));
    setField("ev-lng", Number(lng).toFixed(6));
    if (typeof L === "undefined") {
      loadLeaflet().then(function (ok) { if (ok) placeEventMarker(lat, lng, opts); });
      return;
    }
    var map = showEventMap();
    if (!map) return;
    var ll = L.latLng(lat, lng);
    if (!evMarker) {
      evMarker = L.marker(ll, { icon: eventIcon(), draggable: true, zIndexOffset: 1400, riseOnHover: true, title: "Event location" }).addTo(map);
      evMarker.on("dragend", function () {
        var p = evMarker.getLatLng();
        placeEventMarker(p.lat, p.lng, { reverse: true, pan: false, fromDrag: true });
      });
    } else {
      evMarker.setLatLng(ll);
      if (!map.hasLayer(evMarker)) evMarker.addTo(map);
    }
    evMarker.bindPopup(markerPopupHtml());
    if (opts.pan !== false) map.setView(ll, Math.max(map.getZoom(), 16), { animate: false });
    updatePreview();
    if (opts.reverse && window.HBAddressSuggest && typeof window.HBAddressSuggest.nearest === "function") {
      window.HBAddressSuggest.nearest(lat, lng, 80).then(function (hit) {
        if (hit && hit.label) {
          var input = $("ev-location");
          if (input) input.value = hit.label + (hit.sub ? ", " + hit.sub : "");
          locSource = "reverse";
          setLocStatus("Nearest address: " + hit.label, true);
          evMarker.bindPopup(markerPopupHtml());
          updatePreview();
        } else if (!opts.fromSuggest) {
          if (locSource === "reverse") {
            /* don't invent an address; keep lat/lng only */
            setLocStatus("Dropped pin saved. No nearby street address was found in the local index.", true);
          }
        }
      });
    }
  }

  function onAddressPicked(h) {
    locSource = "suggest";
    var label = h.label + (h.sub ? ", " + h.sub : "");
    if ($("ev-location")) $("ev-location").value = h.label;
    placeEventMarker(h.lat, h.lng, { reverse: false, pan: true, fromSuggest: true });
    if (evMarker) evMarker.bindPopup(markerPopupHtml());
    setLocStatus("Pinned at " + label, true);
    updatePreview();
  }

  function getPos(highAcc, timeout, maxAge) {
    return new Promise(function (resolve, reject) {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: !!highAcc, timeout: timeout, maximumAge: maxAge
      });
    });
  }

  function useMyLocation() {
    var btn = $("ev-use-location");
    if (!navigator.geolocation) {
      setLocStatus("This browser cannot share your location.");
      return;
    }
    if (btn) btn.disabled = true;
    setLocStatus("Finding your location…", true);
    function ok(pos) {
      if (btn) btn.disabled = false;
      var lat = pos.coords.latitude, lng = pos.coords.longitude;
      locSource = "gps";
      placeEventMarker(lat, lng, { reverse: true, pan: true });
      setLocStatus("Using your current location.", true);
    }
    function fail(err) {
      if (btn) btn.disabled = false;
      var msg = "Couldn't get your location — check location permissions or pick a spot on the map.";
      if (err && err.code === 1) msg = "Location permission is turned off. Allow location for this site, or pick a spot on the map.";
      if (err && err.code === 2) msg = "Your location is currently unavailable. Check that Location is on, or pick a spot on the map.";
      if (err && err.code === 3) msg = "Location is taking too long. Try again, or pick a spot on the map.";
      setLocStatus(msg);
    }
    getPos(true, 8000, 30000).then(ok).catch(function (err) {
      if (err && err.code === 1) { fail(err); return; }
      getPos(false, 10000, 60000).then(ok).catch(fail);
    });
  }

  /* ----------------------------- Facebook prefill ----------------------------- */
  function setFbStatus(msg, kind) {
    var el = $("fb-status");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; el.className = ""; return; }
    el.hidden = false;
    el.className = kind || "";
    el.textContent = msg;
  }

  /* Returns {filled, notes}: what was filled in, and what the person still needs to check. */
  function applyFacebookPrefill(data) {
    var out = { filled: 0, notes: [], haveTitle: false, haveDate: false };
    if (!data) return out;
    if (data.facebookUrl) {
      var cu = parseFbUrl(data.facebookUrl);
      if (cu && cu.href && field("ev-facebook") !== cu.href) setField("ev-facebook", cu.href);
    }
    if (data.title) { setField("ev-title", data.title); out.filled++; out.haveTitle = true; }
    if (data.hostName && !field("ev-business")) { setField("ev-business", data.hostName); out.filled++; }
    if (data.description && !field("ev-description")) { setField("ev-description", data.description); out.filled++; }
    if (data.imageUrl) { setField("ev-image", data.imageUrl); out.filled++; }
    if (data.start) {
      var s = splitISO(data.start);
      if (s.date) { setField("ev-start-date", s.date); out.filled++; out.haveDate = true; }
      /* the form starts with "an hour from now" in the time boxes; Facebook's date replaces it, so clear what it did not give */
      setField("ev-start-time", s.time || "");
      if (!data.end) { setField("ev-end-date", ""); setField("ev-end-time", ""); }
      if (s.time) { /* time set above */ }
      else if (s.date && !($("ev-allday-toggle") && $("ev-allday-toggle").checked)) out.notes.push("Facebook doesn’t share the start time, so please add it (or mark the event all day).");
      if (data.allDay) {
        var tog = $("ev-allday-toggle");
        if (tog) tog.checked = true;
      }
    }
    if (data.end) {
      var e = splitISO(data.end);
      if (e.date) setField("ev-end-date", e.date);
      if (e.time) setField("ev-end-time", e.time);
    }
    if (data.location) { setField("ev-location", data.location); out.filled++; }
    else if (data.locationHint && !field("ev-location")) {
      setField("ev-location", data.locationHint);
      out.filled++;
      out.notes.push("The place came from the Facebook link (" + data.locationHint + "). Please check it.");
    } else if (data.place) {
      out.notes.push("Facebook only says " + data.place + ", so please add the exact place.");
    }
    if (isFinite(Number(data.lat)) && isFinite(Number(data.lng)) && data.lat != null && data.lng != null) {
      locSource = "facebook";
      placeEventMarker(Number(data.lat), Number(data.lng), { reverse: !data.location, pan: true });
      out.filled++;
    }
    if (out.haveDate && data.start && /^\d{4}-\d{2}-\d{2}/.test(data.start) && Date.parse(data.start.slice(0, 10) + "T23:59:59-05:00") < Date.now()) {
      out.notes.push("That date has already passed. Is this the right event?");
    }
    syncWhenFields();
    updatePreview();
    return out;
  }

  var FB_SOFT = "Got your Facebook link and saved it. Facebook didn’t share this event’s details, so please type the title, date, and place below.";

  function fetchFacebook(url) {
    setFbStatus("Reading the Facebook link…", "ok");
    return fetch(API + "/api/facebook-event?url=" + encodeURIComponent(url), { cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, json: j }; }); })
      .then(function (res) {
        var data = res.json && res.json.event ? res.json.event : {};
        var got = applyFacebookPrefill(data);
        if (res.json && res.json.ok && got.filled > 0) {
          var msg = "We filled in what Facebook shared" + (data.imageUrl ? ", including the photo" : "") + ".";
          if (got.notes.length) msg += " " + got.notes.join(" ");
          else msg += " Please check the date, time, and place.";
          setFbStatus(msg, "ok");
        } else if (res.json && res.json.linkOk !== false) {
          setFbStatus(FB_SOFT, "soft");
        } else {
          setFbStatus(FB_SOFT, "soft");
        }
        updatePreview();
        return res.json;
      })
      .catch(function () {
        setFbStatus(FB_SOFT, "soft");
      });
  }

  function onFacebookInput() {
    clearTimeout(fbTimer);
    var raw = field("ev-facebook");
    if (!raw) { setFbStatus(""); updatePreview(); return; }
    var parsed = parseFbUrl(raw);
    if (!parsed) {
      setFbStatus("That doesn’t look like a Facebook event link. On the event in Facebook, tap Share, then Copy link, and paste it here.", "err");
      updatePreview();
      return;
    }
    if (!adminAuth && !parsed.isEvent) {
      setFbStatus("Public submissions need a Facebook event link. On the event in Facebook, tap Share, then Copy link, and paste it here.", "err");
      updatePreview();
      return;
    }
    /* keep just the link when the paste had words around it */
    if (raw !== parsed.href && parsed.eventId) setField("ev-facebook", parsed.href);
    else if (raw !== fbLinkFromText(raw)) setField("ev-facebook", fbLinkFromText(raw));
    setFbStatus("");
    updatePreview();
    fbTimer = setTimeout(function () { fetchFacebook(parsed.href); }, 400);
  }

  /* ----------------------------- published list ----------------------------- */
  function eventIsPast(ev) {
    if (!ev) return false;
    var end = ev.end || ev.start;
    if (!end) return false;
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(end) ? end + "T23:59:59-05:00" : end;
    var t = Date.parse(iso);
    if (isNaN(t)) return false;
    return t < Date.now();
  }

  function signupBadge(ev) { return window.HBSignup ? window.HBSignup.badgeHtml(ev) : ""; }

  function cardImageUrl(u) {
    u = String(u || "");
    /* Known event photos have a 600px copy saved with the site (Dec 16, 2026). Others load as posted. */
    var m = u.match(/\/api\/event-image\/([A-Za-z0-9_-]+)$/);
    return m && CARD_IMAGE_DIMS[m[1]] ? "card-images/" + m[1] + ".jpg" : u;
  }
  /* Known card-copy sizes (width x height) so the browser keeps the space before the photo arrives. */
  var CARD_IMAGE_DIMS = { "4122626764536959": [600, 618], "1013775071327439": [600, 401] };
  /* Larger copies for tablets, desktops and sharp phone screens (Dec 16, 2026). Never wider than the original. */
  var CARD_IMAGE_LARGE = { "4122626764536959": ["card-images/4122626764536959-1024.jpg", 1024], "1013775071327439": ["card-images/1013775071327439-1200.jpg", 1200] };
  function cardImageSrcset(u) {
    var m = String(u || "").match(/\/api\/event-image\/([A-Za-z0-9_-]+)$/);
    if (m && !CARD_IMAGE_DIMS[m[1]] && /^https:\/\/hb-seashells-api\.[a-z0-9-]+\.workers\.dev\/api\/event-image\//.test(u)) {
      /* New photos saved by the Worker: it makes a 600px copy on first request (?w=600) and keeps it.
         Larger screens get the stored original, which is never upscaled. */
      return ' srcset="' + escapeHtml(u + "?w=600") + " 600w, " + escapeHtml(u) + " 1600w" + '" sizes="(min-width: 960px) 310px, (min-width: 700px) 32vw, calc(100vw - 72px)"';
    }
    if (!m || !CARD_IMAGE_DIMS[m[1]]) return "";
    var big = CARD_IMAGE_LARGE[m[1]];
    var set = "card-images/" + m[1] + ".jpg 600w" + (big ? ", " + big[0] + " " + big[1] + "w" : "");
    /* Phones: photo spans the card. Wider screens: photo sits in the left column, about a third of the card. */
    return ' srcset="' + set + '" sizes="(min-width: 960px) 310px, (min-width: 700px) 32vw, calc(100vw - 72px)"';
  }
  function cardImageDims(u) {
    var m = String(u || "").match(/\/api\/event-image\/([A-Za-z0-9_-]+)$/);
    var d = m && CARD_IMAGE_DIMS[m[1]];
    return d ? ' width="' + d[0] + '" height="' + d[1] + '"' : "";
  }
  function eventCardHtml(ev) {
    /* Worker photos get a card-size copy (?w=600, at most 600 px wide). The first card's photo loads right away; later ones lazy. */
    var cardImgN = (eventCardHtml.n = (eventCardHtml.n || 0) + 1);
    var loadAttr = (cardImgN === 1 ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async"';
    var img = ev.imageUrl ? '<img class="card-img" src="' + escapeHtml(cardImageUrl(ev.imageUrl)) + '" alt=""' + cardImageDims(ev.imageUrl) + cardImageSrcset(ev.imageUrl) + loadAttr + '>' 
      : (ev.imageKind && /^[a-z]+$/.test(ev.imageKind) ? '<img class="card-img card-img-default" src="../assets/event-defaults/' + ev.imageKind + '.svg" alt="" loading="lazy" decoding="async">' : "");
    var tag = ev.source === "happenings" ? '<span class="source-tag">Holden Beach Happenings</span>' : "";
    var when = ev.whenLabel ? '<p class="when"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3V2zm13 8H4v10h16V10z"/></svg><span>' + escapeHtml(ev.whenLabel) + "</span></p>" : "";
    var loc = ev.location ? '<p class="where">' + escapeHtml(ev.location) + "</p>" : "";
    var blurb = ev.description ? '<p class="blurb">' + escapeHtml(ev.description) + "</p>" : "";
    var fb = ev.facebookUrl ? '<a class="fb-link" href="' + escapeHtml(ev.facebookUrl) + '" target="_blank" rel="noopener">View on Facebook</a>' : "";
    /* Only events with real coordinates get the button (null used to slip through isFinite).
       The link names the event by id, so the map can center on it, show its pin and open its popup. */
    var hasLL = ev.lat !== null && ev.lat !== undefined && ev.lat !== "" && ev.lng !== null && ev.lng !== undefined && ev.lng !== "" && isFinite(Number(ev.lat)) && isFinite(Number(ev.lng));
    var map = hasLL
      ? '<a class="map-link" href="../?layers=events&amp;event=' + encodeURIComponent(ev.id || "") + "&elat=" + encodeURIComponent(ev.lat) + "&elng=" + encodeURIComponent(ev.lng) + '">Show on the map</a>'
      : "";
    var biz = ev.business ? '<p class="biz">' + escapeHtml(ev.business) + "</p>" : "";
    return '<article class="event-card">' + img + tag + biz + "<h3>" + escapeHtml(ev.title || "Event") + "</h3>" + signupBadge(ev) + when + loc + blurb + map + fb + "</article>";
  }

  /* ---- Plan my visit (Keith, Dec 14 2026): ?from=YYYY-MM-DD&to=YYYY-MM-DD filters the list to those dates. Client-side only. ---- */
  var publishedList = [];
  /* Upcoming published events for the "Share upcoming events" image (js/events-share.js). */
  window.HBEventsUpcoming = function () { return publishedList.slice(); };
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s + "T12:00:00Z")); }
  function nyDay(iso, endOfDay) {
    var s = String(iso || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var t = Date.parse(s);
    if (isNaN(t)) return "";
    try {
      var p = {};
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
      return p.year + "-" + p.month + "-" + p.day;
    } catch (e) { return s.slice(0, 10); }
  }
  function tripDates() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    var from = q.get("from") || "", to = q.get("to") || "";
    if (!isDay(from) && !isDay(to)) return null;
    if (!isDay(from)) from = to;
    if (!isDay(to)) to = from;
    if (to < from) { var x = from; from = to; to = x; }
    return { from: from, to: to };
  }
  function eventOverlaps(ev, trip) {
    var s = nyDay(ev.start), e = nyDay(ev.end || ev.start) || s;
    if (!s) return false;
    if (e < s) e = s;
    return s <= trip.to && e >= trip.from;
  }
  function dayLabel(d) {
    try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }); } catch (e) { return d; }
  }
  function savedRental() {
    try {
      var o = JSON.parse(localStorage.getItem("hb-rental-v1") || "null");
      if (o && typeof o.lat === "number" && typeof o.lng === "number") return o;
    } catch (e) { /* ignore */ }
    return null;
  }

  /* Road (street) distances, reusing the map's offline street graph (js/road-dist.js, data/road-graph.json).
     No routing service and no Worker calls. Falls back to straight line, labelled "about X mi". */
  var roadSolver = null, roadKey = "", roadAsked = false;
  function roadFor(r) {
    if (!r || !window.HBRoad) return null;
    var k = Number(r.lat).toFixed(5) + "," + Number(r.lng).toFixed(5);
    if (k !== roadKey) { roadKey = k; roadSolver = null; }
    if (!roadSolver && window.HBRoad.ready()) { try { roadSolver = window.HBRoad.from({ lat: Number(r.lat), lng: Number(r.lng) }); } catch (e) { roadSolver = null; } }
    return roadSolver;
  }
  function roadStart(rerender) {
    if (roadAsked || !window.HBRoad) return;
    roadAsked = true;
    window.HBRoad.onReady(function () { rerender(); });
    window.HBRoad.load();
  }
  function meters(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function distOf(r, ll) {
    var straight = meters(r, ll);
    var sv = roadFor(r);
    if (sv) { var m = sv.to(ll); if (m != null && isFinite(m)) return { m: Math.max(m, straight), road: true }; }
    return { m: straight, road: false };
  }
  function distText(d) {
    var mi = d.m / 1609.344;
    var t = mi < 0.1 ? "under 0.1 mi" : (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi";
    return d.road ? t + " by road" : "about " + t;
  }
  function distLine(ev) {
    var r = savedRental();
    if (!r || ev.lat === null || ev.lat === undefined || ev.lat === "" || ev.lng === null || ev.lng === undefined || ev.lng === "" || !isFinite(Number(ev.lat)) || !isFinite(Number(ev.lng))) return "";
    var d = distOf(r, { lat: Number(ev.lat), lng: Number(ev.lng) });
    return '<p class="event-dist">' + distText(d) + (r.source === "gps" ? " from your location" : " from your rental") + "</p>";
  }

  var publishedLoadFailed = false;
  /* Dec 20, 2026 (audit #2): when the events list can't be loaded, say so instead of "No upcoming events are posted yet." */
  function renderPublished() {
    var host = $("event-list");
    var empty = $("event-list-empty");
    if (!host) return;
    if (publishedLoadFailed) {
      host.hidden = true;
      host.innerHTML = "";
      if (empty) {
        empty.hidden = false;
        empty.setAttribute("role", "alert");
        empty.innerHTML = 'We couldn\u2019t load the events list right now. Please check your connection and <button type="button" class="event-list-retry" id="event-list-retry">try again</button>.';
        var retry = $("event-list-retry");
        if (retry) retry.addEventListener("click", function () {
          retry.disabled = true;
          empty.textContent = "Loading events\u2026";
          loadPublished();
        });
      }
      return;
    }
    if (empty) empty.removeAttribute("role");
    var trip = tripDates();
    var list = trip ? publishedList.filter(function (ev) { return eventOverlaps(ev, trip); }) : publishedList;
    var active = $("plan-active"), txt = $("plan-active-text");
    if (active) {
      active.hidden = !trip;
      if (trip && txt) txt.textContent = "Events " + (trip.from === trip.to ? "on " + dayLabel(trip.from) : dayLabel(trip.from) + " – " + dayLabel(trip.to));
    }
    var head = $("upcoming-heading");
    if (head) head.textContent = trip ? "Events during your visit" : "Upcoming events";
    if (!list.length) {
      host.hidden = true;
      host.innerHTML = "";
      if (empty) { empty.hidden = false; empty.textContent = trip ? "No events listed for these dates yet — check back closer to your trip." : "No upcoming events are posted yet."; }
      return;
    }
    host.hidden = false;
    eventCardHtml.n = 0;
    host.innerHTML = list.map(function (ev) { return eventCardHtml(ev) ; }).join("");
    if (trip) {
      var cards = host.querySelectorAll("article.event-card");
      list.forEach(function (ev, i) { var d = distLine(ev); if (d && cards[i]) cards[i].insertAdjacentHTML("beforeend", d); });
    }
    if (empty) empty.hidden = true;
  }

  function updatePlanLink() {
    var a = $("plan-trip-link");
    if (!a) return;
    var trip = tripDates();
    a.href = trip ? "../plan/?from=" + trip.from + "&to=" + trip.to : "../plan/";
  }

  function setTrip(from, to, beacon) {
    var url = new URL(location.href);
    if (from) { url.searchParams.set("from", from); url.searchParams.set("to", to || from); }
    else { url.searchParams.delete("from"); url.searchParams.delete("to"); }
    url.searchParams.delete("plan");
    history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    if (from && savedRental()) roadStart(function () { renderPublished(); });
    renderPublished();
    if (from && beacon && window.HBVisitBeacon) window.HBVisitBeacon(from, to || from);
    updatePlanLink();
  }

  function bindPlanVisit() {
    var btn = $("plan-btn"), form = $("plan-form");
    if (!btn || !form) return;
    function openForm() {
      var trip = tripDates();
      $("plan-from").value = trip ? trip.from : "";
      $("plan-to").value = trip ? trip.to : "";
      if (window.__planCal) window.__planCal.set(trip ? trip.from : "", trip ? trip.to : "");
      $("plan-err").textContent = "";
      form.hidden = false; btn.setAttribute("aria-expanded", "true");
      try { $("plan-from").focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      try { form.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* ignore */ } /* the form now sits below the list */
    }
    function closeForm() { form.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function () { if (form.hidden) openForm(); else closeForm(); });
    $("plan-cancel").addEventListener("click", closeForm);
    $("plan-change").addEventListener("click", openForm);
    $("plan-all-btn").addEventListener("click", function () { closeForm(); setTrip("", ""); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var from = $("plan-from").value, to = $("plan-to").value || from;
      if (!isDay(from)) { $("plan-err").textContent = "Please pick the first day of your visit."; return; }
      if (to < from) { $("plan-err").textContent = "The last day can’t be before the first day."; return; }
      closeForm(); setTrip(from, to, true);
    });
    if (window.HBRangeCal && !window.__planCal) {
      window.__planCal = window.HBRangeCal.attach({
        mount: "plan-range-cal", from: "plan-from", to: "plan-to",
        onDone: function () { if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true })); },
        onClear: function () { $("plan-from").value = ""; $("plan-to").value = ""; }
      });
    }
    $("plan-from").addEventListener("change", function () {
      var to = $("plan-to");
      if (!to.value || to.value < this.value) to.value = this.value;
      to.min = this.value;
    });
    try { if (new URLSearchParams(location.search).get("plan") === "1") openForm(); } catch (e) { /* ignore */ }
  }

  function loadPublished() {
    return fetch(API + "/events", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("events " + r.status); return r.json(); })
      .then(function (data) {
        if (!data || !Array.isArray(data.events)) throw new Error("events: unexpected reply");
        publishedLoadFailed = false;
        publishedList = (data.events || []).filter(function (ev) { return ev.status === "published" && !eventIsPast(ev); });
        publishedList.sort(function (a, b) {
          return String(a.start || "").localeCompare(String(b.start || ""));
        });
        renderPublished();
        updatePlanLink();
        try { window.dispatchEvent(new Event("hb-events-loaded")); } catch (e) { /* ignore */ }
        var t0 = tripDates();
        if (t0 && window.HBVisitBeacon) window.HBVisitBeacon(t0.from, t0.to);
      })
      .catch(function () { publishedLoadFailed = true; renderPublished(); });
  }

  /* ----------------------------- admin ----------------------------- */
  /* Staff sign-in is checked by the Worker (Dec 16, 2026): the PIN is sent once to /api/volunteer-login,
     which returns a session token. The token is what staff requests send in X-Volunteer-Auth. */
  function staffLogin(pin) {
    return fetch(API + "/api/volunteer-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: String(pin || "").trim() }),
      cache: "no-store"
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { status: r.status, token: j && j.ok ? j.token : "", error: j && j.error };
      });
    });
  }

  function authHeaders() {
    var h = { "Content-Type": "application/json" };
    if (adminAuth) h["X-Volunteer-Auth"] = adminAuth;
    return h;
  }

  function setAdminStatus(msg, ok) {
    var el = $("admin-status");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.className = "loc-status" + (ok ? " ok" : "");
    el.textContent = msg;
  }

  function showAdmin(on) {
    var gate = $("admin-gate");
    var panel = $("admin-panel");
    var hint = $("fb-hint");
    var label = $("ev-facebook-label");
    if (gate) gate.hidden = !!on;
    if (panel) panel.hidden = !on;
    if (label) label.textContent = on ? "Facebook or Holden Beach Happenings link" : "Paste the Facebook event link (Share, then Copy link)";
    if (hint) {
      hint.textContent = on
        ? "Staff can paste a Happenings group post or event link and publish it right away. It will be tagged From Holden Beach Happenings."
        : "Public submissions need a Facebook event link. We’ll fill in the title, date, photo, and place from the link when Facebook shares them; if not, just type them in.";
    }
    var input = $("ev-facebook");
    if (input) input.placeholder = on ? "https://www.facebook.com/groups/… or /events/…" : "Paste the link from Facebook’s Share button";
    var btn = $("submit-btn");
    if (btn) btn.textContent = on ? "Publish event" : "Submit";
  }

  function loadPending() {
    if (!adminAuth) return Promise.resolve();
    return fetch(API + "/events?status=pending", { headers: authHeaders(), cache: "no-store" })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, json: j }; }); })
      .then(function (res) {
        var host = $("approvals");
        if (!host) return;
        if (!res.ok) {
          host.innerHTML = "<p class=\"note\">Could not load pending events.</p>";
          return;
        }
        var list = res.json.events || [];
        if (!list.length) {
          host.innerHTML = "<p class=\"note\">No pending submissions right now.</p>";
          return;
        }
        host.innerHTML = list.map(function (ev) {
          return '<div class="approval-card" data-id="' + escapeHtml(ev.id) + '">' +
            eventCardHtml(ev) +
            (ev.contact ? '<p class="note">Contact: ' + escapeHtml(ev.contact) + "</p>" : "") +
            '<div class="approval-actions">' +
              '<button type="button" class="btn-approve" data-act="approve">Approve</button>' +
              '<button type="button" data-act="edit">Edit</button>' +
              '<button type="button" class="btn-reject" data-act="reject">Reject</button>' +
            "</div></div>";
        }).join("");
      })
      .catch(function () {
        var host = $("approvals");
        if (host) host.innerHTML = "<p class=\"note\">Could not load pending events.</p>";
      });
  }

  function unlockAdmin() {
    var pin = field("admin-pin");
    var btn = $("admin-unlock");
    if (!pin) { setAdminStatus("Enter the volunteer PIN."); return; }
    if (btn) btn.disabled = true;
    staffLogin(pin).then(function (lr) {
      if (!lr.token) {
        if (btn) btn.disabled = false;
        adminAuth = "";
        try { sessionStorage.removeItem(AUTH_KEY); } catch (e) {}
        if (lr.status === 429) setAdminStatus(lr.error || "Too many wrong PIN tries. Please wait 15 minutes and try again.");
        else if (lr.status === 401) setAdminStatus("That PIN didn’t work. Use the same volunteer PIN as the turtle nest tools.");
        else setAdminStatus("Could not verify the PIN right now. Try again.");
        showAdmin(false);
        return null;
      }
      adminAuth = lr.token;
      return fetch(API + "/events?status=pending", { headers: authHeaders(), cache: "no-store" });
    }).then(function (r) {
      if (!r) return;
      if (btn) btn.disabled = false;
      if (!r.ok) {
        adminAuth = "";
        try { sessionStorage.removeItem(AUTH_KEY); } catch (e) {}
        setAdminStatus("That PIN didn’t work. Use the same volunteer PIN as the turtle nest tools.");
        showAdmin(false);
        return;
      }
      try { sessionStorage.setItem(AUTH_KEY, adminAuth); } catch (e) {}
      setField("admin-pin", "");
      showAdmin(true);
      setAdminStatus("Staff mode is on. Happenings posts publish immediately.", true);
      loadPending();
    }).catch(function () {
      if (btn) btn.disabled = false;
      adminAuth = "";
      setAdminStatus("Could not verify the PIN right now. Try again.");
    });
  }

  function lockAdmin() {
    adminAuth = "";
    editingId = "";
    setField("ev-edit-id", "");
    try { sessionStorage.removeItem(AUTH_KEY); } catch (e) {}
    showAdmin(false);
    setAdminStatus("");
  }

  function restoreAdmin() {
    try { adminAuth = sessionStorage.getItem(AUTH_KEY) || ""; } catch (e) { adminAuth = ""; }
    if (!adminAuth) return;
    if (!VOL_TOKEN_RE.test(adminAuth)) { lockAdmin(); return; } /* old saved unlock format */
    fetch(API + "/events?status=pending", { headers: authHeaders(), cache: "no-store" })
      .then(function (r) {
        if (!r.ok) { lockAdmin(); return; }
        showAdmin(true);
        loadPending();
      })
      .catch(function () { /* stay locked on failure */ });
  }

  function fillFormFromEvent(ev) {
    editingId = ev.id || "";
    setField("ev-edit-id", editingId);
    setField("ev-title", ev.title || "");
    setField("ev-business", ev.business || "");
    setField("ev-description", ev.description || "");
    setField("ev-location", ev.location || "");
    setField("ev-facebook", ev.facebookUrl || "");
    setField("ev-image", ev.imageUrl || "");
    setField("ev-contact", ev.contact || "");
    setField("ev-source", ev.source || "");
    if (ev.allDay && $("ev-allday-toggle")) $("ev-allday-toggle").checked = true;
    var s = splitISO(ev.start);
    if (s.date) setField("ev-start-date", s.date);
    if (s.time) setField("ev-start-time", s.time);
    var e = splitISO(ev.end);
    if (e.date) setField("ev-end-date", e.date);
    if (e.time) setField("ev-end-time", e.time);
    if (isFinite(ev.lat) && isFinite(ev.lng)) {
      placeEventMarker(ev.lat, ev.lng, { reverse: false, pan: true });
    }
    syncWhenFields();
    updatePreview();
    openAddForm();
    var form = $("event-form");
    if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
    setAdminStatus("Loaded for editing. Publish to save changes and approve.", true);
  }

  /* Phone layout: the add-event form stays folded away until someone taps "+ Add an event" (or the header Add Event link). */
  function openAddForm() {
    document.body.classList.add("form-open");
  }
  function bindAddEvent() {
    var btn = $("add-event-btn");
    if (btn) btn.addEventListener("click", function () {
      openAddForm();
      var f = $("submit");
      if (f) f.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    var top = document.querySelector(".events-add-button");
    if (top) top.addEventListener("click", function () { openAddForm(); });
    if (location.hash === "#submit") openAddForm();
  }

  function adminAction(id, act, ev) {
    if (act === "edit") {
      if (ev) fillFormFromEvent(ev);
      else {
        fetch(API + "/events?status=pending", { headers: authHeaders(), cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            var found = (data.events || []).filter(function (x) { return x.id === id; })[0];
            if (found) fillFormFromEvent(found);
          });
      }
      return;
    }
    if (act === "reject") {
      if (!window.confirm("Reject this listing? It will not appear on the map.")) return;
    }
    var body = act === "approve" ? { action: "approve" } : { action: "reject" };
    fetch(API + "/events/" + encodeURIComponent(id), {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, json: j }; }); })
      .then(function (res) {
        if (!res.ok) {
          setAdminStatus((res.json && res.json.error) || "That update didn’t go through.");
          return;
        }
        setAdminStatus(act === "approve" ? "Approved. It’s on the map now." : "Rejected.", true);
        loadPending();
        loadPublished();
      })
      .catch(function () { setAdminStatus("Could not reach the events service."); });
  }

  /* ----------------------------- submit ----------------------------- */
  function submissionText() {
    var ev = eventPayload();
    return [
      "Action: " + field("ev-action"),
      "Business name: " + ev.business,
      "Event or special title: " + ev.title,
      "Date(s) & time: " + ev.whenLabel,
      "Start (America/New_York): " + ev.start,
      "End (America/New_York): " + ev.end,
      "All day: " + (ev.allDay ? "yes" : "no"),
      "Location: " + ev.location,
      "Latitude: " + (ev.lat != null ? ev.lat : ""),
      "Longitude: " + (ev.lng != null ? ev.lng : ""),
      "Facebook: " + ev.facebookUrl,
      "Image: " + ev.imageUrl,
      "Source: " + ev.source,
      "Short description: " + ev.description,
      "Contact email/phone: " + ev.contact
    ].join("\n");
  }

  function showCopyBox(details) {
    var box = $("copy-box");
    var area = $("copy-text");
    var status = $("form-status");
    if (area) area.value = details;
    if (box) {
      box.hidden = false;
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    if (status) {
      status.hidden = false;
      status.textContent = "Your submission is ready to copy. The calendar inbox is not connected yet, so use the button below to copy the details and send them to The Holden Beach Family Map.";
    }
  }

  function showStatus(msg, ok) {
    var status = $("form-status");
    if (!status) return;
    status.hidden = false;
    status.className = "form-status" + (ok ? " ok" : "");
    status.textContent = msg;
  }

  function handleSubmit(event) {
    event.preventDefault();
    var form = event.target;
    var checked = form.querySelector('input[name="action"]:checked');
    var hidden = $("ev-action");
    if (checked && hidden) hidden.value = checked.value;
    syncWhenFields();
    if (!validateWhen()) {
      form.reportValidity();
      return;
    }
    if (form && !form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var ev = eventPayload();
    if (!adminAuth) {
      if (!isPublicEventLink(ev.facebookUrl)) {
        showStatus("Public submissions need a Facebook event link. On the event in Facebook, tap Share, then Copy link, and paste it here.", false);
        var fb = $("ev-facebook");
        if (fb) fb.focus();
        return;
      }
    } else if (ev.facebookUrl && !isHappeningsLink(ev.facebookUrl) && !isPublicEventLink(ev.facebookUrl)) {
      showStatus("That doesn’t look like a Facebook event or Happenings link. On the event in Facebook, tap Share, then Copy link, and paste it here.", false);
      return;
    }
    if (!ev.start) {
      showStatus("Please add a start date (and a start time, unless this is an all-day event).", false);
      return;
    }
    if (!ev.location && (ev.lat == null || ev.lng == null)) {
      showStatus("Please add a location, or pick a spot on the map.", false);
      return;
    }

    var details = submissionText();
    var action = field("ev-action") || "Add new event / special";

    showStatus(adminAuth ? "Publishing your event…" : "Sending your event…", true);
    var body = ev;
    if (adminAuth) body.publish = true;
    if (editingId) body.id = editingId;

    fetch(API + "/events", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, json: j }; }); })
      .then(function (res) {
        if (res.ok && res.json && res.json.ok) {
          if (adminAuth) {
            showStatus(res.json.merged && res.json.message ? res.json.message : "Published. It’s on the map and in the upcoming list.", true);
            editingId = "";
            setField("ev-edit-id", "");
            loadPending();
            loadPublished();
          } else {
            showStatus("Thanks! Your event will appear once approved.", true);
          }
          return;
        }
        if (res.json && res.json.duplicate && !res.json.ok) {
          showStatus(res.json.error || "This event is already listed.", false);
          return;
        }
        if (res.status === 429) {
          showStatus("Please wait a bit before submitting another event.", false);
          return;
        }
        var fallbackEmail = trim(config.submitEmail);
        var formUrl = trim(config.submitFormUrl);
        showStatus((res.json && res.json.error) || "We couldn’t send that just now. You can still copy the details below.", false);
        if (formUrl) {
          form.action = formUrl;
          form.method = "post";
          form.enctype = "application/x-www-form-urlencoded";
          form.submit();
          return;
        }
        if (fallbackEmail) {
          var subject = "Events & Specials: " + action + " — " + ev.title + (ev.business ? " (" + ev.business + ")" : "");
          var mail =
            "Hello Holden Beach Family Map,\n\n" +
            "Please " + action.toLowerCase() + " on the Events & Specials calendar.\n\n" +
            details + "\n\nThank you.";
          window.location.href =
            "mailto:" + encodeURIComponent(fallbackEmail) +
            "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(mail);
          return;
        }
        showCopyBox(details);
      })
      .catch(function () {
        showStatus("We couldn’t reach the events service. You can copy the details below.", false);
        showCopyBox(details);
      });
  }

  function copyDetails() {
    var area = $("copy-text");
    var text = area ? area.value : "";
    var btn = $("copy-btn");
    function ok() {
      if (btn) {
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = "Copy submission details"; }, 2000);
      }
      showStatus("Copied. Paste this into an email to The Holden Beach Family Map, or send it to the person who manages the calendar.", true);
    }
    function fallback() {
      if (area) {
        area.focus();
        area.select();
        try {
          if (document.execCommand("copy")) { ok(); return; }
        } catch (e) {}
      }
      showStatus("Select the text and copy it, then send it to The Holden Beach Family Map.", false);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(fallback);
    } else {
      fallback();
    }
  }

  function bind() {
    var form = $("event-form");
    if (form) form.addEventListener("submit", handleSubmit);
    var copyBtn = $("copy-btn");
    if (copyBtn) copyBtn.addEventListener("click", copyDetails);
    document.querySelectorAll(".mode-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = trim(config.calendarId);
        if (!id) return;
        setMode(btn.getAttribute("data-mode"), id, config.timezone || TZ);
      });
    });
    var onWidth = function () {
      if (!trim(config.calendarId)) return;
      renderCalendar();
    };
    if (PHONE_MQ.addEventListener) PHONE_MQ.addEventListener("change", onWidth);
    else if (PHONE_MQ.addListener) PHONE_MQ.addListener(onWidth);

    ["ev-start-date", "ev-start-time", "ev-end-date", "ev-end-time"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("input", syncWhenFields);
      if (el) el.addEventListener("change", syncWhenFields);
    });
    var allDay = $("ev-allday-toggle");
    if (allDay) allDay.addEventListener("change", syncWhenFields);
    ["ev-title", "ev-business", "ev-description", "ev-location", "ev-contact"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("input", updatePreview);
    });
    var fb = $("ev-facebook");
    if (fb) {
      fb.addEventListener("input", onFacebookInput);
      fb.addEventListener("paste", function () { setTimeout(onFacebookInput, 0); });
      fb.addEventListener("change", onFacebookInput);
    }
    if ($("ev-pick-map")) $("ev-pick-map").addEventListener("click", function () {
      var lat = parseFloat(field("ev-lat")), lng = parseFloat(field("ev-lng"));
      if (isFinite(lat) && isFinite(lng)) placeEventMarker(lat, lng, { reverse: false, pan: true });
      else {
        loadLeaflet().then(function () {
          showEventMap();
          if (evMap) evMap.setView(MAP_CENTER, 15, { animate: false });
        });
        setLocStatus("Tap the map to drop a pin, then drag it to the right spot.", true);
      }
    });
    if ($("ev-use-location")) $("ev-use-location").addEventListener("click", useMyLocation);
    if (window.HBAddressSuggest && typeof window.HBAddressSuggest.attach === "function") {
      window.HBAddressSuggest.attach({
        input: "ev-location",
        list: "ev-location-suggest",
        form: "event-form",
        dataUrl: "../data/addresses.json",
        onPick: onAddressPicked
      });
    }
    if ($("admin-unlock")) $("admin-unlock").addEventListener("click", unlockAdmin);
    if ($("admin-pin")) $("admin-pin").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); unlockAdmin(); }
    });
    if ($("admin-lock")) $("admin-lock").addEventListener("click", lockAdmin);
    var approvals = $("approvals");
    if (approvals) {
      approvals.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-act]");
        if (!btn) return;
        var card = btn.closest("[data-id]");
        if (!card) return;
        adminAction(card.getAttribute("data-id"), btn.getAttribute("data-act"));
      });
    }
  }

  function init(loaded) {
    config = merge(DEFAULTS, loaded || {});
    renderBanner(config.banner);
    renderCalendar();
    applyWhenDefaults();
    syncWhenFields();
    bind();
    restoreAdmin();
    bindPlanVisit();
    loadPublished();
    updatePreview();
  }

  if (tripDates() && savedRental()) roadStart(function () { renderPublished(); });
  bindAddEvent();
  fetch(CONFIG_URL, { cache: "no-store" })
    .then(function (res) { return res.ok ? res.json() : {}; })
    .then(init)
    .catch(function () { init({}); });
})();

