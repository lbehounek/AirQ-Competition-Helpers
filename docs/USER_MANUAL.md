# AirQ Competition Helpers — User Manual

A task-oriented guide for **competition organizers** preparing FAI Rally Flying
(and Precision) photo material. It covers the two tools end-to-end:

- **Photo Placement** (Map Corridors) — load the route, locate and cull your photos on the map,
  categorize them, and choose where the answer-sheet pages split.
- **Photo Editor** (Photo Helper) — lay the selected photos into print sets, fine-tune each
  image, and export the printable PDF.

The two tools share data automatically, so the natural flow is **Photo Placement →
Photo Editor**. Everything is stored on your computer (no account, no internet
required); see [Data & persistence](#data--persistence).

Both tools have the same blue bar on top: **competition › Photo Placement › Photo
Editor**. Click to move between them; the app saves your latest changes first. On the
right you see whether everything is saved, switch the language, and start a guided tour
with the question mark. The tour never starts by itself, it is only offered on the first
visit. The three dots hold the command that saves the competition to a file.

> 🇨🇿 Česká verze: [USER_MANUAL.cs.md](./USER_MANUAL.cs.md).

> For the design rationale and developer internals, see
> [`photo-map-culling/guide.md`](./photo-map-culling/guide.md) and the ADRs in
> [`photo-map-culling/decisions.md`](./photo-map-culling/decisions.md). For the
> story-level acceptance criteria, see
> [`photo-map-culling/user-stories.md`](./photo-map-culling/user-stories.md).

---

## 1. Install & launch

1. Download from the project's GitHub **Releases** page (Windows 10/11,
   64-bit) — there are two files:
   - `photo-helper-vX.Y.Z-setup.exe` — **recommended**; installs for the current
     user only (no administrator rights), lets you choose the folder and adds
     Desktop and Start-menu shortcuts.
   - `photo-helper-vX.Y.Z-portable.exe` — for USB sticks or computers where
     installing is not allowed; it unpacks itself on every launch, so it starts
     more slowly.

   Your competitions are kept when you move from the portable build to the
   installer — both use the same data folder.
2. The app is unsigned by design, so on first run Windows SmartScreen shows
   *"Windows protected your PC."* Click **More info → Run anyway**.
3. The start page opens. The first time it asks for the name of a competition; the bar
   at the top has the language switch (English / Čeština).

### One-time map setup (Mapbox token)

Map Corridors draws on map tiles. Open **Mapbox Token** in the **Settings** menu
and paste your Mapbox access token once; it is stored
locally and reused. Without a token the map background may not render, though
the rest of the workflow still works.

---

## 2. Pick a competition & discipline

A competition is created, renamed and deleted on the start page only, not in the tools.

- **On the web** you work with one competition. On the first visit you enter its name
  and discipline and go straight to photo placement. Next time the start page shows what
  is done (photos on the map, photos without a position, photos on the sheets) and
  highlights the step to go on with. **Start a new competition** does not delete the
  current one: it stays below under **Older competitions**.
- **In the Windows app** the start page is the same, and your other competitions stay in
  sight below, under **Other competitions**, with the last change and the number of photos.
  *"The number of photos could not be read"* means that the folder of that competition
  cannot be opened; it does not mean that the competition is empty.
  **Open** switches to one; with more than 8 there is a search field. Each competition is
  separate, with its own photos, route and settings.
  A new competition can also get a **Competition folder**: every save then starts in it.
  It is optional, and network folders cannot be used.
- When some competitions have not been changed for over 30 days, or you have more
  than 10, the start screen offers to **Clean up**. It lists each one with its
  last change, photo count (or that it could not be read) and the reason it is offered,
  and deletes only after
  you confirm. The selected
  competition is never on the list. Deleting is permanent.
- A whole competition can be kept in one file, see [5.1](#51-a-competition-in-one-file).
- Choose the **discipline**: **Rally** (two answer sheets, set 1 / set 2) or
  **Precision** (a single sheet). The discipline changes which controls appear —
  e.g. the set-split selector is Rally-only.

---

## 3. Map Corridors — locate & cull on the map

### 3.1 Load the route

Drag a **KML/GPX** route file onto the map. Map Corridors builds the route
(SP → TP1 … TPn → FP) and its navigation corridors. The turning points it reads
from the route drive the set-split selector later.

The map shows one route at a time. If you drop several route files, the first one is
used and the app names the others. A file that is damaged or contains no route changes
nothing: the current route stays.

The top bar shows whether your changes are **saved**. Going to the start page or the editor
waits for the last save.

### 3.2 Import photos

Drag a batch of **JPG/PNG** photos onto the same dropzone (routing is by file
type — no mode toggle):

- Photos **with GPS EXIF** drop as grey dots at their capture location; the map
  fits-bounds to show them all. A progress indicator appears for large batches.
- Photos **without GPS** collect in a **"No GPS" tray** at the edge of the map.
  Drag each onto its real location to place it (or click a tray row to drop a
  provisional pin you then move).

Re-importing the same file is skipped automatically (content-hash dedup), so you
can safely re-drop a folder without creating duplicates.

### 3.3 Decide on each photo

Click a photo's dot (or its row in the right-side list) to open its popup:

| Action | Meaning |
|---|---|
| **Track photo** (blue) | Keep it as an en-route photo → editor's track sets. |
| **Turning-point photo** (purple) | Keep it as a turning-point photo → editor's TP sets. |
| **Neutral** | Undecided — not sent to the editor. |
| **Rejected** | Discard — not sent to the editor. |
| **Label (A, B, …)** | Assign the answer-sheet label for scoring. |

- **Double-click** the thumbnail for a full-resolution preview.
- **Move the subject pin**: drag the dot to the actual subject if the capture
  point isn't where the feature is.
- **Compare variants**: Ctrl/Cmd-click (or Shift-click a range) several photos
  of the same turn, then **Compare** to pick the best one side-by-side.

### 3.4 The right-side photo list

Photos are grouped by decision: **Turning points – selected**, **Track photos –
selected**, **Neutral**, **Rejected**, **No GPS**. You can:

- **Drag a row between the two pick groups** to re-flag turning ↔ track.
- **Rename** a photo (pencil) to a workflow name like `TP1` — the custom name
  follows it into the editor without touching the original filename.
- **Delete** a photo from the competition (✕).

### 3.5 Map keyboard controls

The map answers the same keys as Google Earth, no matter where you last
clicked (only typing in a text field takes priority):

| Key | Action |
|-----|--------|
| **← ↑ ↓ →** | Pan the map |
| **Shift + ← / →** (or **Ctrl + ← / →**) | Rotate (compass turns with the map) |
| **Shift + ↑ / ↓** (or **Ctrl + ↑ / ↓**) | Tilt the view |
| **Page Up / Page Down** | Zoom in / out |
| **+ / −** | Zoom in / out |
| **N** | Face north |
| **U** | Look straight down |
| **R** | Reset the view (north + straight down) |

Hold a key to keep moving. The compass button in the top-left corner also
resets to north whenever the map is rotated.

### 3.6 Choose where the sheets split (Rally)

Use the **"Set 2 starts at"** selector at the top of the list and pick a route
turning point (TP1, TP2, …):

- Every photo whose position **along the route** is at or after that TP goes to
  **set 2**; the rest stay in **set 1** — for both track and turning photos.
- The chosen TP gets a **scissors badge** on the map, and a **"Set 2"** divider
  appears in the pick groups so you can see the cut.
- Choose **"No split"** for a single set (the default fill).

The turning points come from the **route**, so this works even if none of your
photos are turning-point photos. Precision competitions are single-set and don't
show this control.

### 3.7 Print the map or export it to Google Earth

Two toolbar actions turn what's on screen into something you can hand out:

- **Print Map** saves the whole route, with its turning points, photos and ground
  markers, as an A4 image at 300 DPI. It does not matter what part of the map you are
  looking at, but a photo or marker far from the route can be outside the sheet. It
  always comes out exactly A4 regardless of your Windows display scaling.
- **Export KML** writes the route, ground markers and photo pins to a `.kml` you can
  open in Google Earth. The button is there as soon as the map shows a route, a photo
  or a ground marker.

What the KML contains besides the photos and ground markers depends on the route file:

| Route loaded from | What is in the exported KML |
|-------------------|------------------------------|
| KML | Your file with its own colours, folders and notes. Only the name of the document changes to the name of the competition. Corridors are not added. |
| GPX | A new file with the route, the names of its points and the corridors as shown on the map. They stay in it when you load this file and export it again. |
| No route | Only the photos and ground markers. |

**You can load the exported KML again as a route.** The start point, turning points,
finish point and corridors come out the same. The photos and ground markers in it are not
loaded onto the map, and a photo named `TP1` is never taken for a turning point; the app
tells you how many it left out. The next export writes the photos and ground markers that
are on the map at that moment and replaces the earlier ones in the file. To pass on a
competition with its photos, do not use the KML.

**Both carry each photo's name**, so what you call a photo decides how readable
the export is. The printed map always shows the most useful identifier a photo
has:

| What the photo has | What prints next to its dot |
|--------------------|------------------------------|
| A custom name (renamed in the list) | `TP1` |
| A custom name **and** an answer-sheet label | `A - TP1` |
| Only an answer-sheet label | `A` |
| Neither | the camera filename, e.g. `DSC_0123.JPG` |

A labelled photo prints its label alone: the camera filename is left off,
because `A` is what the competitor looks for and `A - DSC_0123.JPG` would only
eat space on the sheet. A photo with neither still prints its filename, so no
dot is ever anonymous — but rename the photos you care about (pencil icon in
the photo list) before exporting, otherwise the sheet is a wall of camera
filenames. The **KML** additionally keeps the original filename in parentheses
(`A - TP1 (DSC_0123.JPG)`), so a pin in Google Earth always leads back to the
file on disk. Rejected photos are left out of both exports, matching what you
see on the map. Where several photos sit on the same spot, their names are
stacked one under another so they stay readable.

### 3.8 Send to the editor

Click **Send to editor (N)** — N is the number of picked photos. The selections
(and the split) cross to Photo Helper, which opens with the sets pre-filled. If
some no-GPS photos are still in the tray (not placed), the panel warns you,
because photos left in the tray don't transfer.

---

## 4. Photo Helper — lay out, edit, export

### 4.1 The sets

For Rally you get **Set 1** and **Set 2** (the two answer-sheet pages); Precision
has one. Photos sent from Map Corridors arrive already routed:

- Track vs turning-point by the category you chose.
- Set 1 vs Set 2 by the split you chose (or the default fill if none).
- Anything that doesn't fit a full sheet waits in the **candidate tray** below —
  drag it into any open slot.

If you **change the split** back in Map Corridors and return, the editor
re-flows the placed photos to match, **keeping each photo's crop and label**.

### 4.2 Edit a photo

Click a slot to edit: **brightness, contrast, sharpness, white balance**, plus
crop/zoom/pan. Labels (TP numbers / letters) are burned into the print at a
size tuned per discipline. Adjustments are non-destructive and persist.

### 4.3 "No photo" placeholders

For a turning point you have no photo of, click **Insert "no photo"** on an empty
slot. It reserves the position with a blank labelled cell so the surrounding
SP/TP/FP numbering stays correct. Placeholders print as a blank labelled cell and
never block export.

### 4.4 Add or remove photos manually

Use **Add photos** to import directly into the editor (duplicates are skipped).
Removing a photo that came from the map only removes it from the sheet — the
shared image stays available so re-sending from Map Corridors still works.

### 4.5 Export the PDF

Click **Export PDF**. The grids print at the chosen layout (portrait/landscape)
with Czech characters supported. If any photo's image data is missing, the export
shows a clear, actionable message (re-import or remove the affected cells) rather
than a raw error.

---

## 5. Data & persistence

- Everything is stored locally in the browser/Electron **OPFS** (Origin Private
  File System), per competition — photos, route, decisions, labels, and the
  split all survive restarts.
- If a photo or a change **cannot be saved** (for example, the disk is full), it
  stays on screen and a red message lists the photos concerned. Free up some space
  and click **Retry**; closing the page before that loses them. When you go back to
  the menu or to photo placement, the editor asks first.
- The two tools hand off through a single `map-picks.json` file per competition
  (one-way, Map Corridors → Photo Helper). **Unpicking** a photo in Map Corridors
  removes it from the editor on the next sync.
- **Several browser tabs:** you can have the map in one tab and the editor in another. The
  same tool with the same competition works in one tab only, so that the tabs do not
  overwrite each other's changes. The second tab says so, and **Continue here** takes the
  competition over: the first tab saves its work and then saves nothing more.
- **The Windows app** runs only once. Starting it again shows the window you already have
  open.
- No backend, no account, no internet (beyond map tiles) is required.

### 5.1 A competition in one file

A whole competition (route, photos, sheets and settings) can be saved to one ZIP file: as
a backup, for a colleague, or to move to another computer. A file from the web opens in
the Windows app and the other way round.

**Saving:** on the start page **Save to a file** next to any competition; in the map and the
editor the menu with three dots at the top right → **Save the competition to a file**. The app
prepares the file, names the photos that will be missing in it, and asks for the place after
you click **Save the file**.

- **The file contains the solution** (photo positions and the answer sheet). Do not give it to
  the crews.
- In Chrome and Edge the app knows that the file has been written. Firefox and Safari download
  it like any other file and do not tell the app how it ended. Wait until the browser shows the
  download as finished, and do not delete the competition before that.
- Safari on a Mac may unpack a downloaded ZIP by itself. Just compress the folder again.

**Opening:** on the start page **Open from a file**, or drop the file on the page.

- **In the Windows app** it is added to the list as another competition.
- **On the web** it replaces the current competition. The app asks first and offers to save that
  one; it is deleted only after the new one is completely open. Until then there must be room
  for both. If the current one was changed or opened in another tab meanwhile, the app asks
  again. If you save it as a download (Firefox, Safari), it stays among the older competitions;
  delete it there once the download has finished.
- When photos are missing in the file, the app lists them and you decide whether to open it
  without them.
- Opening can be cancelled; your stored competitions stay as they were.

On the web, **Start a new competition** offers to save the current one to a file as well. A
browser may delete its data after some time, the file stays with you.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| *"Windows protected your PC"* on launch | Click **More info → Run anyway** (the app is unsigned by design). |
| "The list of competitions was damaged" | The app rebuilt the list from the saved competitions; your photos and tracks were not changed. If the notice names competitions, check their discipline (Rally / Precision) before you open them. |
| "The list of competitions could not be loaded" | Nothing was changed. Press **Try again**; if it does not help, restart the app. |
| "The saved map data is damaged" | Nothing was changed. Press **Try again**. If it does not help, **Start with an empty map** keeps the damaged file as a copy next to the new one, but you will have to load the route and place the photos again. |
| "The competition data could not be loaded" | Nothing was changed. Check the free disk space and press **Try again**. |
| "The latest changes could not be saved" | The changes exist only in the open window, so do not close it. Free some disk space and press **Save again**. |
| "This is not a saved competition" | Choose the ZIP made by **Save to a file**. Routes (KML, GPX) and photos are loaded in Photo Placement. |
| "The file is damaged" when opening a competition | It was not downloaded or copied completely. Copy it again from where it came from. |
| "The file is from a newer version of the app" | Install the new version of the Windows app; on the web, reload the page. |
| "There is not enough space for the competition" | Free some disk space. On the web there must be room for the old and the new competition for a moment: save the old one to a file, delete it and open the file again. |
| A competition cannot be saved to a file because the latest changes were not saved | The file would miss them, so none was made. Free some disk space and press **Try again**. |
| "This competition is already open in another tab" | Press **Continue here**, or go back to the other tab. When you close that tab, the competition opens by itself after a few seconds. |
| "The other tab does not answer" | Switch to the other tab, which wakes it up. **Continue without waiting** loses the changes it has not saved. |
| "The other tab could not save all changes" | The competition stayed in the other tab and nothing was lost. Switch to it, save the changes and try again. |
| A KML exported by an older version has no start point (SP) or corridors | Versions 2.1 to 2.31 wrote the name of the competition over the start point. Load the original route file and export it again, or rename that point back to `SP` in Google Earth. Files from versions before 2.1 can be loaded as they are; the app only reports a point with an unknown name (`corridors_export`). |
| "The original route file could not be read" after an export | The exported KML contains the whole route, but not the colours, folders and notes of your file. To get them back, load the original route file again and repeat the export. |
| "The file … is damaged or is not a valid KML/GPX file" | The current route was not changed. Export the route again from the program it was made in. |
| Map background is blank | Set your **Mapbox token** in settings. |
| A no-GPS photo didn't reach the editor | It's still in the **No GPS tray** — drag it onto the map to place it, then re-send. |
| A photo you know has GPS landed under **No GPS** | Most often it's a *copy* of the original (from a messaging app, or an export) — those are stripped of GPS on the way and import as a separate photo. Check the filename against the one on the map. If the import instead reported *"could not be opened"*, the file wasn't readable at that moment (moved, or on a card/network drive that dropped out) — put it back and import it again. |
| The printed map shows only camera filenames | Nothing was renamed or labelled. Rename the photos in the list (pencil icon), or give them answer-sheet labels — either one replaces the filename on the print. See [3.7](#37-print-the-map-or-export-it-to-google-earth). |
| "Set 2 starts at" selector is missing | You're in **Precision** (single-set), or the **route has no turning points** loaded. |
| Fewer photos arrived than expected | Check the panel's no-GPS warning; only **picked** photos transfer. |
| *"Competition not found"* or *"could not be read"* instead of the editor | Click **Retry**. If it stays, click the competition on the left of the top bar and open it from the start page. Nothing is deleted or replaced by an empty competition. |
| A warning says a set holds more photos than its page has cells | An older version could overfill a set. Remove photos or drag them to **Candidates** until 10 are left; PDF export is blocked until then so that no photo goes missing. |
| PDF export reports missing images | Re-import the affected photos in the editor, or remove those cells, then export again. |

---

## 7. Glossary

- **SP / TP / FP** — Start Point / Turning Point / Finish Point of the route.
- **Track photo** — an en-route photo (between turning points).
- **Turning-point photo** — a photo of a turning point.
- **Set 1 / Set 2** — the two answer-sheet pages (Rally).
- **The break / set-split** — the route turning point where set 1 ends and set 2
  begins.
- **Candidate tray** — the holding area in the editor for photos not yet placed
  in a slot.
- **Placeholder** — a reserved "no photo" slot for a missing turning point.
