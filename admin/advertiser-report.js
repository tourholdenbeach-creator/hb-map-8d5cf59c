/* Advertiser Report (PIN-gated, part of /admin/). Builds an advertiser-ready report from the same
   /api/admin/report data the admin page uses. Aggregates only: no addresses, no map points, no PIN.
   Renders on screen (HTML), prints (print stylesheet), and makes a real PDF file in the browser so the
   Share button can hand it to Gmail through the Web Share API. No libraries, no server-side email. */
(function () {
  "use strict";
  var API = "https://hb-seashells-api.tourholdenbeach.workers.dev/api/admin/report";
  var KEY = "hb-admin-pin";
  var SITE = "holdenbeachfamilymap.com";
  var ADV_URL = "https://holdenbeachfamilymap.com/advertise";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var C = { navy: "#0b5d7a", gold: "#f2a541", teal: "#2a9d8f", ink: "#12384a", muted: "#5b7380", line: "#d9e4e8", tint: "#e8f2f5", sand: "#f4efe2" };
  var $ = function (id) { return document.getElementById(id); };
  var st = { model: null, pdfPromise: null, loadedAt: null };

  /* ---------- small helpers ---------- */
  function fmt(n) { return Number(n || 0).toLocaleString("en-US"); }
  function dayLabel(s, y) { var p = s.split("-"); var t = MON[+p[1] - 1] + " " + (+p[2]); return y ? t + ", " + p[0] : t; }
  function addDays(s, n) { var d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function rangeText(a, b) {
    if (a === b) return dayLabel(a, true);
    return a.slice(0, 4) === b.slice(0, 4) ? dayLabel(a) + " \u2013 " + dayLabel(b, true) : dayLabel(a, true) + " \u2013 " + dayLabel(b, true);
  }
  function etNow(d) {
    return d.toLocaleString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  var STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington, DC", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
  var PAGE_NAMES = { "/": "Main map", "/advertise/": "Advertise", "/events/": "Events", "/visit/": "Visit" };

  /* ---------- model: turns the admin report into plain blocks ---------- */
  function build(d, now) {
    var by = (d.by_day || []).filter(function (r) { return r && r.day; }).sort(function (a, b) { return a.day < b.day ? -1 : 1; });
    if (!by.length) return { empty: true };
    var T = { page_views: 0, clicks: 0, rental: 0, nearme: 0, open: 0 };
    by.forEach(function (r) { Object.keys(T).forEach(function (k) { T[k] += Number(r[k]) || 0; }); });
    var first = by[0].day, last = d.to || by[by.length - 1].day;
    var tapFirstRow = by.filter(function (r) { return r.page_views || r.clicks; })[0];
    var tapFirst = tapFirstRow ? tapFirstRow.day : null;
    var spanDays = Math.round((new Date(last + "T12:00:00Z") - new Date(first + "T12:00:00Z")) / 86400000) + 1;
    var thin = T.page_views < 2000 || spanDays < 28;

    var ce = {}; (d.clicks_by_event || []).forEach(function (r) { ce[r.ev] = Number(r.n) || 0; });
    var tcm = {}; var topRows = d.top_clicks || [];
    topRows.forEach(function (r) { var k = r.ev + "\u0001" + r.target; tcm[k] = (tcm[k] || 0) + (Number(r.n) || 0); });
    function tc(ev, t) { return tcm[ev + "\u0001" + t] || 0; }
    var pinSet = {}; topRows.forEach(function (r) { if (r.ev === "biz_open" && Number(r.n) > 0) pinSet[r.target] = 1; });
    var pins = Object.keys(pinSet).length, pinOpens = ce.biz_open || 0;
    var pinsAtLeast = topRows.length >= 400;
    var bizActions = (ce.biz_call || 0) + (ce.biz_directions || 0) + (ce.biz_website || 0);

    var themesAll = [
      ["Business pins opened", pinOpens],
      ["Today\u2019s Beach Brief opened", tc("brief", "open")],
      ["Beach Brief shared", tc("button", "btn-share-beach-brief")],
      ["\u201CExplore Near My Beach Rental\u201D opened", tc("rental_open", "header_button")],
      ["Business directory opened", tc("control", "directory")],
      ["Map key opened", tc("button", "Key")],
      ["Places, parks and landmarks opened", ce.place_open || 0],
      ["Events opened", ce.event_open || 0],
      ["Safety stations opened", ce.safety_open || 0],
      ["Sea turtle nests opened", ce.turtle_open || 0],
      ["Business Call, Directions or Website taps", bizActions],
      ["Links to outside sites", ce.outbound || 0]
    ];
    var themes = themesAll.filter(function (t) { return t[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; })
      .slice(0, 10).map(function (t) { return { label: t[0], value: t[1] }; });

    var pageRows = (d.pages || []).filter(function (r) { return r && r.target && !/^\/(admin|stats)/.test(r.target) && Number(r.n) > 0; })
      .map(function (r) { return { name: PAGE_NAMES[r.target] ? PAGE_NAMES[r.target] + " (" + r.target + ")" : r.target, short: PAGE_NAMES[r.target] || r.target, n: Number(r.n) }; })
      .sort(function (a, b) { return b.n - a.n; });
    var streets = (d.streets || []).filter(function (s) { return s && s.street && Number(s.count) > 0; }).slice(0, 10)
      .map(function (s) { return { label: String(s.street), value: Number(s.count) }; });

    /* every day in the range, zeros included */
    var daysList = [], byMap = {}; by.forEach(function (r) { byMap[r.day] = r; });
    for (var k = first; k <= last; k = addDays(k, 1)) {
      var r0 = byMap[k] || {};
      daysList.push({ day: k, page_views: Number(r0.page_views) || 0, clicks: Number(r0.clicks) || 0, rental: Number(r0.rental) || 0, nearme: Number(r0.nearme) || 0, open: Number(r0.open) || 0 });
      if (daysList.length > 800) break;
    }

    var range = rangeText(first, last);
    var title = "Holden Beach Family Map – Instant Report";
    var blocks = [];
    blocks.push({ t: "header", title: title, sub: range + " (Eastern Time days)", sub2: "Last updated " + etNow(now) });

    /* Today vs last 7 days vs month to date (Eastern-time days from the same report data) */
    var toDay = last, d7 = addDays(toDay, -6), mStart = toDay.slice(0, 8) + "01";
    function winSum(from, field) { var t = 0; by.forEach(function (r) { if (r.day >= from && r.day <= toDay) t += Number(r[field]) || 0; }); return t; }
    var cityDays = d.city_days || [], cs = d.city_summary || {};
    var cityData = Number(cs.total) > 0;
    function winCities(from) { var set = {}; cityDays.forEach(function (r) { if (r.day >= from && r.day <= toDay) set[r.country + "|" + r.region + "|" + r.city] = 1; }); return Object.keys(set).length; }
    var cmpRows = [["Page loads", "page_views"], ["Taps and interactions", "clicks"], ["Address lookups", "rental"], ["Near Me Now taps", "nearme"]].map(function (m) {
      return [m[0], fmt(winSum(toDay, m[1])), fmt(winSum(d7, m[1])), fmt(winSum(mStart, m[1]))];
    });
    if (cityData) cmpRows.push(["Different visitor cities", fmt(winCities(toDay)), fmt(winCities(d7)), fmt(winCities(mStart))]);
    var dv = d.devices || {}, dvTotal = Number(dv.total) || 0, dvP = dv.periods || {};
    function pctOf(n, t) { return t > 0 ? Math.round(n / t * 100) : 0; }
    function phoneShare(k) { var x = dvP[k] || {}; return x.total ? pctOf(x.phones, x.total) + "%" : "\u2014"; }
    if (dvTotal > 0) cmpRows.push(["Share of page loads on phones", phoneShare("today"), phoneShare("last7"), phoneShare("mtd")]);
    var started = [];
    if (tapFirst) started.push("page loads and taps on " + dayLabel(tapFirst, true));
    started.push("address lookups and Near Me Now on " + dayLabel(first, true));
    if (cityData && cs.since) started.push("visitor cities on " + dayLabel(cs.since, true));
    if (dvTotal > 0 && dv.since) started.push("device types on " + dayLabel(dv.since, true));
    var anyAfterMonthStart = first > mStart || (tapFirst && tapFirst > mStart) || (cityData && cs.since && cs.since > mStart) || (dvTotal > 0 && dv.since && dv.since > mStart);
    blocks.push({ t: "h", text: "Today, last 7 days and month to date" });
    blocks.push({ t: "table", cols: ["", "Today so far", "Last 7 days", "Month to date"], rows: cmpRows, align: ["l", "r", "r", "r"] });
    blocks.push({ t: "caption", text: "Today is " + dayLabel(toDay, true) + " (a partial day). Last 7 days is " + rangeText(d7, toDay) + ". Month to date is " + rangeText(mStart, toDay) + ". Tracking began " + started.join(", ") + (anyAfterMonthStart ? ", so month to date covers only the tracked days." : ".") });

    /* ---------- Per-business analytics (Dec 29, 2026) ---------- */
    (function () {
      var bz = d.biz || null;
      blocks.push({ t: "h", text: "Businesses: listing views and action taps" });
      if (!bz) { blocks.push({ t: "p", text: "Per-business numbers are not available from the server yet." }); return; }
      var names = d._bizNames || {};
      var ACT = { biz_tap_call: "call", biz_tap_directions: "dirs", biz_tap_website: "web", biz_tap_facebook: "fb", biz_tap_instagram: "ig", biz_tap_menu: "menu", biz_tap_other: "other", deal_view: "deal", biz_profile: "profile" };
      var METRICS = ["view", "seen", "call", "dirs", "web", "fb", "ig", "menu", "other", "deal", "profile"];
      var byBiz = {};
      function zero() { var o = {}; METRICS.forEach(function (k) { o[k] = { today: 0, d7: 0, mtd: 0, all: 0 }; }); return o; }
      (bz.rows || []).forEach(function (r) {
        if (!r || !r.target || /^biz-100-/.test(r.target)) return;
        var m = r.ev === "biz_view" ? "view" : r.ev === "biz_pin_seen" ? "seen" : ACT[r.ev];
        if (!m) return;
        var n = Number(r.n) || 0, day = String(r.day || "");
        var o = byBiz[r.target] || (byBiz[r.target] = zero());
        o[m].all += n;
        if (day === toDay) o[m].today += n;
        if (day >= d7 && day <= toDay) o[m].d7 += n;
        if (day >= mStart && day <= toDay) o[m].mtd += n;
      });
      function label(id) { var b = names[id]; return b ? b.name + (b.pin != null ? " (Pin " + b.pin + ")" : "") : id.replace(/^biz-\d+-/, "").replace(/-/g, " "); }
      function actions(o, p) { return o.call[p] + o.dirs[p] + o.web[p] + o.fb[p] + o.ig[p] + o.menu[p] + o.other[p] + o.deal[p] + o.profile[p]; }
      var ids = Object.keys(byBiz);
      var sinceTxt = bz.since ? dayLabel(bz.since, true) : null;
      blocks.push({ t: "caption", text: (sinceTxt ? "Per-business tracking started " + sinceTxt + "." : "Per-business tracking started Dec 29, 2026; no per-business counts have been recorded yet.") + " Eastern Time days. Counts are listing views and taps, not unique people. Anonymous totals only. The test listing #100 is not included." });
      if (!ids.length) { blocks.push({ t: "p", text: "No per-business views or taps recorded yet." }); return; }
      var rows = ids.map(function (id) {
        var o = byBiz[id];
        return { id: id, name: label(id), view: o.view, seen: o.seen, o: o,
          act: { today: actions(o, "today"), d7: actions(o, "d7"), mtd: actions(o, "mtd"), all: actions(o, "all") } };
      });
      function rank(list, key) {
        return list.slice().sort(function (a, b) { return (b[key].all - a[key].all) || (b[key].mtd - a[key].mtd) || a.name.localeCompare(b.name); });
      }
      var P = ["today", "d7", "mtd", "all"];
      var cols = ["Business", "Today", "Last 7 days", "Month to date", "Since start"];
      var align = ["l", "r", "r", "r", "r"];
      var viewRows = rank(rows.filter(function (r) { return r.view.all > 0; }), "view");
      blocks.push({ t: "sh", text: "Listing views by business" });
      blocks.push({ t: "caption", text: "How many times the business's card was shown because its pin card was opened. On a shared pin, each business listed on that pin gets a view." });
      if (viewRows.length) blocks.push({ t: "biztable", key: "view", cols: cols, align: align, rows: viewRows.map(function (r) { return { name: r.name, v: P.map(function (p) { return r.view[p]; }) }; }) });
      else blocks.push({ t: "p", text: "No listing views recorded yet." });

      var seenRows = rank(rows.filter(function (r) { return r.seen.all > 0; }), "seen");
      blocks.push({ t: "sh", text: "Pin shown on screen" });
      blocks.push({ t: "caption", text: "How many map visits had the business's numbered pin drawn on the screen (not hidden in a cluster bubble). Counted once per pin per page load." });
      if (seenRows.length) blocks.push({ t: "biztable", key: "seen", cols: cols, align: align, rows: seenRows.map(function (r) { return { name: r.name, v: P.map(function (p) { return r.seen[p]; }) }; }) });
      else blocks.push({ t: "p", text: "No pin impressions recorded yet." });

      var actRows = rank(rows.filter(function (r) { return r.act.all > 0; }), "act");
      blocks.push({ t: "sh", text: "Action taps by business" });
      blocks.push({ t: "caption", text: "Call, Directions, Website, Facebook, Instagram, Menu and other listing links, plus deal coupons opened" + (bz.deal_since ? " (deal opens counted since " + dayLabel(bz.deal_since, true) + ")" : "") + " and Premium full profiles opened." });
      if (actRows.length) {
        blocks.push({ t: "biztable", key: "act", cols: cols, align: align, rows: actRows.map(function (r) { return { name: r.name, v: P.map(function (p) { return r.act[p]; }) }; }) });
        blocks.push({ t: "sh", text: "Action taps by type (since start)" });
        var tcols = ["Business", "Call", "Directions", "Website", "Facebook", "Instagram", "Menu", "Deal", "Profile", "Other"];
        blocks.push({ t: "biztable", key: "types", cols: tcols, align: tcols.map(function (c, i) { return i ? "r" : "l"; }),
          rows: actRows.map(function (r) { var o = r.o; return { name: r.name, v: [o.call.all, o.dirs.all, o.web.all, o.fb.all, o.ig.all, o.menu.all, o.deal.all, o.profile.all, o.other.all] }; }) });
      } else blocks.push({ t: "p", text: "No business action taps recorded yet." });
    })();

    blocks.push({ t: "h", text: "Totals since tracking began" });
    blocks.push({ t: "metrics", items: [
      { v: fmt(T.page_views), l: "Page loads", s: tapFirst ? "Since " + dayLabel(tapFirst) : "" },
      { v: fmt(T.clicks), l: "Taps and interactions", s: tapFirst ? "Since " + dayLabel(tapFirst) : "" },
      { v: fmt(T.rental), l: "Address lookups", s: "\u201CNear My Beach Rental\u201D" },
      { v: fmt(T.nearme), l: "Near Me Now taps", s: "Since " + dayLabel(first) },
      { v: fmt(T.open), l: "Map opens with location", s: "Since " + dayLabel(first) }
    ] });
    blocks.push({ t: "p", text: "These are counts of page loads and taps, not unique people. One visitor can count several times, and the map owner\u2019s own visits are included. Unique-visitor counts come from Google Analytics, which is not part of this report." });

    if (pageRows.length) {
      blocks.push({ t: "h", text: "Most-visited pages" });
      blocks.push({ t: "caption", text: "Page loads, " + (tapFirst ? rangeText(tapFirst, last) : range) });
      var rows = pageRows.slice(0, 8).map(function (p) { return [p.name, fmt(p.n)]; });
      rows.push(["All pages", fmt(T.page_views)]);
      blocks.push({ t: "table", cols: ["Page", "Page loads"], rows: rows, align: ["l", "r"], boldLast: true });
    }

    blocks.push({ t: "h", text: "Daily activity" });
    blocks.push({ t: "caption", text: rangeText(first, last) + ". Page loads and taps were first counted on " + (tapFirst ? dayLabel(tapFirst, true) : "a later date") + "; earlier days show location features only." });
    blocks.push({ t: "chart", days: daysList });
    if (daysList.length <= 14) {
      blocks.push({ t: "table", screenOnly: true, cols: ["Day", "Page loads", "Taps", "Address lookups", "Near Me Now", "Map opens"],
        rows: daysList.map(function (x) { return [dayLabel(x.day), fmt(x.page_views), fmt(x.clicks), fmt(x.rental), fmt(x.nearme), fmt(x.open)]; })
          .concat([["Total", fmt(T.page_views), fmt(T.clicks), fmt(T.rental), fmt(T.nearme), fmt(T.open)]]),
        align: ["l", "r", "r", "r", "r", "r"], boldLast: true });
    }

    if (themes.length) {
      blocks.push({ t: "h", text: "What visitors tap" });
      blocks.push({ t: "caption", text: "Taps grouped by theme. Themes overlap and are not a complete list, so they do not add up to the " + fmt(T.clicks) + " total taps." });
      blocks.push({ t: "bars", items: themes });
      var tx = [];
      if (pinOpens > 0) tx.push("Visitors opened " + fmt(pinOpens) + " business pin" + (pinOpens === 1 ? "" : "s") + " across " + (pinsAtLeast ? "at least " : "") + fmt(pins) + " different business" + (pins === 1 ? "" : "es") + "." + (thin ? " With limited data, the differences between businesses are small." : ""));
      if (bizActions === 0) tx.push("No taps on a business\u2019s Call, Directions or Website buttons have been recorded.");
      if (tx.length) blocks.push({ t: "p", text: tx.join(" ") });
    }

    var regions = d.regions || [], citiesArr = d.cities || [];
    var usRegions = regions.filter(function (r) { return r.country === "US" && r.region; });
    function stName(c) { return STATES[c] || c; }
    function cityLabel(r) { return r.city + ", " + (r.country === "US" ? r.region : (r.region ? r.region + ", " : "") + r.country); }
    var nCities = Number(cs.distinct_cities) || 0, nStates = usRegions.length, nCountries = Number(cs.distinct_countries) || 0;
    var topNC = citiesArr.filter(function (r) { return r.country === "US" && r.region === "NC"; }).slice(0, 5).map(function (r) { return { label: r.city, value: Number(r.n) }; });
    var topStates = usRegions.slice(0, 5).map(function (r) { return { label: stName(r.region), value: Number(r.n) }; });
    var topOut = citiesArr.filter(function (r) { return !(r.country === "US" && r.region === "NC"); }).slice(0, 5).map(function (r) { return { label: cityLabel(r), value: Number(r.n) }; });
    var cityHeadline = "";
    blocks.push({ t: "h", text: "Where visitors come from" });
    if (!cityData) {
      blocks.push({ t: "p", text: "City tracking started Dec 13, 2026, so check back soon." });
    } else {
      cityHeadline = "Visitors from " + fmt(nCities) + " " + (nCities === 1 ? "city" : "cities") + (nStates ? " in " + fmt(nStates) + " " + (nStates === 1 ? "state" : "states") : "") + (nCountries > 1 ? ", across " + fmt(nCountries) + " countries" : "");
      blocks.push({ t: "p", text: cityHeadline + "." });
      if (topNC.length) { blocks.push({ t: "sh", text: "Top North Carolina cities" }); blocks.push({ t: "bars", items: topNC }); }
      if (topStates.length) { blocks.push({ t: "sh", text: "Top states" }); blocks.push({ t: "bars", items: topStates }); }
      if (topOut.length) { blocks.push({ t: "sh", text: "Top cities outside North Carolina" }); blocks.push({ t: "bars", items: topOut }); }
      blocks.push({ t: "caption", text: "Page loads by visitor location. City data comes from Cloudflare’s approximate location for each page load, so it can be off by a town or reflect a phone carrier. It is counted by page load, not by person, and started " + dayLabel(cs.since || "2026-12-13", true) + "." });
    }

    /* What visitors use (device split from the same report data) */
    var devHeadline = "";
    blocks.push({ t: "h", text: "What visitors use" });
    if (!dvTotal) {
      blocks.push({ t: "p", text: "Device tracking started Dec 13, 2026, so check back soon." });
    } else {
      var dmix = {}; (dv.mix || []).forEach(function (m) { dmix[m.label] = Number(m.n) || 0; });
      var phonePct = pctOf(dv.phones, dvTotal);
      function dlab(name, n) { return name + " (" + pctOf(n, dvTotal) + "%)"; }
      var devItems = [{ label: dlab("iPhone", dmix.iPhone || 0), value: dmix.iPhone || 0 }, { label: dlab("Android phone", dmix["Android phone"] || 0), value: dmix["Android phone"] || 0 }];
      if (dmix["Other phone"]) devItems.push({ label: dlab("Other phone", dmix["Other phone"]), value: dmix["Other phone"] });
      devItems.push({ label: dlab("Tablet", dmix.Tablet || 0), value: dmix.Tablet || 0 }, { label: dlab("Desktop", dmix.Desktop || 0), value: dmix.Desktop || 0 });
      var topBr = (dv.browser || []).slice(0, 5).map(function (b) { return { label: dlab(b.label, Number(b.n) || 0), value: Number(b.n) || 0 }; });
      devHeadline = phonePct + "% of page loads were on phones";
      blocks.push({ t: "callout", lead: phonePct + "% on phones.", text: fmt(dv.phones) + " of " + fmt(dvTotal) + " page loads came from phones, " + fmt(dmix.Tablet || 0) + " from tablets and " + fmt(dmix.Desktop || 0) + " from desktop or laptop computers." });
      blocks.push({ t: "sh", text: "Device type" }); blocks.push({ t: "bars", items: devItems });
      if (topBr.length) { blocks.push({ t: "sh", text: "Top browsers" }); blocks.push({ t: "bars", items: topBr }); }
      blocks.push({ t: "caption", text: "Page loads by device type since " + dayLabel(dv.since || "2026-12-13", true) + ", when device tracking began. Counted by page load, not by person, and read from the visitor\u2019s browser details without saving anything personal. An iPad set to desktop view counts as a tablet when it can be detected." });
    }

    if (streets.length) {
      blocks.push({ t: "h", text: "Streets people looked up" });
      blocks.push({ t: "caption", text: "Address lookups by street name only. House numbers are never shown." });
      blocks.push({ t: "bars", items: streets });
    }

    var means = [];
    if (pageRows.length && T.page_views > 0) {
      var top = pageRows[0], pct = Math.round(top.n / T.page_views * 100);
      means.push("The most-visited page is the " + top.short.toLowerCase().replace(/^main map$/, "main map") + ": " + fmt(top.n) + " of " + fmt(T.page_views) + " page loads (" + pct + "%).");
    }
    if (pinOpens > 0) means.push("Business pins are one of the most-opened kinds of content: " + fmt(pinOpens) + " opens across " + (pinsAtLeast ? "at least " : "") + fmt(pins) + " businesses.");
    var near = [];
    if (T.rental > 0) near.push(fmt(T.rental) + " address lookup" + (T.rental === 1 ? "" : "s"));
    if (T.nearme > 0) near.push(fmt(T.nearme) + " Near Me Now tap" + (T.nearme === 1 ? "" : "s"));
    if (near.length) means.push("People use the map to find what is near where they are staying: " + near.join(" and ") + "" + (tc("rental_open", "header_button") ? ", plus " + fmt(tc("rental_open", "header_button")) + " opens of the \u201CExplore Near My Beach Rental\u201D panel" : "") + ".");
    means.push(thin ? "This is a short, early window. It shows how the map is used, not how many people will see it in a full season." : "These totals show how the map is used. They are not a forecast of future traffic.");
    blocks.push({ t: "h", text: "What this means for advertisers" });
    blocks.push({ t: "bullets", items: means });

    blocks.push({ t: "h", text: "About these numbers" });
    blocks.push({ t: "callout", lead: thin ? "Early baseline." : "Counts, not people.", text: "Counts are page loads and taps, not unique people. Visitor counts come from Google Analytics." });
    blocks.push({ t: "p", text: "Period covered: " + range + " (Eastern Time days; the latest day is partial). Source: Holden Beach Family Map first-party site analytics." });
    blocks.push({ t: "link", text: "Advertise on the Holden Beach Family Map: " + SITE + "/advertise", href: ADV_URL });

    var summary = title + " \u2013 " + range + "\n\n" +
      fmt(T.page_views) + " page loads, " + fmt(T.clicks) + " taps and interactions, " + fmt(T.rental) + " address lookups and " + fmt(T.nearme) + " Near Me Now taps" +
      (pinOpens ? ", with " + fmt(pinOpens) + " business pin opens across " + (pinsAtLeast ? "at least " : "") + fmt(pins) + " businesses" : "") + ".\n" +
      (cityHeadline ? "\n" + cityHeadline + "." : "") + (devHeadline ? "\n" + devHeadline + "." : "") + "\nCounts are page loads and taps, not unique people." + (thin ? " This is an early baseline." : "") + "\n\n" + SITE + "/advertise";
    return { empty: false, blocks: blocks, title: title, range: range, first: first, last: last, summary: summary, updated: etNow(now),
      subject: "Holden Beach Family Map – Instant Report (" + range + ")",
      fileName: "Holden-Beach-Family-Map-Instant-Report-" + first + "-to-" + last + ".pdf" };
  }

  /* Per-business table: tap a column heading to sort (screen only; the PDF keeps the ranked order). */
  function bizTableHtml(b) {
    var wrap = el("div", "rpt-tablewrap biz" + (b.cols.length >= 6 ? " wide" : ""));
    var sortCol = -1, dir = -1;
    var rows = b.rows.slice();
    function draw() {
      wrap.innerHTML = "";
      var t = el("table"), hr = el("tr");
      b.cols.forEach(function (c, i) {
        var th = el("th", b.align[i] === "r" ? "r" : "");
        var btn = el("button", "biz-sort", c + (sortCol === i ? (dir < 0 ? " \u25BC" : " \u25B2") : ""));
        btn.type = "button";
        btn.setAttribute("aria-label", "Sort by " + c);
        btn.addEventListener("click", function () {
          if (sortCol === i) dir = -dir; else { sortCol = i; dir = i === 0 ? 1 : -1; }
          rows.sort(function (a, z) {
            if (i === 0) return dir * a.name.localeCompare(z.name);
            return dir * (a.v[i - 1] - z.v[i - 1]) || a.name.localeCompare(z.name);
          });
          draw();
        });
        th.appendChild(btn); hr.appendChild(th);
      });
      t.appendChild(hr);
      rows.forEach(function (r) {
        var tr = el("tr");
        tr.appendChild(el("td", "", r.name));
        r.v.forEach(function (x) { tr.appendChild(el("td", "r", fmt(x))); });
        t.appendChild(tr);
      });
      wrap.appendChild(t);
      if (b.cols.length >= 6) wrap.appendChild(el("p", "rpt-cap screen-only", "Swipe the table sideways to see every column."));
    }
    draw();
    return wrap;
  }

  /* ---------- chart geometry shared by screen + PDF ---------- */
  function chartGeom(days, W, H) {
    var padL = 34, padR = 6, padT = 8, padB = 22, iw = W - padL - padR, ih = H - padT - padB;
    var max = 1; days.forEach(function (d) { max = Math.max(max, d.page_views, d.clicks); });
    var nice = max <= 10 ? Math.ceil(max / 2) * 2 : Math.ceil(max / Math.pow(10, Math.floor(Math.log10(max)))) * Math.pow(10, Math.floor(Math.log10(max)));
    if (nice < max) nice = max;
    var slot = iw / days.length, bw = Math.max(1, Math.min(14, (slot - 2) / 2));
    var bars = [], labels = [], ticks = [];
    days.forEach(function (d, i) {
      var x0 = padL + i * slot + (slot - bw * 2) / 2;
      [[d.page_views, C.navy], [d.clicks, C.gold]].forEach(function (s, j) {
        if (!s[0]) return;
        var h = Math.max(1.5, s[0] / nice * ih);
        bars.push({ x: x0 + j * bw, y: padT + ih - h, w: bw, h: h, c: s[1] });
      });
    });
    var step = Math.max(1, Math.ceil(days.length / 8));
    days.forEach(function (d, i) { if (i % step === 0 || i === days.length - 1) { if (i !== days.length - 1 || (days.length - 1) % step >= Math.ceil(step / 2) || step === 1) labels.push({ x: padL + i * slot + slot / 2, text: dayLabel(d.day) }); } });
    [0, 0.5, 1].forEach(function (f) { ticks.push({ y: padT + ih - f * ih, text: fmt(Math.round(nice * f)) }); });
    return { bars: bars, labels: labels, ticks: ticks, padL: padL, padR: padR, W: W, H: H, ih: ih, padT: padT };
  }

  /* ---------- screen (HTML) renderer ---------- */
  var NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, text) { var e = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (text != null) e.textContent = text; return e; }
  function renderHtml(model, host) {
    host.innerHTML = "";
    var cur = host;
    model.blocks.forEach(function (b) {
      var n;
      if (b.t === "header") {
        n = el("div", "rpt-head");
        var img = el("img"); img.src = "../assets/family-mark.png"; img.alt = ""; img.width = 56; img.height = 56; n.appendChild(img);
        var w = el("div"); w.appendChild(el("h1", "", b.title)); w.appendChild(el("p", "rpt-sub", b.sub)); if (b.sub2) w.appendChild(el("p", "rpt-sub", b.sub2)); n.appendChild(w);
      } else if (b.t === "h") {
        cur = el("section", "rpt-sec"); host.appendChild(cur); n = el("h2", "", b.text);
      } else if (b.t === "sh") n = el("h3", "", b.text);
      else if (b.t === "p") n = el("p", "rpt-p", b.text);
      else if (b.t === "caption") n = el("p", "rpt-cap", b.text);
      else if (b.t === "metrics") {
        n = el("div", "rpt-metrics");
        b.items.forEach(function (m) { var c = el("div", "rpt-metric"); c.appendChild(el("div", "v", m.v)); c.appendChild(el("div", "l", m.l)); if (m.s) c.appendChild(el("div", "s", m.s)); n.appendChild(c); });
      } else if (b.t === "table") {
        n = el("div", "rpt-tablewrap" + (b.screenOnly ? " screen-only" : "") + (b.cols.length >= 5 ? " nf" : ""));
        var t = el("table"); var hr = el("tr");
        b.cols.forEach(function (c, i) { var th = el("th", b.align[i] === "r" ? "r" : "", c); hr.appendChild(th); }); t.appendChild(hr);
        b.rows.forEach(function (row, ri) { var tr = el("tr", b.boldLast && ri === b.rows.length - 1 ? "tot" : ""); row.forEach(function (c, i) { tr.appendChild(el("td", b.align[i] === "r" ? "r" : "", c)); }); t.appendChild(tr); });
        n.appendChild(t);
      } else if (b.t === "biztable") {
        n = bizTableHtml(b);
      } else if (b.t === "bars") {
        n = el("div", "rpt-bars"); var mx = 1; b.items.forEach(function (i) { mx = Math.max(mx, i.value); });
        b.items.forEach(function (i) {
          var r = el("div", "row"); r.appendChild(el("div", "lab", i.label));
          var tr = el("div", "track"); var f = el("div", "fill"); f.style.width = (i.value > 0 ? Math.max(1.5, i.value / mx * 100) : 0) + "%"; tr.appendChild(f); r.appendChild(tr);
          r.appendChild(el("div", "val", fmt(i.value))); n.appendChild(r);
        });
      } else if (b.t === "chart") {
        n = el("div", "rpt-chart");
        var g = chartGeom(b.days, 720, 200);
        var svg = svgEl("svg", { viewBox: "0 0 720 200", role: "img", "aria-label": "Daily page loads and taps" });
        g.ticks.forEach(function (tk) { svg.appendChild(svgEl("line", { x1: g.padL, x2: g.W - g.padR, y1: tk.y, y2: tk.y, stroke: C.line, "stroke-width": 1 })); svg.appendChild(svgEl("text", { x: g.padL - 5, y: tk.y + 4, "text-anchor": "end", "font-size": 11, fill: C.muted }, tk.text)); });
        g.bars.forEach(function (r) { svg.appendChild(svgEl("rect", { x: r.x, y: r.y, width: r.w, height: r.h, fill: r.c, rx: 1 })); });
        g.labels.forEach(function (l) { svg.appendChild(svgEl("text", { x: l.x, y: g.H - 6, "text-anchor": "middle", "font-size": 11, fill: C.muted }, l.text)); });
        n.appendChild(svg);
        var lg = el("div", "rpt-legend"); lg.innerHTML = '<span><i style="background:' + C.navy + '"></i>Page loads</span><span><i style="background:' + C.gold + '"></i>Taps</span>'; n.appendChild(lg);
      } else if (b.t === "bullets") {
        n = el("ul", "rpt-list"); b.items.forEach(function (x) { n.appendChild(el("li", "", x)); });
      } else if (b.t === "callout") {
        n = el("div", "rpt-callout"); var s = el("strong", "", b.lead + " "); n.appendChild(s); n.appendChild(document.createTextNode(b.text));
      } else if (b.t === "link") {
        n = el("p", "rpt-p"); var a = el("a", "rpt-link", b.text); a.href = b.href; a.target = "_blank"; a.rel = "noopener"; n.appendChild(a);
      }
      if (n) (b.t === "header" ? host : cur).appendChild(n);
    });
  }

  /* ---------- PDF renderer: draws pages on canvas, wraps the JPEGs in a minimal PDF ---------- */
  var PW = 816, PH = 1056, MX = 48, MY = 36, CW = PW - MX * 2, SCALE = 1275 / 816;
  var F_HEAD = '"Lilita One", "Arial Black", sans-serif', F_BODY = '"Josefin Sans", Arial, sans-serif';
  function wrap(ctx, text, maxW) {
    var words = String(text).split(/\s+/), lines = [], line = "";
    words.forEach(function (w) { var t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; });
    if (line) lines.push(line); return lines;
  }
  /* layout(b, ctx, y, draw) -> height. Same function measures (draw=false) and paints (draw=true). */
  function layoutBlock(b, ctx, y, draw) {
    var x = MX, lines, h = 0, i;
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    if (b.t === "header") {
      if (draw) { ctx.fillStyle = C.navy; ctx.fillRect(0, 0, PW, 120); ctx.fillStyle = C.gold; ctx.fillRect(0, 120, PW, 5);
        ctx.fillStyle = "#fff"; ctx.font = "30px " + F_HEAD; ctx.fillText(b.title, MX, 54); ctx.font = "400 14px " + F_BODY; ctx.fillStyle = "#d7e9ef"; ctx.fillText(b.sub, MX, 80); if (b.sub2) ctx.fillText(b.sub2, MX, 100); }
      return 140 - y;
    }
    if (b.t === "h") { if (draw) { ctx.fillStyle = C.navy; ctx.font = "22px " + F_HEAD; ctx.fillText(b.text, x, y + 24); ctx.fillStyle = C.line; ctx.fillRect(x, y + 31, CW, 1.5); } return 40; }
    if (b.t === "sh") { if (draw) { ctx.fillStyle = C.ink; ctx.font = "17px " + F_HEAD; ctx.fillText(b.text, x, y + 18); } return 28; }
    if (b.t === "p" || b.t === "caption") {
      var cap = b.t === "caption"; ctx.font = (cap ? "400 12px " : "400 13.5px ") + F_BODY; lines = wrap(ctx, b.text, CW); var lh = cap ? 16 : 19;
      if (draw) { ctx.fillStyle = cap ? C.muted : C.ink; lines.forEach(function (l, k) { ctx.fillText(l, x, y + 14 + k * lh); }); }
      return lines.length * lh + (cap ? 6 : 8);
    }
    if (b.t === "metrics") {
      var n = b.items.length, gap = 8, tw = (CW - gap * (n - 1)) / n;
      if (draw) b.items.forEach(function (m, k) {
        var tx = x + k * (tw + gap); ctx.fillStyle = C.tint; roundRect(ctx, tx, y, tw, 86, 8); ctx.fill();
        ctx.fillStyle = C.navy; ctx.font = "28px " + F_HEAD; ctx.fillText(m.v, tx + 10, y + 34);
        ctx.fillStyle = C.ink; ctx.font = "700 11.5px " + F_BODY; wrap(ctx, m.l, tw - 16).slice(0, 2).forEach(function (l, q) { ctx.fillText(l, tx + 10, y + 52 + q * 13); });
        if (m.s) { ctx.fillStyle = C.muted; ctx.font = "400 10px " + F_BODY; ctx.fillText(m.s.length > 26 ? m.s.slice(0, 25) + "\u2026" : m.s, tx + 10, y + 80); }
      });
      return 98;
    }
    if (b.t === "biztable") b = { t: "table", cols: b.cols, align: b.align, rows: b.rows.map(function (r) { return [r.name].concat(r.v.map(fmt)); }) };
    if (b.t === "table") {
      if (b.screenOnly) return 0;
      var rh = 24, cols = b.cols.length, cw0 = CW / cols, firstW = cols === 2 ? CW * 0.7 : cw0 * 1.3, restW = (CW - firstW) / Math.max(1, cols - 1);
      function cx(c) { return x + (c === 0 ? 0 : firstW + (c - 1) * restW); } function cwd(c) { return c === 0 ? firstW : restW; }
      if (draw) {
        ctx.font = "700 11px " + F_BODY; ctx.fillStyle = C.muted;
        b.cols.forEach(function (c, k) { ctx.textAlign = b.align[k] === "r" ? "right" : "left"; ctx.fillText(c.toUpperCase(), b.align[k] === "r" ? cx(k) + cwd(k) - 6 : cx(k) + 6, y + 16); });
        ctx.fillStyle = C.line; ctx.fillRect(x, y + 22, CW, 1.2);
        b.rows.forEach(function (row, ri) {
          var tot = b.boldLast && ri === b.rows.length - 1; ctx.font = (tot ? "700 " : "400 ") + "13px " + F_BODY; ctx.fillStyle = C.ink;
          row.forEach(function (c, k) { ctx.textAlign = b.align[k] === "r" ? "right" : "left"; ctx.fillText(c, b.align[k] === "r" ? cx(k) + cwd(k) - 6 : cx(k) + 6, y + 24 + (ri + 1) * rh - 7); });
          ctx.fillStyle = C.line; ctx.fillRect(x, y + 24 + (ri + 1) * rh, CW, 0.8);
        });
        ctx.textAlign = "left";
      }
      return 24 + (b.rows.length + 1) * rh + 8;
    }
    if (b.t === "bars") {
      var mx = 1; b.items.forEach(function (it) { mx = Math.max(mx, it.value); }); var labW = 250, valW = 44, trW = CW - labW - valW - 12;
      if (draw) b.items.forEach(function (it, k) {
        var yy = y + k * 22; ctx.font = "400 13px " + F_BODY; ctx.fillStyle = C.ink; var lab = it.label;
        while (ctx.measureText(lab).width > labW - 6 && lab.length > 4) lab = lab.slice(0, -2); if (lab !== it.label) lab += "\u2026";
        ctx.fillText(lab, x, yy + 15); ctx.fillStyle = C.tint; roundRect(ctx, x + labW, yy + 4, trW, 13, 6); ctx.fill();
        if (it.value > 0) { ctx.fillStyle = C.teal; roundRect(ctx, x + labW, yy + 4, Math.max(6, it.value / mx * trW), 13, 6); ctx.fill(); }
        ctx.fillStyle = C.ink; ctx.font = "700 13px " + F_BODY; ctx.textAlign = "right"; ctx.fillText(fmt(it.value), x + CW, yy + 15); ctx.textAlign = "left";
      });
      return b.items.length * 22 + 6;
    }
    if (b.t === "chart") {
      var g = chartGeom(b.days, CW, 150);
      if (draw) {
        ctx.save(); ctx.translate(x, y + 4);
        g.ticks.forEach(function (tk) { ctx.fillStyle = C.line; ctx.fillRect(g.padL, tk.y, g.W - g.padL - g.padR, 1); ctx.fillStyle = C.muted; ctx.font = "400 11px " + F_BODY; ctx.textAlign = "right"; ctx.fillText(tk.text, g.padL - 5, tk.y + 4); });
        g.bars.forEach(function (r) { ctx.fillStyle = r.c; ctx.fillRect(r.x, r.y, r.w, r.h); });
        ctx.textAlign = "center"; ctx.fillStyle = C.muted; g.labels.forEach(function (l) { ctx.fillText(l.text, l.x, g.H - 6); });
        ctx.textAlign = "left"; ctx.restore();
        ctx.font = "700 12px " + F_BODY; ctx.fillStyle = C.navy; ctx.fillRect(x + g.padL, y + 164, 10, 10); ctx.fillStyle = C.ink; ctx.fillText("Page loads", x + g.padL + 15, y + 173);
        ctx.fillStyle = C.gold; ctx.fillRect(x + g.padL + 100, y + 164, 10, 10); ctx.fillStyle = C.ink; ctx.fillText("Taps", x + g.padL + 115, y + 173);
      }
      return 186;
    }
    if (b.t === "bullets") {
      ctx.font = "400 13.5px " + F_BODY; var tot = 0, blocksL = b.items.map(function (s) { var l = wrap(ctx, s, CW - 18); tot += l.length * 19 + 5; return l; });
      if (draw) { var yy2 = y; blocksL.forEach(function (l) { ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(x + 5, yy2 + 10, 3.5, 0, 7); ctx.fill(); ctx.fillStyle = C.ink; l.forEach(function (t, k) { ctx.fillText(t, x + 18, yy2 + 14 + k * 19); }); yy2 += l.length * 19 + 5; }); }
      return tot + 4;
    }
    if (b.t === "callout") {
      ctx.font = "700 13.5px " + F_BODY; var leadW = ctx.measureText(b.lead + " ").width; ctx.font = "400 13.5px " + F_BODY;
      lines = wrap(ctx, b.lead + " " + b.text, CW - 28); var ch = lines.length * 19 + 18;
      if (draw) { ctx.fillStyle = C.tint; ctx.fillRect(x, y, CW, ch); ctx.fillStyle = C.navy; ctx.fillRect(x, y, 4, ch);
        lines.forEach(function (l, k) { ctx.fillStyle = C.ink;
          if (k === 0) { ctx.font = "700 13.5px " + F_BODY; ctx.fillText(b.lead, x + 16, y + 24); ctx.font = "400 13.5px " + F_BODY; ctx.fillText(l.slice(b.lead.length + 1), x + 16 + leadW, y + 24); }
          else ctx.fillText(l, x + 16, y + 24 + k * 19); }); }
      return ch + 10;
    }
    if (b.t === "link") { ctx.font = "700 13.5px " + F_BODY; if (draw) { ctx.fillStyle = C.navy; ctx.fillText(b.text, x, y + 16); var w2 = ctx.measureText(b.text).width; ctx.fillRect(x, y + 19, w2, 1); } return 28; }
    return h;
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function newPage() { var c = document.createElement("canvas"); c.width = Math.round(PW * SCALE); c.height = Math.round(PH * SCALE); var ctx = c.getContext("2d"); ctx.scale(SCALE, SCALE); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, PW, PH); return { c: c, ctx: ctx }; }
  function drawPages(model) {
    /* group: a heading stays with the blocks up to and including the next "main" block */
    var units = [], cur = null, MAIN = { table: 1, bars: 1, chart: 1, metrics: 1, bullets: 1, callout: 1 };
    model.blocks.forEach(function (b) {
      if (b.t === "h" || b.t === "header") { cur = [b]; units.push(cur); return; }
      if (!cur) { cur = []; units.push(cur); }
      if (b.screenOnly) return;
      if (cur.__closed) { cur = []; units.push(cur); }
      cur.push(b); if (MAIN[b.t] && b.t !== "metrics") cur.__closed = true;
    });
    var pages = [newPage()], pg = pages[0], y = MY, bottom = PH - 52;
    units.forEach(function (u) {
      var tmp = pg.ctx, need = 0; u.forEach(function (b) { need += layoutBlock(b, tmp, 0, false); });
      if (u[0].t !== "header" && y + need > bottom && y > MY + 40) { pg = newPage(); pages.push(pg); y = MY; }
      u.forEach(function (b) { var hh = layoutBlock(b, pg.ctx, y, false); if (b.t !== "header" && y + hh > bottom && y > MY + 40) { pg = newPage(); pages.push(pg); y = MY; } hh = layoutBlock(b, pg.ctx, y, true); y += hh; });
      y += 2;
    });
    pages.forEach(function (p, k) {
      p.ctx.fillStyle = C.line; p.ctx.fillRect(MX, PH - 46, CW, 1); p.ctx.fillStyle = C.muted; p.ctx.font = "400 11px " + F_BODY; p.ctx.textAlign = "left";
      p.ctx.fillText("Holden Beach Family Map \u00B7 " + SITE + "/advertise \u00B7 Updated " + model.updated, MX, PH - 30);
      p.ctx.textAlign = "right"; p.ctx.fillText("Page " + (k + 1) + " of " + pages.length, PW - MX, PH - 30);
    });
    return pages;
  }
  function canvasJpeg(c) {
    return new Promise(function (res, rej) { c.toBlob(function (b) { if (!b) return rej(new Error("jpeg")); b.arrayBuffer().then(function (ab) { res(new Uint8Array(ab)); }); }, "image/jpeg", 0.92); });
  }
  function enc(s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; }
  function makePdf(jpegs, dims, title) {
    var chunks = [], offs = [], pos = 0;
    function put(x) { var u = typeof x === "string" ? enc(x) : x; chunks.push(u); pos += u.length; }
    function obj(n, body) { offs[n] = pos; put(n + " 0 obj\n"); if (typeof body === "string") put(body); else body(); put("\nendobj\n"); }
    var N = jpegs.length; put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    var kids = []; for (var i = 0; i < N; i++) kids.push((4 + i * 3) + " 0 R");
    obj(2, "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + N + " >>");
    obj(3, "<< /Title (" + title.replace(/[^\x20-\x7e]/g, "-").replace(/([()\\])/g, "\\$1") + ") /Producer (Holden Beach Family Map) >>");
    for (var k = 0; k < N; k++) {
      var p = 4 + k * 3, content = "q 612 0 0 792 0 0 cm /Im0 Do Q";
      obj(p, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 " + (p + 1) + " 0 R >> >> /Contents " + (p + 2) + " 0 R >>");
      (function (num, jp, d) { obj(num, function () { put("<< /Type /XObject /Subtype /Image /Width " + d[0] + " /Height " + d[1] + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + jp.length + " >>\nstream\n"); put(jp); put("\nendstream"); }); })(p + 1, jpegs[k], dims[k]);
      obj(p + 2, "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
    }
    var xref = pos, total = 4 + N * 3, s = "xref\n0 " + total + "\n0000000000 65535 f \n";
    for (var j = 1; j < total; j++) s += ("0000000000" + (offs[j] || 0)).slice(-10) + " 00000 n \n";
    put(s + "trailer\n<< /Size " + total + " /Root 1 0 R /Info 3 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(chunks, { type: "application/pdf" });
  }
  function buildPdf(model) {
    var fonts = ['400 14px "Josefin Sans"', '700 14px "Josefin Sans"', '22px "Lilita One"'].map(function (f) { return document.fonts && document.fonts.load ? document.fonts.load(f) : Promise.resolve(); });
    return Promise.all(fonts).then(function () {
      var pages = drawPages(model);
      return Promise.all(pages.map(function (p) { return canvasJpeg(p.c); })).then(function (jp) {
        return makePdf(jp, pages.map(function (p) { return [p.c.width, p.c.height]; }), model.subject);
      });
    });
  }

  /* ---------- actions ---------- */
  function setStatus(t, bad) { var s = $("rpt-status"); s.textContent = t || ""; s.className = "rpt-status" + (bad ? " bad" : ""); }
  function download(blob, name) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }
  function doShare() {
    var m = st.model; if (!m || m.empty) return;
    setStatus("Getting the PDF ready\u2026");
    st.pdfPromise.then(function (blob) {
      var file = new File([blob], m.fileName, { type: "application/pdf" });
      var data = { title: m.subject, text: m.summary, files: [file] };
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share(data).then(function () { setStatus("Shared."); }).catch(function (e) { if (e && e.name === "AbortError") { setStatus(""); return; } throw e; });
      }
      /* No file sharing here (usually a desktop browser): save the PDF and open an email draft with the summary. */
      download(blob, m.fileName);
      setStatus("PDF saved. Attach it to the email that opens.");
      window.location.href = "mailto:?subject=" + encodeURIComponent(m.subject) + "&body=" + encodeURIComponent(m.summary + "\n\n(Attach the saved PDF: " + m.fileName + ")");
    }).catch(function () { setStatus("Sharing did not work. Try Download PDF.", true); });
  }
  function doDownload() { var m = st.model; if (!m || m.empty) return; st.pdfPromise.then(function (b) { download(b, m.fileName); setStatus("PDF saved."); }).catch(function () { setStatus("Could not make the PDF.", true); }); }

  function setButtons(on) { ["rpt-share", "rpt-print", "rpt-dl"].forEach(function (id) { $(id).disabled = !on; }); }
  function fetchReport() {
    var pin = sessionStorage.getItem(KEY) || "";
    return fetch(API + "?days=400", { headers: { "X-Admin-Pin": pin }, cache: "no-store", credentials: "omit" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  var bizNamesPromise = null;
  function loadBizNames() {
    if (!bizNamesPromise) {
      bizNamesPromise = fetch("../data/businesses.geojson", { cache: "no-store", credentials: "omit" }).then(function (r) { return r.json(); }).then(function (fc) {
        var m = {};
        ((fc && fc.features) || []).forEach(function (f) { var p = f && f.properties; if (p && p.id) m[p.id] = { name: String(p.name || p.id), pin: p.pin }; });
        return m;
      }).catch(function () { bizNamesPromise = null; return {}; });
    }
    return bizNamesPromise;
  }
  function applyReport(res, names) {
    if (res.status !== 200 || !res.body.ok) { $("rpt-body").innerHTML = ""; $("rpt-body").appendChild(el("p", "rpt-p", res.status === 401 ? "The PIN was not accepted. Go back, lock, and sign in again." : "Could not load the report. Go back and try again.")); setButtons(false); return; }
    var now = new Date(); res.body._bizNames = names || {}; var m = build(res.body, now); st.model = m; st.loadedAt = now;
    if (m.empty) { $("rpt-body").innerHTML = ""; $("rpt-body").appendChild(el("p", "rpt-p", "No activity has been recorded yet, so there is nothing to report.")); setButtons(false); return; }
    renderHtml(m, $("rpt-body"));
    setButtons(false); $("rpt-print").disabled = false;
    st.pdfPromise = buildPdf(m); st.pdfPromise.then(function () { setButtons(true); }, function () { setStatus("The PDF could not be made. Print still works.", true); $("rpt-print").disabled = false; });
  }
  function open() {
    $("app").style.display = "none"; $("report").hidden = false; window.scrollTo(0, 0);
    $("rpt-body").innerHTML = ""; $("rpt-body").appendChild(el("p", "rpt-p", "Loading the report\u2026")); setButtons(false); setStatus("");
    Promise.all([fetchReport(), loadBizNames()]).then(function (a) { applyReport(a[0], a[1]); }).catch(function () { $("rpt-body").innerHTML = ""; $("rpt-body").appendChild(el("p", "rpt-p", "Could not reach the server.")); });
  }
  /* Used by the admin Refresh button while the Instant Report is open. Keeps the current report on screen if the reload fails. */
  function reload() {
    return Promise.all([fetchReport(), loadBizNames()]).then(function (a) {
      var res = a[0];
      if (res.status === 200 && res.body.ok) { setStatus(""); applyReport(res, a[1]); return { status: res.status, ok: true }; }
      return { status: res.status, ok: false };
    }, function () { return { status: 0, ok: false }; });
  }
  function isOpen() { var r = $("report"); return !!(r && !r.hidden); }
  function close() { var r = $("report"); if (r) r.hidden = true; st.model = null; st.pdfPromise = null; var a = $("app"); if (a && sessionStorage.getItem(KEY)) a.style.display = "block"; }
  function init() {
    var b = $("adv-report"); if (!b) return;
    b.addEventListener("click", open);
    $("rpt-back").addEventListener("click", close);
    $("rpt-share").addEventListener("click", doShare);
    $("rpt-dl").addEventListener("click", doDownload);
    $("rpt-print").addEventListener("click", function () { window.print(); });
  }
  window.HBReport = { close: function () { var r = $("report"); if (r) r.hidden = true; st.model = null; st.pdfPromise = null; }, reload: reload, isOpen: isOpen, _build: build, _drawPages: drawPages };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
