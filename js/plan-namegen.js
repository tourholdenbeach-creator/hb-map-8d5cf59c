/* Holden Beach Family Map - "Name it for me" trip name generator (Keith, Dec 15 2026).
   Client-side only: templates + word lists, no AI, no APIs, no database.
   Every generated name includes "Holden Beach". By default a name carries a year: the year of the saved trip
   dates (hb-plan-dates-v1), or the upcoming beach season's year when no dates are saved (this year, or next
   year after Labor Day). After a name is generated, three choices appear: Change the name, Change the year
   (this year, the next 2 years, or No year) and I like it. A name the visitor typed is never altered unless
   they tap the generator themselves. */
(function () {
  "use strict";
  var MAX = 60;

  /* ---------- word lists ---------- */
  var PHRASES = [
    "Sunscreen & S'mores", "Toes in the Sand", "Sandy Toes & Salty Hair", "Sun, Sand & Smiles", "Flip Flops & Fireworks",
    "Shells & Sunshine", "Saltwater & Sunshine", "Beach Hair, Don't Care", "Sunshine & Seashells", "Sandcastles & Sunsets",
    "Waves & Waffles", "Popsicles & Porch Swings", "Starfish & Sunbeams", "Tides & Good Times", "Salty Kisses & Starfish Wishes",
    "Seashells & Sweet Tea", "Beach Days & Bonfires", "Barefoot & Sun-Kissed", "Ocean Breezes & Easy Days", "Sunny Skies & Sandy Toes",
    "Crabbing & Catching Waves", "Piers, Paddles & Popsicles", "Sunset Walks & Seashells", "Hammocks & High Tides", "Kites & Crabcakes",
    "Boardwalks & Beach Balls", "Sunscreen & Sea Breezes", "Marsh Views & Moonlight", "Dolphin Spotting & Sand Dollars", "Lazy Days & Low Tides",
    "Beach Towels & Big Smiles", "Shell Yeah!", "Life's a Beach", "Vitamin Sea", "Sunkissed & Sandy",
    "Gone Coastal", "Salt in the Air", "Beach Please", "Seas the Day", "High Tide Good Vibes",
    "Low Tide, High Spirits", "Sun's Out, Shells Out", "Catching Rays", "Making Waves", "Shore Thing",
    "Sandy Cheeks", "Ocean State of Mind", "Toes Up, Worries Down", "Salty & Happy", "Beach Bound",
    "Sun Chasers", "Wave Riders", "Shell Seekers", "Sandcastle Crew", "The Beach Bunch",
    "The Sandy Crew", "Coastal Cousins", "Barefoot Bunch", "The Seashell Squad", "Sunrise Crew",
    "Sunset Chasers", "The Tide Pool Gang", "Flip Flop Family", "The Salty Bunch", "Beach Bums United",
    "The Pier Crew", "Bridge Crossing Crew", "The Big Bridge Crossing", "Over the Bridge", "Point to Pier",
    "Sound to Surf", "The Sound Side Crew", "Pier Fishing Pros", "Turtle Time", "Sea Turtle Season",
    "Turtle Tracks", "Hatchling Patrol", "Shelling at Sunrise", "Sunset on the Sound", "Marsh & Magic",
    "Sandbar Sundays", "Porch Light Evenings", "Sweet Tea on the Porch", "Ice Cream After Sunset", "Mini Golf Champions",
    "Boogie Board Brigade", "Kayaks & Kindness", "Paddleboards & Pancakes", "Fishing off the Pier", "Bike Rides to the Beach",
    "Cousins on the Coast", "Grandkids & Grand Times", "Three Generations of Toes", "Family Tides", "Beach Week Bliss",
    "The Great Sand Escape", "The Great Beach Getaway", "The Big Beach Adventure", "Operation Beach Day", "Mission: Relaxation",
    "The Annual Beach Bash", "The Family Beach Bash", "Beach Reunion", "The Coastal Reunion", "Sandy Family Reunion",
    "Our Happy Place", "Paradise Found", "A Little Slice of Paradise", "Heaven on the Half Shell", "Good Vibes & High Tides",
    "Sun, Surf & Siblings", "S'mores by the Shore", "Salty Snacks & Sandy Feet", "Buckets & Shovels", "Shell Collectors Club",
    "The Great Shell Hunt", "Treasure Hunters", "Beachcombers", "The Sunrise Stroll", "Evening Beach Walks",
    "Starry Night Skies", "Fireflies & Ocean Air", "Breezy Days", "Blue Skies Ahead", "Endless Summer Days",
    "Sunflower Skies", "Golden Hour Gang", "Coastal Calm", "Island Time", "Slow Mornings, Salty Afternoons",
    "Coffee on the Deck", "Pancakes & Pajamas", "PJs & Pancakes by the Sea", "Board Games & Beach Days", "Rain or Shine, Beach Time",
    "Sunshine State of Mind", "No Shoes, No Worries", "Barefoot Boulevard", "Sandy Feet Club", "The Salty Toes Club",
    "Happy Campers", "Tanned & Rested", "Soaking Up the Sun", "Chasing Sunsets", "Catching Sunrises",
    "Riding the Waves", "Splashing Around", "Cannonballs & Cartwheels", "Sand Angels", "Tidepooling Tales",
    "Pelican Watching", "Gulls & Good Times", "Seagull Approved", "Crabby but Happy", "Shell Yeah Crew",
    "Beachside Bliss", "Oceanfront Fun", "Seaside Smiles", "Coastal Cousins Crew", "Shoreline Shenanigans",
    "Beach Shenanigans", "Sandy Shenanigans", "Family Fun in the Sun", "Fun in the Sun", "All Together by the Sea",
    "Together at the Shore", "Family by the Sea", "Roots & Saltwater", "Memories in the Making", "Making Beach Memories",
    "More Beach, Less Worries", "Beach Days Forever", "Saltwater Heals Everything", "The Ocean Called", "Wish You Were Here",
    "Greetings from the Shore", "Postcard Perfect", "Sun Sand Surf", "Surf, Sand & Snacks", "Snacks & Sandcastles"
  ]; /* 175 */

  var ADJ = [
    "Salty", "Sandy", "Sunny", "Breezy", "Coastal", "Beachy", "Sun-Kissed", "Sunkissed", "Happy", "Barefoot",
    "Golden", "Seaside", "Windswept", "Tan", "Tropical", "Relaxed", "Easygoing", "Carefree", "Cheerful", "Jolly",
    "Merry", "Grand", "Great", "Little", "Wild", "Wonderful", "Amazing", "Awesome", "Epic", "Legendary",
    "Famous", "Fearless", "Adventurous", "Curious", "Giggly", "Silly", "Goofy", "Bubbly", "Sparkly", "Bright",
    "Warm", "Cool", "Chill", "Laid-Back", "Sleepy", "Lazy", "Lively", "Peppy", "Zippy", "Speedy",
    "Sandy-Toed", "Shell-Hunting", "Sun-Loving", "Sunset-Loving", "Wave-Riding", "Beach-Loving", "Ocean-Loving", "Sun-Seeking", "Fun-Loving", "Snack-Loving",
    "Flip-Flop-Wearing", "Starfish-Loving", "Dolphin-Loving", "Barefoot-Loving", "Porch-Sitting", "Marsh-Loving", "Pier-Loving", "Sunscreen-Loving", "Crab-Catching", "Kite-Flying",
    "Happy-Go-Lucky", "Sun-Soaked", "Salt-Kissed", "Beach-Bound", "Wave-Happy", "Shell-Crazy", "Sun-Happy", "Tide-Loving", "Boardwalk-Loving", "Popsicle-Loving"
  ]; /* 80 */

  var NOUN = [
    "Crew", "Bunch", "Gang", "Squad", "Clan", "Tribe", "Team", "Pack", "Family", "Cousins",
    "Explorers", "Adventurers", "Wanderers", "Travelers", "Beachcombers", "Shell Seekers", "Shell Hunters", "Sun Chasers", "Sunset Chasers", "Wave Riders",
    "Wave Watchers", "Tide Watchers", "Sandcastle Builders", "Sandcastle Crew", "Beach Bums", "Beach Lovers", "Ocean Lovers", "Sunbathers", "Swimmers", "Splashers",
    "Paddlers", "Kayakers", "Boogie Boarders", "Kite Flyers", "Crabbers", "Anglers", "Beach Walkers", "Marsh Watchers", "Dolphin Spotters", "Turtle Watchers",
    "Bird Watchers", "Star Gazers", "Porch Sitters", "Vacationers", "Grandkids", "Grandparents", "Siblings", "Sidekicks", "Buddies", "Pals",
    "Beach Buddies", "Sand Buddies", "Shore Buddies", "Coastal Cousins", "Seaside Squad", "Saltwater Crew", "Shell Club", "Sun Club", "Beach Club", "Shell Collectors",
    "Sunrise Walkers", "Hammock Loungers", "Pier Regulars", "Sandcastle Crew", "Beach Crew", "Ocean Crew", "Shore Crew", "Getaway Crew", "Reunion Crew", "Holiday Crew",
    "Sun Seekers", "Wave Jumpers"
  ]; /* 72 */

  var SEASONS = {
    winter: ["Winter", "Cozy Winter", "Winter Break", "Winter Sun"],
    spring: ["Spring", "Spring Break", "Sunny Spring", "Springtime"],
    summer: ["Summer", "Sunny Summer", "Summer Vacation", "Summertime", "Endless Summer"],
    fall: ["Fall", "Autumn", "Cozy Fall", "Fall Break", "Golden Autumn"]
  };
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  /* ---------- context from the visitor's own saved trip (read only) ---------- */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ""); }
  function savedDates() {
    try {
      var q = new URLSearchParams(location.search), f = q.get("from") || "", t = q.get("to") || "";
      if (isDay(f) || isDay(t)) { if (!isDay(f)) f = t; return { from: f }; }
    } catch (e) { /* ignore */ }
    try { var o = JSON.parse(lsGet("hb-plan-dates-v1") || "null"); if (o && isDay(o.from)) return { from: o.from }; } catch (e) { /* ignore */ }
    return null;
  }
  function laborDay(y) { var d = new Date(y, 8, 1); var add = (1 - d.getDay() + 7) % 7; return new Date(y, 8, 1 + add, 23, 59, 59); }
  function seasonYear(now) { now = now || new Date(); var y = now.getFullYear(); return now > laborDay(y) ? y + 1 : y; }
  function defaultYear() {
    var d = savedDates();
    if (d) return Number(d.from.slice(0, 4));
    return seasonYear();
  }
  function seasonWords() {
    var d = savedDates(); if (!d) return [];
    var m = Number(d.from.slice(5, 7));
    var s = (m === 12 || m <= 2) ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "fall";
    var out = SEASONS[s].slice();
    if (m >= 1 && m <= 12) out.push(MONTHS[m - 1]);
    return out;
  }

  /* Family name from "Who's coming?" group names, only when it clearly looks like a surname. */
  var NOT_NAMES = ("grandma grandpa nana nanna granny grammy gram grams mimi meemaw mamaw pawpaw papa grandad granddad poppop pops mom dad mommy daddy mama " +
    "mother father parents kids kid children family families friends friend aunt uncle cousins cousin crew gang bunch group everyone all us me the and beach " +
    "trip vacation clan squad team side folks ladies guys girls boys teens adults babies reunions reunion house rental neighbors work church school").split(" ");
  var FIRST_S = "james charles louis travis curtis doris alexis ellis miles amos jonas chris thomas nicholas douglas ross russ jess iris lois agnes mars denis francis".split(" ");
  function titleCase(w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); }
  function plural(s) { return /s$/i.test(s) ? s : /(x|z|ch|sh)$/i.test(s) ? s + "es" : s + "s"; }
  function poss(s) { return /s$/i.test(s) ? s + "'" : s + "'s"; }
  function surnameFrom(raw) {
    var s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s || /[&+,\/]|\band\b/i.test(s)) return "";
    var m, w;
    if ((m = /^(?:the\s+)?([A-Za-z][A-Za-z'\-]{1,18})\s+family$/i.exec(s))) w = m[1];
    else if ((m = /^the\s+([A-Za-z][A-Za-z'\-]{1,18}?)s$/i.exec(s))) w = m[1];
    else if ((m = /^([A-Z][A-Za-z'\-]{1,17}?)s$/.exec(s)) && FIRST_S.indexOf(m[1].toLowerCase()) === -1) w = m[1];
    else return "";
    if (NOT_NAMES.indexOf(w.toLowerCase()) !== -1 || NOT_NAMES.indexOf((w + "s").toLowerCase()) !== -1) return "";
    if (w.length < 2) return "";
    return plural(titleCase(w));
  }
  function familyName() {
    var groups = [];
    try { var a = JSON.parse(lsGet("hb-plan-groups-v1") || "null"); if (Array.isArray(a)) groups = a; } catch (e) { /* ignore */ }
    var found = [];
    groups.forEach(function (g) { var s = g && surnameFrom(g.n); if (s && found.indexOf(s) === -1) found.push(s); });
    return found.length === 1 ? found[0] : "";
  }

  /* ---------- templates: each builds a base name (no year) that contains "Holden Beach" ---------- */
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function templates(ctx) {
    var t = [
      function () { return pick(PHRASES) + " at Holden Beach"; },
      function () { return pick(PHRASES) + " at Holden Beach"; },
      function () { return pick(PHRASES) + ": Holden Beach"; },
      function () { return pick(PHRASES).replace(/[!?]$/, "") + ": Holden Beach Family Week"; },
      function () { return "The " + pick(ADJ) + " " + pick(NOUN) + " at Holden Beach"; },
      function () { return pick(ADJ) + " " + pick(NOUN) + " Take Holden Beach"; },
      function () { return "Operation " + pick(PHRASES).replace(/[!?]$/, "").replace(/^The /, "") + ": Holden Beach"; },
      function () { return "Holden Beach with the " + pick(ADJ) + " " + pick(NOUN); },
      function () { return "The " + pick(ADJ) + " " + poss(pick(NOUN)) + " Holden Beach Trip"; },
      function () { return pick(ADJ) + " " + pick(NOUN) + " on Holden Beach"; }
    ];
    if (ctx.season.length) {
      t.push(function () { return pick(ctx.season) + " at Holden Beach"; });
      t.push(function () { var w = pick(ctx.season).replace(/ (Break|Vacation)$/, "").replace(/^Summertime$/, "Summer"); return w + " Vacation at Holden Beach"; });
      t.push(function () { return pick(ctx.season) + " with the " + pick(ADJ) + " " + pick(NOUN) + " at Holden Beach"; });
      t.push(function () { return "The " + pick(ADJ) + " " + poss(pick(NOUN)) + " " + pick(ctx.season) + " at Holden Beach"; });
    } else {
      t.push(function () { return "Summer Vacation at Holden Beach"; });
    }
    if (ctx.family) {
      var f = ctx.family;
      t.push(function () { return "Salty " + f + " Take Holden Beach"; });
      t.push(function () { return "The " + f + " Take Holden Beach"; });
      t.push(function () { return "The " + f + " at Holden Beach"; });
      t.push(function () { return "The " + pick(ADJ) + " " + f + " at Holden Beach"; });
      t.push(function () { return "The " + f + " " + pick(["Beach Week", "Getaway", "Vacation", "Reunion", "Adventure"]) + " at Holden Beach"; });
      t.push(function () { return pick(PHRASES).replace(/[!?]$/, "") + " with the " + f + " at Holden Beach"; });
    }
    return t;
  }
  var lastBase = "";
  function makeBase() {
    var ctx = { season: seasonWords(), family: familyName() };
    var ts = templates(ctx), yearRoom = 5; /* " 2027" */
    for (var i = 0; i < 80; i++) {
      var b = pick(ts)().replace(/\s+/g, " ").trim();
      if (b.indexOf("Holden Beach") === -1) continue;
      if (/\d{4}/.test(b)) continue;
      if (b.length + yearRoom > MAX) continue;
      if (b === lastBase) continue;
      lastBase = b;
      return b;
    }
    lastBase = "Sunscreen & S'mores at Holden Beach";
    return lastBase;
  }
  function compose(base, year) { return year ? base + " " + year : base; }


  /* ---------- Show the whole trip name (Keith, Dec 15 2026) ----------
     The trip name fields are auto-growing textareas. Resize on typing, and whenever code sets the value
     (the generator, a saved name, Plan together updates), by watching the element's value property.
     Enter is blocked so the name stays one line of text; pasted line breaks become spaces. */
  function fit(el) {
    if (!el || el.tagName !== "TEXTAREA") return;
    el.style.height = "auto";
    var cs = window.getComputedStyle(el);
    var extra = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    if (cs.boxSizing !== "border-box") extra = 0;
    el.style.height = (el.scrollHeight + extra) + "px";
  }
  function watchField(el) {
    if (!el || el.dataset.pngFit) return;
    el.dataset.pngFit = "1";
    if (el.tagName === "TEXTAREA") {
      var desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
      try {
        Object.defineProperty(el, "value", {
          configurable: true,
          get: function () { return desc.get.call(this); },
          set: function (v) { desc.set.call(this, v); fit(this); }
        });
      } catch (e) { /* ignore */ }
      el.addEventListener("keydown", function (e) { if (e.key === "Enter") e.preventDefault(); });
    }
    el.addEventListener("input", function () {
      if (el.value.indexOf("\n") !== -1) { var p = el.selectionStart; el.value = el.value.replace(/[\r\n]+/g, " "); try { el.setSelectionRange(p, p); } catch (x) { /* ignore */ } }
      fit(el);
    });
    el.addEventListener("blur", function () { setTimeout(function () { fit(el); }, 0); });
    fit(el);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fit(el); });
  }
  var fitTimer = 0;
  window.addEventListener("resize", function () { clearTimeout(fitTimer); fitTimer = setTimeout(function () { fit(document.getElementById("plan-trip-name")); fit(document.getElementById("pna-input")); }, 100); });
  window.HBPlanNameFit = fit;

  /* ---------- UI ---------- */
  var CSS = "" +
    ".png-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:48px;margin-top:8px;padding:10px 18px;border:2px solid #0b5d7a;border-radius:24px;background:#fff;color:#0b5d7a;font:inherit;font-weight:800;font-size:1rem;cursor:pointer}" +
    ".png-btn:focus-visible,.png-choice:focus-visible,.png-year:focus-visible{outline:3px solid #f4c430;outline-offset:2px}" +
    ".pna .png-btn{width:100%;margin-top:0}" +
    ".png-choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}" +
    ".png-choices[hidden],.png-years[hidden]{display:none}" +
    ".png-choice{flex:1 1 30%;min-width:0;min-height:48px;padding:8px 8px;border:2px solid #b9cdd4;border-radius:12px;background:#eef6f8;color:#0b3d52;font:inherit;font-weight:800;font-size:.95rem;line-height:1.15;cursor:pointer}" +
    ".png-choice{flex-basis:40%}.png-own{background:#fff;border-style:dashed;border-color:#0b5d7a;color:#0b5d7a}.png-choice.png-like{background:#0b5d7a;border-color:#0b5d7a;color:#fff}" +
    ".png-years{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;padding:10px;border:1.5px solid #e8d58a;border-radius:12px;background:#fff8e1}" +
    ".png-years-label{flex:1 1 100%;margin:0;font-weight:800;color:#0b3d52;font-size:.95rem}" +
    ".png-year{flex:1 1 20%;min-width:64px;min-height:48px;padding:8px 10px;border:2px solid #0b5d7a;border-radius:12px;background:#fff;color:#0b5d7a;font:inherit;font-weight:800;cursor:pointer}" +
    ".png-year[aria-pressed=true]{background:#0b5d7a;color:#fff}" +
    "@media (max-width:420px){.png-choice{font-size:.9rem}}" +
    "@media print{.png-btn,.png-choices,.png-years{display:none!important}}";

  function injectCss() {
    if (document.getElementById("png-css")) return;
    var s = document.createElement("style"); s.id = "png-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  function btn(cls, text, id) { var b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; if (id) b.id = id; return b; }

  /* One generator control attached to one input. */
  function attach(input, anchorAfter, opts) {
    if (!input || input.dataset.pngAttached) return;
    input.dataset.pngAttached = "1";
    opts = opts || {};
    var state = { base: "", year: null, shown: "" };

    var gen = btn("png-btn", "\u2728 Name it for me", opts.id);
    var choices = document.createElement("div"); choices.className = "png-choices"; choices.hidden = true;
    var bName = btn("png-choice", "Change the name");
    var bYear = btn("png-choice", "Change the year"); bYear.setAttribute("aria-expanded", "false");
    var bLike = btn("png-choice png-like", "I like it");
    var bOwn = btn("png-choice png-own", "Use my own name");
    choices.appendChild(bName); choices.appendChild(bYear); choices.appendChild(bLike); choices.appendChild(bOwn);
    var years = document.createElement("div"); years.className = "png-years"; years.hidden = true; years.setAttribute("role", "group"); years.setAttribute("aria-label", "Pick a year");
    var lab = document.createElement("p"); lab.className = "png-years-label"; lab.textContent = "Which year?"; years.appendChild(lab);

    var after = anchorAfter || input;
    after.parentNode.insertBefore(gen, after.nextSibling);
    gen.parentNode.insertBefore(choices, gen.nextSibling);
    choices.parentNode.insertBefore(years, choices.nextSibling);

    function setValue(v) {
      input.value = v; state.shown = v;
      if (opts.save) input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    function stillOurs() { return input.value.replace(/\s+/g, " ").trim() === state.shown; }
    function show(base, year) { state.base = base; state.year = year; setValue(compose(base, year)); choices.hidden = false; }
    function buildYears() {
      while (years.children.length > 1) years.removeChild(years.lastChild);
      var now = new Date().getFullYear(), list = [now, now + 1, now + 2];
      if (state.year && list.indexOf(state.year) === -1) { list.push(state.year); list.sort(); }
      list.forEach(function (y) {
        var b = btn("png-year", String(y)); b.setAttribute("aria-pressed", state.year === y ? "true" : "false"); b.dataset.year = String(y);
        years.appendChild(b);
      });
      var none = btn("png-year", "No year"); none.dataset.year = ""; none.setAttribute("aria-pressed", state.year ? "false" : "true");
      years.appendChild(none);
    }

    gen.addEventListener("click", function () { show(makeBase(), defaultYear()); years.hidden = true; bYear.setAttribute("aria-expanded", "false"); });
    bName.addEventListener("click", function () {
      if (!stillOurs()) { show(makeBase(), defaultYear()); return; } /* they typed their own: start fresh only because they asked */
      show(makeBase(), state.year);
    });
    bYear.addEventListener("click", function () {
      if (!stillOurs()) return; /* never alter a name the visitor typed */
      buildYears(); years.hidden = !years.hidden; bYear.setAttribute("aria-expanded", years.hidden ? "false" : "true");
    });
    years.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".png-year") : null; if (!b) return;
      if (!stillOurs()) { years.hidden = true; return; }
      var y = b.dataset.year ? Number(b.dataset.year) : null;
      state.year = y; setValue(compose(state.base, y));
      buildYears(); years.hidden = true; bYear.setAttribute("aria-expanded", "false");
    });
    bOwn.addEventListener("click", function () {
      /* Clear the generated name so they can type their own; the gray "2027 Family Beach Trip" placeholder shows again.
         "Name it for me" stays available if they change their mind. */
      state.base = ""; state.year = null;
      setValue("");
      choices.hidden = true; years.hidden = true; bYear.setAttribute("aria-expanded", "false");
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      try { input.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* ignore */ }
    });
    bLike.addEventListener("click", function () {
      choices.hidden = true; years.hidden = true;
      if (opts.onLike) opts.onLike();
    });
    input.addEventListener("input", function (e) {
      if (!e.isTrusted) return;
      if (!stillOurs()) { choices.hidden = true; years.hidden = true; } /* typed by the visitor: leave it alone */
    });
  }

  function init() {
    injectCss();
    var main = document.getElementById("plan-trip-name");
    watchField(main);
    if (main) {
      var hint = main.parentNode.querySelector(".plan-name-hint");
      attach(main, hint || main, { save: true, id: "plan-namegen-main" });
    }
    /* The share panel is built by plan.js when needed; watch for it. */
    function hookPanel() {
      var inp = document.getElementById("pna-input");
      if (!inp) return;
      watchField(inp);
      if (inp.dataset.pngAttached) return;
      attach(inp, inp, { save: false, id: "plan-namegen-ask", onLike: function () { var s = document.getElementById("pna-save"); if (s) s.focus(); } });
    }
    hookPanel();
    if (window.MutationObserver) new MutationObserver(hookPanel).observe(document.body, { childList: true });
  }

  window.HBPlanNameGen = {
    makeBase: makeBase, compose: compose, defaultYear: defaultYear, seasonYear: seasonYear, surnameFrom: surnameFrom, familyName: familyName,
    counts: function () {
      var n = PHRASES.length + ADJ.length + NOUN.length + MONTHS.length;
      Object.keys(SEASONS).forEach(function (k) { n += SEASONS[k].length; });
      return n;
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
