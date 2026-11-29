#!/usr/bin/env python3
"""Build data/parking.geojson from the Town of Holden Beach official sources.

Sources (public, official — not SurfCAST / OttoView):
  - sources/Parking-Table-May-2025.pdf
    downloaded from https://hbtownhall.com/paid-parking
    ("Parking Table May 2025")
  - sources/hb-parking-scribblemaps-2026-11-11.geojson
    public GeoJSON export of the town's official interactive map
    https://www.scribblemaps.com/maps/view/HB-Parking/HBParking
    (linked from the same town parking page), last modified 2026-11-11.

Stall polygons on the Scribble map are not tagged with zone codes.
This script assigns those official polygons to the May 2025 table rows
by snapping them to OSM / town-labeled streets and the table's
west-to-east, on-street vs in-lot, and side-of-street descriptions.

Space counts always come from the town table, never from counting
polygons or inventing numbers.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from shapely.geometry import mapping, shape, Point, MultiPolygon, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
SOURCES = Path(__file__).resolve().parent
OUT = ROOT / "data" / "parking.geojson"
REPORT = SOURCES / "parking-zones-match-report.txt"
SCRIBBLE = SOURCES / "hb-parking-scribblemaps-2026-11-11.geojson"

# Official May 2025 table, west to east. Two rows share zone H70.
# spaces / hc / lsv are as published; "spaces" is the table's total.
ZONES = [
    dict(id="H09", zone="H09", location="Seagull Dr", placement="on-street",
         side="Westside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H10", zone="H10", location="Deal Dr", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H11", zone="H11", location="Seaside Dr", placement="on-street",
         side="Eastside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H14", zone="H14", location="Tarpon Dr", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H15", zone="H15", location="Marlin Dr", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H16", zone="H16", location="Tuna Dr", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H17", zone="H17", location="Dolphin Dr", placement="on-street",
         side="Eastside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H20", zone="H20", location="792–788 Ocean Blvd W (Parcel 246BC01601)",
         placement="off-street", side="In lot", vehicle="F", spaces=12, hc=2, lsv=0,
         off=12, on=0, breakdown="10 standard, 2 handicap"),
    dict(id="H22", zone="H22", location="Starfish Dr", placement="on-street",
         side="Westside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H23", zone="H23", location="Lionspaw Dr", placement="on-street",
         side="Eastside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H26", zone="H26", location="Charlotte St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H27", zone="H27", location="Durham St", placement="on-street",
         side="Eastside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H28", zone="H28", location="441 Ocean Blvd W", placement="off-street",
         side="In lot", vehicle="F", spaces=97, hc=8, lsv=0, off=97, on=0,
         breakdown="89 standard, 8 handicap"),
    dict(id="H29", zone="H29", location="Burlington St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H30", zone="H30", location="Salisbury St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H31", zone="H31", location="Sanford St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H32", zone="H32", location="Raleigh St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H33", zone="H33", location="Fayetteville St", placement="on-street",
         side="Westside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H34", zone="H34", location="Lumberton St", placement="on-street",
         side="Westside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H35", zone="H35", location="Highpoint St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H36", zone="H36", location="Neptune St", placement="on-street",
         side="Eastside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H39", zone="H39", location="Davis St, Ocean Blvd W to Brunswick Ave W",
         placement="on-street", side="Eastside only", vehicle="F", spaces=10, hc=0, lsv=0, off=0, on=10),
    dict(id="H40", zone="H40", location="120 Davis St", placement="off-street",
         side="In lot", vehicle="F", spaces=16, hc=0, lsv=0, off=16, on=0),
    dict(id="H41", zone="H41",
         location="Brunswick Ave West, Davis St to Jordan Blvd (includes restrooms)",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=44, hc=2, lsv=0, off=0, on=44, breakdown="42 standard, 2 handicap"),
    dict(id="H42", zone="H42", location="Jordan Blvd (Ocean Blvd W to Brunswick Ave)",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=23, hc=2, lsv=0, off=0, on=23, breakdown="21 standard, 2 handicap"),
    dict(id="H43", zone="H43", location="Jordan Blvd (Brunswick Ave to Pavilion)",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=24, hc=2, lsv=0, off=0, on=24, breakdown="22 standard, 2 handicap"),
    dict(id="H45", zone="H45",
         location="Pump Station 1 South (north of bridge, between Brunswick Ave W and Jordan Blvd)",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=24, hc=0, lsv=0, off=0, on=24),
    dict(id="H47", zone="H47", location="Southshore Dr, west of Jordan Blvd",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=12, hc=0, lsv=0, off=0, on=12),
    dict(id="H48", zone="H48", location="Southshore Dr, Carolina Ave to Quinton St",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=15, hc=0, lsv=0, off=0, on=15),
    dict(id="H49", zone="H49", location="Carolina Ave, Southshore Dr to Quinton St",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=20, hc=0, lsv=0, off=0, on=20),
    dict(id="H50", zone="H50", location="Brunswick Ave East, Jordan Blvd to Quinton St",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=18, hc=0, lsv=0, off=0, on=18),
    dict(id="H51", zone="H51", location="Quinton St", placement="on-street",
         side="Westside only", vehicle="F/LSV", spaces=17, hc=0, lsv=2, off=0, on=17,
         breakdown="15 standard, 2 LSV"),
    dict(id="H52", zone="H52", location="114 Ocean Blvd East", placement="off-street",
         side="In lot", vehicle="HC", spaces=5, hc=5, lsv=0, off=5, on=0,
         breakdown="5 handicap"),
    dict(id="H54", zone="H54", location="Ferry St, north of Ocean Blvd E",
         placement="on-street", side="Westside only", vehicle="LSV",
         spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H55", zone="H55", location="Ferry St, south of Ocean Blvd E",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=15, hc=0, lsv=0, off=0, on=15),
    dict(id="H56", zone="H56", location="Holden St", placement="on-street",
         side="Westside only", vehicle="F", spaces=10, hc=0, lsv=0, off=0, on=10),
    dict(id="H57", zone="H57", location="Ranger St, south of Ocean Blvd E",
         placement="on-street", side="Both sides of street", vehicle="LSV",
         spaces=8, hc=0, lsv=8, off=0, on=8),
    dict(id="H58", zone="H58", location="Elizabeth St, south of Ocean Blvd E",
         placement="on-street", side="Westside only", vehicle="LSV",
         spaces=3, hc=0, lsv=3, off=0, on=3),
    dict(id="H59", zone="H59", location="Mullet St", placement="on-street",
         side="Both sides of street", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H60", zone="H60", location="220 Ocean Blvd E", placement="off-street",
         side="In lot", vehicle="F", spaces=12, hc=0, lsv=0, off=12, on=0),
    dict(id="H61", zone="H61", location="Bendigo St, south of Ocean Blvd E",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=8, hc=0, lsv=0, off=0, on=8),
    dict(id="H62", zone="H62", location="Blockade Runner Dr", placement="on-street",
         side="Westside only", vehicle="LSV", spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H64", zone="H64", location="Ocean Blvd East, McCray St to Ave A",
         placement="on-street", side="Both sides of street", vehicle="F",
         spaces=20, hc=0, lsv=0, off=0, on=20),
    dict(id="H66", zone="H66", location="Ave A", placement="on-street",
         side="Westside only", vehicle="F", spaces=6, hc=0, lsv=0, off=0, on=6),
    dict(id="H67", zone="H67", location="Ave B", placement="on-street",
         side="Both sides of street", vehicle="F", spaces=10, hc=0, lsv=0, off=0, on=10),
    dict(id="H68", zone="H68", location="Dunescape Dr, south of McCray St",
         placement="on-street", side="Westside only", vehicle="LSV",
         spaces=2, hc=0, lsv=2, off=0, on=2),
    dict(id="H69", zone="H69", location="McCray St, Dunescape Dr east to Ave D",
         placement="on-street", side="Northside only, parallel only", vehicle="F",
         spaces=16, hc=0, lsv=0, off=0, on=16),
    dict(id="H71", zone="H71", location="Ave D", placement="on-street",
         side="Both sides of street", vehicle="F", spaces=16, hc=0, lsv=0, off=0, on=16),
    # Official table lists two distinct locations under the same zone code H70.
    dict(id="H70-mccray", zone="H70", location="McCray St, east of Ave D",
         placement="on-street", side="Northside of street only", vehicle="F",
         spaces=45, hc=0, lsv=0, off=0, on=45, breakdown="45 standard"),
    dict(id="H70-ave-e", zone="H70", location="Ave E",
         placement="on-street", side="North and east side of street", vehicle="HC/LSV",
         spaces=10, hc=8, lsv=2, off=0, on=10, breakdown="8 handicap, 2 LSV"),
]

# Official Scribble polygon ids assigned to each table row.
ASSIGN = {
    "H09": ["f1fef2c025"],
    "H10": ["1582f25176"],
    "H11": ["bbb046daf1"],
    "H14": ["3001eb4abb", "92831a75a9"],
    "H15": ["24d6bd2d13", "cf14f87a6c"],
    "H16": ["e18a73d459", "294dd9a29c"],
    "H17": ["f1c1f71b18"],
    "H20": ["a6d57202fc", "e027a0cb30"],
    "H22": ["353260f4d0"],
    "H23": ["6ba7c0d19a"],
    "H26": ["974a965dd3", "6ff55d3508"],
    "H27": ["d85f22b675"],
    "H28": [
        "89d1a609cc", "919301367c", "1cd924430b", "e7a5fd8cce", "8b1f609dd0",
        "4e08210645", "19d88d322a", "ab986b9ffb", "15e3f47e0c", "4e0f66e2f9",
        "sm8a925e2a",
    ],
    "H29": ["cd5da7fa07", "ed260e1e5a"],
    "H30": ["c25063ed58", "723aff3b5d"],
    "H31": ["1e76915c50", "901cd43ae5"],
    "H32": ["43c6a6273f", "f75b2c827f"],
    "H33": ["457f645d89"],
    "H34": ["8909a3f2cf"],
    "H35": ["01b7d87828"],
    "H36": ["dfdc695914"],
    "H39": ["b32eff6fc4"],
    "H40": ["22ba3e452e"],
    "H41": [
        "15f03afc11", "a0ba5d1a1e", "d98851d0f0", "c5f915a1b7", "2a7a8f670a",
        "ce3ea876ca", "6fec5097dd", "3530aec362", "57ea1d2848",
        "80f062d071", "d8cc57070f",
    ],
    "H42": ["6196b20506", "b7a2cdf210", "58560bb266", "63df7dab60"],
    "H43": ["8113f127e1", "ae5eb85c95", "23b9238c9f"],
    "H45": ["b77d8637f6", "cc17c1d3c4", "27397fae67"],
    "H47": [],
    "H48": ["fa15b427a7", "3e34f591a1", "896b344640"],
    "H49": ["b93b3581d5", "740ed887ff"],
    "H50": ["98df9f1b65", "4df962b38c", "sm75cb4a9c", "b4c90547ea"],
    "H51": ["2af48a8e9d", "36c00f28c4", "08c3d42ba0"],
    "H52": ["bd4dadc563"],
    "H54": ["220daca709"],
    "H55": ["755f8e2629"],
    "H56": ["eaa1229d20"],
    "H57": ["dca1a475b6"],
    "H58": ["28030511d4", "76d5a35b40"],
    "H59": ["423eb8a0e7", "8f93e0fb17"],
    "H60": ["e4ab3c357b"],
    "H61": ["675f9e936f"],
    "H62": ["e7a5d0d3e7"],
    "H64": ["774cddc5ce"],
    "H66": ["b8a748b55c"],
    "H67": ["0a3bf95432", "cb1fcf974b"],
    "H68": ["beff34cf99"],
    "H69": ["de4ea85393"],
    "H71": ["7c334550b8"],
    "H70-mccray": ["0f0627a304", "4f9737f1a7"],
    "H70-ave-e": ["b86d7e3f09", "smdce98704", "sm41e7c023"],
}

# Townhall / park / dock-restricted polygons (and HC stalls inside them)
# are not public pay-to-park zones in the official table.
EXCLUDED_IDS = {
    "9d8feb6b3d": "Handicap stall inside 'Parking for Park use Only' at Bridgeview Park",
    "3fdfcf06ac": "Handicap stall inside 'Parking for Townhall use Only'",
    "6282190c0b": "Handicap stall just west of Davis St, in the town hall / park lot (west of zone H41)",
}

NOTES = {
    "H40": (
        "Matched to the official Scribble lot-shaped polygon at the north end of "
        "Davis Street at Brunswick Avenue West, consistent with 120 Davis St. "
        "Confirm posted signs; this corner also borders zone H41."
    ),
    "H45": (
        "Placed on official Scribble parking polygons along the Holden Beach Road "
        "bridge approach, north of Brunswick Avenue West and west of Jordan Boulevard, "
        "matching the table description. Pump Station 1 is not named in OSM or Nominatim."
    ),
    "H47": (
        "The official table lists 'Southshore Dr, West of Jordan Blvd' (12 on-street spaces). "
        "OSM and the town's Scribble map show South Shore Drive only east of Jordan Blvd, "
        "and no distinct official parking polygons west of Jordan. Marker is at the west "
        "end of South Shore Drive where it meets Jordan Blvd. Confirm in the field / posted signs."
    ),
    "H66": (
        "Avenue A is labeled on the town's official Scribble map but is not a named OSM way "
        "(a north–south jog of McCray Street is mapped at the same location). "
        "Parking sits on the west side of that labeled street."
    ),
    "H70-ave-e": (
        "Avenue E is not a named OSM way. Location is the official Scribble handicap / "
        "unnamed stall polygons at the east end of McCray Street by beach access PW-1 "
        "(343.5 Ocean Blvd East)."
    ),
}

# West end of official/OSM South Shore Drive, at Jordan Blvd. Used only for H47.
H47_POINT = (-78.2672904, 33.9158197)  # lon, lat

# Nudge a few close, parallel-street markers apart so they stay tappable at z16.
MARKER_PREF = {
    "H48": "north",  # South Shore is north of Carolina
    "H49": "south",
    "H61": "south",  # Bendigo is south of the H60 lot on Ocean Blvd E
}


# Sanity bbox: Holden Beach island + mainland causeway (west end is west of -78.34).
BBOX = dict(lat_min=33.900, lat_max=33.928, lon_min=-78.360, lon_max=-78.220)


def vehicle_label(code: str) -> str:
    return {
        "LSV": "Low-speed vehicles only",
        "F": "All vehicles",
        "HC": "Handicap only",
        "F/LSV": "All vehicles and LSV",
        "HC/LSV": "Handicap and LSV",
    }.get(code, code)


def placement_label(p: str) -> str:
    return "Off-street lot" if p == "off-street" else "On-street spaces"


def spaces_label(z: dict) -> str:
    parts = [f"{z['spaces']} space" + ("" if z['spaces'] == 1 else "s")]
    extra = []
    if z.get("breakdown"):
        return f"{z['spaces']} spaces ({z['breakdown']})"
    if z["hc"]:
        extra.append(f"{z['hc']} handicap")
    if z["lsv"] and z["vehicle"] not in ("LSV",):
        extra.append(f"{z['lsv']} LSV")
    if extra:
        return f"{z['spaces']} spaces ({', '.join(extra)})"
    if z["vehicle"] == "LSV":
        return f"{z['spaces']} LSV spaces"
    return f"{z['spaces']} spaces"


def load_scribble():
    data = json.loads(SCRIBBLE.read_text())
    by_id = {}
    for f in data["features"]:
        fid = f.get("id")
        if fid:
            by_id[fid] = f
    return by_id


def union_polygons(feats):
    geoms = []
    for f in feats:
        g = f.get("geometry")
        if not g:
            continue
        geom = shape(g)
        if geom.is_empty:
            continue
        if not geom.is_valid:
            geom = geom.buffer(0)
        geoms.append(geom)
    if not geoms:
        return None
    u = unary_union(geoms)
    if u.is_empty:
        return None
    if u.geom_type == "GeometryCollection":
        polys = [g for g in u.geoms if g.geom_type in ("Polygon", "MultiPolygon")]
        u = unary_union(polys) if polys else None
    return u


def center_of(geom):
    """Prefer the midpoint of the zone so long on-street areas don't
    pin their marker on top of a neighboring lot at one end."""
    minx, miny, maxx, maxy = geom.bounds
    mid = Point((minx + maxx) / 2.0, (miny + maxy) / 2.0)
    if geom.contains(mid) or geom.touches(mid):
        pt = mid
    else:
        pt = geom.representative_point()
        # If the zone is long and thin, pull the pin toward the bbox mid
        # along the longer axis so adjacent zones stay distinct.
        dx, dy = maxx - minx, maxy - miny
        if max(dx, dy) > 0:
            target = Point(
                (minx + maxx) / 2.0 if dx >= dy else pt.x,
                (miny + maxy) / 2.0 if dy > dx else pt.y,
            )
            pt = geom.interpolate(geom.project(target)) if geom.geom_type == "LineString" else geom.representative_point()
            # nearest point on the union to the bbox center
            from shapely.ops import nearest_points
            pt = nearest_points(geom, mid)[0]
    return [round(pt.x, 7), round(pt.y, 7)]


def in_bbox(lon, lat):
    return (BBOX["lon_min"] <= lon <= BBOX["lon_max"] and
            BBOX["lat_min"] <= lat <= BBOX["lat_max"])


def main():
    scribble = load_scribble()
    used = {}
    features = []
    report = []
    report.append("Holden Beach official parking zones")
    report.append("Table: Town of Holden Beach Parking Zone and Area Table, May 2025")
    report.append("  https://hbtownhall.com/paid-parking")
    report.append("Map: town Scribble Maps 'HB Parking' (HBParking), public GeoJSON")
    report.append("  https://www.scribblemaps.com/maps/view/HB-Parking/HBParking")
    report.append("")

    # verify assignments
    missing_ids = []
    dupes = []
    for zid, ids in ASSIGN.items():
        for i in ids:
            if i not in scribble:
                missing_ids.append((zid, i))
            if i in used:
                dupes.append((zid, i, used[i]))
            else:
                used[i] = zid
    if missing_ids or dupes:
        raise SystemExit(f"Assignment errors: missing={missing_ids} dupes={dupes}")

    uncertain = []
    for z in ZONES:
        zid = z["id"]
        ids = ASSIGN[zid]
        feats = [scribble[i] for i in ids]
        quality = "official_map"
        note = NOTES.get(zid, "")
        geom = None
        center = None

        if feats:
            geom = union_polygons(feats)
            if geom is None:
                raise SystemExit(f"No geometry for {zid}")
            center = center_of(geom)
            pref = MARKER_PREF.get(zid)
            if pref in ("north", "south"):
                cents = []
                for f in feats:
                    g = f.get("geometry")
                    if not g:
                        continue
                    c = shape(g).representative_point()
                    cents.append((c.y, c.x))
                if cents:
                    cents.sort()
                    lat, lon = cents[-1] if pref == "north" else cents[0]
                    center = [round(lon, 7), round(lat, 7)]
            gj = mapping(geom)
        else:
            # H47 fallback — do not invent stall polygons or space counts.
            quality = "uncertain"
            lon, lat = H47_POINT
            center = [lon, lat]
            gj = {"type": "Point", "coordinates": [lon, lat]}
            uncertain.append(zid)

        lon, lat = center
        if not in_bbox(lon, lat):
            raise SystemExit(f"{zid} center {lat},{lon} outside Holden Beach bbox")

        name = f"Zone {z['zone']}"
        props = {
            "id": zid,
            "zone": z["zone"],
            "name": name,
            "location": z["location"],
            "kind": placement_label(z["placement"]),
            "placement": z["placement"],
            "side": z["side"],
            "vehicle": z["vehicle"],
            "vehicle_label": vehicle_label(z["vehicle"]),
            "spaces": z["spaces"],
            "hc_spaces": z["hc"],
            "lsv_spaces": z["lsv"],
            "spaces_label": spaces_label(z),
            "center": center,
            "layer": "parking",
            "location_quality": quality,
            "source": "Town of Holden Beach Parking Zone and Area Table, May 2025",
            "source_map": "Town of Holden Beach official parking map (Scribble Maps HB-Parking)",
            "source_url": "https://hbtownhall.com/paid-parking",
            "scribble_ids": ids,
            "notes": note,
        }
        features.append({
            "type": "Feature",
            "geometry": gj,
            "properties": props,
        })
        streetish = ",".join(ids) if ids else "(no official polygon; fallback point)"
        report.append(
            f"{zid:12} Zone {z['zone']:4}  {lat:.6f},{lon:.6f}  {quality:14}  "
            f"{z['spaces']:3} sp  {z['placement']:11}  {z['location']}"
        )
        report.append(f"{'':12}  match: {streetish}")
        if note:
            report.append(f"{'':12}  note: {note}")

    # bbox + uniqueness checks
    lats = [f["properties"]["center"][1] for f in features]
    lons = [f["properties"]["center"][0] for f in features]
    report.append("")
    report.append(f"Mapped {len(features)} features / {len({f['properties']['zone'] for f in features})} unique zone codes")
    report.append(f"Lat {min(lats):.6f}..{max(lats):.6f}  Lon {min(lons):.6f}..{max(lons):.6f}")
    report.append(f"Uncertain / fallback: {', '.join(uncertain) or 'none'}")
    report.append("Excluded townhall/park stalls: " + ", ".join(sorted(EXCLUDED_IDS)))
    report.append("")
    report.append("The official table skips some numbers (no H12, H13, H18, H19, H21, "
                  "H24, H25, H37, H38, H44, H46, H53, H63, H65). Those codes are not missing "
                  "from this file; they are not in the May 2025 table.")
    report.append("Zone H70 appears twice in the official table (McCray St east of Ave D, and Ave E) "
                  "and is mapped as two features that share zone code H70.")

    fc = {
        "type": "FeatureCollection",
        "name": "parking",
        "source": (
            "Town of Holden Beach official public parking zones. "
            "Attributes from the Parking Zone and Area Table, May 2025 "
            "(https://hbtownhall.com/paid-parking). "
            "Geometries from the town's official interactive parking map "
            "(https://www.scribblemaps.com/maps/view/HB-Parking/HBParking), "
            "public GeoJSON export, except zone H47 which has no official polygon "
            "west of Jordan Blvd and is marked at the west end of South Shore Drive. "
            "Space counts are from the town table only. "
            "Previous OpenStreetMap amenity=parking polygons (10 features) were replaced; "
            "a backup is in sources/parking-osm-2026-11.geojson."
        ),
        "features": features,
    }
    OUT.write_text(json.dumps(fc, indent=1) + "\n")
    REPORT.write_text("\n".join(report) + "\n")
    print("\n".join(report))
    print(f"\nWrote {OUT} and {REPORT}")


if __name__ == "__main__":
    main()
