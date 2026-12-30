# Turning-point photographs are a true/false task, not a measurement

**Status:** domain rule, not a defect report. Written 2026-09-10 after this was
nearly "fixed" as a data defect during the MZB 2026 corridor investigation
([`CORRIDOR_TP_SKIP.md`](./CORRIDOR_TP_SKIP.md)).

**Source:** FAI GAC Rally Flying Rules 2025, **A 3.4 Observation Test** —
A 3.4.3(a) and A 3.4.4.

---

## The rule

A rally competition hands the crew two kinds of photograph, and they work in
opposite directions.

**Turning-point photographs** (A 3.4.3a: min 11, max 17). Some show the real
turning point; some show a feature that is **not within 1.0 NM** of it
(A 3.4.4). The crew decides *correct* or *incorrect* for each and marks a box.
That decision is the task.

**En-route photographs** (A 3.4.3b: min 15, max 20). A ringed target within
300 m of track. The crew locates it and marks its position on the map. These
are the ones scored by distance.

| | TP photographs | En-route photographs |
|---|---|---|
| What the crew does | decides **correct / incorrect** | **locates** the target |
| Scored by distance? | **No** | Yes |
| Correct label | **slot position** (SP, TP1…TPn, FP) | route-ordered answer-sheet letter |
| What its GPS means | nothing — see below | the position being matched |

## Why a TP photograph's EXIF position is meaningless

An *incorrect* TP photograph is deliberately a picture of somewhere else, so its
EXIF position is **expected** to be far from the turning point it is filed
under — and it is often a real feature from elsewhere on the same course.

Measured in the MZB 2026 set (nine photographs, `sp`/`tp1`…`tp7`/`fp`):

| Photo | Distance to its nominal waypoint | Note |
|---|---|---|
| `tp1.JPG` | **16.52 NM** from TP 1 | 0.57 NM from **TP 5**, shot 13 s before `tp5.JPG` |
| `tp7.JPG` | **3.04 NM** from TP 7 | 1.13 NM from FP |
| `tp2`–`tp6`, `fp` | 0.18–0.60 NM | consistent with correct photographs |
| `sp.JPG` | no GPS in EXIF | — |

Two incorrect photographs in a set of nine is the task working exactly as
designed. Reading those distances as a data-entry mistake is the error this
document exists to prevent.

## Consequences for this repository

- **Never GPS-validate a TP photograph** against its waypoint, warn that one
  "looks wrong", or reorder TP photographs by proximity. Any of those hands the
  crew the answer and destroys the observation task.
- The positional `SP / TP1…TPn / FP` labelling in
  `frontend/photo-helper/src/utils/imageProcessing.ts` is **deliberate**: the
  label is the *claim* the crew must verify, not a measurement. The same
  reasoning is why `computeSheetLabels` (`frontend/photo-helper/src/utils/sheetLabels.ts`)
  leaves turning-point sheets positional while the letters of the map win for
  en-route photos.
- **Never split TP photographs into sets by position** either (2026-12-29,
  LMC-N02). "Set 2 starts at TP 4" used to project them onto the route like
  en-route photos, so a false photo for TP 1 taken near TP 5 was printed on the
  second sheet. They go by the point they are *filed under*, which is their name:
  `sp`, `tp4`, `TP 4`, `TP4 (2).jpg`. The name is the claim the crew checks, so
  using it gives nothing away.
- **A name that does not tell the point gets no set.** The editor then fills the
  sheets in its normal order, and the map tells the user how many such photos
  there are. That message speaks about names only. It must not say, or hint, that
  a photo does not look like its point or was taken elsewhere.
- **The name chooses the set; the order inside it is the user's.** Labels go by slot
  position. A photo that the map adds or moves to a page comes at the place of the point
  it is filed under (`addFromMap` in `photo-helper/src/utils/mapWaiting.ts`, 2026-12-30):
  added at the end, it was printed as FP although the finish was before it. **The order of
  the file names is not the order of the route:** `fp` comes before `sp`, and a finish
  picked later shifted every label on the page. Photos already on the page never change
  their order, and once the user has sorted them against the route the new one goes to the
  end. So does one whose name says no point; that is a guess, so the user confirms it
  before the PDF, and the manual must not promise that there is nothing to check.
- **Before the PDF the editor compares each label with the name** (`findOtherPoints` in
  `photo-helper/src/utils/findLabelProblems.ts`, 2026-12-30): `TP4` printed as TP5 is
  asked about. It says what the name says and nothing about the picture or the place.

## What the code guarantees

`frontend/shared-route-core/src/setSplit/filedWaypoint.ts` reads the point from the
name, strictly: the letters and the number of a waypoint of this route, with at
most a copy number or a description without digits. `TP 4-5`, `TP4_2`, `IMG_4` or
`TP4` on a course that has only `CP 4` say nothing. `partitionPicksBySet.ts` is
the only place that decides a set; the file for the editor, the list and the
count all come from it. `buildMapPicks` sends the same answer as `point`, with or without
a split, and the label to be printed there as `pointLabel`. Guarded by `filedWaypoint.test.ts`,
`partitionPicksBySet.test.ts`, `mapPicksWriter.test.ts` and
`photoListPanelSets.test.tsx`.

`frontend/shared-route-core/src/corridors/measurableMarkers.ts` holds the rule.
The map (`frontend/map-corridors/src/courseMatches/useCourseMatches.ts`) filters
through it before all three photo-marker seams — the corridor
match, the distance, and the "from TP" derivation — so a `pick-turning` marker
gets no entry in any of them, and the answer sheet renders blank cells rather
than a number.

Guarded by two test files, deliberately at two levels:

- `__tests__/measurableMarkers.test.ts` — the predicate and its interaction
  with the real matcher.
- `__tests__/appExcludesTurningPhotos.test.tsx` — the **seam**: it renders App
  and asserts the map never receives a distance entry for a turning-point
  photo. Verified to fail when the filter is removed from App, which the unit
  tests alone did not.

Still NOT guaranteed, stated plainly so the next reader inherits the
uncertainty rather than a false belief:

- Nothing stops a turning-point photo from being **given a letter** in the
  first place; the label picker is hidden for rejected photos only. It simply produces empty
  cells now instead of a misleading number.
  Since 2026-12-29 the Photo Editor lists such a photo before the PDF when it lies on a
  **track** sheet (it was placed there before the change of category). The rule is shared:
  `isMeasuredPhotoFlag` in `frontend/shared-handoff/src/guards.ts`.

Rejected photos, changed 2026-12-29 (the owner decided; before that they kept
their letter and their line in the answer sheet):

- **Rejecting a photo releases its letter.** It has no line in the answer sheet and
  the letter is free for another photo. In a comparison, a winner without a letter
  takes over the letter of the losers when exactly one was released; with two the app
  does not guess. A winner that ends as a turning-point photo takes none, because it is
  not measured: the letter is only released (2026-12-29). All of it lives in
  `frontend/shared-route-core/src/photoLabels/photoLabels.ts`.
- A session saved before that may still hold a letter on a rejected photo. It is
  ignored, not deleted, and comes back with the photo only when no other photo has
  taken it.
- A rejected photo is still **measured** (matched to a leg), as before, but without
  a letter the numbers are not printed anywhere.

## Related

- [`CORRIDOR_TP_SKIP.md`](./CORRIDOR_TP_SKIP.md) — the corridor investigation
  during which this rule was nearly violated.
- `frontend/shared-route-core/src/corridors/matchPoints.ts` — en-route photo → leg
  attribution, and why `coveredLegs` is a tie-break rather than an exclusion.
