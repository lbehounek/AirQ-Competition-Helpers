# Redrawing a course along roads, rivers, railways and power lines (prototype)

Asked for by the owner on 2026-12-30: redraw a course including scenic legs, without a server
to pay for and without unreliable public instances. **State: a prototype, not part of either
app.**

## How it works

1. `scripts/route-network/filter_osm.py` keeps only the followed lines of an OpenStreetMap
   extract; `build_network.py` cuts them at junctions, simplifies them to 5 m and writes small
   static tiles (0.2 degrees), one directory per layer. The format is described there.
2. `frontend/shared-route-network` (no React, no map) reads the tiles around a leg and searches
   the way (A*). `combine.ts` joins the layers where they cross, for a leg that changes from a
   river to a railway.
3. `frontend/route-prototype` is the screen: points, the ways of each leg, a varied suggestion,
   KML for Photo Placement.

Everything runs in the browser; the data are files on the same hosting. They are not in git.

## Why not a routing service

Mapbox and similar services follow roads only. The terms of Mapy.com forbid storing results and
making derived content, which a KML of the course is (read on 2026-12-30).

## Building the data

    python filter_osm.py czech-republic-latest.osm.pbf cz.osm.pbf        # about 2 GB of memory
    python build_network.py cz.osm.pbf network CZ czech-republic-latest.osm.pbf

Needs the Python package `osmium` (4.1.1 used). The data are under the ODbL: the map and the
exported KML name OpenStreetMap contributors.

## Map and rules

Decided by the owner on 2026-12-30 ("mapy chci vizualizovat na mapy.cz", rules "zatím spíš
optional" because competitions differ):

- The base map is Mapy.cz with the user's own key, kept in the browser and checked before it is
  used. Without a key, or when it is refused, the map is the one of Esri. The logo and the
  copyright link are a condition of Mapy.com.
- The rules (`shared-route-network/src/courseRules.ts`) are off until the user chooses rally,
  precision or own numbers. The two sets are the FAI rules of 2025; a changed number makes them
  the user's own. They only warn, nothing is forbidden.

## Not solved yet

- The rules do not know airspace, and in rally not the whole flight of 80 to 120 NM: that is
  measured from take-off to landing, which a course does not have.
- The weights in `classes.ts` and `suggest.ts` are a first guess, to be tuned on real courses.
- Only the Czech Republic; a course across the border needs the neighbour's extract merged in.
