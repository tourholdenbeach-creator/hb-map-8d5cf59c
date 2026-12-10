/* Official Town of Holden Beach parking info, paid through SurfCAST by Otto.
   Links open Otto's site or apps; we do not embed or scrape OttoView. */
(function (root) {
  "use strict";

  var LIVE_URL = "https://park.surfcast.ottoconnect.us/finder";
  var PAY_URL = "https://park.surfcast.ottoconnect.us/";
  var IOS_URL = "https://apps.apple.com/us/app/surfcast-by-otto/id1552487334";
  var ANDROID_URL = "https://play.google.com/store/apps/details?id=com.otto.surfcast";
  var PHONE_TEL = "tel:9102001497";
  var PHONE_LABEL = "910-200-1497";
  var RULES_URL = "https://hbtownhall.com/paid-parking";

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ext(url) {
    return ' href="' + url + '" target="_blank" rel="noopener noreferrer"';
  }

  function infoHtml(opts) {
    opts = opts || {};
    var hcLine = opts.ada
      ? '<p class="parking-line">No street or right-of-way parking except marked Pay-to-Park spaces.</p>'
      : '<p class="parking-line">Free in marked handicap spaces with an HC plate or hangtag. No street or right-of-way parking except marked Pay-to-Park spaces.</p>';
    return '<p class="parking-lead">Paid parking is managed by SurfCAST by Otto.</p>'
      + '<p class="parking-line">Enforced 9:00 AM–5:00 PM daily. Free Nov 1–Jan 2.</p>'
      + '<p class="parking-line"><strong>Rates:</strong> $5/hour (up to 4 hours), $20/day (over 4 hours), $80/week, $175/year annual pass per vehicle.</p>'
      + hcLine;
  }

  function actionsHtml() {
    return '<div class="parking-actions">'
      + '<a class="parking-btn primary"' + ext(LIVE_URL) + ">Check live parking</a>"
      + '<a class="parking-btn pay"' + ext(PAY_URL) + ">Pay to park</a>"
      + "</div>"
      + '<p class="parking-apps">App: <a' + ext(IOS_URL) + ">iOS</a>"
      + " · <a" + ext(ANDROID_URL) + ">Android</a>"
      + ' · Pay by phone <a href="' + PHONE_TEL + '">' + PHONE_LABEL + "</a></p>"
      + '<p class="parking-links"><a' + ext(RULES_URL) + ">Town parking rules</a></p>"
      + '<p class="parking-note">Rates per Town of Holden Beach.</p>';
  }

  function chipsHtml(chips) {
    if (!chips || !chips.length) return "";
    return '<ul class="popup-chips">' + chips.map(function (c) {
      return "<li>" + escapeHtml(c) + "</li>";
    }).join("") + "</ul>";
  }

  function popupHtml(opts) {
    opts = opts || {};
    var dirs = opts.dirUrl
      ? '<div class="popup-dirs"><a class="dir-btn walk" href="' + opts.dirUrl
        + '" target="_blank" rel="noopener noreferrer">Driving directions</a></div>'
      : "";
    var loc = opts.location
      ? '<p class="popup-addr">' + escapeHtml(opts.location) + "</p>"
      : "";
    var source = opts.sourceNote
      || "Zone info per Town of Holden Beach (May 2025 table); check posted signs.";
    var kicker = opts.kicker || (opts.ada ? "ADA parking zone" : "Town parking zone");
    var paid = opts.paidInfo !== false;   // false = not a Town paid-parking zone: no rates / SurfCAST block
    var adaRule = opts.ada
      ? '<p class="parking-ada-rule"><strong>Free in marked HC spaces with a handicap plate or hangtag.</strong></p>'
      : "";
    return '<div class="popup parking-popup">'
      + '<div class="popup-kicker">' + kicker + "</div>"
      + "<h2>" + escapeHtml(opts.name || "Parking") + "</h2>"
      + loc
      + chipsHtml(opts.chips)
      + adaRule
      + (paid ? infoHtml(opts) + actionsHtml() : "")
      + '<p class="parking-source">' + escapeHtml(source) + "</p>"
      + dirs
      + "</div>";
  }

  function briefSection() {
    return '<section class="brief-sec parking-sec" id="brief-parking">'
      + "<h3>Parking</h3>"
      + infoHtml()
      + '<p class="park-parking-note">Public parks: free parking for park use when spaces are available (check posted signs).</p>'
      + actionsHtml()
      + "</section>";
  }

  root.HBParking = {
    LIVE_URL: LIVE_URL,
    PAY_URL: PAY_URL,
    popupHtml: popupHtml,
    briefSection: briefSection
  };
})(window);
