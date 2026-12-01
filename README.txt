Holden Beach interactive map
============================

This folder is a self-contained static website. It does not need a database
or an internet connection for the map itself (tiles, data, and Leaflet are
all included). Google Maps walking and biking directions open in a new tab
and do need a network connection.

How to open
-----------
Serve this folder with any static web server, then open it in a browser.

  python3 -m http.server 8080
  # then visit http://localhost:8080/

Opening index.html as a file:// page is not recommended: some browsers
block the map tiles and data files.

On a phone, add the page to the home screen or open it in Chrome. The layout
is built for a phone-sized screen first.

The map opens centered on the Bridge Area (Holden Beach Bridge, the causeway
landing and Jordan Blvd) at zoom 16. Use the "Whole island" button, or open
?view=full, to fit the whole island. Empty space around the art is ocean-
colored. Business pins cluster when zoomed out; beach accesses and restrooms
show from zoom 15 up. Supply art appears when you open a Supply listing.

What is on the map (updated 21 Nov 2026)
------------------
- Illustrated base map (default): the final Holden Beach Family Map print art,
  without print labels, pins, insets, key or ads, rendered in UTM 17N
  (EPSG:32617) and warped to Web Mercator tiles (tiles/illustrated, webp,
  native to zoom 17, zoom 18 around the bridge). Bridge Area, Causeway and
  Supply detail art is blended in where it applies. Built by
  build_web_tiles.py in the print project (build_map_enh.py, read-only).
- Plain base map (Layers > Plain map), as before.
- Street names (overlay on the illustrated map up to zoom 16)
- 106 businesses on 89 numbered pins - numbers and names match the printed
  map and its Business Directory (Directory button, top right)
- 9 official parks / Fit Trail
- 15 landmarks (incl. Concert Stage at Block Q and the 6 full hook-up
  campsites at the pier property; realty offices and restaurants that are
  now business pins were removed from this layer)
- 25 public beach accesses (shown on the dune line, as printed)
- 7 public restrooms / porta-johns (Block Q restrooms moved per Keith;
  porta-johns stay online only)
- Parking zones: 49 official Town of Holden Beach zones (May 2025 table) with official-map footprints, space counts, and SurfCAST by Otto rates, live-parking and pay links
  (off by default; turned on in the Beach Information view)

Tap a marker for its name, address, details, and Walking / Biking
directions (Google Maps). Use the location button to show where you are.
There is no distance readout or measuring tool.

Map data © OpenStreetMap contributors (ODbL). Addresses: Town of Holden
Beach, Brunswick County GIS, and NC DCM. Decisions confirmed 15 Nov 2026.

Business contacts, paid listings and "Claim your listing" (added 21 Nov 2026)
------------------
- sources/business-contacts.csv: phone + website for all 106 businesses, with the
  source of each field (researched 21 Nov 2026; blank = not found confidently).
  Columns paid / photo_url / deal_text / deal_url control paid-advertiser extras.
- Rebuild data/businesses.geojson after editing the CSV:
  python3 build_web_data.py   (in the print project folder)
- Popups: Call (when a phone exists) and Directions for every business.
  Website, photo and Deal show only when paid=true. Unpaid listings show a
  "Claim your listing" button.
- js/config.js -> claimUrl: where the Claim buttons go (now claim.html, a
  coming-soon page with a mailto link). Change this one value to repoint to a
  HubSpot form or sales page; ?business=&pin=&id= are appended.

Today's Beach Brief, street names and add-to-home-screen (22 Nov 2026)
------------------
- Today's Beach Brief (button under the search): today's and tomorrow's tides
  from both NOAA stations that bracket Holden Beach — west end / Shallotte
  Inlet (8659665, Bowen Point) and east end / Lockwoods Folly (8659414,
  Varnamtown). The Tides section shows both. The next-tide strip and fishing
  windows use the west-end (Shallotte Inlet) times, and note that the east
  end / river typically runs about 40–55 minutes later. Also includes the
  NWS forecast, UV when available, a rough beach-day rating, and rip-current
  links (NWS Wilmington beach forecast). Cached in the browser for about
  30 minutes.
- Street-name labels on the illustrated map are scaled down at zooms 15–17
  so they stay readable without dominating the Bridge Area view.
- The site is an installable web app (Add to Home Screen). Android shows an
  install prompt; iPhone users can use Share, then Add to Home Screen. A
  service worker caches the app shell and visited map tiles for offline use.

Near My Beach House (29 Nov 2026)
------------------
- My Rental looks up a beach-house address (or a tap on the map) and lists
  the closest public walkways, parking zones, restrooms, businesses and
  posted sea turtle nests, with walking distances. It uses the ArcGIS World
  Geocoding Service, with OpenStreetMap Nominatim as a fallback, constrained
  to the Holden Beach area. Open it with ?rental=open or ?house=105+Durham+St.
  The last address is saved in the browser.
