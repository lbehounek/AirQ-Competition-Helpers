---
name: shared-shell
description: The one frame of all AirQ screens (bar with the three steps, theme, language, save state, guided-tour offer) in frontend/shared-shell. Use before changing a header, a colour or theme value, the name of a tool, navigation between the start page, Photo Placement and Photo Editor, the guided tours, or before adding a screen or a control that manages competitions.
---

# Shared shell

The start page, Photo Placement (`map-corridors`) and Photo Editor (`photo-helper`)
are separate bundles that must feel like one application. Before 2026-12-28 each had its
own header, names and abilities, the start page was a menu that knew nothing about the
work done, and competitions were managed in two places. The owner found it disjointed
and approved this: one bar, a start page that shows progress, tours only on request.

| Need | Where |
|---|---|
| Bar: competition › placement › editor, save state, language, help, menu | `ShellBar` |
| Save a competition to a file, open one, ask before a new one | `@airq/shared-project-file/screens`; pages only mount the dialogs |
| Colours, buttons, fonts | `theme`, `SHELL_BLUE`; no app has its own theme |
| Names of the steps, both languages | `shellText(locale, 'map')`, `'editor'`; never type them again |
| Language, its switch and `t` | `createI18n` in `@airq/shared-shell/i18n`; each app only adds its texts |
| Icon of a step | `StepIcon` |
| Offer of a tour, its "1 z 11" | `TourOffer`, `tourProgressText` |

Rules:

1. **Leaving goes through the app's own save-first path** (`leaveFor` in the map,
   `leaveEditor` in the editor). `onNavigate` must never set the address directly.
2. **Competitions are managed on the start page only.** Two places with different
   behaviour caused lost work before.
3. **`saveStatus="saved"` only when it is true**: nothing pending and something was
   written in this visit. Otherwise `idle`.
4. **A tour never starts by itself.**
5. A page left open must notice that its competition was renamed or deleted on the
   start page: `watchPageReturn` (shared-shell) says when to look,
   `wasCompetitionDeleted` (shared-storage) says whether to close. Never write into
   the folder of a deleted competition: one file brings it back into the list.
6. A page may come back from the browser's memory (Back button). State such as
   `leavingTo` has to be reset on `pageshow` with `persisted`, and numbers the visit may
   have changed must not be shown as counted (`forgetPhotos` in `landing`).
7. New usage events need an entry in the relay's allow list (`relay/a.php`) and its
   upload, otherwise they are thrown away: see `docs/analytics.md`.
8. When the focused button leaves the page (deleted row, closed form, disabled while
   saving), say where the focus goes: `useNextFocus` in `landing`. It never takes the
   focus from where the user has put it meanwhile.
9. **The menu of the bar is for the competition as a whole** (now: save to a file). It appears
   only when the page passes `onSaveToFile`. The page also passes `savePending`, the routine
   it hands a competition over to another tab with; when that says no, no file is made.
   While the file is written, `competitionTab.waitForFile` holds back the hand-over to another
   tab and a delete on the start page. Any new long write to a file outside the storage has to
   call it too. A download cannot be waited for. Nothing may cut such a tab off without asking
   the user (`DeletionWait` in shared-storage). A deletion only asks the tools to get ready;
   they keep the competition until it can no longer be cancelled.
10. **Icons:** `ArchiveOutlined` saves to a file, `UnarchiveOutlined` opens one. `Download` is
   an export of the map and `UploadFile` a route; do not mix them.
11. **Opening a file deletes nothing**, on the web neither (owner, 2026-12-30): the competition
   open until then stays among the older ones. And nothing may be deleted on the strength of
   a download: the page cannot know how it ended, and deleting the photos breaks one that
   still runs. See "One competition in one file" in `docs/PERSISTENCE.md`.
12. Check 320, 375, 440 px and landscape after every change of the bar.

The start page of the Windows app is `frontend/landing` too. A difference between the web and
Windows belongs into `landing/src/services/platform.ts`, or into `shared-platform` when the
other apps need the same (`isWindowsApp`, `goToStart`, `openTool`, `downloadBlob`), or, for a text, under `desktop` in
`landing/src/locales/*.json`; never into a second page. See the `windows-app` skill.
