# Persistence — how an edit reaches disk

Scope: `frontend/photo-helper`, except
[Map Corridors](#map-corridors) and
[Damaged and unreadable files](#damaged-and-unreadable-files), which also covers the
start pages (web and desktop) and the desktop main process. The rest sits
**above** `StorageInterface.writeJSON`, so OPFS (web) and the Electron native
backend behave identically.

---

## The path of one edit

```
slider move ─► PhotoControls.onPreview ─► PhotoEditorModalBody preview overlay   (no I/O)
slider release ─► PhotoControls.onCommit ─► useDebouncedCommit.schedule          (150 ms)
             └─► AppApi.handlePhotoUpdate ─► useCompetitionSystem.updatePhotoState
                 └─► competitionService.updateCompetition ─► write queue ─► session.json
```

1. **Preview (`PhotoEditorModalBody`)** — the live value of an in-progress
   interaction lives in the modal body's local `preview` state, keyed by photo
   id. Nothing is persisted and nothing outside the modal subtree re-renders.
   The old code put this value in `AppApi`, so every pointer-move redrew every
   mounted grid and candidate-tray canvas.
2. **Debounce (`useDebouncedCommit`, 150 ms trailing)** — successive deltas
   MERGE into one pending payload, so a commit never carries a field the user
   did not touch. `commitNow` (reset, label corner, circle colour, AWB) folds
   the pending delta in rather than dropping it. One debounce per modal, shared
   by both `PhotoControls` panels.
3. **Coalescing write queue (`competitionService`)** — see below.

---

## One live session, storage follows (2026-12-23)

`useCompetitionSystem` holds the session in ONE place, `currentCompetitionRef`,
and `publishCompetition` is its only writer (it sets the React state in the same
call). Every edit goes through `updateCurrentCompetition(updater)`:

1. the updater runs **synchronously** on the live session,
2. the result is live and on screen **before** anything is awaited,
3. then it is persisted. A finished or failed write never puts a session back.

What follows from it:

- **Rules belong inside the updater.** Capacity, dedup and "is it still there"
  checks made outside can be outdated by the time the edit runs; that is how two
  quick drops used to put 12 photos into a 9-slot set.
- **A mode switch is an ordinary edit** (`utils/switchSessionMode.ts`). Pictures
  the incoming sheets have no link for are read first, repeatedly on the live
  session, because the map can add another one meanwhile; the outgoing sheets keep
  their `blob:` URLs, because photos still being written need them.
- **A failed save does not undo the edit.** It stays on screen and `saveProblem`
  says what is not on disk; `SaveProblemAlert` names the photos and offers a
  retry. Any later successful save includes everything and clears it.
- **Load-time migrations run before the competition is shown** and are saved in one
  write (`migrateLoadedCompetition`): old precision titles, and precision photos left
  in set 2 (`returnSet2ToTray`, see CANDIDATE_PHOTOS.md). If that write fails, the
  corrected session is still the live one and the next save or flush writes it.
- **Nothing unsaved is discarded silently.** Leaving the editor goes through
  `leaveEditor` (AppApi), which asks first (`LeaveUnsavedDialog`). The editor opens
  one competition per page load; creating, renaming and deleting happen on the start
  page only.
- **Start-up ends in a competition or a `startupFailure`** (`not-found`,
  `unreadable`, `unsupported`, `storage`), shown by `StartupScreen`. A first
  competition is created only when none exist, never in place of one that could
  not be read.

---

## Service-level rules

- **One FIFO queue** (`@airq/shared-storage`'s `createSerialQueue`) orders
  every write of `session.json` and every report to the list of competitions in this
  page. `writeJSON` promises no ordering across overlapping calls.
- **Latest snapshot per competition.** `updateCompetition` publishes its
  payload into `pendingSessionWrites` *before* enqueuing, then the first task
  of the burst writes whatever is owed and the rest find nothing and no-op.
  Every caller still resolves only after the write that superseded it settled,
  so `await updateCompetition(...)` still means "it is on disk".
- **Photo files are written once per id, never rewritten.** The service knows
  which ids are on disk (`storedPhotoIds`), so every save writes exactly the
  missing ones, whichever edit triggered it. On OPFS a photo's `blob:` URL points
  at the live file: rewriting it, even with the same bytes, breaks the picture on
  screen. `pm-` photos belong to Map Corridors and are never written here.
- **Files first, then `session.json`.** A photo whose file could not be written
  is left out of `session.json` and returned in `unsavedPhotos`; the next save
  tries it again.
- **Files are deleted last.** The hook deletes the file of a removed photo only
  after the `session.json` without it is on disk, so after the save of the newest state only:
  one that ends late may have written an older list of photos. `deletePhotosByIds` leaves the file of
  a `pm-` photo alone while the map still has it (`services/mapPhotoFiles.ts`).
- **A file waits for undo** (2026-12-31, `utils/removedPhotoFiles.ts`). The ids of removed
  photos stand in `session.unusedPhotoFiles`, written in the same file as the removal. The
  file goes once no session in the undo history has the photo. The history lives in the page
  only, so after a reload or a crash the next start deletes the listed files. A photo
  is therefore always either in its place or in that list, and at worst a file is left over
  until the next start. Only listed files are deleted, never "all files nobody knows": the map
  may just be adding one. The map asks the same list before it deletes a photo file
  (`editorMayRestore`).
- **The index leaves the hot path.** The editor reports only `photoCount`, through
  `services/competitionsList.ts`; the owner of the list adds `lastModified`. The name
  belongs to the start page: the editor would put an old one back after a rename. The
  report is made immediately when photoCount changed, otherwise at most every
  `INDEX_REFRESH_MS` (10 s); an owed one is kept in `indexDirty` and made by the next
  flush. Canvas edits change none of those fields.
- **A list that cannot be updated is not a failed save.** The work is in
  `session.json`; the count stays owed and is corrected later.
- **`flushPendingWrites()`** retries session payloads left by failed writes,
  then applies the owed index patches. Per-entry isolation: one failure never
  blocks the others, a `NotFoundError` (directory gone) drops that payload for
  good, and the first error is rethrown at the end.

### Undo and redo (2026-12-31)

`utils/sessionHistory.ts` (pure) and `hooks/useSessionHistory.ts`. An edit of the user goes
through `updateCurrentCompetition(updater, { step })`; the step keeps the session from before,
which shares all unchanged photos. Edits of one photo by the same control within 1 s are one
step. Undo is itself an edit of the live session: it is published and saved like any other.

**An update without a `step` is a change from outside** (the map). When it touches a photo, it
empties the history: an older state would undo a newer decision made on the map, and the next
sync would do it again. When it only notes something, the note goes into every step. Another
tab cannot interfere, because a competition is open in one tab (below).

A map photo that undo takes off a sheet is marked as one that was placed (`withPlacedMarked`).
A photo that only waits goes away when the map lets it go, one that was placed stays, and the
photo of an older state looks as if it had only waited.

**The stored session may be behind the screen** (2027-01-01). The map decides by the *stored*
session (`whereEditorHolds`). A photo it sent after `session.json` stopped being writable (a full
storage) is on a sheet only on screen; deleted on the map in another tab, it lost its only file.
So from every edit until the save that includes it has succeeded, the editor holds a shared Web
Lock, `airq-unsaved-<id>` (`useUnsavedSign`, `shared-storage/src/unsavedEdits.ts`). While anybody
holds it, `readEditorHolding` of the map answers `unknown`: the photo is deleted from the map, its
file stays and the question says that the editor could not be asked.

- Nobody waits for that lock, the map only looks whether it is held. It cannot block the map, the
  start page, a deletion or a second tab of the editor.
- It is released when saving works again, when the editor leaves the screen (the competition was
  given up to another tab or deleted), and by the browser when the tab is closed or crashes.
- The price of `unknown` is at worst a file that nobody needs.
- Without Web Locks (Safari before 15.4) there is no sign and the limit remains. The Windows app
  needs none: it has one window, so the map and the editor are never open at once.

`__tests__/undoModel.test.tsx` does random work with undo, the map, overlapping saves, a full
storage and pages that end in the middle, and checks that no photo or file is lost. After a
change here run more of it: `UNDO_MODEL="1-200x80" pnpm vitest run src/__tests__/undoModel.test.tsx`.

### Invariants a change must not break

| Invariant | Why |
| --- | --- |
| Public mutators enqueue **exactly once** | Two enqueues per call double the writes and reorder bursts. |
| Private helpers (`writeSessionNow`, `refreshIndexEntryIfNeeded`, `reportToList`) **never** enqueue | Re-entering the queue from inside a task deadlocks silently. |
| Publish **before** the first `await` | A `pagehide` caller must have its payload owed even if the write never lands. |
| Only `publishCompetition` writes the live session | A second writer (an effect, a `setState` after a write) brings an older snapshot back and the next edit is built on it. |
| Only the **newest** failed write is reported | An older failed snapshot is contained in the newer one, whose own result follows; reporting it would raise a false alarm. |

---

## Flush points

`useCompetitionSystem.flushPersistence()` never rejects. It waits for the saves
in progress (`runningSavesRef`; a photo whose write is about to fail is not in
`saveProblem` yet), drains the service, retries what failed, and **returns what is
still unsaved**, or null. It is called at every point where the renderer is about
to stop running or the data underneath it is about to change. Only `pagehide` /
visibility-hidden (nobody to ask) may ignore the result:

- `pagehide` and `visibilitychange → hidden` (AppApi)
- **Back to menu** / **Switch to placement**, desktop and web (`leaveEditor` in
  AppApi)
- **another tab takes the competition over** (`competitionTab.onHandOver`, web). The
  result decides: with something unsaved the hand-over is refused
- apply-to-all / sync-label-to-all flush the *editor* debounce (not the
  service queue) so the fan-out reads the value the user just set

---

## Deleting and rebuilding the index

- Only the start page deletes. On the web an empty `competitions/comp-…/` folder can
  stay behind. The tools that have the competition open are closed first, see
  [One tab per competition](#one-tab-per-competition-2026-12-29).
- **A page left open may belong to a deleted competition** (another tab, the
  browser's Back button). `wasCompetitionDeleted` (shared-storage) says so when the
  list was read without it AND its folder has neither a `session.json` nor a map with
  work in it (`competitions/src/corridorsContent.ts`, the rule of the rebuild). The
  editor and the map check on return to the page and after a failed write; the editor
  also before writing a missing `session.json`, the map before creating its folder and
  before leaving. A save and a delete of one competition exclude each other across
  tabs (`withSessionLock`), so a long import cannot finish into an emptied folder. They then
  close it and drop what was owed: a file in the emptied folder would bring the
  competition back into the list.
- A delete that leaves files behind (locked by another program) fails and the
  competition stays listed.
- The rebuild (index missing, empty or damaged) skips folders without a single
  file, so those leftovers do not come back as entries. A folder that has files
  but no readable `session.json` is listed under its folder name, last and not
  active, so its photos and route can still be reached or deleted.
- Clean-up suggestions come from `findCleanupCandidates` in
  `frontend/competitions/src/cleanup.ts`: age counts from the last change
  (the index `lastModified` or, if newer, `corridors/session.json`), and the
  active competition is never offered. Every surface asks again right before
  each delete (`isStillCandidate`) and spares what was opened or changed since
  the dialog listed it. `deleteCandidates` reports those as `spared`, apart from
  `failed`; every surface names both, but offers a retry only for failed ones.
  The start page of the Windows app is the same page (`landing`); its
  `services/desktopStorage.ts` asks the main process for the candidates again
  before each delete, because only that process may write the index.

---

## One tab per competition (2026-12-29)

Both tools keep a competition in memory and write it back whole. Open twice, each save
replaced what the other tab had saved (STO-09). In a browser a tool therefore opens a
competition only while it holds the browser's lock (Web Locks) `airq-tab-<app>-<id>`.
The map and the editor have different locks: one in each tab is a normal way of work.

| Where | What |
| --- | --- |
| `shared-storage/src/competitionTab.ts` | the state of this tab: `opening`, `open`, `elsewhere`, `handing-over`, `moved` |
| `shared-storage/src/tabLocks.ts` | asking, holding and taking a lock; messages between tabs (`BroadcastChannel`) |
| `shared-storage/src/writeGuard.ts` | asked by `opfsStorage.ts` before each write and delete, and again before a file is put in place |
| `shared-shell/src/TabGate.tsx` | the screens; the app is mounted only in `open` and `handing-over` |

- **Taking over.** The second tab asks. The first one locks its screen, finishes
  running imports and saves (`onHandOver`), stops writing for good and frees the lock.
  If something cannot be saved it refuses, keeps the competition and the second tab
  says so.
- **A file being written is finished first** (2026-12-30). While the competition is saved to
  a file, `SaveProjectDialog` tells the tab by `waitForFile`, and the hand-over waits as for
  imports, also before a delete on the start page. Giving up unmounts the app, which stopped
  the writing: the chosen file kept its old content and the tab said that everything was
  saved. When the file still does not get whole (an error, or taken by force), the state
  `moved` has `fileLost` and the screen says that the file has to be saved again. The window
  for choosing the place counts too: left open, the other tab offers force after 20 s.
  **Not for a download:** a browser without that window (Firefox, Safari) gets the file as an
  ordinary download, and no page learns when that ends. The hand-over does not wait for it.
- **By force** only after the user confirms it, when the first tab has been silent for
  4 s or saving for 20 s. It finds out when it wakes up; its writes are refused by then.
  The one exception is a delete, see below.
  The short locks it may hang with (2 and 3 below) are taken from it as well
  (`takeByForce`), otherwise the new tab could never save. They are not taken from the
  start page, whose writes nothing refuses.
- **Work that was waiting when the tab lost the competition ends there.** The PDF, which
  first reads the map, and the KML, which first reads the original route, look at the state
  of the tab after that wait and stop at `moved` (2026-12-30). They would otherwise
  mix what the other tab has changed with what this page still remembers.
- **"For good" means until a reload.** The first tab never becomes a writer again with
  what it has in memory. "Load again and continue here" reloads the page.
- **Closed or crashed** tab: the browser frees the lock and a waiting tab that is in
  sight opens by itself, once the lock has been free for 3 s. A **reloaded** tab gets it
  back within that time; a page that needs longer to load finds the competition open in
  the waiting tab.
- **A duplicated tab** is an ordinary second tab. A page returning from the back/forward
  cache has to get the lock again, otherwise it shows the explanation. A page in that
  cache that still holds the lock gives way to the next page of the same tab
  (`airq-tab-left-<lock>` in `sessionStorage`), unless it is shown again meanwhile
  (lock `airq-tab-back-<client>`).
- **Deleting on the start page** first closes the competition in the other tabs. They
  say that it was deleted. The question before the delete names the tools that have it
  open. The clean-up offer skips competitions that are open.
- **A delete waits for a tab that is still saving** (2026-12-30). It used force by itself
  after 20 s, and with a file on a slow disk neither the file nor the competition was left.
  Now `DeleteDialog` says what it waits for, and only the user ends the wait
  (`DeletionWait`): cancel at any time, delete without waiting after 20 s. When the other
  tab finishes or is closed, the delete goes on. Only a tab that has not answered at all
  for 4 s is still closed without asking: the user has confirmed the delete, and nothing
  says that work goes on there. One that answered and then fell silent is waited for.
  The clean-up has nobody to ask, so it leaves such a competition alone.
- **No tab gives anything up before the delete is certain** (`closeCompetitionTabs`,
  2026-12-30). The start page holds only `airq-delete-<id>` while it waits. Every tool
  that has the competition open finishes, saves, locks its screen and answers `ready`, but
  keeps its lock and its work, also work it could not save. The start page looks every
  second who has the competition, so a tool opened or taken over meanwhile is asked too.
  When all are ready and it is too late to cancel, it takes both tab locks at once and
  checks that it still has them; if not, it begins again.
- **After a cancel, or when the start page is gone**, `airq-delete-<id>` is free and each
  tool unlocks within about a second. It does not wait for its save, an import or a file
  that is being written; those go on. (The browser may slow a hidden tab down; it
  unlocks at the latest when it is shown.)
- **Two start pages that delete the same competition:** the second one waits for the
  first, with the same dialog.
- **A browser without Web Locks** behaves as before: every tab opens and writes.
- **Windows app:** there is one window, so no tab locks. The app runs only once per
  data folder (`app.requestSingleInstanceLock` in `main.js`); a second start shows the
  window of the running one.

### The order of locks

Always in this order, never the other way round. A later one is never held while an
earlier one is being asked for, so two tabs cannot wait for each other.

1. `airq-delete-<id>` — from the confirmed delete until it is done or cancelled; only the
   start page. Then `airq-tab-<app>-<id>` — for as long as the tool is open
2. `airq-session-<id>` (`withSessionLock`) — one save or one delete
3. `airq-competitions-index` (`withIndexLock`) — one read-change-write of the list

Nobody waits for 2 and 3 longer than 10 s (`lockRequest.ts`). Then the save, delete or
change of the list fails like any other failed write: it is reported and can be repeated.
The error is a `LockBusyError` (`isLockBusy`), so that the message can name the other tab.

**Work done inside `withIndexLock` must be short and need nobody else:** reading and writing
the storage only, never the user, the network, another lock, or photos. The longest is the
rebuild of a damaged list, which looks into every competition once. A tab can still keep the
lock when it hangs or the system suspends it in the middle, so showing the list must not
depend on the lock (next section).

### Who changes the list of competitions

Reading the list, changing it and writing it back is one step under the index lock;
without it, of two changes made at once one was lost (STO-10).

**Showing the list needs no lock** (`loadCompetitionsIndexToShow`, 2026-12-31). OPFS swaps the
content in at `close()`, so a read gets the old list or the new one, never half of it. During
the swap a read can also fail; the storage tries again, see
[Damaged and unreadable files](#damaged-and-unreadable-files). An intact list that is not
empty is shown at once; nothing is written. A damaged, missing or empty one may be another
tab's work in progress, so it is read again, and repaired, under the lock. When the lock does
not come, the page says that another tab is in the way. A missing backup is made in the
background, also under the lock.

- **What the unlocked list must not decide:** a deletion. It takes the lock and reads again
  before the first file is gone.
- **Opening an older competition** waits 2 s for the lock and then goes on without it: the
  tools get the id in the address. The start page and the editor note it for this browser tab
  (`sessionStorage`, `competitions/src/openedHere.ts`), so it is still the open one on the way
  back. The editor opened without an id opens the same one, and `competitionToOpen` locks the
  tab for it. The next change that gets the lock writes it into the list first. A later choice in
  the list wins. A replacement for a deleted competition is no choice: when another tab
  deletes the one the list named, the one opened here stays open. It is forgotten only when it
  is gone itself.

- **Web:** the start page (`landingStorage.changeIndex`) and the editor
  (`createWebList` in `services/competitionsList.ts`).
- **Windows:** the main process only. The step is synchronous there. The editor reports
  a save by one call, `competitions.reportSaved(id, photoCount)`, and
  `storage-write-json` refuses the list from any page. The file format is unchanged.
- A list the editor cannot read (`io` below) is never replaced; a damaged one is repaired
  by the rules below, with a copy kept.

---

### Which discipline a tool starts with (2026-12-30)

The first of these that is known: the list of competitions, `?discipline=` in the address,
the session of the map, rally.

- **The list comes first** because the start page changes it, and an address may be older:
  a bookmark, or the page behind the Back button. The tool used to believe the address. The
  map then computed and saved the corridors of the other discipline.
- **An address without a competition** opens the active one in the Photo Editor, so its
  discipline is looked up the same way.
- **Nothing is mounted until it is known** (`Boot.tsx` in both tools): the map computes and
  saves as soon as it has a route. Reading may take 1.5 s, then the address decides.
- **Windows** does not read the list here. The main process puts the discipline from the same
  list into the address each time it opens a tool.
- **A tool that is already open keeps its discipline** until it is loaded again.

#### Ultralights and their class (2027-01-02)

The code knows a third discipline, `ul`, by the rules of LAA ČR. It is not offered yet
(`UL_OFFERED` in `shared-discipline`). One competition has one class, `A` or `B` (class C is
judged as B): the optional field `ulClass` of the entry in the list. The map takes it from the
list, in Windows from `?ulClass=` in the address, then from its own session, else `B`. It decides
only which checks apply.

`useUltralightRecord` copies `ul` and the class into the session of the map, because a lost list
is rebuilt from the folders and nothing else there says it. Sessions of the other two disciplines
are not touched by it. Project files with a sign only ultralights have are version 4 of the format
(`formatVersionFor`), so that an older app refuses them instead of dropping the sign.

#### A discipline this version does not know (2027-01-02)

A discipline that is a text but none of the known ones was written by a newer version of the
app (`isNewerDiscipline` in `shared-discipline`). Such a competition used to open as a rally,
and the map then saved corridors of a rally into it. Now nothing opens it: the start page shows
a notice in place of its two steps, the map and the Photo Editor show `NewerVersionScreen`
instead of mounting the tool, and nothing is written. The list decides; for a competition the
list does not know, the address does. A value that is no text at all (damage) still falls back
as before.

#### What a competition of ultralights changes on screen only (2027-01-02)

Nothing of this is stored, so a file or a session reads the same in every discipline:

- **Names of points.** Stored and exported names stay `SP`, `TP n`, `FP`. The map shows them
  through `pointName` of `DisciplineContext` (`shownPointName`), which gives VBT, OB n, KBT for
  ultralights in Czech; `courseOverlays` does the same for the labels on the map and in its
  print. Anything that matches photos, sheets or a changed course still compares stored names.
- **Numbers instead of letters.** The labels of photos are stored as they are given. A
  competition switched to ultralights keeps its letters until the author takes the offer to
  renumber them (`renumber/`), which is one write of the markers; the way back restores only
  labels nobody has changed since. That the offer was closed is kept in `localStorage` under
  `airq.renumber-declined.<competitionId>`.
- **The check by the rules** (`laaChecks/`) is computed from the course, the photos and the
  signs each time and never stored.

## Map Corridors

`useCorridorSessionOPFS` is the only writer of `corridors/session.json`, and
`useCourseVariants` of `corridors/variants.json` (see Variants of a course below).

- **One queue, newest snapshot.** Edits change memory at once and queue a write of the
  whole session. A failed write stays owed (`pendingWriteRef`) until one succeeds.
- **Every setter resolves to a boolean** saying whether the edit is stored, and never
  rejects. Code that reports success or deletes files must check it: the photo import
  reports "not saved", and `removePhoto` keeps the photo file. It also keeps it while
  the editor has the photo, see "The file of a photo goes with its last holder" in
  [`CANDIDATE_PHOTOS.md`](./CANDIDATE_PHOTOS.md).
- **`map-picks.json` counts as well.** It holds the photo selection the editor opens
  with. `handoff/mapPicksWriter.ts` debounces it, keeps a failed write owed and
  publishes `getMapPicksSaveState`.
- **One status for all files.** The header indicator and the banner with "Save again"
  combine the session's `saveStatus` / `saveFailed` with that state and with the one of the
  variants. "Save again" (`map-corridors/src/session/useSaveEverything.ts`) reports success
  only when all three files are stored.
- **A route is replaced in one step.** The file is parsed and built first
  (`routeImport/prepareRoute.ts`). Then its KML text goes to whichever of
  `original-kml.json` and `original-kml-2.json` the *stored* session does not use, and
  the session names it in `originalKmlFile`. One session write therefore switches the
  route and its export base together. `null` = a GPX, no base; absent = a session from
  an older version, which uses `original-kml.json`. Without a usable base the export is
  built from the stored route (`kmlExport/routeKml.ts`), so a lost file costs the look of
  the source, never the export. `loadOriginalKml` tells a lost base from a route that never
  had one (`null`, or an empty text in a session from an older version), and the export
  warns about the former.
- **A drawn course has two fields of its own.** `drawing` is what the current course was drawn
  from: points, legs with what each goes along, and the rules it is checked against.
  `drawingDraft` is a drawing that was not used yet; it is stored with every change, and also
  while there is no course at all. Both name the course they belong to by a checksum of
  `geojson` (`course`; null for the first course). A `drawing` of another course is ignored, so
  an older version of the app that replaces the course leaves nothing misleading behind. A
  damaged field is dropped and the course stays (`shared-project-file/src/drawing.ts`).
- **The map sheet is one more optional field,** `mapSheet`: where the middle of the sheet lies
  (`lng`, `lat`), its `paper` (`a4`, `a3`), `orientation`, `scale` (200000 for 1 : 200 000) and
  `marginNm`. Its corners, its size on the ground and what of the course lies off it are computed
  (`mapSheet/geometry.ts`), never stored. It belongs to the competition and not to a drawing: it
  is stored at once by `saveMapSheet`, also while the drawing is only a draft, and stays when the
  course changes. No sheet means no field. It is read by `readMapSheet`
  (`shared-project-file/src/mapSheet.ts`), in the session and in the project file alike: a sheet
  that cannot be used is dropped and everything else opens; a scale that is not on offer is kept;
  a nonsense margin is put right. An older version of the app keeps the field in the session
  (it spreads what it does not know) and ignores it.
- **A course changes in one place,** `routeImport/useCourseChange.ts`, whether it comes from a
  file, from the drawing or back. Preparing and storing run in a queue; the question to the
  user does not, because another tab taking the competition over waits for that queue. After
  the answer the change is prepared and compared again, and asked about again when it would
  say something else. `commitRoute` stores the course, the KML it is exported from, both
  drawings, the start of set 2 and the new photo names in one write of the session.
- **What the user does during a change stays.** The drawing takes no step while its course is
  being used or the page is about to load anew (`DrawingStore.hold`). `commitRoute` replaces
  the draft and the start of set 2 only while they still are the ones the change began with;
  steps stored after the drawing that is used stay as a draft of the new course.
- **New rules alone** store only `drawing` and `drawingDraft` (`saveDrawing`). The course and
  its original KML are neither read nor written, so an unreadable file cannot get lost.
- **Choosing the way a leg has already** changes only the mark `chosen` of the leg. It is stored
  the same way and at once, without a draft: there is no unfinished change to remind of. For a
  leg of a file nothing is stored, because no suggestion replaces it.
- **A `drawing` does not mean a drawn course:** one from a file gets it with its first rules.
  `isReadFromCourse` tells the two apart, and only a drawn one is announced as lost.
- **Rules outlive the course:** a file loaded over a course with rules keeps them (`drawingOfFile`),
  so the check is not switched off without a word.
- **The start of set 2 is a name,** so it is mapped to the new name of its point, under precision
  as well, where nothing shows it. A name that says no point of the replaced course is dropped:
  the new course may have such a point, and set 2 would start there by itself.
- **Going back is held in memory** until the page closes. It restores the same fields and
  leaves alone what the user has changed since: photos, renamed photos, a new start of set 2.
- **The editor's files are only read.** Its sheet titles are compared with the changed course
  (`session/editorTitles.ts`) and reported, never rewritten.
- **Photo imports are recorded every 20 photos** (`importPhotosInChunks`), so an
  interrupted import leaves at most one chunk of unreferenced photo files.
- **Leaving** through Home or the editor button also runs `saveEverything`, and asks
  when one of the files fails. The map stays usable during the wait, so it reads the live
  session after each wait and repeats until nothing newer is left. Never build the
  picks from the markers of the render that handled the click: that drops a photo
  selected meanwhile. `pagehide` writes the owed picks, session and variants, the last two
  directly, past the queue, because the queue would wait for a confirmation that no
  longer comes. The desktop menu shortcuts have only this last, best-effort step.
  In a browser, `beforeunload` asks while something is unsaved; not on desktop, where
  Electron would silently refuse to close the window.
- **Loading the page anew after an update** (`session/useReload.ts`) stores the same as leaving
  and waits for running imports, from the photo map and from the drawing alike. When
  something cannot be stored, the page stays and says so. The same when the page is still there
  after 15 s, because the user has stopped the loading in the browser.
- **Files that come during such a wait** are taken in, and the wait goes on until no import runs
  at all (`session/useFinishWork.ts`). A question about the course stays open and says what
  waits for the answer; only the hand-over to another tab closes it, because that tab covers it.
  Once everything is stored and the next page is loading, new files are refused with a message
  (`session/useGoingAway.ts`).

### Variants of a course (2027-01-01)

Named copies of a drawing, in `corridors/variants.json` beside the session:

```json
{ "version": 1, "open": "v-8f3k2a",
  "variants": [{ "id": "v-8f3k2a", "name": "A – po silnici", "savedAt": "2027-01-01T14:02:11.000Z",
                 "drawing": { "version": 1, "course": null, "points": [], "legs": [], "rules": null, "dataVersion": null } }] }
```

- **A file of its own.** A broken one costs the variants and never the course, moving a photo
  does not write all variants again, and an older version of the app leaves it alone.
- **`drawing.course` is always null:** a variant belongs to no course. `open` is the variant the
  screen was last saved to or opened from; an unknown id means none.
- **Every change is a pure function** (`map-corridors/src/variants/variantEdits.ts`): all variants
  before in, all variants after out, or the reason why not. Undo is `restore` of an older value:
  a step of the drawing holds the variants from before it and after it (`drawing/drawingStore.ts`).
- **Nothing else about them is stored.** Which variant is on screen, whether it was edited and which one is
  the used course are comparisons made when they are shown (`variants/onScreen.ts`), so a label
  can never disagree with the content.
- **The steps that can be taken back are only in memory,** for as long as the page is open
  (`routeImport/drawingHistory.ts`). They outlive closing and using the drawing, and begin anew
  with a course from a file and with another competition.
- **Limits: 12 variants, 8 MB together, 40 characters of a name,** the same for writing and for
  reading. Measured with the released map data: a course of 5 to 16 legs along roads, railways
  and rivers has 15 to 80 kB, the track of a five-hour flight 0.8 MB. Windows indents the file, which
  makes it about three times larger on the disk; the limit counts without that. Raising a
  limit needs a new `FORMAT_VERSION`, because an app with the lower one would drop the rest.
- **Damage.** Each variant is read by itself: a bad one is left out and named, the others stay.
  When nothing can be read, the variants cannot be changed until the user decides to start over.
  In both cases the file is copied to `variants.damaged-<time>.json` before the first
  write, and without that copy nothing is written. A file with a later `version`, and one that
  could not be read at all, is never written over.
- **One tab writes.** The tab that holds the competition, see "One tab per competition". The
  hand-over, leaving and saving to a file wait for the variants as for the session.
- **They are content.** A competition with nothing but variants stays in a rebuilt list, is not
  empty and not deleted, and a variant saved lately keeps it out of the suggestions for deletion
  (`competitions/src/corridorsContent.ts`, its copies in `desktop/lib`). Deleting a competition
  deletes the whole folder, and there is no other copy of it than the project file.
- **2.31.17 and older** never read or write the file: a competition edited, renamed or listed
  there keeps its variants. But a project file saved there is without them, and it does not say so.

---

## A browser that cannot store (2026-12-31)

Files are written by `createWritable` only. Safari has it from version 26, although it opens
the storage (`getDirectory`) from 15.2; every browser on iOS follows the system. So both are
checked before the start page is shown (`missingStorageApi`, `BrowserSupportGate`). A browser
that has both and still refuses, typically in a private window, is not unsupported: the page
says so and offers a retry.

Every such message ends with a line for support, `<step> / <name of the error>`, made in
`landing/src/services/loadFailure.ts`. The steps: `browser` (something is missing),
`open-storage`, `read-list`, `write-list`, `lock`. It never holds the message of an error,
because that may name a file.

---

## Damaged and unreadable files

**The rule:** a file is created from scratch only when it is *confirmed missing*.
A file that exists but cannot be used is never overwritten before a copy of it is
kept, and one that cannot be read at all is not written to.

`readJSON` cannot tell these cases apart: it returns `null` for all of them. Code
that decides whether to write must call `readJSONResult` (`SafeReadStorage`),
which means the same on both backends.

**A file being replaced can look missing (2026-12-31).** In Chromium, reading a file that
another tab is just swapping fails for a moment, with `NotReadableError` or with
`NotFoundError`; the look-up of its name did not fail once in 20 000 attempts. So `OPFSStorage` calls a file
missing only when the look-up says so. A read that fails is repeated for up to 200 ms and
then reported as `io`. Deleting needs certainty: the clean-up of interrupted openings and the
suggestions for deletion leave alone whatever they could not read.

| Result | Meaning | May the caller write a new file? |
| --- | --- | --- |
| `ok` | parsed content | – |
| `missing` | the file or its directory does not exist | yes |
| `unreadable`, reason `parse` | not valid JSON; the text is included | only after keeping a copy |
| `unreadable`, reason `io` | reading failed (locked, permissions, disk) | no; show an error with a retry |

**`competitions-index.json`** is derived data. The competition directories are what
must not be lost, and the index is the only way the start page reaches them.

- Every save also writes `competitions-index.bak.json`, the last good copy.
- A damaged index is copied to `competitions-index.damaged-<time>.json` and rebuilt
  from the directories. The user sees how many competitions were found.
- A missing or empty index is checked against the directories too. Directories
  without content (left by a delete on the web) are skipped. A map session with no
  route, markers, photos or variants is not content: Map Corridors writes one for any
  competition id it is opened with, a deleted one included.
- Name, dates and photo count come from the competition itself. Discipline and
  working folder exist only in the index, so they come from the backup. When the
  discipline is not known, the user is asked to check it.
- Implemented in `competitions/src/indexStore.ts` and, for the synchronous main
  process, `desktop/lib/competitionsIndex.js`.

**`config.json`** (desktop settings, including the map keys) follows the same rule,
but nothing else records the keys, so it is restored from `config.bak.json`.

**`corridors/session.json`** (the map) is never replaced on its own. While it is
unreadable the map is blocked by a dialog with a retry and nothing in the competition
is written, `map-picks.json` included. For a damaged file the user may choose to start
with an empty map. The file is then copied to `session.damaged-<time>.json` first, and
if that fails it stays as it is.

**Desktop writes are atomic** (`desktop/lib/atomicWrite.js`): a temporary file in the
same directory, flushed, then renamed over the target. An interrupted write leaves
the old content. Leftover `*.airq-tmp` files older than 10 minutes are removed at
start-up. OPFS needs no such code, because it swaps the content in at `close()`; a
file that is only being created can still be left empty if the tab dies first.

---

## One competition in one file (2026-12-29)

`frontend/shared-project-file` (`@airq/shared-project-file`) saves a competition to a
plain ZIP and opens it again, on the web and on Windows. The format and the reasons for
it: `docs/architecture/project-file-design.md`. The dialogs are in the same package
(`@airq/shared-project-file/screens`); the start page, the editor and the map only mount them.

- **A field added to a stored type must be decided about.** The file is a described
  format, not a copy of the folder. `__tests__/sessionFields.test.ts` compares the types
  of the apps with `src/documents.ts` and fails for a field nobody decided about:
  carry it over, or leave it out with a reason. A new value of a closed list (a flag, a
  colour) keeps `formatVersion`: an app that does not know it says "saved by a newer
  version" about the files that use it, and opens the others.
- **Variants of a course raise the format to 3** (2027-01-01), in an entry `variants.json`. An app
  that knows only 2 skips an entry it does not know without a word, so it has to refuse
  the file ("saved by a newer version"). A competition without variants is saved as format 1
  or 2, to the byte as before, and opens everywhere (`__tests__/format3.test.ts`).
  A damaged variant is left out and named, when saving and when opening alike; the competition opens.
- **An odd stored value costs only itself.** When saving, it is left out alone, never
  with the block around it; `editsLost` and `valuesLost` say so to the user. A photo with
  an unusual id gets another one in the file. When the photos of a block cannot be read
  at all, nothing is saved (`unreadable`).
- **The paper layout is always in the file.** The editor prints in the layout from the
  `localStorage` of its page and writes it into the session only after a click on the
  switch. On Windows every page has a `localStorage` of its own, so the editor has to
  pass `layoutMode`; any other page gets `layoutUnknown` when the session has none. To make
  that rare, the editor stores the layout when it opens a competition without one
  (`photo-helper/src/services/rememberLayout.ts`). It changes nothing else, neither
  `version` nor a date nor the list, because nobody has edited the competition.
- **Let the page save first.** `saveProject` reads the storage, and the editor and the
  map keep the last changes in memory for a moment (see Flush points). The dialog waits
  for `savePending`, the same routine that hands a competition over to another tab. When
  it says no, no file is made: it would miss the changes without a word.
- **Another tab waits until the file is written** (`waitForFile`), and so does a delete.
  A download is not waited for. See "One tab per competition".
- **Saving copies no photo.** The finished file refers to the stored ones. Do not
  change or delete the competition until it has been written.
- **"Saved" is said only when it is known** (`src/outside.ts`). Chrome and Edge let the
  page write the chosen file itself (`showSaveFilePicker`), and Windows writes it in the
  main process: `written`. Elsewhere it is a download, and no browser tells a page how a
  download ended: `handed-over`. The dialog then says so, and **nothing is deleted after
  a download**: the browser reads the photos from the storage until the download ends, so
  deleting them broke it and neither copy was left (tried with 858 MB in Chromium,
  2026-12-29).
- **The file is prepared before the user chooses a place.** The browser shows its window
  only right after a click and empties the chosen file at once, so an older backup would
  be gone before the warnings about the new one could be read.
- **An opened file is one more competition, on the web as in the Windows app**, and it
  becomes the open one. The competition open until then stays among the older ones, also
  when it is empty, and a tab that has it open goes on (decision of the owner, 2026-12-30).
  The first design deleted it after asking. That needed a second look at it before every
  step, because another tab could have worked in it meanwhile. The price is space: it is
  taken until the user deletes the older competition, and the clean-up offers that.
- **Opening writes a new competition, the list last.** `checkProjectFile` reads the
  whole file and writes nothing; `openProject` then writes under a new id. A failure or
  a cancel removes what was written and leaves everything else as it was. It can be
  cancelled until the list is about to be written, also while that waits for its lock;
  `onLastStep` then switches the cancel button off. A file that can no longer be read by
  then is `unreadable`, not a failure to write, and is not offered for a second try.
- **The free name is looked for twice** (2026-12-30): before the photos are written, and
  again under the lock of the list, because another tab may have opened the same file
  meanwhile. When it is taken by then, the session is written again with the new name, and
  the list after it. The lock of the competition is held all the time, as before.
- **Being in the list does not mean finished.** An empty list is rebuilt from the folders
  by whichever page loads it, so a second page takes in a competition that is still being
  written. Only the editor's `session.json`, written last, says that it is whole. After a
  cancel, a failure or a crash the entry is removed together with the files.
- **After a crash** the ids noted in `opening-projects.json` say what to remove.
  The start page runs `cleanUpInterruptedOpenings` BEFORE it loads the list. A rebuild of
  the list, which another page may start at any time, leaves noted ids out as long as they
  have no editor `session.json` (`competitions/src/indexStore.ts` and
  `desktop/lib/competitionsIndex.js`, held together by a parity test).
- **What the user decided against the map goes along** (2026-12-30): `removedMapPhotos` as
  whole photos with their pictures, `mapPicks`, and `keptOff` on photos put aside. Without
  them the first look at the map after opening would put removed photos back on the sheet
  and undo the moves made by hand. `editorPhotos` (`src/editorDocument.ts`) lists every
  place that holds photos; a place missing there is a place whose pictures get lost.
- **A file saved in the editor waits for the map first** (`storeForFile` in `AppApi.tsx`),
  as the PDF does, then for running imports and saves. In Photo Placement `finishAndSave`
  waits for the imports and writes `map-picks.json`. The hand-over to another tab saves
  without looking at the map: that tab looks by itself, and it is waiting.
- **`map-picks.json` is written again on opening** (`src/mapPicks.ts`), by the rules of
  `mapPicksWriter.ts`. The map writes it only once somebody opens the map, and the
  editor takes a missing file for "no news".
- **Who writes the list.** On the web `ProjectList` changes it under `withIndexLock`. On
  Windows the main process does (`src/windows.ts`): `competition-add-opened` checks the
  entry, lists it and makes it active; `competition-remove-unfinished` removes it.
- **Windows sends files in parts of 8 MB** (`desktop/lib/projectFiles.js`). The page gets a
  token and never a path, writing goes to a temporary file that is renamed at the end, and
  an unfinished one is removed when it is cancelled, fails or the page goes away, which
  includes a reload and a crash (`did-start-navigation`, `render-process-gone` in `main.js`).
- `__tests__/fixtures/format-1.zip` (web) and `format-1.windows.zip` are files users may
  have. They must open for ever and are never saved again. The tests in Chromium open the
  one from Windows and those in Electron the one from the web. To exchange files saved just
  now, run both suites with `PROJECT_FILE_EXCHANGE=<folder>`.
- 300 photos of 8 MB (2.52 GB), measured in headless Chromium on a desktop PC on
  2026-12-29: 14 s to save and 16 s more for the browser to write the download, 18 s to
  check and 26 s to write when opening. The page process stayed under 440 MB, all browser
  processes under 700 MB, so the photos are not held in memory.
- 100 photos of 8 MB (839 MB) in Electron on Linux, on a busy machine, 2026-12-29. Photos
  handed over as base64 text: up to 2.0 GB of memory for the whole app, 0.5 GB of it before
  the start. In parts: 0.7 GB; 11 s to prepare and 19 s to write the file, 12 s to check and
  33 s to write when opening. Only the photos written when opening still go as text, one at
  a time. Not measured on Windows itself.

---

## Known, accepted costs

- The index's `lastModified` for the active competition may lag by up to 10 s
  behind the editor, and the map never writes it. The start page therefore reads the
  real last change from disk (`landingStorage.withRealDates`) before it sorts, shows
  or decides anything by it.
- The same look into the folder counts the photos. `photosRead` on the entry says whether
  that worked: `false` means `photoCount` is only what the index says, often 0, and must
  not be shown as a number. Missing means nobody has looked yet, or not
  since the browser's Back button brought the page back. It is for showing only and is
  never written into the index.
- Grid canvases behind the modal update on commit (≤150 ms after release)
  rather than per pointer-move.
- A delta carrying a nested object (`whiteBalance`, `circle`) captures that
  sub-object at schedule time, so a conflicting change to a *sibling* field of
  the same sub-object inside the 150 ms window is overwritten. Documented in
  `useDebouncedCommit`; it takes two different inputs within 150 ms.
- Writes started from `pagehide` are best-effort on OPFS. The debounce bounds
  the loss to the last interaction, and visibility-hidden usually fires first.
- **Candidate thumbnails bypass all of the above.** `photos/thumbs/{id}.jpg` is
  written by `utils/candidateThumbs.ts` through
  `StorageInterface.savePhotoThumb` — not through `writeJSON`, so it is not in
  the serial queue and never blocks a session write. It is deliberately
  fire-and-forget: a failed write only costs one regeneration next session, and
  the cache entry is flagged unpersisted so the next resolve retries. Thumb
  bytes are derived data — nothing in `session.json` references them — and they
  are deleted with the photo by `deletePhotosByIds`.

---

## Tests that pin this

- `shared-storage/__tests__/storageContract.test.ts` — both backends give the same
  answers, including for damaged and unreadable files.
- `competitions/__tests__/indexStore.test.mjs`,
  `landing/src/__tests__/unreadableIndex.test.tsx`,
  `landing/src/__tests__/windows.test.tsx` (the start page over the real
  `main.js`), `desktop/__tests__/mainProcess.test.js`, `atomicWrite.test.js`,
  `competitionsIndexParity.test.js` — damaged and unreadable files.
- `map-corridors/src/__tests__/sessionSafety.test.tsx` — the Map Corridors section
  above, with the real app over an in-memory file system.
- `map-corridors/src/__tests__/courseVariants.test.tsx`, `src/variants/__tests__/variantEdits.test.ts` —
  the variants of a course on both storages: damage, a full disk, the order of writes.
- `landing/e2e-web/two-tabs.spec.ts` — two tabs of one real Chromium: take-over, reload,
  crash, hung tab, Back button, deletion, no Web Locks, phones.
  `shared-storage/__tests__/competitionTab.test.ts`, `indexLock.test.ts` and
  `landing/src/__tests__/locks.test.tsx` — the same rules and the order of locks.
- `shared-storage/__tests__/fileSwap.test.ts`, `shared-project-file/__tests__/openProject.test.ts`
  — a file that is being replaced is never missing, and nothing is deleted because of it.
- `landing/src/__tests__/listNotLoaded.test.tsx`, `landing/e2e-web/list-not-loaded.spec.ts` —
  the start page while another tab holds the list, with a refused storage, and in a browser
  that cannot write files.
- `desktop/e2e/oneWriter.spec.ts` — the second start of the Windows app, and the
  editor's report to the list.
- `src/__tests__/competitionsList.test.ts`, `rebuiltIndex.test.ts` — the editor's side
  of the list.
- `shared-project-file/__tests__/` — a round trip on both backends, damaged and hostile
  files, and a failure, a cancel and a crash at every single step. `e2e/` repeats the
  main cases in a real Chromium; `pnpm run measure` measures time and memory.
- `src/__tests__/serialQueue.test.ts` — the ordering primitive.
- `src/__tests__/competitionServiceWriteQueue.test.ts` — coalescing, index
  throttle, flush isolation, write ordering.
- `src/__tests__/useCompetitionSystem.persistence.test.tsx` — failed saves,
  `flushPersistence`.
- `src/__tests__/useCompetitionSystem.sourceOfTruth.test.tsx` — edits, mode
  switches and additions overlapping slow saves.
- `src/__tests__/useCompetitionSystem.unsavedPhotos.test.tsx` — write-once photo
  files, failed photo writes, deferred deletion. Uses `support/opfsLikeStorage.ts`,
  where rewriting a file kills its `blob:` URLs as in a real browser.
- `src/__tests__/useCompetitionSystem.startup.test.tsx`,
  `src/__tests__/startupAndSaveScreens.test.tsx` — start-up outcomes and the
  screens for them.
- `src/__tests__/useDebouncedCommit.test.tsx`,
  `src/__tests__/PhotoEditorModalBody.test.tsx`,
  `src/__tests__/PhotoControls.test.tsx` — the preview/commit split.
