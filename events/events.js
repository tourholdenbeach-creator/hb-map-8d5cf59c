/* Events & Specials page. Reads calendar-config.json so Keith can
   connect a Google Calendar, set a submission inbox, and swap the
   sponsor banner without changing this file. */
(function () {
  "use strict";

  var CONFIG_URL = "calendar-config.json";
  var GITHUB_CONFIG = "https://github.com/tourholdenbeach-creator/hb-map-8d5cf59c/blob/main/events/calendar-config.json";
  var PHONE_MQ = window.matchMedia("(max-width: 820px)");

  var DEFAULTS = {
    calendarId: "",
    timezone: "America/New_York",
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

  function preferredMode() {
    return PHONE_MQ.matches ? "AGENDA" : "MONTH";
  }

  function embedSrc(calendarId, timezone, mode) {
    var params = new URLSearchParams({
      src: calendarId,
      ctz: timezone || "America/New_York",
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
    var id = trim(config.calendarId);
    var live = $("calendar-live");
    var placeholder = $("calendar-placeholder");
    var tools = $("calendar-tools");
    var title = config.calendarTitle || DEFAULTS.calendarTitle;

    setText("calendar-heading", title);
    document.title = title + " — The Holden Beach Family Map";

    if (!id) {
      if (live) live.hidden = true;
      if (placeholder) placeholder.hidden = false;
      if (tools) tools.hidden = true;
      return;
    }

    if (placeholder) placeholder.hidden = true;
    if (live) live.hidden = false;
    if (tools) {
      tools.hidden = false;
      tools.classList.toggle("phone", PHONE_MQ.matches);
    }

    var sub = $("cal-subscribe");
    if (sub) {
      sub.href = subscribeUrl(id);
      sub.hidden = false;
    }

    setMode(preferredMode(), id, config.timezone || "America/New_York");
  }

  function field(id) {
    var el = $(id);
    return el ? trim(el.value) : "";
  }

  function submissionText() {
    return [
      "Action: " + field("ev-action"),
      "Business name: " + field("ev-business"),
      "Event or special title: " + field("ev-title"),
      "Date(s) & time: " + field("ev-when"),
      "Location: " + field("ev-location"),
      "Short description: " + field("ev-description"),
      "Contact email/phone: " + field("ev-contact")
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
    if (form && !form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var details = submissionText();
    var formUrl = trim(config.submitFormUrl);
    var email = trim(config.submitEmail);
    var action = field("ev-action") || "Add new event / special";
    var title = field("ev-title") || "event or special";
    var business = field("ev-business");

    if (formUrl) {
      form.action = formUrl;
      form.method = "post";
      form.enctype = "application/x-www-form-urlencoded";
      showStatus("Sending your " + action.toLowerCase() + "…", true);
      form.submit();
      return;
    }

    if (email) {
      var subject = "Events & Specials: " + action + " — " + title + (business ? " (" + business + ")" : "");
      var body =
        "Hello Holden Beach Family Map,\n\n" +
        "Please " + action.toLowerCase() + " on the Events & Specials calendar.\n\n" +
        details + "\n\nThank you.";
      window.location.href =
        "mailto:" + encodeURIComponent(email) +
        "?subject=" + encodeURIComponent(subject) +
        "&body=" + encodeURIComponent(body);
      showStatus("Opening an email with your submission details.", true);
      return;
    }

    showCopyBox(details);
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
        setMode(btn.getAttribute("data-mode"), id, config.timezone || "America/New_York");
      });
    });
    var onWidth = function () {
      if (!trim(config.calendarId)) return;
      renderCalendar();
    };
    if (PHONE_MQ.addEventListener) PHONE_MQ.addEventListener("change", onWidth);
    else if (PHONE_MQ.addListener) PHONE_MQ.addListener(onWidth);
  }

  function init(loaded) {
    config = merge(DEFAULTS, loaded || {});
    renderBanner(config.banner);
    renderCalendar();
    bind();
  }

  fetch(CONFIG_URL, { cache: "no-store" })
    .then(function (res) { return res.ok ? res.json() : {}; })
    .then(init)
    .catch(function () { init({}); });
})();
