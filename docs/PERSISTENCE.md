# Persistence — how an edit reaches disk

Scope: `frontend/photo-helper`. Everything below sits **above**
`StorageInterface.writeJSON`, so OPFS (web) and the Electron native backend
behave identically.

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
- **Nothing unsaved is discarded silently.** Creating or opening another
  competition is refused while something is unsaved. This is checked twice, before
  loading the other one and right before it replaces the open one
  (`replaceCompetition`), because the open one stays editable meanwhile. Leaving
  the editor goes through `leaveEditor` (AppApi), which asks first
  (`LeaveUnsavedDialog`).
- **Start-up ends in a competition or a `startupFailure`** (`not-found`,
  `unreadable`, `unsupported`, `storage`), shown by `StartupScreen`. A first
  competition is created only when none exist, never in place of one that could
  not be read.

---

## Service-level rules

- **One FIFO queue** (`@airq/shared-storage`'s `createSerialQueue`) orders
  every writer of `session.json` and `competitions-index.json` in this
  renderer. `writeJSON` promises no ordering across overlapping calls, and both
  files are whole-file snapshots.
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
  after the `session.json` without it is on disk.
- **The index leaves the hot path.** `competitions-index.json` carries only
  `name` / `photoCount` / `lastModified`. It is rewritten immediately when
  name or photoCount changed, otherwise at most every `INDEX_REFRESH_MS`
  (10 s); a skipped `lastModified` is recorded in `indexDirty` and applied by
  the next flush. Canvas edits change none of those fields.
- **`flushPendingWrites()`** retries session payloads left by failed writes,
  then applies the owed index patches. Per-entry isolation: one failure never
  blocks the others, a `NotFoundError` (directory gone) drops that payload for
  good, and the first error is rethrown at the end.

### Invariants a change must not break

| Invariant | Why |
| --- | --- |
| Public mutators enqueue **exactly once** | Two enqueues per call double the writes and reorder bursts. |
| Private helpers (`writeSessionNow`, `writeIndexEntryNow`, `refreshIndexEntryIfNeeded`, `getCompetitionsIndex`, `saveCompetitionsIndex`) **never** enqueue | Re-entering the queue from inside a task deadlocks silently. |
| Publish **before** the first `await` | A `pagehide` caller must have its payload owed even if the write never lands. |
| The delete tombstone runs **inside** delete's queued task | FIFO then guarantees no earlier task is still holding a snapshot that would re-create the directory. |
| Only `publishCompetition` writes the live session | A second writer (an effect, a `setState` after a write) brings an older snapshot back and the next edit is built on it. |
| Only the **newest** failed write is reported | An older failed snapshot is contained in the newer one, whose own result follows; reporting it would raise a false alarm. |

---

## Flush points

`useCompetitionSystem.flushPersistence()` never rejects. It waits for the saves
in progress (`runningSavesRef`; a photo whose write is about to fail is not in
`saveProblem` yet), drains the service, retries what failed, and **returns what is
still unsaved**, or null. It is called at every point where the renderer is about
to stop running or the data underneath it is about to change. Only `pagehide` /
visibility-hidden (nobody to ask) and delete (the user is discarding it) may
ignore the result:

- `pagehide` and `visibilitychange → hidden` (AppApi)
- **Back to menu** / **Switch to placement**, desktop and web (`leaveEditor` in
  AppApi)
- competition **create / switch / delete** (the hook) — always *before* any
  `revokeSessionBlobUrls`, so queued photo files are written while their `blob:`
  URLs are alive. A mode switch needs no flush, it keeps the URLs
- apply-to-all / sync-label-to-all flush the *editor* debounce (not the
  service queue) so the fan-out reads the value the user just set

---

## Known, accepted costs

- The index's `lastModified` for the active competition may lag by up to 10 s.
  `CompetitionSelector` sorts by it, but its list is only refreshed on
  create / switch / delete / rename — all of which flush first.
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

- `src/__tests__/serialQueue.test.ts` — the ordering primitive.
- `src/__tests__/competitionServiceWriteQueue.test.ts` — coalescing, index
  throttle, flush isolation, delete tombstone, write ordering.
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
