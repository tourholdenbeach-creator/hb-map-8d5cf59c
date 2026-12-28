#!/usr/bin/env python3
"""Build the four SEO guide pages (/beach-access/, /directory/, /rainy-day/, /tides/) from the site's real data files.
Dec 27, 2026. Re-run from the repo root after the data changes:  python3 tools/build-seo-guides.py
The tide tables on /tides/ are a dated snapshot of NOAA predictions (for crawlers and no-JS visitors); the page's
script replaces them with live NOAA predictions in the browser."""
import json, html, os, sys, urllib.request, datetime
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://holdenbeachfamilymap.com"
E = html.escape
TEST_ID = "biz-100-holden-beach-family-map"
V = "20261227s"  # cache-busting query for the page CSS/JS; updated with CACHE_VERSION

def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)["features"]

AREA_TITLE = {
    "island": ("Holden Beach Island", "Bridge Area & Ocean Blvd"),
    "causeway": ("Causeway (NC 130)", "Holden Beach Rd, mainland side of the bridge"),
    "mainland": ("Mainland", "Stone Chimney Rd, Old Ferry, Clubhouse Dr"),
    "supply": ("Supply (US 17 & NC 211)", "Around the Hardee's corner"),
}
AREAS = ["island", "causeway", "mainland", "supply"]

GUIDES = [
    ("beach-access", "Beach Access &amp; Parking", "All public beach accesses, amenities and Town parking zones"),
    ("directory", "Local Business Directory", "Restaurants, shops, seafood, ice cream and services by area"),
    ("rainy-day", "Rainy Day Ideas", "Indoor spots for a rainy beach day"),
    ("tides", "Holden Beach Tides", "Today's and tomorrow's high and low tides"),
]

def ga():
    return """<!-- Google Analytics 4 -->
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-2HSLP6G157');
  (function () {
    function load() {
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=G-2HSLP6G157';
      document.head.appendChild(s);
    }
    function later() {
      if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 2000 });
      else setTimeout(load, 1200);
    }
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later);
  })();
</script>"""

def head(slug, title, desc, ld, extra_js=""):
    url = f"{SITE}/{slug}/"
    lds = "\n".join('<script type="application/ld+json">\n' + json.dumps(x, ensure_ascii=False, indent=1) + "\n</script>" for x in ld)
    return f"""<!doctype html>
<html lang="en">
<head>
{ga()}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#064e5c">
<title>{E(title)}</title>
<meta name="description" content="{E(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Holden Beach Family Map">
<meta property="og:title" content="{E(title)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/assets/og-family-map-v3.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Holden Beach Family Map — A Map for Every Generation">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{E(title)}">
<meta name="twitter:description" content="{E(desc)}">
<meta name="twitter:image" content="{SITE}/assets/og-family-map-v3.jpg">
<link rel="icon" href="../favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../css/seo-guides.css?v={V}">
<link rel="stylesheet" href="../css/subnav-option-a.css?v=20261227p">
{lds}
</head>
<body class="guide-page" data-sn-page="">
<header class="top">
  <div class="wrap events-header">
    <a class="events-brand" href="../" aria-label="The Holden Beach Family Map: back to the map" title="Back to the map">
      <img src="../assets/family-mark-80.png" width="48" height="48" alt="">
      <span class="events-brand-text">
        <strong>The Holden Beach Family Map</strong>
        <span>A Map for Every Generation</span>
      </span>
    </a>
    <nav class="top-links" aria-label="Site">
      <a href="../visit/">Home</a>
      <a href="../events/">Events</a>
      <a href="../plan/">Trip</a>
      <a href="../?open=directory">Directory</a>
    </nav>
  </div>
</header>
"""

def hero(slug, h1, lead, actions, crumb):
    acts = "".join(f'<a class="btn {c}" href="{h}">{t}</a>' for t, h, c in actions)
    return f"""<div class="hero">
  <div class="wrap">
    <p class="crumbs"><a href="../visit/">Home</a> › <a href="../">Map</a> › {crumb}</p>
    <h1>{h1}</h1>
    <p class="lead">{lead}</p>
    <div class="actions">{acts}</div>
  </div>
</div>
<main class="guide">
<div class="wrap">
"""

def faq_html(faqs):
    out = ['<section class="block faq" aria-labelledby="faq-h"><h2 id="faq-h">Common questions</h2>']
    for q, a in faqs:
        out.append(f"<details><summary>{q}</summary><p>{a}</p></details>")
    out.append("</section>")
    return "\n".join(out)

def faq_ld(faqs):
    import re
    strip = lambda s: html.unescape(re.sub(r"<[^>]+>", "", s))
    return {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": strip(q), "acceptedAnswer": {"@type": "Answer", "text": strip(a)}} for q, a in faqs]}

def webpage_ld(slug, title, desc, extra_type=None):
    d = {"@context": "https://schema.org", "@type": "WebPage", "@id": f"{SITE}/{slug}/", "url": f"{SITE}/{slug}/",
         "name": title, "description": desc, "inLanguage": "en-US",
         "isPartOf": {"@type": "WebSite", "name": "The Holden Beach Family Map", "url": SITE + "/"},
         "about": {"@type": "Place", "name": "Holden Beach, North Carolina"},
         "breadcrumb": {"@type": "BreadcrumbList", "itemListElement": [
             {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/visit/"},
             {"@type": "ListItem", "position": 2, "name": title.split(" | ")[0], "item": f"{SITE}/{slug}/"}]}}
    return d

def more_guides(current):
    items = []
    for slug, name, blurb in GUIDES:
        if slug == current: continue
        items.append(f'<li><a href="../{slug}/">{name}<small>{blurb}</small></a></li>')
    items.append('<li><a href="../events/">Events &amp; Specials<small>What\'s on around Holden Beach</small></a></li>')
    items.append('<li><a href="../plan/">Plan My Beach Vacation<small>Build a trip to share with your family</small></a></li>')
    items.append('<li><a href="../visit/">Visitor Home<small>All the Family Map guides in one place</small></a></li>')
    return '<section class="block" aria-labelledby="more-h"><h2 id="more-h">More Holden Beach guides</h2><ul class="more-guides">' + "".join(items) + "</ul></section>"

def foot(extra_js=""):
    links = ['<a href="../">Map</a>', '<a href="../visit/">Home</a>'] + [f'<a href="../{s}/">{n}</a>' for s, n, _ in GUIDES] + [
        '<a href="../events/">Events</a>', '<a href="../plan/">Trip</a>', '<a href="../advertise/">Advertise</a>',
        '<a href="mailto:tourholdenbeach@gmail.com">tourholdenbeach@gmail.com</a>']
    return f"""</div>
</main>
<footer class="guide-foot">
  <div class="wrap">
    <div class="tl">The Holden Beach Family Map</div>
    <p>Your local guide to Holden Beach, the Causeway and Supply.</p>
    <nav class="foot-nav" aria-label="Footer">{"".join(links)}</nav>
  </div>
</footer>
<script src="../js/click-track.js" defer></script>
<script src="../js/subnav-option-a.js?v=20261227o" defer></script>
{extra_js}
</body>
</html>
"""

def write(slug, text):
    d = os.path.join(ROOT, slug)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(text)
    print("wrote", slug, len(text))

def yn(v):
    return '<span class="yes">Yes</span>' if v else '<span class="muted">—</span>'

# ---------------- Beach access & parking ----------------
def build_beach():
    acc = load("beach-accesses.geojson")
    park = load("parking.geojson")
    rr = load("restrooms.geojson")
    acc.sort(key=lambda f: int(f["properties"]["id"][2:]))
    rows = []
    n_park = n_ada = n_rr = n_shower = 0
    spaces_total = 0
    for f in acc:
        p = f["properties"]; am = p.get("amenities") or {}
        pc = am.get("parking_count"); hc = am.get("handicap_parking_count")
        if am.get("parking"): n_park += 1
        if p.get("ada") or am.get("ada"): n_ada += 1
        if am.get("restroom"): n_rr += 1
        if am.get("shower"): n_shower += 1
        if isinstance(pc, int): spaces_total += pc
        chips = []
        if am.get("golf_cart_parking"): chips.append("Golf cart parking")
        if am.get("bike_rack"): chips.append("Bike rack")
        if am.get("beach_mat"): chips.append("Beach mat")
        chip_html = ('<ul class="chips">' + "".join(f"<li>{c}</li>" for c in chips) + "</ul>") if chips else ""
        parking_txt = "Yes" if am.get("parking") else "No"
        rows.append("<tr>"
            f'<td data-label="Access"><strong>{E(p["id"])}</strong></td>'
            f'<td data-label="Location">{E(p.get("address") or "")}</td>'
            f'<td data-label="Parking">{parking_txt}</td>'
            f'<td class="num" data-label="Spaces">{pc if isinstance(pc, int) else "—"}</td>'
            f'<td class="num" data-label="Handicap spaces">{hc if isinstance(hc, int) else "—"}</td>'
            f'<td data-label="ADA access">{yn(p.get("ada") or am.get("ada"))}</td>'
            f'<td data-label="Restroom">{yn(am.get("restroom"))}</td>'
            f'<td data-label="Shower">{yn(am.get("shower"))}</td>'
            f'<td data-label="Other">{chip_html}</td>'
            "</tr>")
    lots = [f["properties"] for f in park if f["properties"].get("kind") == "Off-street lot"]
    street = [f["properties"] for f in park if f["properties"].get("kind") != "Off-street lot"]
    def zone_rows(lst):
        out = []
        for p in lst:
            z = p["name"].replace("Zone ", "")
            out.append(f'<tr><td data-label="Zone"><strong>{E(z)}</strong></td><td data-label="Location">{E(p.get("location") or p["name"])}</td><td data-label="Side">{E(p.get("side") or "—")}</td>'
                       f'<td data-label="Spaces">{E(p.get("spaces_label") or "—")}</td><td data-label="Vehicles">{E(p.get("vehicle_label") or "—")}</td></tr>')
        return "\n".join(out)
    rr_rows = "\n".join(f'<tr><td data-label="Restroom"><strong>{E(p["properties"]["name"])}</strong></td><td data-label="Location">{E(p["properties"].get("address") or "")}</td><td data-label="ADA">{yn(p["properties"].get("ada"))}</td></tr>' for p in rr)
    slug = "beach-access"
    title = "Holden Beach Access & Parking: All Public Beach Accesses | The Holden Beach Family Map"
    desc = (f"Every public beach access on Holden Beach, NC ({len(acc)} accesses) with location, parking spaces, handicap parking, ADA access, restrooms and showers, "
            "plus Town parking zones, paid parking rates and public restrooms.")
    faqs = [
        ("How many public beach accesses are on Holden Beach?",
         f"The Family Map lists {len(acc)} public beach accesses, from {acc[0]['properties']['id']} at the east end to {acc[-1]['properties']['id']} at the west end. {n_park} of them have parking, {n_ada} are ADA accesses, {n_rr} have restrooms and {n_shower} have showers."),
        ("How much is parking on Holden Beach?",
         "Paid parking is managed by SurfCAST by Otto and enforced 9:00 AM–5:00 PM daily. Rates per the Town of Holden Beach: $5/hour (up to 4 hours), $20/day (over 4 hours), $80/week, and $175/year for an annual pass per vehicle. Parking is free Nov 1–Jan 2."),
        ("Is handicap parking free on Holden Beach?",
         "Yes. Parking is free in marked handicap spaces with a handicap plate or hangtag. There is no street or right-of-way parking except in marked Pay-to-Park spaces."),
        ("Where can I see the beach accesses on a map?",
         'Open the <a href="../?layers=beach">beach information map</a> to see every access with its parking, restrooms and parking zones on the illustrated Family Map, or <a href="../?rental=open">look up your rental</a> to find the closest access to your beach house.'),
    ]
    item_list = {"@context": "https://schema.org", "@type": "ItemList", "name": "Public beach accesses on Holden Beach",
                 "numberOfItems": len(acc), "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "item": {"@type": "Place", "name": f"Holden Beach {f['properties']['name']}",
            "address": {"@type": "PostalAddress", "streetAddress": f["properties"].get("address") or "", "addressLocality": "Holden Beach", "addressRegion": "NC", "addressCountry": "US"},
            "geo": {"@type": "GeoCoordinates", "latitude": f["geometry"]["coordinates"][1], "longitude": f["geometry"]["coordinates"][0]}}}
        for i, f in enumerate(acc)]}
    ld = [webpage_ld(slug, title, desc), item_list, faq_ld(faqs)]
    body = head(slug, title, desc, ld) + hero(slug, "Holden Beach Access &amp; Parking",
        f"All {len(acc)} public beach accesses on Holden Beach with their locations, parking spaces, handicap parking, ADA access, restrooms and showers, plus the Town's parking zones and public restrooms.",
        [("See accesses on the map", "../?layers=beach", "btn-coral"), ("Find the access nearest my rental", "../?rental=open", "btn-ghost"), ("Parking zones on the map", "../?layers=parking", "btn-teal")],
        "Beach Access &amp; Parking")
    body += f"""<ul class="facts">
<li><b>{len(acc)}</b><span>public beach accesses</span></li>
<li><b>{n_park}</b><span>accesses with parking</span></li>
<li><b>{n_ada}</b><span>ADA beach accesses</span></li>
<li><b>{n_rr}</b><span>accesses with restrooms</span></li>
<li><b>{n_shower}</b><span>accesses with showers</span></li>
</ul>
<section class="block" aria-labelledby="acc-h">
<h2 id="acc-h">Public beach accesses</h2>
<p>Listed east to west. Access numbers (PW) match the NC Division of Coastal Management beach access list used on the Family Map.</p>
<div class="table-scroll stack"><table>
<caption>Holden Beach public beach accesses and amenities</caption>
<thead><tr><th scope="col">Access</th><th scope="col">Location</th><th scope="col">Parking</th><th scope="col" class="num">Spaces</th><th scope="col" class="num">Handicap spaces</th><th scope="col">ADA access</th><th scope="col">Restroom</th><th scope="col">Shower</th><th scope="col">Other</th></tr></thead>
<tbody>
{chr(10).join(rows)}
</tbody></table></div>
<p class="note">A dash means the Town's access list does not give a number or the amenity is not listed. Check posted signs at each access.</p>
</section>
<section class="block card" aria-labelledby="pay-h">
<h2 id="pay-h">Paid parking on Holden Beach</h2>
<p><strong>Paid parking is managed by SurfCAST by Otto.</strong> Enforced 9:00 AM–5:00 PM daily. Free Nov 1–Jan 2.</p>
<p><strong>Rates:</strong> $5/hour (up to 4 hours), $20/day (over 4 hours), $80/week, $175/year annual pass per vehicle.</p>
<p>Free in marked handicap spaces with an HC plate or hangtag. No street or right-of-way parking except marked Pay-to-Park spaces.</p>
<p><a class="btn btn-teal" href="https://park.surfcast.ottoconnect.us/" target="_blank" rel="noopener noreferrer">Pay to park</a> <a class="btn btn-ghost" href="https://park.surfcast.ottoconnect.us/finder" target="_blank" rel="noopener noreferrer">Check live parking</a></p>
<p class="note">App: <a href="https://apps.apple.com/us/app/surfcast-by-otto/id1552487334" target="_blank" rel="noopener noreferrer">iOS</a> · <a href="https://play.google.com/store/apps/details?id=com.otto.surfcast" target="_blank" rel="noopener noreferrer">Android</a> · Pay by phone <a href="tel:9102001497">910-200-1497</a> · <a href="https://hbtownhall.com/paid-parking" target="_blank" rel="noopener noreferrer">Town parking rules</a>. Rates per Town of Holden Beach.</p>
</section>
<section class="block" aria-labelledby="lots-h">
<h2 id="lots-h">Town parking lots</h2>
<div class="table-scroll stack"><table>
<caption>{len(lots)} off-street parking lots</caption>
<thead><tr><th scope="col">Zone</th><th scope="col">Location</th><th scope="col">Side</th><th scope="col">Spaces</th><th scope="col">Vehicles</th></tr></thead>
<tbody>
{zone_rows(lots)}
</tbody></table></div>
<h3 id="street-h">On-street parking zones</h3>
<div class="table-scroll stack"><table>
<caption>{len(street)} on-street parking zones</caption>
<thead><tr><th scope="col">Zone</th><th scope="col">Location</th><th scope="col">Side</th><th scope="col">Spaces</th><th scope="col">Vehicles</th></tr></thead>
<tbody>
{zone_rows(street)}
</tbody></table></div>
<p class="note">Zone info per Town of Holden Beach (May 2025 table); check posted signs. LSV = low-speed vehicle.</p>
</section>
<section class="block" aria-labelledby="rr-h">
<h2 id="rr-h">Public restrooms</h2>
<div class="table-scroll stack"><table>
<caption>{len(rr)} public restroom locations</caption>
<thead><tr><th scope="col">Restroom</th><th scope="col">Location</th><th scope="col">ADA</th></tr></thead>
<tbody>
{rr_rows}
</tbody></table></div>
</section>
{faq_html(faqs)}
{more_guides(slug)}
"""
    body += foot()
    write(slug, body)
    return dict(accesses=len(acc), with_parking=n_park, ada=n_ada, restroom_accesses=n_rr, showers=n_shower, lots=len(lots), street=len(street), restrooms=len(rr))

# ---------------- Directory ----------------
def businesses():
    b = load("businesses.geojson")
    return [f["properties"] for f in b if f["properties"].get("id") != TEST_ID and f["properties"].get("pin") != 100]

def tel(phone):
    d = "".join(c for c in phone if c.isdigit())
    return "tel:+1" + d if len(d) == 10 else "tel:" + d

def biz_card(p, extra=""):
    links = [f'<a href="../?q={E(urllib.parse.quote(p["name"]))}">Show on map</a>']
    if p.get("phone"): links.append(f'<a href="{tel(p["phone"])}">{E(p["phone"])}</a>')
    if p.get("website"): links.append(f'<a href="{E(p["website"])}" target="_blank" rel="noopener noreferrer">Website</a>')
    meta = E(p.get("address") or "")
    if extra: meta = (meta + " · " if meta else "") + E(extra)
    pin = f'<span class="pin">{E(str(p["pin"]))}</span>' if p.get("pin") is not None else ""
    return (f'<li class="biz"><p class="biz-name">{pin}{E(p["name"])}</p>' + (f'<p class="meta">{meta}</p>' if meta else "")
            + f'<p class="links">{"".join(links)}</p></li>')

import urllib.parse

def build_directory():
    b = businesses()
    cats = []
    for p in b:
        if p["category"] not in cats: cats.append(p["category"])
    order = ["Restaurants", "Seafood Markets", "Candy & Ice Cream", "Coffee, Sweets & Treats", "Shopping & Groceries", "Rentals & Water Sports",
             "Fun & Attractions", "Realty & Vacation Rentals", "Real Estate", "Services & Lodging"]
    cats.sort(key=lambda c: order.index(c) if c in order else 99)
    slug_of = lambda c: "".join(ch if ch.isalnum() else "-" for ch in c.lower()).strip("-").replace("--", "-")
    sections = []
    jump = []
    for c in cats:
        members = [p for p in b if p["category"] == c]
        jump.append(f'<li><a href="#{slug_of(c)}">{E(c)} ({len(members)})</a></li>')
        parts = [f'<section class="block" aria-labelledby="{slug_of(c)}"><h2 id="{slug_of(c)}">{E(c)}</h2>']
        for a in AREAS:
            inarea = sorted([p for p in members if p.get("area") == a], key=lambda p: (p.get("pin") or 0, p["name"]))
            if not inarea: continue
            parts.append(f'<h3>{E(AREA_TITLE[a][0])} <span class="muted" style="font-family:Nunito,sans-serif;font-size:.85rem;font-weight:700">· {E(AREA_TITLE[a][1])}</span></h3>')
            parts.append('<ul class="biz-grid">' + "".join(biz_card(p) for p in inarea) + "</ul>")
        parts.append("</section>")
        sections.append("\n".join(parts))
    by_area = {a: sum(1 for p in b if p.get("area") == a) for a in AREAS}
    slug = "directory"
    title = "Holden Beach Business Directory: Restaurants, Shops & More | The Holden Beach Family Map"
    desc = (f"The Holden Beach local business directory: {len(b)} businesses on the island, the Causeway, the mainland and Supply, with map pin numbers, addresses, phone numbers and websites.")
    faqs = [
        ("How many businesses are in the Holden Beach directory?",
         f"The directory lists {len(b)} local businesses: {by_area['island']} on Holden Beach island, {by_area['causeway']} on the Causeway (NC 130), {by_area['mainland']} on the mainland and {by_area['supply']} in Supply."),
        ("How do the pin numbers work?",
         'Each business has the same pin number on the illustrated Family Map and in the directory. Tap <a href="../?open=directory">Directory</a> on the map to search by name, pin number or category, then tap Call or Directions.'),
        ("Can I find restaurants or ice cream near my beach house?",
         'Yes. <a href="../?rental=open">Look up your rental</a> on the map to see what is closest to your beach house, with walking and driving times.'),
    ]
    item_list = {"@context": "https://schema.org", "@type": "ItemList", "name": "Holden Beach local business directory", "numberOfItems": len(b),
                 "itemListElement": [{"@type": "ListItem", "position": i + 1, "item": dict(
                     {"@type": "LocalBusiness", "name": p["name"]},
                     **({"telephone": p["phone"]} if p.get("phone") else {}),
                     **({"url": p["website"]} if p.get("website") else {}),
                     **({"address": {"@type": "PostalAddress", "streetAddress": p["address"], "addressRegion": "NC", "addressCountry": "US"}} if p.get("address") else {}))}
                     for i, p in enumerate(sorted(b, key=lambda p: (p.get("pin") or 0, p["name"])))]}
    ld = [webpage_ld(slug, title, desc), item_list, faq_ld(faqs)]
    body = head(slug, title, desc, ld) + hero(slug, "Holden Beach Business Directory",
        f"{len(b)} local businesses on Holden Beach, the Causeway, the mainland and Supply, grouped by category. Pin numbers match the illustrated Family Map.",
        [("Open the directory on the map", "../?open=directory", "btn-coral"), ("What's near my rental", "../?rental=open", "btn-ghost")],
        "Business Directory")
    body += '<ul class="facts">' + f'<li><b>{len(b)}</b><span>local businesses</span></li>' + "".join(
        f'<li><b>{by_area[a]}</b><span>{E(AREA_TITLE[a][0])}</span></li>' for a in AREAS) + "</ul>\n"
    body += '<nav aria-label="Categories"><ul class="cat-jump">' + "".join(jump) + "</ul></nav>\n"
    body += "\n".join(sections)
    body += f"""<p class="note">Own a local business? <a href="../advertise/">Get on the map</a>.</p>
{faq_html(faqs)}
{more_guides(slug)}
"""
    body += foot()
    write(slug, body)
    return dict(businesses=len(b), categories=len(cats), by_area=by_area)

# ---------------- Rainy day ----------------
def build_rain():
    b = [p for p in businesses() if p.get("rainy") is True]
    kinds = []
    for p in b:
        k = p.get("rainy_kind") or p["category"]
        if k not in kinds: kinds.append(k)
    groups = {"Restaurant": "Restaurants &amp; cafés", "Cafe": "Restaurants &amp; cafés", "Coffee": "Coffee, bakery &amp; sweets",
              "Bakery & coffee": "Coffee, bakery &amp; sweets", "Ice cream parlor": "Coffee, bakery &amp; sweets", "Shopping": "Shopping &amp; boutiques",
              "Pottery studio": "Pottery &amp; crafts"}
    order = ["Restaurants &amp; cafés", "Coffee, bakery &amp; sweets", "Shopping &amp; boutiques", "Pottery &amp; crafts"]
    bucket = {}
    for p in b:
        g = groups.get(p.get("rainy_kind"), "More indoor spots")
        bucket.setdefault(g, []).append(p)
    secs = []
    counts = {}
    for g in order + [k for k in bucket if k not in order]:
        if g not in bucket: continue
        lst = sorted(bucket[g], key=lambda p: (AREAS.index(p.get("area")) if p.get("area") in AREAS else 9, p.get("pin") or 0))
        counts[g] = len(lst)
        secs.append(f'<section class="block"><h2>{g} <span class="muted" style="font-family:Nunito,sans-serif;font-size:.9rem;font-weight:700">({len(lst)})</span></h2><ul class="biz-grid">'
                    + "".join(biz_card(p, (p.get("rainy_kind") or "") + " · " + AREA_TITLE.get(p.get("area"), ("", ""))[0]) for p in lst) + "</ul></section>")
    slug = "rainy-day"
    title = "Rainy Day Ideas on Holden Beach: Indoor Things to Do | The Holden Beach Family Map"
    desc = f"{len(b)} rainy day ideas on Holden Beach and the Causeway: restaurants, cafés, coffee, ice cream, boutiques, shops and a pottery studio, with addresses and phone numbers."
    faqs = [
        ("What can we do on Holden Beach when it rains?",
         f"The Family Map tags {len(b)} local businesses as rainy day ideas, including restaurants and cafés, coffee and ice cream shops, boutiques and gift shops, and a pottery studio. The list on this page comes from those tags."),
        ("How do I see rainy day ideas closest to me?",
         'Open the <a href="../?rainlist=1">rainy day list on the map</a>. It sorts the same indoor spots by distance, and from your beach house if you have saved your rental.'),
    ]
    item_list = {"@context": "https://schema.org", "@type": "ItemList", "name": "Rainy day ideas on Holden Beach", "numberOfItems": len(b),
                 "itemListElement": [{"@type": "ListItem", "position": i + 1, "item": dict({"@type": "LocalBusiness", "name": p["name"]},
                     **({"telephone": p["phone"]} if p.get("phone") else {}),
                     **({"address": {"@type": "PostalAddress", "streetAddress": p["address"], "addressRegion": "NC", "addressCountry": "US"}} if p.get("address") else {}))}
                     for i, p in enumerate(sorted(b, key=lambda p: p.get("pin") or 0))]}
    ld = [webpage_ld(slug, title, desc), item_list, faq_ld(faqs)]
    body = head(slug, title, desc, ld) + hero(slug, "Rainy Day Ideas on Holden Beach",
        f"{len(b)} indoor spots for a rainy beach day: restaurants and cafés, coffee, ice cream and sweets, boutiques and shops, and a pottery studio on the island, the Causeway and the mainland.",
        [("See rainy day ideas on the map", "../?rainlist=1", "btn-coral"), ("Open the Family Map", "../", "btn-ghost"), ("Plan my trip", "../plan/", "btn-teal")],
        "Rainy Day Ideas")
    body += '<ul class="facts">' + f'<li><b>{len(b)}</b><span>rainy day spots</span></li>' + "".join(f'<li><b>{counts[g]}</b><span>{g}</span></li>' for g in counts) + "</ul>\n"
    body += "\n".join(secs)
    body += f"""<p>On the map, the <a href="../?rainlist=1">rainy day list</a> sorts these same spots by distance from you.</p>
{faq_html(faqs)}
{more_guides(slug)}
"""
    body += foot()
    write(slug, body)
    return dict(rainy=len(b), groups=counts)

# ---------------- Tides ----------------
STATIONS = [("west", "8659665", "West End", "Bowen Point, Shallotte Inlet"), ("east", "8659414", "East End", "Varnamtown, Lockwoods Folly River")]

def noaa(station, begin, days=3):
    url = ("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=HoldenBeachMap"
           f"&begin_date={begin}&range={days*24}&datum=MLLW&station={station}&time_zone=lst_ldt&units=english&interval=hilo&format=json")
    with urllib.request.urlopen(url, timeout=30) as r:
        return json.load(r)["predictions"]

def clock(t):
    hm = t.split(" ")[1].split(":")
    h = int(hm[0]); ap = "PM" if h >= 12 else "AM"; h = h % 12 or 12
    return f"{h}:{hm[1]} {ap}"

def build_tides():
    ny = ZoneInfo("America/New_York")
    now = datetime.datetime.now(ny)
    today = now.date()
    days = [today + datetime.timedelta(days=i) for i in range(3)]
    data = {}
    for key, sid, _, _ in STATIONS:
        try:
            data[key] = noaa(sid, today.strftime("%Y%m%d"))
        except Exception as ex:
            print("NOAA fetch failed", key, ex); data[key] = None
    def table(key, d, label):
        preds = data.get(key)
        if not preds:
            return f'<p class="brief-error">Tide times load from NOAA in your browser.</p>'
        rows = [p for p in preds if p["t"].split(" ")[0] == d.isoformat()]
        trs = "".join(f'<tr><td>{"High" if p["type"]=="H" else "Low"}</td><td>{clock(p["t"])}</td><td class="num">{float(p["v"]):.1f} ft</td></tr>' for p in rows)
        return (f'<div class="table-scroll"><table aria-label="{E(label)}"><thead><tr><th scope="col">Tide</th><th scope="col">Time (ET)</th><th scope="col" class="num">Height</th></tr></thead><tbody>{trs}</tbody></table></div>')
    def daylabel(d):
        return d.strftime("%A, %B ") + str(d.day)
    cols = []
    for key, sid, end, place in STATIONS:
        cols.append(f'<div class="tide-station" data-station="{key}"><h3>{end} <span class="muted" style="font-family:Nunito,sans-serif;font-size:.85rem;font-weight:700">· {E(place)}</span></h3>'
                    f'<div data-day="0"><h4 class="tide-day">Today · {daylabel(days[0])}</h4>{table(key, days[0], end + " tides today")}</div>'
                    f'<div data-day="1"><h4 class="tide-day">Tomorrow · {daylabel(days[1])}</h4>{table(key, days[1], end + " tides tomorrow")}</div></div>')
    stamp = now.strftime("%B ") + str(now.day) + now.strftime(", %Y at ") + clock(now.strftime("%Y-%m-%d %H:%M")) + " ET"
    slug = "tides"
    title = "Holden Beach Tides Today: High & Low Tide Times | The Holden Beach Family Map"
    desc = "Holden Beach tide times for today and tomorrow: NOAA high and low tide predictions for the West End (Shallotte Inlet) and East End (Lockwoods Folly River), plus tide tips for shelling and beach walks."
    faqs = [
        ("Where do the Holden Beach tide times come from?",
         "Tide times are NOAA tide predictions, the same source used by Today's Beach Brief on the Family Map: station 8659665, Bowen Point, Shallotte Inlet for the West End, and station 8659414, Varnamtown, Lockwoods Folly River for the East End. Times are Eastern Time and heights are in feet above MLLW."),
        ("Are tides the same at both ends of Holden Beach?",
         "Not quite. The East End at Lockwoods Folly River typically runs about 40–55 minutes later than the West End at Shallotte Inlet, so check the end of the island where you plan to be."),
        ("When is the best time to look for shells on Holden Beach?",
         "Low tide is the favorite time for shelling and beach walks, because more of the beach and the tide line are uncovered. Check the low tide times above before you head out."),
        ("Where can I see tides with today's weather?",
         'Open <a href="../?brief=1">Today\'s Beach Brief</a> on the Family Map for tides together with the forecast, UV, rip current risk and water temperature.'),
    ]
    ld = [webpage_ld(slug, title, desc), faq_ld(faqs)]
    body = head(slug, title, desc, ld) + hero(slug, "Holden Beach Tides",
        "Today's and tomorrow's high and low tides for Holden Beach, from NOAA tide predictions for the West End (Shallotte Inlet) and the East End (Lockwoods Folly River).",
        [("Today's Beach Brief", "../?brief=1", "btn-coral"), ("Open the Family Map", "../", "btn-ghost"), ("Beach access &amp; parking", "../beach-access/", "btn-teal")],
        "Tides")
    body += f"""<section class="block" aria-labelledby="next-h">
<h2 id="next-h">Next tides</h2>
<div class="tide-next" id="tide-next"><div><small>Live tides</small><strong>Loading…</strong><span>Next high and low tides load from NOAA.</span></div></div>
<noscript><p class="note">Turn on JavaScript to see the next high and low tides. The tables below show NOAA predictions as of {stamp}.</p></noscript>
</section>
<section class="block" aria-labelledby="tables-h">
<h2 id="tables-h">Tide tables</h2>
<div class="tide-cols" id="tide-tables">
{"".join(cols)}
</div>
<p class="note" id="tide-stamp">NOAA tide predictions as of {stamp}. Heights are in feet, MLLW. East end / Lockwoods Folly River typically runs about 40–55 minutes later than the west end. Tide predictions are estimates; weather and wind can change actual water levels.</p>
</section>
<section class="block card" aria-labelledby="tips-h">
<h2 id="tips-h">Tide tips for Holden Beach</h2>
<ul>
<li><strong>Shelling and beach walks:</strong> low tide uncovers more sand and the tide line, a favorite time to look for shells.</li>
<li><strong>Two ends, two times:</strong> the East End (Lockwoods Folly River) typically runs about 40–55 minutes later than the West End (Shallotte Inlet).</li>
<li><strong>Shell and shark tooth spots on the map:</strong> spots visitors post on the Family Map clear automatically at the next high tide.</li>
<li><strong>Weather and rip currents:</strong> <a href="../?brief=1">Today's Beach Brief</a> shows tides with the forecast, UV and rip current risk.</li>
</ul>
</section>
{faq_html(faqs)}
{more_guides(slug)}
"""
    body += foot(f'<script src="../js/tides-page.js?v={V}" defer></script>')
    write(slug, body)
    return dict(snapshot=stamp, west=len(data["west"] or []), east=len(data["east"] or []))

if __name__ == "__main__":
    out = {"beach": build_beach(), "directory": build_directory(), "rain": build_rain(), "tides": build_tides()}
    print(json.dumps(out, indent=1))
