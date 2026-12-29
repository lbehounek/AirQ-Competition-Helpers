# User Stories — Photo Map Culling

Primary role: **Competition organizer**. They shoot the photos, run them
through the helpers, and produce both the printed photo sheet and the
answer sheet.

Format:

> **As a** [role], **I want** [action], **so that** [benefit].

Each story has acceptance criteria phrased so they can be checked against a
manual run or written as a test. Stories link to the relevant ADRs in
[decisions.md](./decisions.md) where the design is locked.

---

## US-1 — Import GPS-tagged photos onto a map

**As an** organizer, **I want** to drag-and-drop a batch of 30–100 photos
that have GPS EXIF data onto the map app, **so that** I see them in their
geographic context immediately and skip the blind Explorer-thumbnail step.

**Acceptance criteria**

- The map-corridors dropzone accepts `.jpg`, `.jpeg`, `.png` in addition
  to KML/GPX. Routing is implicit by file extension — no mode toggle
  ([ADR-021](./decisions.md#adr-021--implicit-dropzone-routing-no-mode-toggle)).
- After drop, the map zooms (fit-bounds) to enclose all photos with GPS.
- Each photo with GPS appears as a small grey dot at its capture location.
- Import progress is visible (progress bar / count) for batches > 10 photos.
- Files without GPS are still imported, surfaced in an off-map tray
  pinned to the map corner ([ADR-012](./decisions.md#adr-012-no-gps-photo-placement-off-map-tray-pinned-to-map-corner), [US-8](#us-8--work-with-photos-that-have-no-gps)).
- Existing KML/GPX corridor data, if loaded, remains visible alongside photos.

**Out of scope:** HEIC files trigger an error toast ([ADR-006](./decisions.md#adr-006-no-heic-support-in-v1)).

---

## US-2 — Preview a photo before deciding

**As an** organizer, **I want** to quickly preview the photo behind a map
dot, **so that** I can decide whether it's a usable shot without opening a
separate viewer.

**Acceptance criteria**

- Hovering a capture dot shows a small thumbnail tooltip (~80×60 px).
- Clicking a capture dot opens a popup with a larger thumbnail (~200×150),
  filename, capture time, and action buttons (Include / Skip / Reject).
- The thumbnail loads instantly because it was pre-generated at import time
  ([ADR-011](./decisions.md#adr-011-thumbnail-storage-in-photosthumbs)).
- Popup can be dismissed by clicking elsewhere on the map or pressing Esc.

---

## US-3 — Include a photo in the final selection

**As an** organizer, **I want** to mark a photo as "use this one", **so
that** it propagates downstream to the photo editor (for cropping/printing)
and the corridor check.

**Acceptance criteria**

- Clicking "Include" in the popup flips the photo's flag to `pick`.
- The grey capture dot becomes a coloured pin at the same location, marked
  for subject placement.
- The flag change is persisted to `map-picks.json` within 300 ms (debounced).
- Photo-helper, on next competition load (or tab focus), reads
  `map-picks.json` and adds the photo to its candidate tray with
  `flag: 'pick'` ([ADR-005](./decisions.md#adr-005-cross-app-handoff-via-a-one-way-map-picksjson-file)).
- The pin is visually distinct from corridor-derived markers (different
  default colour or border style).

---

## US-4 — Skip a photo

**As an** organizer, **I want** to mark a photo as "not for this batch but
maybe later", **so that** it stays accessible but doesn't clutter the final
selection.

**Acceptance criteria**

- Clicking "Skip" in the popup sets the photo's flag to `neutral`.
- The capture dot stays grey; no subject pin appears.
- The photo appears in the right-side list under "Neutral".
- Photo is **not** included in the count sent to the editor.

---

## US-5 — Reject a photo

**As an** organizer, **I want** to mark a photo as "actively bad" (blurry,
wrong subject, etc.), **so that** it's visually flagged out without being
deleted (in case I change my mind).

**Acceptance criteria**

- Clicking "Reject" sets the photo's flag to `reject`.
- The dot turns red with low opacity (≤ 40%).
- A "Hide rejects" toggle in the toolbar hides red dots from the map.
- Rejects also appear in the photo-helper tray as `reject`, matching the
  existing candidate-pool semantics.

---

## US-6 — Move the subject pin from capture point to actual subject

**As an** organizer, **I want** to drag a photo's pin from where I was
standing to where the photographed object actually is, **so that** the
corridor legality check and answer sheet use the right coordinates.

**Acceptance criteria**

- On Include, the subject pin defaults to the capture point
  ([ADR-007](./decisions.md#adr-007-default-subject-pin-position-at-capture-point)).
- The pin is draggable; on drag-end, its `lng/lat` updates.
- The original capture point becomes a small ghost marker (dimmer than the
  pin), with a dashed line connecting them, so the relationship is visible.
- If the user doesn't drag, the ghost marker and pin overlap and the line
  collapses to zero length.
- The pin's coordinates are the ones used by the corridor legality check
  and answer-sheet generator.

---

## US-7 — Assign a competition label

**As an** organizer, **I want** to assign a letter (A–T) or number (1–20)
to each picked photo, **so that** it maps to the competition's photo grid
and answer sheet.

**Acceptance criteria**

- Discipline (Rally vs Precision) is inherited from the active competition
  ([ADR-008](./decisions.md#adr-008-discipline-support-both-rally-and-precision)).
- Rally uses letters A–T, Precision uses numbers 1–20 (existing
  `getLabelsForDiscipline` from `@airq/shared-discipline`).
- The popup shows a label picker. Already-assigned labels are visually
  marked as taken.
- Labels appear as small badges on the pin on the map.
- Removing a label frees it for reuse, and so does rejecting the photo.

---

## US-8 — Work with photos that have no GPS

**As an** organizer who occasionally has photos without GPS metadata, **I
want** to see them as draggable thumbnails on the map surface, **so that**
I can grab one and place it where it belongs without hunting for it in a
hidden sidebar.

**Acceptance criteria**

- Photos without GPS appear as thumbnails in an **off-map tray** pinned
  to the bottom-left corner of the map view, layered above the map but
  not anchored to map coordinates.
- Tray scrolls horizontally; thumbnails are ordered left-to-right by
  EXIF `DateTimeOriginal` (with filename as a tiebreaker for photos
  missing time).
- Tray height ≤ ~120 px so it does not dominate the map.
- A thumbnail in the tray can be dragged onto any point on the map. On
  drop, a normal subject pin (flag = `pick`) is created at the projected
  lng/lat (`map.unproject([clientX, clientY])`) and the thumbnail leaves
  the tray.
- Each thumbnail offers click-to-popup (label assignment, mark
  rejected, etc.) without leaving the tray.
- When the tray is empty, it collapses to a small chevron icon so the
  map surface is fully visible.
- Tray collapsed/expanded state persists across reload via
  `corridors-session.json:noGpsTrayOpen`.
- These same photos are also listed in the right-side panel under a
  "No GPS" section ([US-12](#us-12--filter-the-photo-list-by-flag-or-no-gps)).
- Strategy locked in [ADR-012](./decisions.md#adr-012-no-gps-photo-placement-off-map-tray-pinned-to-map-corner).

---

## US-9 — Corridor and photo work coexist on one map

**As an** organizer, **I want** to load a KML corridor and EXIF photos in
the same session and see both on the same map, **so that** I can verify a
photo's subject is inside the corridor without leaving the view.

**Acceptance criteria**

- A KML/GPX corridor and JPEG photos can be dropped onto map-corridors in
  any order; both render simultaneously without switching anything.
- No "Corridor / Photo" toggle exists in the UI ([ADR-021](./decisions.md#adr-021--implicit-dropzone-routing-no-mode-toggle)).
- Dropping a KML when photos are already on the map does not remove the
  photos; dropping photos when a corridor is loaded does not remove the
  corridor.
- The right-side photo list panel auto-appears when there is ≥ 1 imported
  photo and auto-hides when there are none. No user action required.
- The session file (`corridors-session.json`) carries no `sourceMode`
  field — there's no mode to persist.

---

## US-10 — Send selections to the photo editor

**As an** organizer, **I want** a one-click action to jump to the photo
editor after I've finished culling, **so that** I can immediately start
cropping/labeling without manually opening a different app.

**Acceptance criteria**

- A "Send to editor (N picks)" button is visible when ≥ 1 photo has flag
  `pick`.
- Clicking it navigates the app to photo-helper via the existing
  `electronAPI.navigateToApp('photo-helper', { competitionId })` IPC
  (Electron) or `/photo-helper/?competitionId=…` URL (web).
- **No** explicit data transfer happens at click time — data already lives
  in the shared candidate pool ([ADR-009](./decisions.md#adr-009-send-to-editor-navigates-only)).
- On arrival in photo-helper, the candidate tray contains all picked
  photos, ready for slot assignment.

---

## US-11 — Persistence across restarts

**As an** organizer, **I want** my culling work to survive app restarts,
browser refreshes, and computer reboots, **so that** I can pause and resume
without re-importing.

**Acceptance criteria**

- All picked / neutral / rejected flags persist in
  `competitions/{compId}/corridors-session.json` and mirror to the
  photo-helper `session.json`'s `candidates.photos[]`.
- Thumbnails persist in `competitions/{compId}/photos/thumbs/{photoId}.jpg`.
- Original photo blobs persist in `competitions/{compId}/photos/{photoId}`.
- Subject pin coordinates and label assignments survive reload.
- Reload after a force-quit mid-import recovers cleanly (partial photos
  are visible if their full save completed; partial ones are discarded).

---

## US-12 — Filter the photo list by flag or "no GPS"

**As an** organizer working with 50+ photos, **I want** to filter the photo
list to just picks, just rejects, or just no-GPS, **so that** I can focus
on one decision at a time.

**Acceptance criteria**

- A right-side photo list panel renders alongside the map.
- The panel groups photos by flag: Picks / Neutral / Rejects / No GPS.
- Clicking a list item flies the map to that photo and opens its popup.
- Clicking a flag group header collapses/expands the group.
- The panel can be collapsed into a drawer on narrow viewports.

---

## US-13 — Reject filter / Hide rejects

**As an** organizer who has triaged a batch and rejected some, **I want**
to hide the red rejected dots on the map, **so that** I can see the surface
without visual noise — but still revisit rejects from the side panel if I
change my mind.

**Acceptance criteria**

- A "Hide rejects" toggle in the toolbar.
- When on, red dots are hidden from the map. Rejects still appear in the
  side panel (under their group).
- The toggle's state persists per-session.

---

## US-14 — Per-competition isolation

**As an** organizer running back-to-back competitions, **I want** photos
imported into competition A to not appear in competition B, **so that** I
don't accidentally print one event's photos for another.

**Acceptance criteria**

- All photo data is scoped under `competitions/{compId}/`.
- Switching active competition via the launcher reloads photos for the new
  one only.
- No global photo bucket exists.

---

## US-15 — Replace the existing manual-click marker workflow when desired

**As an** organizer who has used the old click-on-map workflow, **I want**
to still be able to fall back to it if EXIF data is unavailable or
unreliable, **so that** the new feature never traps me.

**Acceptance criteria**

- Click-to-place corridor-marker placement is fully preserved — it is the
  existing map-corridors behaviour and continues to work at all times.
- Importing photos never disables click-to-place; click-placed markers and
  EXIF-imported markers coexist on the same `markers[]` array.
- A fresh competition without any photo imports renders identically to
  today's map-corridors (no extra chrome, no photo side panel).

---

## US-16 — Categorize a pick as a track photo or a turning-point photo

**As an** organizer, **I want** to mark each picked photo as either a *track*
(en-route) photo or a *turning-point* photo, **so that** the editor routes each
into the correct answer-sheet print set without me sorting them by hand.

**Acceptance criteria**

- The marker popup offers **Track photo** (blue) and **Turning-point photo**
  (purple) as distinct pick actions; the active one is highlighted.
- The right-side photo list shows two separate pick groups: **"Turning points –
  selected"** and **"Track photos – selected"**, each counted.
- Dragging a row from one pick group to the other re-flags the photo
  (turning ↔ track) with no popup round-trip.
- The category rides the handoff on `entry.flag` (`pick-track` / `pick-turning`);
  the editor fills the matching discipline's sets by flag. A legacy bare `pick`
  is treated as `pick-track`.

## US-17 — Split the answer sheets at a route turning point

**As an** organizer, **I want** to choose the route turning point where the
answer sheet changes from page 1 to page 2, **so that** each printed sheet
matches a contiguous section of the route instead of an arbitrary fill order.

**Acceptance criteria**

- The right-side panel shows a **"Set 2 starts at"** selector listing the
  route's turning points (TP1, TP2, …), read from the loaded route — so it works
  even when none of the imported photos are turning-point photos.
- Choosing a TP assigns every track photo whose **leg on the answer sheet** starts at
  or after that TP to **set 2**, the rest to **set 1**. Turning-point photos go by
  the point in their **name**, never by position (2026-12-29); the panel says how
  many have a name that does not tell it. Selecting **"No split"** clears it
  (single-set fill).
- The chosen TP is marked with a scissors badge on the map, and a **"Set 2"**
  divider appears in the pick groups at the cut.
- Rally only — the selector is hidden for precision (single-set).
- Changing the selection moves already-placed photos whose set has changed to the other
  sheet in the editor, preserving each photo's crop and label. When that sheet is full
  they stay where they are and are reported, and a photo placed by hand stays until its
  set changes (2026-12-29). A track photo with no usable position, or a
  turning-point photo whose name does not tell its point, gets no set and is
  filled in the editor's normal order.
- The split is stored per competition (`setBreakWaypointName`) and survives a
  restart; a stale name (route reloaded without that TP) degrades to no split.

## US-18 — Insert a "no photo" placeholder for a missing turning point

**As an** organizer, **I want** to reserve a slot for a turning point I have no
photo of, **so that** the surrounding SP/TP/FP numbering stays correct on the
printed sheet instead of shifting up.

**Acceptance criteria**

- An empty turning-point slot offers **Insert "no photo"**; it reserves that
  position with a blank labelled cell ("No photo") in both the editor and the
  exported PDF.
- The placeholder counts as an occupied slot — it is never auto-evicted, and a
  photo the split wants there stays on its own sheet rather than removing the
  reservation.
- Placeholders never enter the candidate tray and never block export.
