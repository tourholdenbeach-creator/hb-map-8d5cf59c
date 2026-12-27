/* Option A mobile layout for Home (/visit/), Events (/events/) and Trip (/plan/), Dec 27, 2026.
   Adds a slim one-line header and the labeled bottom dock (Map, Home, Events, Trip, Directory) on phones.
   Both are hidden by CSS on screens wider than 720px, so desktop is unchanged. */
(function () {
  "use strict";
  var page = document.body.getAttribute("data-sn-page") || "";
  var ICONS = {
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3 3 11h2v10h6v-6h2v6h6V11h2z"/></svg>',
    events: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 3h2v2h6V3h2v2h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3V3zm13 8H4v10h16V11zM8 13h3v3H8v-3z"/></svg>',
    trip: '<picture><source type="image/webp" srcset="../assets/plan-trip-96.webp 1x, ../assets/plan-trip-192.webp 2x"><img src="../assets/plan-trip-192.png" width="36" height="36" alt="" aria-hidden="true" decoding="async"></picture>',
    dir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 5h2v2H4zm4 0h12v2H8zM4 11h2v2H4zm4 0h12v2H8zM4 17h2v2H4zm4 0h12v2H8z"/></svg>'
  };
  var TABS = [
    ["map", "Map", "../"],
    ["home", "Home", "../visit/"],
    ["events", "Events", "../events/"],
    ["trip", "Trip", "../plan/"],
    ["dir", "Directory", "../?open=directory"]
  ];

  function build() {
    if (document.querySelector(".sn-dock")) return;
    document.body.classList.add("sn-on");

    var head = document.createElement("header");
    head.className = "sn-head";
    head.innerHTML = '<a class="sn-head-brand" href="../" aria-label="The Holden Beach Family Map: back to the map">' +
      '<img src="../assets/family-mark-80.png" width="40" height="40" alt="">' +
      '<span class="sn-head-title">The Holden Beach Family Map</span></a>' +
      '<span class="sn-head-extra"></span>';
    var add = document.querySelector("header.top .events-add-button");
    if (add) { head.querySelector(".sn-head-extra").appendChild(add.cloneNode(true)); head.classList.add("sn-head-has-extra"); }
    document.body.insertBefore(head, document.body.firstChild);

    var dock = document.createElement("nav");
    dock.className = "sn-dock";
    dock.setAttribute("aria-label", "Main");
    TABS.forEach(function (t) {
      var a = document.createElement("a");
      a.className = "sn-tab";
      a.href = t[2];
      if (t[0] === page) a.setAttribute("aria-current", "page");
      a.innerHTML = '<span class="sn-ico">' + ICONS[t[0]] + '</span><span class="sn-lbl">' + t[1] + "</span>";
      dock.appendChild(a);
    });
    document.body.appendChild(dock);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
