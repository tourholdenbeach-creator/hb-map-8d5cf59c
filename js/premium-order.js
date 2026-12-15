/* Premium ordering (Keith, Dec 15 2026): a Premium business only moves ahead of businesses in its OWN category,
   never ahead of other categories. Used by the map search, directory, deals, shared-pin pop-ups, the closest list,
   the ride prompt and the trip planner lists.
   Only actual Premium counts (level "premium"); Featured, Basic, Free and the legacy paid flag get no boost here. */
(function () {
  "use strict";
  if (window.HBPremium) return;
  var LEVELS = ["free", "basic", "featured", "premium"];
  /* Same level rule as bizLvl() in js/map.js: 0 free, 1 basic, 2 featured, 3 premium; legacy paid === true means featured. */
  function level(p) {
    var n = LEVELS.indexOf(p && p.level);
    if (n >= 0) return n;
    return p && p.paid === true ? 2 : 0;
  }
  function isPremium(p) { return !!p && level(p) >= 3; }
  /* Baseline level for lists that rank by level: Premium counts as Featured, so Premium gets no boost across the list. */
  function baseLevel(p) { return Math.min(level(p), 2); }
  function category(p) { return String((p && p.category) || ""); }

  /* list: already in the list's normal order. propsOf(item) returns the business properties, or null for
     non-business rows (they never move). Within each category, that category's Premium businesses move into the
     slots that category's businesses already hold, earliest first. Everything else keeps its relative order and
     categories keep their positions. Returns a new array. */
  function withinCategory(list, propsOf) {
    if (!Array.isArray(list) || list.length < 2) return (list || []).slice();
    propsOf = propsOf || function (x) { return x; };
    var slots = {}, keys = [];
    list.forEach(function (item, i) {
      var p = propsOf(item);
      if (!p) return;
      var c = category(p);
      if (!slots[c]) { slots[c] = []; keys.push(c); }
      slots[c].push(i);
    });
    var out = list.slice();
    keys.forEach(function (c) {
      var idx = slots[c];
      if (idx.length < 2) return;
      var prem = [], rest = [];
      idx.forEach(function (i) { (isPremium(propsOf(list[i])) ? prem : rest).push(list[i]); });
      if (!prem.length) return;
      prem.concat(rest).forEach(function (item, k) { out[idx[k]] = item; });
    });
    return out;
  }

  window.HBPremium = { level: level, isPremium: isPremium, baseLevel: baseLevel, category: category, withinCategory: withinCategory };
})();
