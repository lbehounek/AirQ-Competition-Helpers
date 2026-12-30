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

## Not solved yet

- No limits of the rules (length of legs, sharpest turn, restricted airspace).
- The weights in `classes.ts` and `suggest.ts` are a first guess, to be tuned on real courses.
- Only the Czech Republic; a course across the border needs the neighbour's extract merged in.
