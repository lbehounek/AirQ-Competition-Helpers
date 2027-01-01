---
name: course-data
description: Make, publish and refresh the map data of course drawing (roads, field roads, rivers, railways, power lines, airspace and the list of airfields as static files). Use when the airspace or the map data should be newer, when an airfield is missing or wrong in the search, when a build of map-corridors says that the map data are not published, not on GitHub or not the ones the manifest names, or when working on scripts/route-network or scripts/fetch-course-data.mjs.
---

# Map data of course drawing

Too large for git, so git holds only a manifest and every build downloads one archive.

```
scripts/route-network/   filter_osm.py -> build_network.py ->\
                         build_airfields.py ----------------->\
                         build_airspace.py -> build_outline.py -> pack_archive.mjs
   -> course-data-<version>.tar      asset of the GitHub Release course-data-<version>
   -> course-data.json               the manifest, frontend/map-corridors/course-data.json

pnpm --filter @airq/map-corridors build
   -> scripts/fetch-course-data.mjs  downloads, checks the sha256, unpacks into
                                     frontend/map-corridors/.course-data/<version>/ (not in git)
   -> courseDataPlugin.ts            copies that one version into dist/course-data/<version>/
```

The version is the day of the newer source and the start of the archive's sha256, for example
`2026-12-30-96be62cc`. The files are cached for a year under it, so other content always
has another name. Never edit the manifest or an unpacked file by hand; both are noticed.

## Refresh

Airspace: before each season and after a known change. Roads and rivers: about once a year.
The app warns when the airspace is older than 6 months. **The order of steps 3 to 6 matters.**

1. Make the data, in a directory outside the repository. Python with `osmium==4.1.1`. The
   source is the extract of the whole country with its date, from
   https://download.geofabrik.de/europe/czech-republic.html

   ```bash
   python scripts/route-network/filter_osm.py czech-republic.osm.pbf filtered.osm.pbf
   python scripts/route-network/build_network.py filtered.osm.pbf network CZ czech-republic.osm.pbf
   python scripts/route-network/build_airfields.py czech-republic.osm.pbf network/airfields.json   # the whole country, not the filtered file
   python scripts/route-network/build_airspace.py CZ areas.json     # needs OPENAIP_API_KEY in the environment
   python scripts/route-network/build_outline.py czech-republic.osm.pbf CZ areas.json airspace.json   # adds the border, see "How far the airspace reaches"
   ```

   What gets into the tiles and why is in "Rules of the lines". The rules are tested without
   osmium: `python3 -B scripts/route-network/test_build_network.py`.

   A filtered file made before 2027-01-01 has no substations, and the build then joins power
   lines only over holes of 25 m. It prints `substations in the map: 0`; filter again.

   For new airspace only, use the network and the airfields of the last archive (`tar -xf`)
   and run just the last two lines. For new roads only, take `airspace.json` from the last archive,
   not from a working directory. `network` must be a new directory: tiles left from an older
   build are refused, and so are airfields of another day than the network.

   The country takes up to 4 GB of memory; filtering takes 4 minutes and the network 4 more, on a
   busy machine much longer. Try a change on a small extract first. Read what
   `build_network.py` prints about tunnels, links and voltages it could not read, and compare it
   with the numbers under "Rules of the lines".
   Read the end of `build_airspace.py`'s output: types it does not know are listed there and
   are NOT in the file.

2. Pack. The same input gives the same bytes on every machine.

   ```bash
   node scripts/route-network/pack_archive.mjs network airspace.json out
   ```

   It refuses missing or unreadable tiles, a layer the app does not know, empty airspace, and
   data without the airfields or without the border of the country.
   Read the area, the number of files and the size it prints: a single region has the same
   shape as the country.

   Compare with the last archive before going on: every tile of a layer whose rules and
   source did not change has to be byte for byte the same. After a change of the rules compare
   kilometres, edges, separate pieces and dead ends of each layer with the table below.

3. Upload the archive. This publishes; ask the owner first. `--latest=false` is needed,
   because "Latest" has to stay the Windows app.

   ```bash
   V=$(node -p 'JSON.parse(require("fs").readFileSync("out/course-data.json")).version')
   gh release create "course-data-$V" "out/course-data-$V.tar" --target main --latest=false \
     --title "Map data $V" --notes "Data for the builds of the app, not a program. Sources and licences are in LICENCES.txt inside."
   ```

4. Take the manifest over and check the upload by a real download:

   ```bash
   cp out/course-data.json frontend/map-corridors/course-data.json
   node scripts/fetch-course-data.mjs
   ```

   If this version is already unpacked here, nothing is downloaded and the upload is not
   checked. Compare it then:
   `gh release download "course-data-$V" -O - | sha256sum` with `sha256` of the manifest.

5. Only now open the pull request with the manifest. Before the upload its checks fail.

6. After the merge **deploy the web by hand** (skill `web-deploy`); nothing does it for you.
   Windows gets the data with the release that the merge starts.

Keep the releases that a published version of the app was built from: without its archive an
old commit can no longer be built.

## Rules of the lines

Changed 2027-01-01 after a review of legs that jumped aside, ran to the end of a double track
and back, or found no way along a river. The constants are at the top of `build_network.py`.

| Layer | Classes | What gets in |
|---|---|---|
| `road` | 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 unclassified, 6 residential and living street, 7 slip road | all of them, in tunnels too, with their numbers |
| `lane` | 0 | `highway=track` |
| `rail` | 0 rail, 1 narrow gauge, 2 link | without sidings, yards and spurs; tunnels up to 300 m |
| `water` | 0 river, 1 canal, 2 stream | culverts and tunnels up to 100 m |
| `power` | 0 = 220 kV and more, 1 = 110 kV, 2 = no `voltage` tag, 3 link | nothing under 110 kV |

- **Numbers of roads** (`road_numbers`): `D7` is `7`, several are joined as `7;16`, `III/143` is
  `143`, and `22-023` is `22`, because that is the number of a bridge on the road 22. `38H` stays
  another road than `38`. Pieces are joined into one edge only when class and numbers agree.
- **Power**: the highest voltage of the tag counts (`110000;22000` is 110 kV). One that cannot be
  read (`low`, `0`) is left out and printed.
- **Links of power lines** (`power_links`): lines end at the portals of a substation, each on its
  own. An end is joined to the nearest line within 300 m when both places are in one
  `power=substation` or at most 25 m from it, and the lines do not meet within 1 km anyway;
  without a substation only over 25 m. **Distance alone made false links**: of 871 ends with
  another line within 300 m, 97 had no substation in common with it, and the longest gaps led to
  a line that only passes by (17.30413 E 49.57109 N, 265 m, back at 175 degrees).
- **Links of tracks** (`rail_links`): from every junction and end to each other track within 12 m,
  unless it is at most 30 m away along the tracks. Only between tracks on one level (`layer`,
  `bridge`, `tunnel`) that differ by at most 15 degrees in direction, so a line on a bridge is
  never joined to the one below.
- **Tunnels and culverts** (`short_tunnels`): pieces that touch are measured together, from end to
  end. Any `tunnel` but `no` counts, and for water also `covered=yes` and
  `location=underground`.
- **Rail beside the line** is left out, except a siding with `usage=main` or `branch`: that is the
  line itself inside a station (`RUNNING_LINE`). A crossover stays since 2027-01-01.
- A line that is in the map twice is one edge. A line that turns back keeps its turn when it is
  simplified, and a loop under 5 m is left out.

A line that still ends in the middle is mostly not a fault of the rules: look in OpenStreetMap
whether it goes on there at all. Of 12 real holes of railways under 300 m, 9 were an end of the
track, an abandoned piece, a turntable or a line being rebuilt (2026-12-31).

Known and left as they are:

- Long tunnels of roads are in (43 pieces over 300 m, the longest Panenská on D8, 2.2 km).
- Roads and railways under construction are not in.
- Private and forbidden roads are in: from the air they look like any other.
- Squares drawn as an outline (`area=yes`, 154) are in, because most of them hold the roads at
  their sides together.
- Bays and bars inside substations are in, so a way can go in on one line and out on another.
- At 15.207 E 49.596 N a road runs so exactly under a motorway that the two share 4 places.

Measured on `2026-12-30-59d5bf77` against `2026-12-30-f3c46099`, the build before, made of the
same map of 2026-10-27 (separate pieces are what no way leads between):

| Layer | MB | Edges | km | Separate pieces | In the largest piece | Dead ends |
|---|---|---|---|---|---|---|
| `road` | 5.04, now 5.24 | 563,179, now 563,723 | 119,933, now 119,931 | 1,184, the same | 99 % | 107,709, the same |
| `lane` | 6.74, now 6.73 | 553,950, now 553,673 | 177,013, now 177,009 | 90,426, the same | 1 % | 325,333, now 325,345 |
| `rail` | 0.20, now 0.26 | 3,412, now 19,494 | 11,906, now 12,091 | 241, now 156 | 91 %, now 94 % | 890, now 556 |
| `water` | 4.59, now 4.39 | 305,848, now 264,250 | 110,062, now 110,782 | 53,307, now 9,365 | 15 %, now 73 % | 211,634, now 119,605 |
| `power` | 0.13, now 0.10 | 11,097, now 9,319 | 16,205, now 13,424 | 852, now 46 | 60 %, now 98 % | 4,018, now 1,840 |

The build printed: 206 of 303 tunnels of railways and 50,872 of 60,261 culverts kept, 5,507 links
of tracks (31 km), 403 links of power lines (14 km, 36 of them without a substation), 10,443
substations, two voltages it could not read.

## Format of the tiles

`index.json` says `"format": 2`, and `NETWORK_FORMAT` in `scripts/fetch-course-data.mjs` and
`TILE_FORMAT` of the app have to agree with it. The bytes are described at the top of
`build_network.py`. New in 2 (2027-01-01): each tile begins with the sets of road numbers, and an
edge of a tile that has any says which one it carries. Tiles of other layers begin with a 0.
The app reads one format only, and it is always published with its own data.

## Before the upload

A build or a dev server on this machine can use the archive before anybody else has it. The
manifest goes first: the archive is compared with the one in the repository, and with the old
one it is refused (`not the one the manifest names`).

```bash
V=$(node -p 'JSON.parse(require("fs").readFileSync("out/course-data.json")).version')
cp out/course-data.json frontend/map-corridors/course-data.json
node scripts/fetch-course-data.mjs --archive "out/course-data-$V.tar"
```

Do not push that manifest before step 3: every other build would look for an archive that is
not there. Back to the published data: `git checkout -- frontend/map-corridors/course-data.json`.

## Complete enough for a release

Without `airfields.json` the search of airfields only says that the list did not load, without
the border of the country (`covered` in `airspace.json`) the app only says that it does not know
where its airspace ends, and tiles of another format than the app reads only look like a map that
did not load. No build would show any of it, so the check asks for all three (2027-01-01). One
version is exempt, the one published before: `INCOMPLETE_VERSION` in
`scripts/fetch-course-data.mjs`, `2026-12-30-f3c46099`, whose tiles are of format 1. With it
everything but the ways along lines can be tested.

| Where | With that version |
|---|---|
| a build on a computer, `test.yml`, `build-web.yml`, `e2e.yml`, a preview of the web | passes and prints what is missing |
| `deploy-web.sh live` and a Windows release (tag `desktop-v…`) | stops before the build: `fetch-course-data.mjs --release` |

So a branch can be tested before new data are uploaded, and nothing reaches users without them.
When the manifest names a later version the exemption has nothing to apply to; delete the
constant and the tests that name it.

## How far the airspace reaches

openAIP gives the areas of one country. A place abroad without any looks the same as one that
has none, so a course across the border looked free of prohibited areas (2027-01-01).
`build_outline.py` adds the border to `airspace.json` as `covered`: one closed ring of
`[longitude, latitude]`, from the relation `boundary=administrative`, `admin_level=2` with the
given `ISO3166-1` code in the same extract the network is made of.

- Simplified to 50 m (`TOLERANCE_M`), the greatest distance is printed at the end. The Czech
  border is 125,669 places in the map and 5,173 in the file: 100 kB, 34 kB over the network.
  A leg nearer to the border than that can be told wrong.
- It stops for a border that is not exactly one ring (an exclave, a piece missing in the map).
- The areas and everything else in the file stay byte for byte, so the border can be added
  to an `airspace.json` from an older archive without asking openAIP again.
- In the app: `leaves(line, ring)` of `@airq/shared-route-network`. A file without `covered`
  still loads; the app then says that it does not know where the data end.

## Messages

| Message | What it means |
|---|---|
| `have not been published yet` | the manifest names no version (`"version": null`); steps 1 to 4 |
| `is not on GitHub` | the manifest was committed before the upload, or the release was deleted |
| `not the one the manifest names` | with `--archive`: the new manifest was not copied first, see above. Otherwise the asset was replaced or damaged. Do not change the checksum to make it pass; find out why |
| `could not be downloaded` | the network; run the build again |
| `airfields.json: missing`, `airspace.json: no border of the country` | the data were made without `build_airfields.py` or `build_outline.py`, see "Complete enough for a release" |
| `index.json: the tiles are of format …` | the network was made by an older `build_network.py`; make it again |
| `REFUSING TO RELEASE` | the manifest still names the version before; steps 1 to 5 |
| `is damaged` | the manifest was edited by hand |

A half download or two builds at once cannot leave broken data: the directory gets its name
only when everything in it has been checked. A damaged one is replaced by the next build. Old
versions in `.course-data/` are never shipped and may be deleted, like leftovers named
`.unpacking-…` of a killed build.

## Airfields

`airfields.json` is one list for the search by name or code (2026-12-31). About 250 entries and
21 kB, sorted by name: `{ name, also?, code?, kind, at }`. The rules are at the top of
`build_airfields.py`, their tests in `test_build_airfields.py`:

| Kind | Tags of OpenStreetMap |
|---|---|
| `airport` | `aerodrome` or `aerodrome:type` = `international`, also when it is partly military |
| `military` | `military=*` or `landuse=military` |
| `airfield` | another one with an ICAO code (`icao`, four letters) |
| `ultralight` | a code of the national register only (`local_ref`, six letters) |
| `strip` | `aeroway=aerodrome` without any code: private, for an emergency, or its code is not mapped |

Left out: closed ones (`closed`, `disused` or `abandoned` = `yes`, or a prefix such as
`disused:aeroway`), heliports, `aeroway=airstrip` without a code (mostly for spraying crops),
and those whose name does not say where they are. A wrong or missing airfield is corrected
in OpenStreetMap, not here; it comes with the next refresh. So does a usual name the map
does not have as `alt_name`: LKPR is not found by "Ruzyně", nor LKMT by "Mošnov".

A heliport called "Letiště …" is still one: LKUHRA is the heliport LKUH of the VFR manual and
has no runway; the airfield of Uherské Hradiště is Kunovice, LKKU. Checked 2026-12-31: neither
of the two `aeroway=heliport` of the country has a runway inside, so there is no rule for one.

In the app: `readAirfields(read)` and `findAirfields(airfields, query, limit)` of
`@airq/shared-route-network`, and the hook `useAirfields()` in `src/drawing/`, which says
whether the list is loading or why it did not come. Data made before 2026-12-31 have no such
file, and the list then fails as `missing`.

## In the app

- `import.meta.env.COURSE_DATA_URL` is the address of the shipped version, without a slash at
  its end, and `import.meta.env.COURSE_DATA_VERSION` its name. The plugin sets both; under
  Vitest, which has its own configuration, they are undefined. To move the data to another
  host change `courseDataUrl` in `courseDataPlugin.ts`.
- A file that is not there is a real 404 on the web, in the Windows app, on the dev server
  and in `vite preview`. The web rules name each shipped file
  (`scripts/hosting-config.mjs`), so a 404 is never cached.
- The ways of a leg are searched in a Web Worker (`src/drawing/legSearch.worker.ts`, started by
  `remoteSearcher.ts`): a leg of 300 km takes seconds and the page has to stay usable. The
  worker reads the data by itself, from the full address of the data. When it cannot start, and
  in tests, the same search runs in the page. `scripts/check-web-bundle.mjs` fails when the
  bundle has no worker. The corridors under the drawing have a worker of their own
  (`src/drawing/corridors/corridors.worker.ts`), with the computation of "Použít trať"
  (`src/routeImport/courseOfDrawing.ts`) and no other.
- A request without a single byte for 20 s is given up as if there were no network; one that
  is slow but moving is not (`courseDataReader`).
- `pnpm dev` does not download. Without the data everything but drawing works and the
  terminal says what to run.
- Names of layers must not contain words that `scripts/check-web-bundle.mjs` refuses; hence
  `lane` and not `track`.

## Licences

`LICENCES.txt` travels with the data and the app shows it under the airspace button.
OpenStreetMap (also the border inside `airspace.json`): ODbL, credit visible in the app with a link, on the print without it.
openAIP: CC BY-NC 4.0, credit visible, **no commercial use**, so the app has to stay free. The
airspace is a help for preparing a course, never a replacement of the AIP and NOTAM.
