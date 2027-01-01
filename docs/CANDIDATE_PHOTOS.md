# Candidate Photos — design doc

Status: implementation in PR `feat/candidate-photos`. Doc is the single source
of truth for the contract; if implementation diverges, update the doc.

---

## Why

Today the photo-helper conflates two things:

- **Workspace** — the photos the user is considering.
- **Print layout** — the photos that will appear on the PDF.

Both live in the same 9-or-10-slot grid. Drop more than capacity and the user
gets an error. So they pre-cull mentally before dragging in, and any post-drop
"actually, let's try this other shot" requires deleting one slot photo before
adding the candidate. The actual competition workflow is the opposite:
shoot/collect 20–40 candidate photos, then cull to 9 (or 9+9) once you can see
edits applied.

The fix is a **candidate pool**: a slotless holding area, visually distinct
from the final grid, that participates in the same edit model but is not
printed.

## Decisions locked

| Decision | Choice | Why |
|---|---|---|
| Drop heuristic | Smart: `>= capacity → candidates`, `< capacity → slots` | No new prompt; today's small-drop UX preserved |
| Reject state | 3-state: `pick` / `neutral` / `reject` | User asked for it. Rejects stay visible but greyed; filter to hide |
| Compare view | Out of scope for v1 | User said deferrable |
| Post-export cleanup | Offer to delete unused candidates after successful PDF. Replaced on 2026-12-31 by "Delete all" in the header of the tray | Storage hygiene |
| Pool scope | Global per session (not per mode) | Simpler; mode-switching while culling is rare. v2 can split if needed |
| PR strategy | Single feature PR, draft | User asked |

## Out of scope for v1

- Side-by-side compare modal with synced zoom
- "Apply edit to all candidates" (apply-to-all stays slot-only)
- Auto-pick suggestions (sharpness/exposure scoring)
- Keyboard shortcuts (P/X/U)
- Cross-app candidate sharing with map-corridors

---

## Data model

### Type changes (`src/types/api.ts`)

```ts
export type CandidateFlag = 'pick' | 'neutral' | 'reject';

export interface ApiPhoto {
  // ...existing fields unchanged
  flag?: CandidateFlag;          // only meaningful while in candidates pool
}

export interface CandidatePool {
  photos: ApiPhoto[];            // unordered logically; preserves insert order
}

export interface ApiPhotoSession {
  // ...existing fields unchanged
  sets: { set1, set2 };
  candidates?: CandidatePool;    // NEW — optional for backward compat
  setsTrack?, setsTurning?       // unchanged
}
```

**Why optional `candidates`:** older sessions on disk don't have it. Code
that reads it does `session.candidates?.photos ?? []`. Code that writes it
always normalizes to `{ photos: [] }` so subsequent reads are stable.

**Why optional `flag`:** when a photo is in a slot, the flag is meaningless
(slot membership is the commitment). When promoted from tray → slot, flag is
cleared. When demoted from slot → tray, flag is set to `'pick'` (it was good
enough to slot once, so it's a strong candidate by default). A map photo (`pm-`)
gets `'pick-track'` or `'pick-turning'` by the sheet it leaves, so that it still
counts among the turning points missing on the sheet (see below).

**Why global, not per-mode:** the mode buckets (`setsTrack`, `setsTurning`)
exist so a mode switch preserves slot membership. Candidates are a workspace
concept — the user is choosing photos for *this competition*, not for a
specific mode. Splitting candidates per mode complicates the model and only
helps users who mid-cull switch from rally-track to turning-point on the same
batch, which is an edge case. Keep it simple.

### Persistence

`competitionService.ts` already touches `sets`, `setsTrack`, `setsTurning` in:

- `sanitizeSessionForStorage` — strip `blob:` URLs before write
- `saveNewPhotos` — write the files of photos not on disk yet
- `loadSessionPhotos` — rebuild `blob:` URLs on load

All three extend to handle `session.candidates` the same way. The candidate
photos use the same `photos/` directory in the competition folder — photo IDs
are unique across slots and candidates, so there's no collision.

The `photoCount` of the list of competitions is the *slot* count (what the user sees as
"ready to print") without "no photo" cells (since 2026-12-31): `countPhotosOnSheets` in
`competitions/src/indexStore.ts`, repeated in `desktop/lib/competitionsIndex.js`. Candidate count
is shown separately in the tray header.

---

## UI

### Tray placement

Above Set 1 in `AppApi.tsx`. Hidden when `candidates.photos.length === 0` so
existing UX is untouched for users who don't use the feature.

**On screen the tray is called "Nezařazené fotky" / "Unplaced photos"** and the sheets "List 1/2" /
"Sheet 1/2" for both kinds of photos (since 2026-12-31; before "Kandidáti", "Sada" and
"Stránka"). In the code, the stored files and this document they stay `candidates`, `set1` and
`set2`. It is not the "Neutrální" of the map: such a photo was not chosen and never gets here.

**Since 2026-12-31:** the X on a sheet returns a photo here with its edits; only the bin here
deletes, and undo brings the photo back. "Delete all" in the header (`DeleteAllCandidates.tsx`)
asks once, with the count and how many of the photos wait for the other kind of sheets, and is
one step for undo. "Place on sheets" (`utils/placeFromTray.ts`) fills the
free cells of the sheets on screen by the time the photos were taken (`utils/captureTime.ts`),
otherwise by name. Nothing is placed by itself after an upload. In a window of at least
900 x 700 the tray stays in sight while the sheets scroll, so a photo can be dragged to any row.

```
┌─ Candidates (23 total) ──────────────────────────────────── [collapse] ┐
│ Filter: [All ▼] · Sort: [Upload time ▼]                                 │
│   ★ Picks (8) · Neutral (12) · ✗ Rejects (3)                            │
│ [thumb][thumb][thumb][thumb][thumb][thumb][thumb][thumb][thumb] →       │
│ [thumb][thumb][thumb][thumb][thumb][thumb][thumb][thumb][thumb] →       │
└──────────────────────────────────────────────────────────────────────────┘

┌─ Set 1: SP – TP3 ────────────────────────────────────────────────────┐
│ [A][B][C][D][E][F][G][H][I]                                          │
└──────────────────────────────────────────────────────────────────────┘
```

### Thumb anatomy

- **Source-photo thumbnail**: a 320x240 JPEG (contain-fit, displayed
  centre-cropped with `object-fit: cover`) persisted at
  `competitions/{compId}/photos/thumbs/{photoId}.jpg` through
  `StorageInterface.savePhotoThumb` / `getPhotoThumb` (identical on OPFS and
  Electron). Generated lazily on first tray render from the photo's in-memory
  `blob:` URL, at most 2 generations in flight, cached in memory (≤ 400
  entries). Map-originated `pm-` photos reuse the 200x150 thumb map-corridors
  already wrote at import. Orchestration lives in
  `photo-helper/src/utils/candidateThumbs.ts`; synthesis is the shared
  `generateThumb` in `@airq/shared-storage`.
  **Adjustments (pan / zoom / brightness / white balance / circle) are NOT
  reflected in the tray** — the tray shows the source photo, the modal shows
  the edit. Thumb bytes are immutable per photo id (ids are minted per imported
  File; ADR-020 dedups re-imports), so a thumb is only ever deleted, never
  refreshed.
  States: skeleton while resolving → thumb, or the full-resolution source image
  as a fallback if generation fails, or an "Image unavailable" caption when the
  photo has no bytes at all (placeholder / lost file).
- Small flag badge: `★` (yellow), no badge (neutral), `✗` (red)
- Click → opens the same `PhotoEditorApi` modal as slot photos
- Buttons under it: to sheet 1, to sheet 2, to the other kind, delete
- Draggable, alone or with the other selected photos

### Filter

Click a pill (or use the dropdown) to filter the tray view:

| Filter | Shows |
|---|---|
| All (default) | Picks + Neutral; Rejects greyed (50% opacity) |
| Picks | Only `flag === 'pick'` |
| Neutral | Only `flag !== 'pick' && flag !== 'reject'` |
| Rejects | Only `flag === 'reject'` |
| Hide rejects | Picks + Neutral, no greyed rejects |

V1 ships **All** + **Hide rejects** toggle. Pill filters can come later if
the toggle isn't enough.

### Sort

V1: upload time only (filename as tiebreaker). User-defined drag-reorder
within the tray is a v1 stretch — implement if drag wiring is already in
place; otherwise defer.

---

## Drag/drop interactions

`dataTransfer` payload encodes source via a `kind` field:

```
application/x-airq-photo = JSON.stringify({ kind: 'slot', setKey, index, photoId, photoIds? })
                           or { kind: 'tray', photoId, photoIds? }
```

`photoIds` are several selected photos dragged by one of them. What a drop does and the hint shown
before it come from one function, `planDrop` in `utils/sheetDrop.ts`; the moves themselves are pure
functions in `utils/movePhotos.ts`.

| Source | Target | Effect |
|---|---|---|
| One photo, from anywhere | The **middle** of a photo | **Swap**, also between the two sheets. A photo replaced by an unplaced one becomes unplaced itself; a "no photo" cell only disappears |
| One photo | The **edge** (28 %) of a photo | Gets in before or after it. On a full sheet, or where it would not move, the edge swaps too |
| Several photos | Left or right half of a photo | Get in before or after it, together; when not all fit, nothing happens and the hint says so |
| Anything | A free cell | To the end of the sheet |
| Slot photos | Tray (any drop within tray container) | Off the sheet (category of the sheet for map photos, and `keptOff`) |
| Buttons to a sheet or to the other kind | Sheets with room | The first free cells, as many as fit |
| The same buttons | Full sheets | **Nothing moves**, a message says so. When the photo is on the sheets of the other kind already, it says that instead |

### Selecting several photos (2026-12-31)

Ctrl/Cmd + click, Shift + click for a range, the circle in the corner of a photo, "Select" in the
header of the tray for touch, Ctrl+Space and Shift+arrows by the keyboard. The tools
(`SelectionBar`) are at the bottom: to a sheet, off the sheets, to the other kind, swap two, delete
unplaced ones. Each is one edit, so one step for undo. `utils/photoSelection.ts` is the pure part,
`hooks/usePhotoSelection.ts` the state and `hooks/usePlacement.ts` the tools. A long press does
**not** select: on tablets it is how the browser begins to drag.

**Letters of the map after a swap:** without letters from the map labels follow the places. A
letter from the map belongs to its photo and goes with it, so a swap changes neither the map nor
the answer sheet printed there. Across sheets it counts as a decision of the user
(`settlePlacement`), as two moves by hand did: the split on the map does not move the photos back
until it changes for them.

### Adding files

Every way in (empty sheet, single slot, "Add photos", Candidates, drop anywhere,
paste, the Windows file window) ends in one function, `importFiles` in
`useCompetitionSystem`. The files are first checked (`photoImport/checkPhotoFiles.ts`),
then placed (`photoImport/placePhotos.ts`):

- As many photos as fit go to the aimed sheet, in rally turning points first set 1 and
  then set 2. **The rest goes to Candidates**, never away. A drop outside the sheets goes
  to Candidates as a whole, because no sheet was aimed at.
- The free places are counted when the photos are placed, not when they were dropped, so
  two quick drops cannot overfill a sheet.
- When track and turning points were switched while the files were being checked, they go
  to Candidates: the sheet they were meant for is not on screen any more.
- A photo that is already in the competition is left out only when the batch does not fit
  or goes to Candidates, and the message names it.
- **The PDF waits** while files are being checked and saved, and a line under its button says
  so. The sheet does not have them yet, so its last turning point would be printed as FP in
  place of the one being added (2026-12-29).

**The rules** are in `shared-storage/src/photoFileRules.ts`; the Windows app repeats them
in `desktop/lib/photoFiles.js` (it cannot import TypeScript), a test keeps the two equal.
JPG or PNG, up to 20 MB, not empty, and the picture must decode. A photo with a nonstandard
or missing type is recognised by its content. HEIC is refused with a hint how to get a JPG.

**The message** (`PhotoImportMessage`) says where the photos went ("9 na listu,
3 mezi nezařazenými") and names every refused file with the reason, at most five names per
reason and then a count. It stays until closed when something was refused. Nothing is
shown when everything went where it was aimed. No zone may filter files on its own
(`accept` or `maxFiles` of react-dropzone): what a zone filters out never reaches the
message (LPH-12, 2026-12-29).

---

## Map-pick auto-routing

Picks handed off from **map-corridors** already carry a discipline category in
their flag (`pick-track` / `pick-turning`, see the handoff `WireFlag`). On
**first import** `useMapPicksSync` routes them straight into the matching
discipline's sets instead of the candidate tray — the category the user already
chose on the map is honoured, so they don't re-sort everything by hand in the
editor.

Routing lives in the pure helper `routeImportedPickIntoSets`
(`utils/candidateTransitions.ts`); the hook wrapper is
`useCompetitionSystem.importPickToSets`.

**Fill policy — `set1 → set2 → tray`.** set1 fills to `getGridCapacity` first,
overflow spills into set2, and once both are full the photo stays in the
candidate tray (flag preserved) for manual placement. **Precision** discipline
is single-set, so set2 is skipped and overflow from set1 goes straight to the
tray. Its set1 takes 9 turning points, not 10 (`getGridCapacity`, LPH-25).

**Turning points that do not fit are announced.** Turning points are labelled by
their order and the last photo on the sheet is always FP. With ten picks for a
precision sheet of nine, the tenth waited in the tray without a word and TP8 was
printed as FP (2026-12-29). Rally did the same past 20 photos, and past 10 on the
page the user's split chose, where the numbers after the missing photo shift as
well. `findWaitingTurningPhotos` finds such photos: `pm-`, flagged `pick-turning`,
in the tray.

- **Message** while a turning-point page is full, in both modes: how many did not
  fit, where they wait, and that the last photo is printed as FP. It stays until
  dismissed or solved. After dismissing, it returns when another photo is left over
  and when the page is loaded again.
- **Question before a turning-point PDF** (`WaitingTurningDialog`: go back / export
  anyway), whenever such a photo waits, **also when a place is free**. Taking one
  photo off is the first step of putting the waiting one on, and in between the
  sheet would print with a wrong FP. A photo left out on purpose stops being asked
  about once its turning-point mark is removed on the map.
- The question also counts photos that still **lie on a track sheet** although the map
  has made them turning points (`mapNotMeasured`). The message does not: they did not
  fail to fit. Before the track PDF the same photos are in the list of labels.
- It also lists the opposite: map photos **on the turning-point sheet that the map does
  not mark as turning points** any more, because they are track photos now, not picked or
  deleted (2026-12-29). They would be printed as TPn. Only once a sync has read the map.
- And it counts photos **taken off a track sheet** that are turning points on the map
  now, should the sync fail to bring them over (their picture cannot be read).
- Last, it names photos the map sends that are **nowhere in the editor**, see "A picture that
  cannot be read" below.
- Photos the user added themselves are not counted: nobody said that they belong
  on the sheet.

**Track photos that are on no sheet are announced too** (2026-12-29,
`findWaitingTrackPhotos`, `WaitingTrackPhotos.tsx`). Their letters do not shift, but the
answer sheet has a line for a photo the crews never got, and the clean-up after the PDF
offered to delete it as unused.

- **Message** above the track sheets with the file names, until closed or solved.
- **Question before a track PDF**: photos in Candidates, photos still lying on a
  turning-point sheet although the map has made them track photos, and photos taken off
  such a sheet that the sync could not bring over. It comes before the question about
  labels, and its answer holds while that one is asked.
- **Not a photo the user put aside himself** from a track sheet. A candidate of a
  session from before 2026-12-29 does not say who put it there, so it is asked about;
  deleting it in Candidates ends that.

**A picture that cannot be read** (2026-12-30, `unreadablePicks` in `utils/mapWaiting.ts`).
The sync cannot import such a photo, and only the console said so. A photo the map sends that
is on no sheet of either mode, not in Candidates and not among the removed ones is now named
in the question before the PDF of its kind, with its name on the map
(`mapPicks[].filename`; a session from before does not have it until the next sync). There is
no message above the sheets. Every sync tries again, the one right before the PDF too, so an
error that passes is never asked about. The PDF can be made without the photo.

**The buttons under a candidate replace nothing** (2026-12-30,
`useCompetitionSystem.sendCandidateToSet`). They name a sheet, not a cell. On a full sheet
they used to swap with the last photo, which counted as put aside by the user: the message
about waiting photos went away and the PDF was made without it. Only a drop on a chosen
photo replaces one.

**Designated sheet — `MapPickEntry.set`.** When the user marks a *set-break
turning point* in map-corridors, each pick crosses the handoff with an explicit
`set` (`set1`/`set2`), except a turning-point photo whose name does not say its
point (see [`RALLY_TP_PHOTOS.md`](./RALLY_TP_PHOTOS.md)). The import targets that sheet directly (overflow → tray,
**never cross-spilled** into the other sheet); absent `set` falls back to the
`set1 → set2 → tray` fill above. A photo already on a sheet follows
a later change of the split, see the next section. Full design:
`docs/photo-map-culling/set-split-suggestion-plan.md`.

### What the sync leaves to the user

Until 2026-12-29 every sync compared "what the map wants" with "what is here" and
corrected the difference, so decisions made in the editor were undone, mostly by the
sync right before the PDF. The rules now live in `utils/mapSyncRules.ts`; the session
remembers what they need in two optional fields and one mark on a photo.

**`keptOff`: whose decision it is that a photo is on no sheet** (`utils/mapWaiting.ts`).
A photo from the map that the user moves to Candidates or removes carries the kind of
sheet it was about, `track` or `turningpoint`. In Candidates no mark means that the photo
only found no room. Placing the photo clears it, and so does picking it on the map again,
see "Put aside stays in Candidates".

**Removed stays removed** (`session.removedMapPhotos`). A map photo the user removes
from a sheet or from Candidates, the clean-up after the PDF included, is not imported
again while the map keeps sending it. The whole photo is remembered, so a line under
Candidates can return it with its crop and adjustments.

- The memory ends when the map stops sending the photo; choosing it again brings it.
  Un-picking and picking it again *between two syncs* is not noticed: then the line
  returns it.
- Nothing is remembered when the photo is still on a sheet of the other mode, or when
  the map does not send it any more. That removal is final.
- A row of `map-picks.json` that is damaged but names its photo counts as sent. It
  neither ends the memory nor takes the photo out of Candidates.
- **It is about one kind of sheet.** When the map makes a turning point of a photo removed
  as a track photo, or the other way round, before or after the removal, the memory ends
  and the photo is imported to the other sheets with its edits. It used to be missing
  there without a word, and the photo before it was printed as FP. A photo deleted in
  Candidates was removed as what the map says it is, except when it had been taken off a
  sheet of the kind on screen: that is the same decision in two steps.
- **A photo of the other kind is not mentioned before a PDF** (`trayWithoutOtherKind`): a
  turning point waiting in Candidates is not missing in the track PDF, its own PDF is still
  to come.
- The sync itself takes photos out of Candidates by `dropUnsentCandidate`, which is not
  a removal by the user.

**Put aside stays in Candidates.** The sync takes a photo out of Candidates when the map
stops sending it, and its picture is deleted with it. Not one that has been on a sheet
(`wasOnSheet`): there it would have stayed, as the question before deleting on the map
says. It loses its category and is kept until the user deletes it.

It stays aside only while the map keeps sending it, or no longer does. **Picked again after a
sync saw it un-picked, it comes back** (`endPutAside`, 2026-12-30), as a removed photo does:
to its sheet, or it waits and is announced like any other photo without room. Until then it
stayed in Candidates without a message or a question before the PDF, and the clean-up
offered to delete it. `keptOff` is not cleared at the un-pick, because it is what keeps the
photo from being deleted with its picture.

**Placed by hand stays** (`session.mapPicks`: per photo `sent`, `wanted`, `applied`).
The split on the map moves a placed photo only when its wish has changed since it was
last carried out.

- Placing a photo by hand answers the present wish (`settlePlacement`).
- A photo without a memory (an older session) takes its present sheet as what the map
  wanted.
- A photo never leaves its sheet because the wanted one is full. It stays, and a message
  names it; "Leave them here" settles it. When room appears first, the next sync moves it.
  "No photo" cells count as occupied.
- **The photos that are here move first, new ones are imported after them.** The other way
  round a photo picked together with a changed split found its sheet still full, went to
  Candidates and stayed there next to free places (2026-12-29).
- A photo that waits in Candidates for want of room gets on its sheet when the *map* makes
  some, by moving others away or by wanting another sheet for it: one chance per change.
  Room the user makes is his, he may want it for another photo.
- **Turning points come at the place their name says**, not at the end (`addFromMap`,
  2026-12-30). Moved to page 2 by a changed split, TP4 used to stand behind the finish and
  was printed as FP. The map sends `point`, the place of the point on the route
  (`filedWaypoint.ts`), and the memory keeps it (`mapPicks[].point`). The order of the file
  is not used: by the alphabet `fp` comes before `sp`. The place is counted from the nearest
  earlier point, so a photo of the user or a "no photo" cell between them keeps its own.
  To the end goes a photo whose name says nothing, and any photo when the page is not in
  the order of the route, because the user has sorted it his own way. Track photos go to
  the end as well; the map labels them.
- Only the sheets on screen follow. The change of the others stays noted and is carried
  out when they are shown (the sync runs again on `session.mode`). Precision moves nothing.

**Nothing unseen is printed** (`utils/mapChanges.ts`, `hooks/useMapChanges.ts`). When a
sync adds, moves or takes off a photo on a sheet, or shifts the label of any photo
there, a message lists the changes and the PDF waits for its button "Checked".

- Every write of the sync that can change the sheets is compared before and after, so
  edits the user makes meanwhile do not get into the list.
- A changed letter of a map photo on that same photo is not listed: it belongs to the
  photo. Letters of photos added in the editor are, because they take what is left.
- One message for all changes since the last confirmation, against what the user saw
  then. What no longer differs disappears from it.
- The first sync of an opened editor is not announced, unless the PDF button was clicked
  while it ran, or it changed pages that already had turning points whose names do not say
  the order (`isOrderToldByNames`). Picking one more photo leads over the map and back, so
  the editor opens anew and a photo placed by a guess, printed as FP, came without a word
  (2026-12-30). Changes on the sheets of the other mode are announced when they are shown.
- The button works a second after the last change and after the last return to the window,
  and only for a click that began on it. So neither the click that brings the window to
  the front nor a double click confirms anything.
- It lives in memory only. Opening the editor again shows the sheets as they are. A guess
  nobody confirmed is then caught by the check of the labels below, which looks at the
  sheets themselves, as long as the names of the other photos say their points. When no
  name does, the order is the user's work alone and nothing can check it.

**Mode policy — never auto-switch.** `pick-track` → track sets, `pick-turning`
→ turning sets, regardless of which discipline the user is currently viewing. A
pick for the **active** mode is written to `session.sets` (visible immediately)
and mirrored into the active bucket; a pick for the **inactive** mode is written
to that mode's bucket (`setsTrack` / `setsTurning`) with `url: ''` — exactly
like every other inactive-bucket photo — so it surfaces, with a freshly
regenerated blob URL, when the user switches to that discipline. The user's
current view is never yanked around.

### Precision: photos left in set 2

Precision neither shows nor prints set 2. Competitions saved before 2026-12-29, or
worked on as rally and then changed to precision, can still have photos there
(LPH-14). `returnSet2ToTray` moves them to the end of the tray when the competition
opens, from both modes, with crop, adjustments and label, and a message says how
many. They do not go to set 1: only the user knows their place on the sheet.

- **Never on a guess** (`isSurelyPrecision`). Three sources count, in this order:
  1. The competitions list. What it records decides, both ways: a stale precision
     address of a rally competition moves nothing.
  2. When it records nothing, the discipline in the address, if the address also
     names this competition. (Since 2026-12-30 the whole editor starts by the same order,
     see [`PERSISTENCE.md`](./PERSISTENCE.md).)
  3. When the address names the competition but no discipline, or no competition at
     all, the discipline in the competition's map session (`corridors/session.json`), read at start by
     `resolveBootDiscipline`. The user chose it in Photo Placement. The desktop app
     opens the editor by such an address when the list has no discipline.
- **Once.** It is written together with the other load-time migration, and a session
  without photos in set 2 is not touched. After a change back to rally the photos
  stay in the tray.
- **"No photo" cells stay** in set 2: they cannot live in the tray.
- **`returnedFromSet2`** marks the moved photos until they are placed again. The map
  sync removes `pm-` tray photos that the map no longer sends; without the mark it
  would delete a photo that had been safe on its sheet, as with `keptOff`. When the map no longer sends
  such a photo, only its category is dropped (it becomes a plain `pick`), so that it is
  not announced as a turning point of the map any more.

**Idempotency.** A placed photo loses its tray flag and leaves the candidate
pool, so the candidates-only dedup in the sync can't see it. `AppApi` therefore
feeds `useMapPicksSync` a `placedIds` set (all `pm-` ids living in any set
bucket); the insert path skips any id already in it, so a re-sync when the user
returns to the page never re-inserts a duplicate. A same-run guard
(`placedThisRun`) covers a duplicated row within a single file.

**Known consequences (consistent with hand-promotion).** Once a `pm-` photo is
placed in a set it is **detached** from most of the map-pick mirror: a later
un-pick, re-categorisation or filename edit in map-corridors is **not**
propagated, and neither is its deletion there. Before a turning-point PDF the editor
asks about such photos, see "Turning points that do not fit are announced".

**The file of a photo goes with its last holder** (STO-12, LPH-06, 2026-12-29). Both apps
use one file per map photo. It used to be deleted with the photo on the map, also under a
photo on a sheet here, and never by the editor. Now each app first stores its session
without the photo, then asks the session of the other one (`photoHolders.ts` in
`@airq/shared-handoff`):

- The map keeps the file while the editor has the photo on a sheet of any mode, in
  Candidates or among the removed ones. Its question before deleting says which, and
  whether the photo stays in Candidates because it was put aside from a sheet.
- The editor keeps it while the map has the photo, picked or not.
- A session that is missing or unreadable proves nothing: the file stays. So does it when
  the map was started over after a damaged session, because the copy of that one may
  still be rescued.

The map has no bulk deletion of photos, and loading another route keeps them all.

**The letter is the exception: the map owns it, always** (2026-12-29). Every sync
writes the letters of the map onto all photos that came from it: both sheets of
both modes and the tray, in one session write (`applyMapLabels`). There is no
comparison of times and nothing goes back to the map, because the editor has no
way to change a letter. `map-picks.json` also lists the letters of photos that are
not picks (`otherLabels`), so a placed photo that was rejected later loses its
letter and one that was only un-picked keeps it. A file written before that field
existed changes nothing for photos it does not list. The session remembers all
letters of photos on the map (`mapLabels`), so that a photo added in the editor
cannot be printed with a letter the answer sheet gives to another one.

**Letters of markers without a photo** (2026-12-29) go over in a list of their own,
`markerLabels`, and stay in the session as `mapMarkerLabels`. They have a line in the
answer sheet, but which photo belongs to them is not known, so two rules differ
(`computeSheetLabels`, `findLabelProblems`):

| Photo on a track sheet | Label while the map uses any letter | Check before the PDF |
|---|---|---|
| from the map, with a letter | that letter | only if it is wrong for another reason |
| from the map, without a letter | none, never a filled-in one | listed as having no label |
| added in the editor | next one no **photo** of the map has; may be the letter of a marker | listed when that letter is of a marker, to check that it is the photo |

When no photo on the sheets is from the map, none of this applies: labels go by
position, as chosen in the editor, and nothing is asked. Organisers who place plain
lettered markers and add the photos by hand in the same order work like that.

**A photo that is no longer a track photo.** A placed photo stays on its sheet when it
is changed to a turning-point photo on the map. It has no distance in the answer sheet
then (`docs/RALLY_TP_PHOTOS.md`), so the session remembers such ids (`mapNotMeasured`)
and the check lists it. Both apps ask the same rule, `isMeasuredPhotoFlag` in
`@airq/shared-handoff`. A neutral photo is measured, so it is not listed.

**When the file is read:** when a competition opens, when the user comes back to the
page (hidden tab, another window, Back button; events of one return are joined), when
the mode changes, and right before every PDF. The PDF waits for that sync and takes
everything from the session after it. "Export anyway" syncs again and asks again if the
list has changed. A missing or unreadable file does not stop the PDF; if a photo from
the map is on the sheets, a warning says that the labels are those read last.

---

## Editor modal behavior

The modal works identically for tray and slot photos. The only differences:

- **Label** passed to the editor is `''` for tray photos (they are not printed).
  The label-position picker still works; canvasState persists.
- **"Apply to all"** in the modal applies to **slots only** (v1). Tray photos
  are skipped. A tooltip clarifies: "Applies to photos in print sets, not
  candidates."

**An edit is stored by the id of the photo**, never by the sheet it was opened from
(`updateCanvasState`, 2026-12-30). A sync may move the photo while the modal is open; the
edits then went to the old place and were lost although the modal showed them. The label,
the arrows and the count follow the photo as well. When the map takes the photo away
altogether, the modal closes.

Edits to tray photos travel with the photo id when promoted. `canvasState` is
already on the photo object, so this is automatic.

Opening a candidate from the tray decodes the full-resolution image **on
demand**: the tray no longer pre-warms the image cache. It used to mount a
whole `PhotoEditorApi` per thumb, which incidentally kept every candidate's
full-resolution decode in `imageCache`; that is exactly the cost the thumbnail
tier removed.

---

## PDF export

`buildPdfSets` reads only `session.sets.set1` and `set2`. Tray photos never reach
the PDF.

**Labels.** `computeSheetLabels` (`utils/sheetLabels.ts`) decides the label of every
photo; the grid, the edit dialog and the PDF only show its result.

| Sheet | Label |
|-------|-------|
| Turning points | position: SP, TP1 … FP |
| Track, no photo has a letter from the map | position: A, B, C … or 1, 2, 3 …, set 2 continues |
| Track, at least one has | the letter of the map; the others get, in sheet order, the next label not used on the map. Letters / numbers cannot be switched and empty cells show no label |

**What the export button does, in this order** (`handleGeneratePDF` in `AppApi.tsx`).
Everything after step 1 looks at the session as it is AFTER the sync, never at the
one on screen when the button was clicked. There is one question at most, with everything
in it (`PdfCheckDialog`, 2026-12-31); until then up to two dialogs followed each other.

1. Read `map-picks.json` once more (`useMapPicksSync`). If another tab took the competition
   over meanwhile, stop: this page shows only that (`docs/PERSISTENCE.md`).
2. A set holds more photos than its page has cells: refuse.
3. Changes made by the map wait for a confirmation: show them and stop, see "Nothing
   unseen is printed". Clicking the PDF button again confirms nothing. The same step
   refuses when the user himself changed the sheets while the map was being read, also by
   photos added before and placed only now. With letters from the map the order of its
   photos is free; the letters of photos added in the editor are compared.
4. Put the check together (`utils/checkBeforePdf.ts`) and ask once if it found anything that
   the user has not agreed to.
   - Turning-point sheets: a photo that the map marks as a turning point is
     not on them, or one it does not mark is, see "Turning points that do not fit are announced".
   - Track sheets: a track photo of the map is on no track sheet, see "Track photos
     that are on no sheet are announced too".
   - Labels (`utils/findLabelProblems.ts`), see below.
   - Notes: other photos left in the tray, except rejected ones, those the user took off a
     sheet of this kind and those meant for the other kind; empty cells on the first sheet
     although the second has photos added in the editor (when the map split them, the gap is
     its decision); "TPX" in the title of a sheet that is printed.

"Create anyway" starts again from step 1 and passes only if nothing has been added to what
the user agreed to (`keysOfCheck`, `needsAnswer`). An agreement is forgotten as soon as the
thing is gone (`useAgreedNotes`), so an undo that brings it back makes the PDF ask again. The labels count as a whole: another list
asks again. The notes may be on purpose, so the agreement to them holds until the page is
loaded again or they change; everything else is asked before each PDF. The question closes by
itself when a sync has solved it. If the file cannot be read, the PDF is made and the message
about it says so.

**Two kinds, three PDFs** (2026-12-31): with photos of both kinds the button (`toolbar/PdfTools`)
opens a menu: everything, track photos, turning points, each with its number of sheets. With one
kind it prints at once.

- A single PDF of the kind that is not on screen switches the mode first and exports once the
  sheets are shown, so that the check speaks about what the user sees.
- The PDF with everything (`utils/exportSheets.ts`) leaves the screen alone. Steps 2 to 4 run for
  both kinds, each on the session as if its sheets were shown (`sessionShowing`). A refusal or
  changes from the map switch to the sheets they are about. The question groups its findings by
  kind and lists the leftovers in the tray once; "Add them" goes to the kind with a finding,
  the one on screen first (`whereToFix`).
- Its pages are the pages of the two single PDFs, track photos first. Nothing is stored until all
  are rendered, so a failure in the second half leaves no half PDF.

**Margin** (2026-12-31): 5 mm on all sides (`utils/pdfMargin.ts`), because common printers cannot
print to the edge and cut the photos. The page is laid out on the whole paper as before and then
made smaller as one picture, so proportions and crops do not change. The scale comes from the
whole grid, also its empty cells: both sheets of a competition have photos of one size. A title
longer than the page is made smaller; it used to run over the edges.

**Check of the labels, turning points** (2026-12-30): a photo printed with another label
than its name on the map asks for (`TP4` printed as TP5). Labels go by the place, so a
second photo of one point, a point without a photo, a missing finish or two photos in the
wrong order shift everything behind them, and nothing on the sheet looks wrong. The map
sends the expected label (`MapPickEntry.pointLabel`, `waypointLabels` in
`filedWaypoint.ts`), always by the number in the waypoint's own name (`TP 4`, or `CP 4` on a
route without any TP) and never by counting: the import leaves out a point it does not know.
On a CP route with two points of one number (`CP 1 A`, `CP 1 B`) the numbers from there on
say nothing about the label, so those photos are not checked. A list sent by an older version
says no labels, so its photos are checked only once the competition has been opened in Photo
Placement again. A point without a photo keeps its place with a "no photo" cell; then nothing
is asked. A photo whose name says no point, and one added in the editor, is not checked. Only
the name counts, never where the photo was taken (`docs/RALLY_TP_PHOTOS.md`).

The dialog shows the name from the map, so a rename there also reaches photos already on a
sheet (`applyMapLabels`).

**Check of the labels, track:** a label on
two photos, a photo without a label, and, once the map uses letters, a photo from
the map without a letter the answer sheet has a line for. A dialog lists them and
offers to go back or to export anyway. Photos added in the editor are not
reported: they were never on the map, so nobody expects them in the answer sheet.

**After the export** the message under the bar says the name of the file. The offer to
delete unused candidates that used to come here was removed on 2026-12-31: it was the only
thing said after an export, with a red main button, and nothing said that the PDF was ready.
Candidates are deleted one by one or all at once in the tray, or with the whole competition.

---

## Edge cases

| Case | Handling |
|---|---|
| Mode switch (track ↔ turningpoint) | Candidates persist (global pool). Slot transitions via existing per-mode bucket logic. |
| Discipline = precision (single set, track and turning points) | "Send to Set 2" is not offered in either mode, and `useCompetitionSystem` refuses set 2 for files, tray photos and "no photo" cells, so no other path can use it. Tray + Set 1 only. See [Precision: photos left in set 2](#precision-photos-left-in-set-2). |
| Layout flip with slot at threshold | `getGridCapacity` guard in `addPhotosToSet` still fires. Swap with a slot photo at the 9-vs-10 boundary uses the same guard. |
| Reset session | Existing reset clears slots; extend to clear candidates and revoke their blob URLs. |
| Delete competition | Existing path deletes the competition dir incl. all photos. Unchanged. |
| Storage limit reached | Existing `isStorageLow` warning fires. New: tray header shows "⚠ Many candidates (47, ~140 MB)" once count > 30 OR `isStorageLow === true`. |
| Shuffle button | Unchanged — shuffles slots only. Tooltip clarifies. |
| Apply-to-all (brightness etc.) | Slot-only, as today. Out of scope to extend to candidates. |
| 20 MB image cap | The same for every way in, web and Windows. The refused file is named, see [Adding files](#adding-files). |
| Blob URL lifecycle | Tray photos get URLs the same way slot photos do (`getPhotoURL`). On removal: revoke. On mode switch: candidates' URLs are NOT revoked (global pool, stays loaded). Thumb object URLs are owned separately by `useCandidateThumbUrl` and revoked when the thumb changes or the thumb unmounts; a *fallback* URL is the session's own photo URL and is never revoked by the tray. |
| Delete candidate | The in-memory thumb is dropped and the photo's epoch bumped *before* the delete, so a generation still queued behind the limiter cannot repopulate the cache or write an orphan file. The on-disk thumb is removed by `competitionService.deletePhotosByIds`. |
| Competition switch | `AppApi` clears the resolved `photos/` dir before resolving the new one, so `CandidateTray`'s `photosDir` prop is `undefined` ("resolving") rather than the previous competition's handle. Thumbs wait (skeleton) until the new dir arrives — nothing is ever read from, or written into, the previous competition's `thumbs/`. |

---

## Implementation phasing (single PR, ordered commits)

1. Types (`api.ts`)
2. `competitionService` persistence (sanitize / save / load)
3. Hook surface: `useCompetitionSystem` candidate operations + smart-drop
4. Hook surface: `usePhotoSessionOPFS` mirror (legacy path parity)
5. `CandidateTray` component
6. `PhotoGridApi` drop-target accepts `kind=tray`; tray accepts `kind=slot`
7. `AppApi` mounts tray, wires actions, post-export cleanup dialog (gone since 2026-12-31)
8. Locales (en + cs with diacritics)
9. Unit tests (smart-drop, state transitions, persistence roundtrip)

Single PR, single squash on merge.

---

## Test plan

### Unit (vitest)

- `smartDropRoute.test.ts` — given (files, target-set, currentCount, capacity), return either `{ kind: 'slot', files }` or `{ kind: 'tray', files }`. Cover boundary at exactly `capacity`.
- `candidateTransitions.test.ts` — `promoteToSlot`, `demoteToTray`, `swap`, `setFlag` — start state → end state on a session shape.
- `competitionServiceRoundtrip.test.ts` — sanitize → write JSON → read JSON → load. Candidates survive with empty URLs after sanitize, get URLs back on load.

### Manual smoke (recorded as a check in the PR)

1. Drop 30 photos on empty session → all in tray, slots empty.
2. Drag 5 tray thumbs into set1 → labels A–E appear.
3. Drag a slot photo back to tray → label disappears; tray badge shows `★`.
4. Drag a tray thumb onto the middle of an occupied slot → swap; old slot photo back in tray. Onto its edge → it gets in between.
5. Flag a tray photo as reject → greyed, badge `✗`. Toggle "Hide rejects" → vanishes.
6. Export PDF → only slot photos appear. "Delete all" in the tray asks with the count, and undo brings the photos back.
7. Switch mode track ↔ turningpoint → candidates unchanged; slots swap as today.
8. Refresh page → tray repopulates from OPFS with flags + canvasState intact.

---

## Risks / future work

- **OPFS quota:** 30+ candidates × ~3 MB = ~100 MB. Plus existing slot photos. The `isStorageLow` warning handles this, but if it becomes a real pain point, candidate photos could be stored at a lower resolution (decode + downscale on import) since they're only seen as thumbnails. Out of scope for v1.
- **Per-mode candidates:** if users complain about cross-mode pool confusion, split into `setsTrack.candidates` / `setsTurning.candidates` mirroring slots. Migration is straightforward.
- **Compare view:** the deferred 1v1 / 2x2 compare modal would slot in naturally — open from a multi-select in the tray.
- **Auto-suggest picks:** ML/heuristic-based pick scoring (sharpness, faces, exposure) — possible future.
- **Adjusted tray previews.** *Add when:* users need crop/effects/circle visible
  without opening the modal. Render the 320 px thumb bitmap through
  `renderPhotoOnCanvas` onto a small canvas — the math is resolution-independent
  (scale relative to `BASE_WIDTH`/image width, circle in base coords) — gated on
  "this photo actually has edits". A cheaper half-measure is an "edited" badge on
  the thumb; both were deliberately left out of the thumbnail tier as product
  scope.
- **Pre-warm the modal on hover.** *Add when:* opening a candidate from the tray
  feels slow. On the thumb's `pointerenter`, call
  `getImageCache().getImageByUrl(photo.url)`.
- **Memoize `CandidateThumb` for real.** *Add when:* tray re-render cost on
  flag/label updates is measurable. Needs stable per-thumb callbacks — see
  `docs/TECH_DEBT.md` item 12.
- **Regenerate soft `pm-` thumbs.** *Add when:* the 200x150 thumbs map-corridors
  writes look soft in the 144x100 box at DPR ≥ 1.5. Regenerate when the stored
  blob decodes below ~288 px wide.
- **Raise the thumb cache bound.** *Add when:* a session holds more than 400
  candidates (`THUMB_CACHE_MAX`), or evict by bytes instead of count.
- **Electron session load is still the first-paint bound.** `loadSessionPhotos`
  reads EVERY candidate's full-resolution file over IPC as base64 at session
  load. The thumbnail tier does not change that; see `docs/TECH_DEBT.md`
  ("defer full-resolution blob URLs for candidates"). The tier's win shows after
  load and on every subsequent tray re-render.
