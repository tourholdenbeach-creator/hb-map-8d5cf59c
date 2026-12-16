#!/usr/bin/env python3
"""Makes the dated link-preview pages for the events page "Share upcoming events" button.
One tiny static page per day:  events/share/<YYYY-MM-DD>/index.html
Facebook's crawler does not run JavaScript, so each page carries its own og:title / og:description / og:image / og:url
(the title has that day's date; the picture is the Worker's dated events card /share/events/<YYYY-MM-DD>.jpg, drawn from the
real upcoming events). People who open the link are sent on to /events/ by a line of JavaScript.
Run from the site root:  python3 tools/make-event-share-pages.py 2026-12-15 2027-12-31
Keep FIRST/LAST in js/events-share.js in step with the dates used here (after LAST the button falls back to the Worker link)."""
import sys, os, datetime, html
first = datetime.date.fromisoformat(sys.argv[1]); last = datetime.date.fromisoformat(sys.argv[2])
SITE = "https://holdenbeachfamilymap.com"
WORKER = "https://hb-seashells-api.tourholdenbeach.workers.dev"
# Picture version in the PATH (the Worker caches each picture by its path, not the query string). Bump it (v5, v6, ...)
# whenever the share picture design changes, so the Worker draws a fresh picture and Facebook fetches a new image URL.
IMG_SUFFIX = "-v6"
DESC = "See upcoming Holden Beach events and local specials on The Holden Beach Family Map. Tap to see them on the events page."
T = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>{title}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Holden Beach Family Map">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{img}">
<meta property="og:image:secure_url" content="{img}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Upcoming Holden Beach events on The Holden Beach Family Map">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{img}">
<script>location.replace("/events/");</script>
</head><body style="font-family:Nunito,Arial,sans-serif;text-align:center;padding:2em"><p><a href="/events/">See upcoming Holden Beach events on The Holden Beach Family Map</a></p></body></html>
"""
d = first; n = 0
while d <= last:
    key = d.isoformat()
    label = d.strftime("%B ") + str(d.day) + d.strftime(", %Y")
    title = "Upcoming Holden Beach Events \u2014 " + label
    page = T.format(title=html.escape(title), desc=html.escape(DESC), url=SITE + "/events/share/" + key + "/", img=WORKER + "/share/events/" + key + IMG_SUFFIX + ".jpg")
    os.makedirs("events/share/" + key, exist_ok=True)
    open("events/share/" + key + "/index.html", "w", encoding="utf-8").write(page)
    d += datetime.timedelta(days=1); n += 1
print(n, "pages")
