# Corridor bug — a turning point is skipped and two non-consecutive TPs are joined

**Status:** diagnosed 2026-09-06 *without* a failing file; **root cause confirmed
against the real failing file 2026-09-09** — see the update immediately below,
which re-ranks the causes and invalidates one of the fix sketches.
**Fix handover:** [issue #117](https://github.com/lbehounek/AirQ-Competition-Helpers/issues/117)
carries the implementation brief as a numbered, checkable list (F1-F8).
**Reported symptom:** "sometimes one TP is skipped, and two non-consecutive TPs
are connected by a corridor." No failing KML was available at the time, so every
cause below was reproduced by constructing input and running the real pipeline.
One has since arrived and is committed as
`frontend/shared-route-core/__tests__/fixtures/MZB_2026_RED.kml`.

All line numbers refer to `main` at `d072a93`. Function names are the stable
anchor; prefer them if the file has moved on.

**Answer to the question that prompted this:** yes, scenic routes really are more
exposed, but not because of the `SC` points. They are ignored correctly, and
`RED_SC.kml` produces a perfect result. A scenic course simply has 3–4× more
waypoints and therefore much shorter hops between them, and it loops back on
itself around landmarks. Those two properties are what trip causes A and B below.

---

## UPDATE 2026-09-09 — the failing file arrived, and it re-ranks everything below

Everything after this section was written **without a failing KML**; every cause
was reproduced by constructing input. The real course files from the **MZB 2026
rally** have since been obtained (`RED.kml`, now committed as
`frontend/shared-route-core/__tests__/fixtures/MZB_2026_RED.kml`) and they
reproduce the report exactly. Read this section first — it changes the ranking,
and it invalidates one of the fix sketches.

### What the real file actually does

The course has SP, TP 1…TP 7, FP. **Five of its eight legs are drawn as dashed
lines**: not one continuous LineString, but 13 separate 2-point LineStrings laid
end-to-gap-to-end along the leg.

| Leg | Drawn as | Dash | Outcome before the fix |
|---|---|---|---|
| SP→TP 1 | solid, 11 110 m | — | correct |
| TP 1→TP 2 | 13 dashes | 1267 m | **no corridor** |
| TP 2→TP 3 | 13 dashes | 524 m | **no corridor** |
| TP 3→TP 4 | solid, 17 499 m | — | correct |
| TP 4→TP 5 | 13 dashes | **387 m** | **geometry deleted** |
| TP 5→TP 6 | 13 dashes | **308 m** | **geometry deleted** |
| TP 6→TP 7 | solid, 21 901 m | — | correct |
| TP 7→FP | 13 dashes | 306 m | **geometry deleted** |

### The causal chain, measured end to end

1. `isDashedConnectorLine` (`segments.ts:23`) drops every 2-point LineString
   under 500 m. The TP 4→TP 5 and TP 5→TP 6 dashes are 387 m and 308 m, so
   **100 % of both legs' geometry is deleted**.
2. `buildContinuousTrackWithSources` welds the survivors together: seg#27 (ends
   72 m from TP 4) straight to seg#54 (starts 71 m from TP 6), an **11 605 m gap
   chord**.
3. TP 5 now has **no track within 7 730 m**. Its label snaps onto that chord,
   landing **6 437 m** from its true position.
4. The TP 4 gate and the TP 5 / TP 6 snap points all land on that *single* chord
   segment, so `isSpanOnMain` takes its `fromIdx === toIdx` early return — F1,
   the branch that never consults `gapAfterIndex` — and approves corridors along
   it.
5. Two 2-vertex legs are drawn straight from TP 4 to TP 6 with a phantom TP 5 on
   the line. **That is the reported picture.**

Confirmed by running the unmodified pipeline against a repaired copy of the same
file with the dash runs spliced back together:

```
AS SHIPPED   55 vertices, 25 gap chords, 106.90 km, 5/8 legs, TP 5 6437 m off
REPAIRED      9 vertices,  0 gap chords, 120.31 km, 8/8 legs, TP 5   74 m off
```

The 13.41 km difference (−11.2 %) is the **"wrong measurement"** half of the
report: the app substituted an 11.6 km straight chord for the real ~17 km
TP 4→TP 5→TP 6 path and dropped TP 7→FP entirely.

### Two corrections to the fix list below

1. **F7 was ranked last ("most invasive, do it last"). It is cause #1.** And its
   sketched heuristic — *"a genuine short hop shares an endpoint with its
   neighbours"* — **would not have fixed this file**: these dashes deliberately
   do **not** share endpoints; they are separated by a gap equal to the dash
   length. The real discriminator is *repetition*: a run of ≥ 3 consecutive short
   lines of near-equal length, each continuing the previous one's heading across
   a gap no wider than a few dash lengths. On this file that separates the five
   dashed legs from the two genuine 200 m decorations near FP with no tuning.
2. **Dash length is not the only problem.** TP 1→TP 2 (1267 m dashes) and
   TP 2→TP 3 (524 m dashes) are *kept* by the 500 m filter and still produce **no
   corridor at all**, because every inter-dash space becomes a `gapAfterIndex`
   chord. Any dashed leg breaks, at any dash length. A fix confined to the
   threshold would have repaired two legs of five.

Net: the map was wrong in **5 of 8 legs**, and every part of it failed silently —
which is the whole argument for F3.

### A separate defect the same data exposed

Photo-to-turning-point attribution was wrong for **6 of 18** en-route photos, by
up to 25.9 km, and this is **not** downstream of the shredded track. In
`matchPoints.ts` the `coveredLegs` set was applied as a *hard exclusion*: a photo
falling outside its own leg's 300 m corridor was barred from that leg and
attached to the nearest leg that happened to have no corridor. Two of the six
(s2,7 and s2,9) sit on the solid, undamaged TP 6→TP 7 leg, 42 m and 52 m outside
its corridor; their misattribution is byte-identical on a repaired track.

Worth knowing for anyone re-testing: repairing the track *alone* made attribution
**worse**, 11 of 18 wrong, because with all legs covered every photo outside its
corridor was excluded from its own leg and dumped on the single remaining
uncovered one. A second bug fed this: the SP leg's corridor name was hardcoded
`` `${spAfterNm}NM-after-SP→TP1` `` — literal `TP1`, no space — while every other
leg used the KML's own name (`TP 1` here), so the SP leg's key never matched the
route and it was permanently treated as uncovered.

### Update 2026-12-29: legs are the drawn track, not straight lines

The attribution still measured to the straight line between two turning points.
On a curved leg after a sharp turn that is the wrong leg: in `RF_RED.kml` the arc
CP 13 → CP 14 runs up to 2.25 km from its straight line, and photos on its first
1.8 km were given to CP 12 (LMC-N01). `legTracks.ts` now cuts the drawn track into
one piece per leg and `matchPoints.ts` measures to that.

- **The order and direction of the lines in the file do not matter.** Every leg
  looks for its own way along the lines, forwards or backwards, for the whole route
  at once, so a course that crosses itself keeps its legs apart. The first version
  cut the lines as stored; a line drawn from its far end became a part of the next
  leg and 111 of 382 points of `BLUE.kml` got a wrong turning point.
- **A leg that is not really drawn stays a straight line:** more than half of it is
  missing, or its way would run along lines of another leg. A line that belongs to
  no leg (a diversion, a border) is left out.
- **Dashes** up to 2 km are joined whatever their order and direction
  (`linkDashes` in `segments.ts`). Lost dashes moved TP 5 of `MZB_2026_RED.kml` by
  7.7 km when its lines were drawn backwards.
- **A corridor decides about the photos inside it.** Inside two corridors the nearer
  track wins. A leg takes a photo out of a corridor only when it has no corridor
  itself (dashed, or one that could not be built) **and** may hold photos there: in
  the first 5 NM (or 1 NM, by the option) after SP and 1 NM after a turning point
  (0.5 NM in precision) it never does. By the rule, not by the gate drawn on a leg
  too short for it.
- **The same rule outside the corridors.** The nearest leg wins, unless its nearest
  point lies in its own stretch without photos and another leg may hold the photo:
  the photo is beside the part of that leg where photos are allowed, on the right side
  and not further than a corridor reaches (300 m, in precision 100 m to the left).
  Without such a leg the nearest one stays. Before, a dashed last leg crossing the
  first one 2 NM after SP lost its photos to SP. It also covers a corridor in the wrong
  place, built over the first miles of a line drawn backwards: there a leg without a
  corridor that may hold the photo wins. In our course files this moved only points
  within 300 m of the end of a dashed leg in `MZB_2026_RED.kml` (66 of 33,332) and
  `BLUE.kml` (8 of 35,412), from the next leg, which may hold no photos in its first
  mile, back to the dashed leg.
- **Very many lines in the file.** The search for the ways no longer compares every end
  of a line with every other one (`waySearch.ts`, `pointGrid.ts`), and the dashes are
  joined with the same grid. 800 lines beside the course take 0.3 s instead of 3.4 s,
  a course in 1950 two-point pieces 0.3 s instead of 5.4 s. From 300 lines on, those
  far from the route are left out. When the search would still look at more than 5
  million jumps (thousands of lines over each other), it gives up: all legs are straight
  lines and the map shows the warning `tooManyLines`.
- **Crossings of a gate with the track** are calculated in `trackLookup.ts`. Turf's
  `lineIntersect` missed some that lie in a vertex: FP of `RF_RED.kml` and
  `RF_2_RED.kml` was reported as having no gate, and with the lines of `RF_RED.kml` in
  another order the finish moved by 308 m.
- **Known zone where two legs meet:** after a sharp turn the next leg runs back
  through the end of the previous corridor, up to about 520 m in the shipped
  files. Photos there belong to the previous corridor, as before: they lie inside
  it, and the next leg may not hold photos in its first mile.
- **One attribution for everything.** `courseMatcher.ts` builds the matcher from the
  stored route; the answer sheet prints its result and the split into sets follows
  it. Before, the split looked only for the nearest leg and near the break sent a
  photo printed "from CP 12" to the sheet starting at CP 13.
- The printed distance did not change its meaning: a **straight line** from the
  turning point at the start of the leg to the photo, not a distance along the
  track.

Corridors are still built from the lines as stored, so a course with lines drawn
backwards has fewer of them, and the map says which are missing.

Guarded by `noPhotoStretch.test.ts`, `manyLines.test.ts`, `trackLookup.test.ts`,
`legTracks.test.ts`, `courseLineOrder.test.ts` (every line reversed, all
reversed, shuffled) and `setFollowsAnswerSheet.test.ts` on every course file in the
repository.

### Not usable as ground truth

`Vzdálenosti.pdf` shipped with the competition data is **the app's own output**,
not an independent distance table: running the real pipeline over the real photo
positions reproduces all 18 of its rows to 0.01 NM, including the wrong ones. It
carries the defect and cannot be used to check a fix.


## How the pipeline works

Recorded here so the next person does not have to re-derive it.

The files below are in `frontend/shared-route-core/src/`, unless a line says otherwise.

**Parsing.** `parseTextToGeoJSON` (`frontend/map-corridors/src/parsers/detect.ts`) reads
the XML and `parsers/xmlToGeoJSON.ts` hands it to `@tmcw/togeojson`, picking KML or GPX by root element and falling back to the
file extension. Everything downstream is GeoJSON, so KML and GPX share one path.

**Geometry classification** (`corridors/segments.ts`):

| Shape | Treated as |
|---|---|
| 3-coordinate LineString | gate candidate, never track |
| 2-point LineString shorter than 500 m | dashed connector, dropped from the main track |
| anything else | main track, concatenated in order |

`buildContinuousTrackWithSources` returns the welded `track` plus `sourceSegIdx`,
`gapAfterIndex` (true where it welded across a discontinuity) and
`mainSegmentIndexSet`.

**Turning point detection** happens in two independent steps, and both are
fragile.

1. *Name.* `findNamedPoints` (`preciseCorridor.ts:99`) keeps Points named `SP`,
   `FP`, and anything matching `/^(TP|CP)\s?\d+\b/i` (line 119). `SC nn` scenic
   points are deliberately not collected. The list is sorted by every digit in
   the name, via `parseInt(name.replace(/\D/g,''))`.
2. *Position.* The label Point in the KML is deliberately offset for
   readability, so it is not the turning point. `attachExact` picks the nearest
   gate candidate within `d2 <= 0.0004` raw squared degrees and intersects it
   with the track; that intersection is the exact turning point. With no
   qualifying gate it falls back to `nearestPointOnLine`.

**Corridors.** `generateSegmentedCorridors` (line 249) builds one leg per
consecutive pair: from the gate 1 NM after a turning point to the next turning
point (5 NM after SP for the first leg). A leg is therefore defined purely by
adjacency in the turning point list, which is why a single dropped or
mis-ordered entry produces exactly the reported symptom.

**Verified-good baseline.** Both shipped files are correct today:

| File | Waypoints | Result |
|---|---|---|
| `RED.kml` | SP, `TP 1`..`TP 5`, FP | 5 TPs, 6 gates, 6+6 corridor segments, monotonic |
| `RED_SC.kml` | SP, `SC 01`..`SC 14` interleaved with `TP1`..`TP5`, FP | same, correct |

`RED_SC.kml` carries 21 gate lines for its 21 waypoints, so scenic points do get
their own gates. That is what makes cause B and the ruled-out gate-stealing
mechanism structurally possible on scenic routes.

Note both naming styles are accepted, `TP 1` with a space and `TP1` without.

---

## Confirmed causes

Ranked by how likely they are to be what you actually hit. Each was reproduced
against the real code; an independent verifier re-built A, B and C from the
recipe and confirmed the symptom.

### A. Genuine short course legs are deleted as "dashed connectors"

**Severity: high. Most likely cause. Scenic-specific in practice.**

Any 2-point LineString under 500 m is dropped from the main track
(`segments.ts:23-26`). When one is a real piece of course, the concatenation
welds the survivors together with a straight chord and sets `gapAfterIndex`.

Two outcomes, both measured:

1. One short piece dropped → the corridor leg into the following turning point
   is silently omitted. Measured on both `RED` and real `RED_SC` geometry: 5 legs
   instead of 6, with `1NM-after-TP 3→TP 4` simply absent.
2. A *run* of short pieces dropped, so a turning point is no longer a vertex of
   any surviving segment → its exact point is dragged onto the chord (measured
   **14.7 km** off) and the corridor is drawn straight across the gap from TP1
   toward TP3, bypassing the real TP2 corner. This is the full reported symptom.

Outcome 2 is only possible because of a precise hole in `isSpanOnMain`
(`preciseCorridor.ts:176`): the `fromIdx === toIdx` early branch checks
`mainSegmentIndexSet` but **never consults `gapAfterIndex`**, so when both ends
of a leg land inside the same gap chord, the guard that exists to suppress
corridors across gaps returns true.

**Fix**

1. Close the hole. In the `fromIdx === toIdx` branch, reject when
   `gapAfterIndex[fromIdx]` is set, exactly as the multi-index loop does. This
   alone downgrades "two TPs joined" to an honest gap.
2. Make the dashed rule discriminating rather than flat. A decorative connector
   is an isolated short line whose endpoints touch nothing; a genuine short hop
   shares an endpoint with its neighbours. Endpoint adjacency within the 50 m
   tolerance already used in `buildContinuousTrackWithSources` would keep
   `RED.kml`'s two 200 m decorations excluded while keeping real hops.
3. Refuse to snap a waypoint into a gap. After snapping, if
   `gapAfterIndex[segmentIndex]` is set, the position is untrustworthy; surface
   it instead of silently using it. A 14.7 km displacement is currently invisible.

### B. The wrong gate intersection is chosen where the route passes near itself

**Severity: high. Also plausible on scenic routes, which loop around landmarks.**

A gate perpendicular reaches **926 m** to each side (measured: every 3-coordinate
line in both shipped files is exactly 926 m per half), so when another leg passes
within that, the gate crosses the track **twice**. `attachExact` then takes
`intersections.features[0]` (`preciseCorridor.ts:459`, with the gate-centre
filter `d2 > 0.0004` at line 449), which is turf's sweepline order and has no
relation to which crossing belongs to this turning point.

Measured: for TP 4 it took the crossing 109 m from the label and discarded the
correct one at 71 m. The exact point lands on the wrong leg, so
`nearestTrackIndex` and `snapPointToTrack` legitimately resolve to a segment on
that wrong leg, and then:

- `buildPreciseSlice` gets `start.segmentIndex > end.segmentIndex`, returns `[]`,
  and the leg `1NM-after-TP 3→TP 4` is **silently dropped**.
- The next leg starts 1 NM after TP **1**, passes `isSpanOnMain`, and draws a
  6-vertex corridor running TP1 → TP2 → TP3 → TP4 → TP5 while labelled
  `1NM-after-TP 4→TP 5`.

Observed output, six legs expected, five produced:

```
"5NM-after-SP→TP1"     5 verts  passes within: TP 1(140m) TP 2(271m) TP 3(199m) TP 4(169m)
"1NM-after-TP 1→TP 2"  3 verts
"1NM-after-TP 2→TP 3"  3 verts
"1NM-after-TP 4→TP 5"  6 verts  passes within: TP 1(123m) TP 2(271m) TP 3(199m) TP 4(300m) TP 5(300m)
"1NM-after-TP 5→FP"    2 verts
*** MISSING: "1NM-after-TP 3→TP 4" ***
```

**Fix**

1. Pick the intersection nearest to the label, not `features[0]`, and reject it
   beyond a sane distance (about 500 m), falling through to the existing
   `nearestPointOnLine` fallback. This alone restores the sixth leg.
2. Defence in depth: enforce monotonicity. SP, TP1..TPn, FP must resolve to
   non-decreasing track indices. Resolve in order and constrain each search to
   the sub-track after the previous waypoint. That structurally forbids a leg
   whose start precedes an earlier waypoint.
3. Never drop a leg silently. Both the empty-slice path and the `continue` in
   the leg loop discard a corridor with no signal; the map just shows a gap.

**Ruled out by measurement:** the missing `cos(latitude)` correction in
`nearestTrackIndex` is *not* the cause. Across 1680 waypoint resolutions the raw
and corrected metrics disagreed 19 times, and in all 19 the raw metric gave the
correct answer. The anisotropy is real (the `d2 <= 0.0004` filter is an ellipse
2.23 km north-south by 1.43 km east-west at 50°N, not the "~2 km" its comment
claims) but it is never the deciding step. Fix it for correctness, not as a fix
for this report.

### C. The turning point name is rejected or mis-sorted

**Severity: medium-high. Matches the "sometimes" intermittency best, since it
depends only on how one placemark was typed.**

*Mode A, dropped.* `/^(TP|CP)\s?\d+\b/i` rejects, silently:

```
TP-3   TP_3   TP.3   "TP  3" (double space — \s? matches at most one)
TP3A   TP 3B  (trailing \b cannot fire between a digit and a letter)
TP #3  OT 3   (Czech otočný bod)   PB 3   "SC TP 3"
```

Renaming exactly one middle TP in `RED.kml` to any of these gives:

```
legs: 5NM-after-SP→TP1 | 1NM-after-TP 1→TP 2 | 1NM-after-TP 2→TP 4 | ...
                                               ^^^^^^^^^^^^^^^^^^^ TP 3 skipped
```

and that merged leg passes **229 m** from the real TP 3, so it flies straight
through the turn. Gates drop 6 → 5.

Accepted variants, for contrast: `tp6`, `TP 06`, `TP 6 SC`, `TP 6 (scenic)`,
`TP 6 ` with trailing space.

*Mode B, mis-sorted.* The sort key concatenates every digit run, so `TP3 SC03`
becomes 303 and sorts to the end. Result: `1NM-after-TP 2→TP 4` (non-consecutive)
plus `1NM-after-TP3 SC03→FP` (the displaced TP wired to the finish), and the
`TP 5→…` leg vanishes because that span runs backward. Also affects `TP3/1`,
`TP 3-1`, `TP 3.1`.

This is the second, indirect way scenic routes are exposed: annotations like
`TP3 SC03` are exactly what an organiser adds on a scenic course.

**Fix**

1. Widen the pattern and take the sort key from the captured number, not a digit
   strip. Something like `/^(TP|CP)[\s\-_.\/#]*(\d+)(?:\D.*)?$/i`, sorting by the
   capture and then by suffix so `TP 3` < `TP 3A`. Whether to accept `OT`/`PB` is
   a product call: do Czech organiser files really use them?
2. De-duplicate the two identical sort blocks (lines 125-129 and 488-492) into
   one comparator. They are literal copies, and `buildPreciseCorridorsAndGates`
   pairs `named.tps[i]` with `tps[i]` positionally (line 523), so fixing one only
   would be a new alignment bug.
3. **Make the drop loud.** This is what turns "sometimes a TP is skipped" into
   something diagnosable. Collect Point names that matched neither SP/FP/SC nor
   the TP pattern and surface them ("2 placemarks were not recognised as turning
   points: 'TP-3', 'OT 4'"). Separately, before building leg *i*, assert that the
   numbers of `tps[i-1]` and `tps[i]` are consecutive and warn when they are not.

### D. The gate offset overshoots a short leg

**Severity: medium. Produces a dropped leg, not a merged one, so it is not the
reported symptom — but it is a real defect on the same code path.**

The gate sits a fixed 1 NM (1852 m) after each turning point, 5 NM after SP,
with no clamp against where the *next* waypoint is.

- One leg between 1800 m and 400 m: the gate lands past the next TP, both snap to
  the same segment index, and the leg becomes a two-point stub running
  **backwards**. All six legs still present, one of them nonsense.
- Two consecutive legs summing under 1 NM: `start.segmentIndex > end.segmentIndex`,
  the slice is empty, and **both** legs vanish. Four legs instead of six, with two
  TPs reached by no corridor at all.

The SP case is worse and more realistic: any first leg shorter than 5 NM does the
same thing.

**Fix:** clamp the walk to `min(offset, legLength - margin)` so a gate always
stays on the leg it belongs to, for both the SP and TP offsets. And never
silently drop a leg between consecutive TPs.

---

## Ruled out

Recorded so nobody re-investigates these.

- **Scenic gate stealing a turning point.** The mechanism is real: the
  `d2 <= 0.0004` window is 2.2 km north-south and can let a scenic gate win, and
  it can also disqualify the TP's *own* gate when the label is displaced far
  enough. But reproducing the reported symptom needed contrived input, and the
  verifier rated it contrived. Worth fixing as hygiene (measure in metres, select
  on the resulting intersection rather than the gate centre), not as the cause.
- **Gate/waypoint index desync.** Not reproducible, and the premise is false:
  `pointAtDistanceAlongTrack` declares `| null` but contains **no `return null`
  path**. It clamps to the last vertex. So the `if (spNmResult)` and
  `if (tpNmResult)` guards are always true and `gatePositions.length` is always
  `1 + tps.length`. Two cheap hardenings anyway: drop the lying `| null`, and
  guard `track.length < 2`, which today throws a TypeError via `track[-1]`.

---

## Unrelated bug found on the way

**GPX with multiple `<trkseg>` in one `<trk>` crashes the whole build.**
`@tmcw/togeojson` converts it to a `MultiLineString`; `extractAllSegments`
(`segments.ts:46`) only recognises `LineString`, so it returns zero segments
and `buildPreciseCorridorsAndGates` throws `coordinates must be an array of two
or more positions` out of turf. Nothing renders.

That is the normal shape emitted by any GPS that pauses recording, and by many
planners. Single-`<trkseg>` GPX, multiple `<trk>` elements, and `<rte>` all work
correctly, so this is specifically the multi-segment case.

**Fix:** handle `MultiLineString` in `extractAllSegments` by pushing one segment
per member line, in order (a two-line change, and it also makes KML
`<MultiGeometry>` work). Separately, have `buildPreciseCorridorsAndGates` return
an empty result with a diagnostic when `track.length < 2` instead of letting turf
throw something opaque.

---

## Suggested order of work

Tracked as F1-F8 in [issue #117](https://github.com/lbehounek/AirQ-Competition-Helpers/issues/117),
which restates each item with its acceptance test. The list below is the rationale
for the ordering.

1. **A.1** — the `isSpanOnMain` gap hole. One condition, turns the worst
   rendering into an honest gap.
2. **B.1** — nearest intersection instead of `features[0]`. Small, restores the
   missing leg in the repro.
3. **C.3 and B.3** — make dropped waypoints and dropped legs *loud*. Neither is a
   fix, but together they convert every remaining variant of this bug from
   "sometimes the map looks wrong" into a named warning. Highest diagnostic value
   per line changed.
4. **C.1/C.2** — widen the name pattern, fix the sort key, de-duplicate the
   comparator.
5. **D** — clamp the gate offset to its leg.
6. **GPX MultiLineString** — two lines, prevents a hard crash on common input.
7. **A.2** — discriminating dashed-connector rule. Most invasive; do it last and
   check `RED.kml` still excludes its two 200 m decorations.
8. Hygiene, not fixes: metres instead of raw degrees in the gate window,
   `cos(latitude)` in `nearestTrackIndex`, honest `pointAtDistanceAlongTrack`
   signature.

Every fix needs a regression test. The package has vitest with jsdom
(`pnpm --filter @airq/map-corridors test`), and 65 test files already.

## How to reproduce any of this locally

There is no fixture for these cases yet; each was built by mutating a shipped
file. The harness pattern:

```ts
import { parseTextToGeoJSON } from '../parsers/detect'
import { buildPreciseCorridorsAndGates, findNamedPoints } from '../corridors/preciseCorridor'

const kml = fs.readFileSync('RED.kml', 'utf8').replace('<name>TP 3</name>', '<name>TP-3</name>')
const gj = parseTextToGeoJSON(kml, 'probe.kml')
const built = buildPreciseCorridorsAndGates(gj)
console.log(built.leftSegments.map(s => s.properties?.segment))
```

The leg names in `properties.segment` are the fastest signal: a correct route
yields exactly `5NM-after-SP→TP1` followed by one `1NM-after-TP n→TP n+1` per
turning point and a final `→FP`. Anything naming a non-consecutive pair, or a
missing leg, is the bug.

`computeExactWaypoints` is **not** exported; go through
`buildPreciseCorridorsAndGates` and read its `exactPoints` instead.

## Related

- `doc/KML_PARSING.md` — the original as-built parsing reference. Still broadly
  accurate; it does not cover any of the failure modes above.
- `docs/TECH_DEBT.md` — for anything deferred out of the fix list.
