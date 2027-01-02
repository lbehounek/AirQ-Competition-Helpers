# AirQ Competition Helpers — User Manual

A task-oriented guide for **competition organizers** preparing photo material for FAI Rally Flying and
precision flying, and for ultralight competitions by the rules of LAA ČR. It covers the two tools end-to-end:

- **Course and photos** (Map Corridors) — draw the course or load it from a file, locate and
  cull your photos on the map, categorize them, and choose where the answer-sheet pages split.
- **Photo Editor** (Photo Helper) — lay the selected photos onto print sheets, fine-tune each
  image, and export the printable PDF.

The two tools share data automatically, so the natural flow is **Course and photos →
Photo Editor**. Everything is stored on your computer (no account, no internet
required); see [Data & persistence](#data--persistence).

Both tools have the same blue bar on top: **competition › Course and photos › Photo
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

### More maps (Mapbox token, optional)

Course and photos works right away, it only needs an internet connection. **On the web** a new
competition starts on the **Mapy.com** map. **The Windows app** does not have Mapy.com yet and
starts on **ESRI Streets**. The competition remembers the map you choose. When the app does not
have that one, it shows another in its place and keeps your choice. To add the Mapbox maps in the Windows
app, open **Mapbox Token** in the **Settings** menu and paste your Mapbox access token
once; it is stored locally and reused.

If Course and photos is open at that moment, a message above the map offers **Load
again**. It saves your work first, and the map uses the new token after that. To go back
to the maps without a token, clear the field, save it and load the map again. A
competition saved with a Mapbox map is then shown on Mapy.com, or on the ESRI map where there
is none.

---

## 2. Pick a competition & discipline

A competition is created, renamed and deleted on the start page only, not in the tools.

- **On the web** you work with one competition. On the first visit you enter its name
  and discipline and go straight to the course. Next time the start page shows what
  is done (the course, photos on the map, photos without a position, photos on the sheets) and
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
- Choose the **discipline**: **Rally** (two answer sheets, Sheet 1 / Sheet 2),
  **Precision flying** (a single sheet) or **Ultralight flying (UL)** by the rules of LAA ČR,
  for which you also choose the class (see [3.9](#39-ultralight-flying-ul-by-the-rules-of-laa-čr)).
  The discipline changes which controls appear.

---

## 3. Map Corridors — locate & cull on the map

### 3.1 The course

You can **draw** the course on the map or **load it from a file**. An empty map offers both,
and so do the buttons above it later.

#### Drawing a course

1. Press **Draw course** and click the map: SP, the turning points, FP. The app names the
   points itself. With a mouse you see how long the next leg will be before you click. End
   adding with **Enter** or **Esc**, or with the **Add points** button.
2. Click a leg and choose what it goes along: **Straight**, **Road**, **Farm track**,
   **Railway**, **River**, **Power line** or **Combination**. Only what **both points of the leg**
   lie on is offered; how to get them there is [right below these steps](#a-leg-along-a-road-river-railway-or-power-line).
   All the choices are drawn on the map together, each with its length; point at one with the
   mouse and it stands out. There is data for Czechia only; elsewhere a leg is straight. For
   legs over 100 km the search takes several seconds; you can go on drawing.
3. A leg along a road or a river starts with **no corridor**. The switch at the leg turns the
   corridor on; along a very winding river its edges come out jagged.
4. A point is a dot exactly at its place with the name beside it. Where names would cover each
   other, a name appears when you zoom in. Drag a point to move it; **Esc** during the drag leaves it where it was. To insert a point,
   drag the plus that appears when the mouse is over a leg; on a phone tap the leg first.
   **Delete** removes the selected point. On a phone or with the keyboard you can also move the
   map and use **Add a point at the map centre** and **Move the point to the centre**. **Undo**
   (Ctrl+Z) takes back every step and **Redo** (Ctrl+Shift+Z) makes it again; the buttons say
   which step it is, such as *"moving TP 3"*.
5. Press **Use this course**. The app computes the corridors and gates and opens the map with
   the photos.

##### A leg along a road, river, railway or power line

A leg goes along a road only when **its start and its end both lie on it** (within 25 m). The
course never jumps away from a point that does not. A click on a map of a large area is hardly
ever exactly on a road, so this is how to get the point there:

1. Click the points roughly where you want them and select the leg.
2. Under the ways it says which point lies where not, such as *"Neither SP nor TP 1 is on a
   road"*, and below it is the button **Move both points to the road (120 m and 40 m)**. Point at
   it with the mouse before you press it: rings on the map show where the points will go.
3. Press it. The points move and the leg goes along the road right away. It has no corridor
   then, as always when it follows the map. One **Undo** takes both back.

The app offers lines up to 1 km from a point that really lead to the other point, the nearest
first; the rest are under **More choices**. When the nearest railway or power line does not lead
there, it tries the next ones behind it. It never moves a point by itself. If a neighbouring leg
would lose its way by the move, that is said under the button; the app checks it beforehand.
You can also drag the point to the road yourself; zoom in for that.

- **"No suitable way …"** means that both points lie on such a line, but the app found no
  connection between them, or only a long way round or one that turns back.
- **"The first 840 m of the leg are straight, only then it goes along a road"** appears in courses
  from an older version, which went to the road over the fields. Such a leg stays as it is until you
  move the point or choose **Make the whole leg straight**.

- **Find an airfield** (the magnifier on the map) moves the map to an airfield by its name, a
  village or its code, such as LKTB, and marks it until you close the search. The drawing of a new
  competition opens where you drew last; only this browser remembers that.
- **Corridors on the map** shows the corridors and gates in faint green while you draw, exactly
  as the course will get them once it is used. They change while you drag a point, too. The
  switch is above the list of legs and the browser remembers it. A leg whose way is still being
  searched has no corridor yet.
- **Headings and times for the map and the flight plan.** Straight legs show their true heading in
  degrees, without wind and without magnetic variation; north is 360°. Legs along a road, a river
  and the like have none. Type a **Ground speed** in knots above the list and every leg and the
  whole course show the flight time in still air, turns not counted. Without a speed there are no
  times. The browser remembers the speed; it is not stored with the competition or in the file.
- **Follow the map** finds a more interesting course through your points along roads, rivers,
  railways and power lines. First it only shows it: dashed on the map, and in a message how many
  legs would change, how much longer the course would be and which legs would lose their corridor.
  The course changes when you press **Use the suggestion**. Legs you have chosen yourself and legs
  from a file stay as they are, also a leg where you confirmed **Straight** and a leg from an older
  version that begins off its line. It never makes a leg straight that already follows something. Take
  a used suggestion back in one step with **Undo**, in the bar or in the message. It suggests ways only
  between points that lie on a road, river, railway or power line. The message says how many
  points lie on none; you can move them when you select their leg.
- **Rules** watch the length and number of legs, the total length and the turns, for rally,
  precision flying or your own values. They are off at first, and they only comment on the
  course, they never forbid it.
- **Airspace** is on the map from the start. The button chooses what the map shows;
  **prohibited, restricted and danger areas are always shown** and cannot be switched off. While you
  are not adding points, a click on airspace lists all of it at that place, with the heights.
  Airspace is an outline with a soft band on its inner side, and nothing covers the map under
  it. Each kind has a line of its own, shown in the choice: full and thick for prohibited,
  restricted and danger areas, full and thin for controlled ones, long dashes for temporary ones,
  dots for airfields, and a dash and a dot for parachuting and paragliding. Only **prohibited
  areas are filled**, lightly in red with a sparse hatching. The areas the course crosses or the
  mouse is over have a stronger outline and a bolder name. Legs are checked against all
  of it: each leg says how many areas it crosses, with the icon of the most serious kind and with
  the prohibited ones by name; click the leg to see all of them with their heights. Until airspace has loaded, the app says so.
  **The data cover only Czechia,** and only airspace that begins below 5,000 ft or FL 50. A leg that
  also goes abroad says so: no airspace at it means nothing there. It is for planning the course only; before a flight, AIP and NOTAM apply. The same button is on
  the map with the photos. The **Licences of the map data** are under the choice.
- On a phone held upright the map has nearly the whole screen and the list of the course is a line
  at the bottom. Pull it up or tap it: it opens to a half and then fully; with a keyboard use the
  arrows. Tapping a point or a leg on the map opens it by itself. The tabs of the app are hidden
  while you draw and come back after **Close**.
- On a small screen the messages fold into one line; **Show** opens them.
- The **?** button in the bar shows a short tour of this screen only while you are drawing.
- The drawing is saved by itself. When you close it, the map and the start page remind you of
  the **unfinished course**, and you can go on another day. Steps can be taken back until you close
  the page, also after you have closed the drawing or used the course.

##### Saving, and variants of a course

What you draw is saved by itself. A **variant** is a named version of the course on top of that: save
one, try another, and come back to it or compare them at any time.

- **Save** (Ctrl+S, ⌘S on a Mac) offers a name the first time and saves a new variant. After that it
  saves the changes to the one on screen. **Undo** takes an overwritten one back until you close the page.
- **Save as a new variant** (the arrow beside **Save**, or Ctrl+Shift+S) leaves the first one as it
  is. There can be at most 12.
- The button with the name of the variant above the list opens **Variants of the course**. There you
  can open, compare, rename, duplicate or delete each one. **Course in use** marks the one the
  corridors and photos go by, **On screen** the one you are drawing, and **edited** says that you
  have changed it since it was saved.
- Before another variant is opened over a changed course, the app asks whether to save that one.
  Opening, deleting and **Back to the saved one** can all be undone.
- **Compare** draws the other course on the map as a dashed grey line, and puts side by side the
  lengths, the legs that differ, the broken rules, the airspace and the photos outside the corridor.
  It stays open while you go on changing the course.
- **Use this course** uses what is on screen. It never writes into a variant.
- Variants are kept on this device and in the [file of the competition](#51-a-competition-in-one-file).
  An older version of the app does not open a file that has variants.

#### The map sheet

The **Map sheet** button on the map of the drawing (top right, under the choice of the base map)
lays a sheet of paper on the map. What lies inside the frame is printed exactly to scale, for
example 1 km as 5 mm.

- **The first click** lays the sheet at once: around the course if there is one, otherwise in the
  middle of the map. It is turned to landscape or portrait, whichever fits the course better.
- **To the middle of the map** brings the sheet to where you are looking. **Zoom to the sheet**
  fits the map to the whole sheet; the map never moves by itself when you change the paper or
  the scale. You can lay a sheet without any course, just to see which piece of the country a
  map at that scale shows; the map zooms to a sheet when it is first laid.
- **On the photo map** the frame of the sheet is visible, too. It is laid, moved and printed in
  the drawing, which **More → Map sheet** opens.
- **Moving it:** drag the sheet by the dark label **Move the sheet** above its top left corner
  (below its bottom left one when there is no room above), or by its edge. With a
  keyboard the arrows move the label by 1 km, with Shift by 5 km. The map pans and zooms under
  the sheet as before and the sheet stays where it is. A click on the map still adds a point,
  also on the edge of the sheet.
- **Paper, orientation and scale** are in the panel: A4 or A3, landscape or portrait, and
  1 : 200 000 (as the Czech aeronautical chart), 1 : 250 000, 1 : 100 000 or 1 : 50 000. The label on
  the frame says what the sheet covers, for example "A4 · 1 : 200 000 · 57 × 40 km".
- **The free margin along the edge** (0 to 10 NM) is the dashed line inside the frame. Points of
  the course should stay out of it, so that they are not at the very edge of the printed map.
- **What does not fit:** the panel names the points off the sheet, the points in the margin and
  the legs that leave the sheet. **Show** moves the map to them. The same sentence is in the list
  of the course while the panel is closed.
- **Place around the course** centres the sheet on the course and turns it if needed. When the
  course does not fit, it says so and suggests another scale or A3.
- **Undo** (Ctrl+Z) takes back steps with the sheet like steps in the course, in the order you
  made them.
- **Print the sheet (PDF)** saves a page of exactly the size of the paper with the course, its
  points and their names, and the corridors if you want them. The page has a scale bar in km and
  NM and the source of the map. **Print at actual size (100 %)**, not "fit to page", or the scale
  is wrong. The map has 5 mm of white around it, because most printers do not print to the edge;
  the frame on screen shows exactly what is printed. The page has 300 DPI; the base map under
  the course has 150 DPI, so that the names of villages can be read on paper. The Mapy.com map is
  not printed, the ESRI one takes its place.
- The sheet is **laid out like a printed aeronautical chart** (Lambert conformal conic, parallels
  49° and 51°) about the meridian through its middle. So it stands upright, north is up in the
  middle of the page, and only its sides lean slightly towards each other, as meridians do. In Czechia the scale
  is exact to 0.02 %; far from Central Europe the panel says by how much it is off.
- The sheet belongs to the competition, not to one course or variant: it stays where it is when
  you change the course, open another variant or close the drawing without using it. What lies
  off the sheet is always told of the course on screen. It is saved by itself and is part of the competition file.
  **Remove the sheet** deletes it.

#### Changing the course

**Edit course** also opens a course from a KML or GPX. With the first change of a course from
a file the app says that the export will no longer have its colours and notes. Before a change
is used, the app lists what it will do: which photos and ground markers will be outside the corridor or at
another point, where Sheet 2 will start, which photo names and sheet titles will no longer fit.
Photos are listed by their labels, those without one by their leg. Rejected photos and photos of
turning points are not counted. It also offers to rename photos after the new points.

- **Photos stay where they are.** Nothing is deleted or moved.
- Titles of the sheets in the editor are only reported; correct them there yourself.
- Sheets and PDFs printed before the change are no longer valid, print them again.
- **Show on the map** in the message after the change moves the map to the photos and ground markers that
  are now outside the corridor and highlights them in red. One you move, reject or delete is no
  longer highlighted.
- **Restore previous course** works until you close the page.

#### A course from a file

Drag a **KML/GPX** route file onto the map. Map Corridors builds the route
(SP → TP1 … TPn → FP) and its navigation corridors. The turning points it reads
from the route drive the set-split selector later.

The map shows one route at a time. If you drop several route files, the first one is
used and the app names the others. A file that is damaged or contains no route changes
nothing: the current route stays. If the file would replace a course you have drawn, or an
unfinished drawing, the app asks first.

Load a file with only the course in it. With thousands of other lines drawn over the
course the app cannot follow the drawn legs and takes each one as a straight line. It
says so above the map; a photo beside a curved leg may then be measured from the wrong
turning point.

Warnings about the course are one line above the map. **Details** shows all of them.

A point of the course is a dot exactly at its place with the name beside it. The name covers a
photo or a ground marker only when there is no other room for it.

**Show the whole course** in the left upper corner of the map shows the course and the photos
around it at once. Prohibited, restricted and danger areas are always on
this map, too. The button **Airspace** beside it adds the other kinds, the same as while drawing.

The top bar shows whether your changes are **saved**. Going to the start page or the editor
waits for the last save.

### 3.2 Import photos

Drag a batch of **JPG/PNG** photos onto the same dropzone (routing is by file
type — no mode toggle):

- Photos **with GPS EXIF** drop as grey dots at their capture location, and the map
  shows the course together with them. A progress indicator appears for large batches. The
  message then says how many photos are on the map and how many have no GPS.
- Photos **without GPS** collect in a **"No GPS" tray** at the edge of the map.
  Drag each onto its real location to place it (or click its row in the list to drop a
  provisional pin you then move).
  **On a phone or tablet** tap the photo (on a phone they are the first in the photo
  list), move the map under the cross and choose **Place here**. A photo place and
  a ground marker from the bar above the map are placed the same way
  (on a phone they are under **More**).

Re-importing the same file is skipped automatically (content-hash dedup), so you
can safely re-drop a folder without creating duplicates.

Files that are not JPG or PNG, or are damaged, are listed by name with the reason; the
others are imported. An iPhone saves photos as **HEIC**, which the tools cannot open:
see [Troubleshooting](#6-troubleshooting).

### 3.3 Decide on each photo

Click a photo's dot (or its row in the right-side list) to open its window. On a phone it is
at the bottom over the full width, and **Back to the list** returns to the photo list. Only one
window is open at a time; the cross, Esc or a click elsewhere on the map closes it, and the
changes made in it are already saved.

| Action | Meaning |
|---|---|
| **Track photo** (blue) | Keep it as an en-route photo → editor's track sheets. |
| **Turning-point photo** (purple) | Keep it as a turning-point photo → editor's turning-point sheets. |
| **Neutral** | Undecided — not sent to the editor. |
| **Rejected** | Discard — not sent to the editor. Its label is released for another photo and it has no line in the answer sheet. |
| **Label (A, B, …)** | Assign the answer-sheet label for scoring. Labels are assigned only here; the editor takes them over. A rejected photo cannot have one. |

- **Double-click** a photo, or click the picture in its window, for a full-resolution preview.
- **Move the subject pin**: drag the dot to the actual subject if the capture
  point isn't where the feature is.
- **Compare variants**: Ctrl/Cmd-click (or Shift-click a range) several photos
  of the same turn, then **Compare** to pick the best one side-by-side.
  The others are rejected. If the winner has no label and exactly one of the others
  had one, the winner takes it over. A turning-point photo does not take it over; the
  label is only released.

### 3.4 The right-side photo list

On an upright phone the list is a line at the bottom that says how many photos there are and how
many have no GPS. Pull it up or tap it: it opens over half of the screen, and the second time over
nearly all of it. When you open a photo from it, it folds, and **Back to the list** puts it back
where it was.

Photos are grouped by decision: **Turning points – selected**, **Track photos –
selected**, **Neutral**, **Rejected**, **No GPS**. You can:

- **Drag a row between the two pick groups** to re-flag turning ↔ track.
- **Rename** a photo (pencil) to a workflow name like `TP1` — the custom name
  follows it into the editor without touching the original filename.
  On a phone, renaming and deleting are under the three dots of the row and in the window of
  the photo.
- **Delete** a photo from the competition (✕). If the Photo Editor has it on a sheet, it
  stays there with its picture, but it has no label from the map any more. If it only
  waits among the unplaced photos, it disappears from there too; a photo you put there yourself from
  a sheet stays. The question before deleting says which of these applies.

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

### 3.6 Choose where Sheet 2 starts (Rally)

Use the **"Sheet 2 starts at"** selector at the top of the list and pick a route
turning point (TP1, TP2, …):

- **Track photos** are split by the **leg** they belong to: legs from that TP on go
  to **Sheet 2**, legs before it to **Sheet 1**. It is the same leg the answer sheet
  prints ("from TP 4"), so a photo close to the chosen TP can still belong to the
  leg that ends there and to Sheet 1.
- **Turning-point photos** are split by their **name**, never by where they were
  taken. `SP`, `tp4`, `TP 4` or `TP4 (2).jpg` says which point the photo belongs
  to: points before the chosen TP go to **Sheet 1**, the chosen TP and later ones to
  **Sheet 2**. The letters and the number must be the same as on your route: when it
  has `CP 4`, name the photo `CP4`.
- A name like `DSC_0123.JPG` does not say any point. A message under the selector
  tells how many such photos there are, and the list shows them under **"Sort in
  the editor"**. Rename them with the pencil and they go to the right sheet; otherwise
  the editor fills them into the sheets in order and you move them there yourself.
- **The labels (SP, TP1 … FP) are printed by position, not by the name.** A photo that
  comes to a sheet later is put at the place of the point its name says (`TP4`, `FP`). When the
  name says no point, or you have sorted the photos differently from the route, it goes to the
  end and the editor asks before the PDF. Always check the order of the turning-point photos in
  the editor and drag them into the order of the route.
- When a photo would be printed with another label than its name says (`TP4` as TP5), the
  editor lists it before the PDF. It happens when one point has two photos, a point has none
  or photos are swapped. For a point without a photo, keep its place with **Insert "no
  photo"**. Photos whose name says no point cannot be checked this way.
- The chosen TP gets a **scissors badge** on the map, and a **"Sheet 2"** divider
  appears in the pick groups so you can see the cut.
- **"When Sheet 1 is full"** takes the split away: what does not fit on Sheet 1, the editor puts on
  Sheet 2.

The turning points come from the **route**, so this works even if none of your
photos are turning-point photos. Precision flying has one sheet, so its competitions don't
show this control.

### 3.7 Print the map or export it to Google Earth

Two toolbar actions turn what's on screen into something you can hand out. What has no room in
the toolbar, mostly on a phone, is under **More** at its end:

- **Print Map** saves the whole route, with its turning points, photos and ground
  markers, as an A4 image at 300 DPI. It does not matter what part of the map you are
  looking at, but a photo or marker far from the route can be outside the sheet. It
  always comes out exactly A4 regardless of your Windows display scaling. The small text
  in the bottom right corner names the source of the map you printed (ESRI, Mapbox), and
  OpenStreetMap for a course along roads or rivers. The Mapy.com map is not printed, the
  ESRI one takes its place. When the competition has a **map sheet** (3.1, The map sheet), the
  button first asks what you want: the whole course on an A4 as before, or **exactly the cut-out
  of the sheet at true scale** as a PDF, with the photos and ground markers. Print the PDF at 100 %.
- **Export KML** writes the route, ground markers and photo pins to a `.kml` you can
  open in Google Earth. The button is there as soon as the map shows a route, a photo
  or a ground marker.

What the KML contains besides the photos and ground markers depends on the route file:

| Route loaded from | What is in the exported KML |
|-------------------|------------------------------|
| KML | Your file with its own colours, folders and notes. Only the name of the document changes to the name of the competition. Corridors are not added. |
| GPX | A new file with the route, the names of its points and the corridors as shown on the map. They stay in it when you load this file and export it again. |
| Drawn or changed in the app | A new file with the course, the names of its points and the corridors. Legs without a corridor are dashed, and they stay without one when the file is loaded. |
| No route | Only the photos and ground markers. |

**An older version of the app gives the legs without a corridor one** when you load such a KML
in it, and says nothing about it. So update the app on the other computer first.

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
(and the split) cross to Photo Helper, which opens with the sheets pre-filled. If
some no-GPS photos are still in the tray (not placed), the panel warns you,
because photos left in the tray don't transfer.

---

### 3.9 Ultralight flying (UL) by the rules of LAA ČR

A competition of ultralights follows the Sporting Code for UL of LAA ČR (art. 2.8 and 2.10). On
the start page choose the discipline **Ultralight flying (UL)** and under it the **class**:
**A**, or **B, C** (classes B and C share their rules; this one is preselected). One competition
has one class. When both A and B are flown, found two competitions; the list, the top bar and
the dialogs for saving to a file tell them apart as **UL · A** and **UL · B, C**. The class can
be changed later in the header of the competition on the start page. It only changes what the
app checks, never the course or the photos.

What differs from a rally:

- **Distances are in kilometres**, speed in km/h.
- **Photos are numbered** 1 to 20, letters are not used. The photos go on two sheets and are
  numbered through.
- **A photo may lie right after the start.** After a turning point it should be at least 2 km.
- In Czech the **points of the course** are called VBT, OB 1, OB 2… and KBT, on the map, in
  lists, in the printed map and on the answer sheet. In English they stay SP, TP, FP, and a KML
  file always stores them as SP, TP, FP.
- **The window of a photo or a sign** says how far the place is from the point before and from
  the axis of the course, for example *"Distance from TP 3: 7.42 km · 180 m from the axis"*. A
  photo and a sign to find may lie at most 200 m from the axis.
- **The menu of signs** has two groups: **Turning points** (7 letters, each marks a turning
  point) and **To find along the track** (9 symbols the crew looks for).
- **The answer sheet** has the class and the unit in its head (*Distance (km)*), the photos by
  their numbers and the points by their names.

#### Drawing the course, and the map sheet

- Lengths of legs and of the course are in km, speed in km/h (50 to 300).
- Under **Rules** choose **UL (LAA ČR)**; the class of the competition decides what is checked.
  Own limits are typed in km. Breaches are advice only: the course can always be used, saved
  and printed. For two legs that come near each other, **Show the place** shows where.
- **The map sheet** has its margin in km, starts at 1 : 200 000, the scale the rules count
  with, and prints a scale bar in km. Print at 100 %.

#### Photo Editor

- Photos have numbers 1 to 20 through both sheets; letters cannot be chosen.
- Turning-point photos are labelled by their order on the sheet (VBT, OB1, OB2 … KBT in Czech).
- Type the last turning point of Sheet 1 into its title and Sheet 2 is named after it, unless
  you gave it a title of your own.
- Files named `vbt`, `ob1`, `ob2`, `kbt` (or `sp`, `tp1`, `fp`) dropped as a folder line up
  along the route.
- Before the PDF the editor lists track photos without a circle (art. 2.8.7(a)). It is a
  reminder; you can print anyway.

#### Check by the LAA rules

In the upper right corner of the map there is a small button **Check by the LAA rules** with a
number: how many things on the course, photos and signs do not keep the rules. It never opens by
itself and reports nothing, because the author of a course sees most of it on the map. Open it
to see the list, each line with the small number of its article. Choose a line and the map shows
the place and opens the window of that photo or sign. Once the thing is corrected, its line is
gone. The check forbids nothing: you can always save, send to the editor and print.

It checks:

- a photo or a sign further than 200 m from the axis, sooner than 2 km after a turning point,
  before the start or after the finish;
- a letter that is not at a turning point and a symbol that is; letters Z and N together;
- a part of the course flown twice (two legs less than 500 m apart);
- in class B, C also: a leg shorter than 5 km or longer than 30 km, a course longer than
  125 km, more than 8 turning points, more than 18 photos and signs or more than 8 signs, two
  photos or signs less than 2 km apart, and false objects (further than 400 m from the axis, or
  not in the LAA catalogue).

**What the app cannot check:** the direction and the height a photo was taken from, and what it
shows. It does not know the radius of an arc at a turning point either.

#### A competition switched from a rally to UL

Photos that had letters keep them. Above the map the app offers, once, **Renumber the photos to
1, 2, 3…**: the photos get numbers in the order of their letters (A becomes 1, B becomes 2…). It
is one step, and **Give the letters back** undoes it. Once you close the offer it does not come
back for this competition; you can still give the numbers by hand in the window of each photo.

---

## 4. Photo Helper — lay out, edit, export

### 4.1 The sheets

For Rally you get **Sheet 1** and **Sheet 2**, for track photos and for turning points
separately; precision flying has one, with at most 9 turning-point photos (SP, up to 7 turning points and FP).
Photos sent from Map Corridors arrive already routed:

- Track vs turning-point by the category you chose.
- Sheet 1 vs Sheet 2 by the split you chose (or the default fill if none).
  Turning-point photos whose name does not say their point use the default fill
  even with a split: check them and drag them to the right sheet.
- **Check the order of the turning-point photos on every sheet.** Their labels (SP,
  TP1 … FP) are printed by position. When a label does not match the name of the photo, the
  editor asks before the PDF.
- Anything that doesn't fit a full sheet waits among the **unplaced photos** above the sheets —
  drag it into any open slot, or use the button under the photo. On a full sheet the button
  replaces nothing and says so; drop the photo on the middle of the one it should replace.

You can also add photos from the computer: drop them on a sheet, on the **unplaced photos** or
anywhere in the window, or use **Add photos**. As many as fit go to the sheet and the rest
stays unplaced; a message says how many went where. Photos dropped outside the sheets go
to the **unplaced** ones. Files the editor cannot take (not JPG or PNG, over 20 MB, empty or
damaged) are listed by name with the reason, and the others are added.

**Place on sheets** at the unplaced photos fills the free places on the sheets you see. The photos go
in the order they were taken; those that do not say when go to the end, by name. Photos
already on the sheets stay where they are, and what does not fit stays unplaced.

When there are photos on the map you have not decided about yet, a line at the top says how
many, and **Go to the map** leads to them. They do not come to the editor by themselves.

The layout of the sheet, the photo format and the labels are under **Sheet settings**.

Turning-point photos are labelled by their order, so **the last photo on the sheet
is always printed as FP**. When turning-point photos from the map do not fit (more
than 9 in precision flying, more than 10 on a sheet in Rally), a message above the sheets
says how many and stays until you close it or solve it. Take off the photo that does
not belong there and drag the waiting one to its place, or remove the turning-point
mark of the extra photo on the map.

A message above the sheets also lists **track photos from the map** that are on no sheet.
Drag them from the unplaced photos onto a sheet, or delete them there if you do not want to
print them. Photos you took off a sheet yourself are not listed.

If you **change the split** back in Map Corridors and return, the photos whose sheet has
changed move to the other sheet, **with their crop and label**. A photo you placed by
hand stays where you put it until its sheet changes on the map. When the other sheet is
full, the photo stays where it is and a message names it. When the changed split makes room
on a sheet, a photo from the map that waited for it unplaced is added there.

**When the map changes something on the sheets**, a message above them lists it: photos
added, moved or taken off, and labels that have shifted. Look at the sheets and click
**Checked**; the PDF waits for it. The button starts working after a second, so that no
stray click confirms the message.

**Labels on track photos come from the map.** If you change, swap or remove a label
there and return to the editor, the photos on the sheets follow, also those already
placed. The editor reads the labels when you come back to its window and again right
before the PDF.

- A photo **from the map** without a label there is printed without one as soon as the
  map uses labels, also when only markers without a photo have them.
- A photo **added in the editor** gets the next label that no photo on the map has. It
  can be the label of a marker you placed on the map without a photo, because it may be
  the photo of that marker. If the sheets also hold photos from the map, the check
  before the PDF lists such a photo so that you can make sure it is the right one.

The switch between letters and numbers is then locked. If the map uses no labels, or no
photo on the sheets comes from the map, the photos are labelled in the order of the
sheets and you can choose letters or numbers. Turning-point sheets are always SP, TP1 … FP.

### 4.2 Edit a photo

Click a photo. It opens over the whole window: the photo as large as possible, with all
settings beside it (below it on a phone). Adjust the **label corner, zoom, brightness,
contrast, sharpness, white balance and the circle**; drag the photo to move it in its frame.

- Set a value with the slider, with − and +, or click the number and type it.
- **Previous** and **next** are the large arrows at the photo, or the arrow keys. While a
  slider is selected, the arrow keys change only its value.
- **Apply to all** sets the value on all photos of the sheets, says on how many, and offers **Undo**.
- The round arrow at a setting returns that setting only; **Reset this photo** at the
  bottom returns all edits of the open photo.

Labels (TP numbers / letters) are burned into the print at a size tuned per discipline. They
are white with a dark outline, so that they can be read on a bright photo too, and look the
same on the screen and in the PDF. Adjustments are non-destructive and persist.

### 4.3 "No photo" placeholders

For a turning point you have no photo of, click **Insert "no photo"** on an empty
slot. It reserves the position with a blank labelled cell so the surrounding
SP/TP/FP numbering stays correct. Placeholders print as a blank labelled cell and
never block export.

### 4.4 Add or remove photos manually

Use **Add photos** to import directly into the editor (duplicates are skipped).

**Drag** a photo to change its place on a sheet, or to take it to the other sheet or to the
unplaced photos:

- drop it on the **middle of another photo** and the two **change places**, also between sheets,
- drop it on the **edge of another photo** and it goes before or after it; the others move on.

The place itself says what will happen before you drop. A letter given to a photo on the map goes
with the photo, so the answer sheet from the map stays right.

**Several photos at once** are selected by a click with **Ctrl** (Cmd on a Mac), a range with
**Shift**. Without a keyboard, on a tablet for example, tap **Select** at the unplaced photos and
then the photos. What can be done with them appears at the bottom: move to Sheet 1 or Sheet 2,
return to the unplaced photos, move to the sheets of the other kind, **swap** (when two are selected)
and delete (unplaced photos only). What does not fit stays where it was, and selected. Selected
photos can be dragged together too. Esc ends the selection.

**The X on a photo** returns it from the sheet to the unplaced photos with its edits. Only the
**bin** under an unplaced photo deletes it. **Delete all** in the header of the unplaced photos deletes all the
photos there after one question; photos on the sheets stay.

**Undo** and **Redo** in the bar at the top take back the last changes of the sheets and
the unplaced photos: moving, swapping, removing, deleting, shuffling, the layout and edits of photos. On the
keyboard **Ctrl+Z**, and **Ctrl+Shift+Z** or **Ctrl+Y** (Cmd on a Mac). After a removal or a change of many
photos the message at the bottom offers Undo too. You can undo until you close the page, 50 steps
at most. When the map changes the photos in the meantime, older steps cannot be undone.

**By the keyboard:** Tab leads to a photo on a sheet, the arrows to the next one, Enter opens
it and Delete returns it to the unplaced ones. **Ctrl+Space** selects it, Shift with an arrow
selects a range; while anything is selected, Space alone does and Enter goes to the buttons at the
bottom. Two photos can be swapped that way too.

A photo from the map that you remove from a sheet or from the unplaced ones does not come back
by itself. A line below them says which photos you have removed; **Return to unplaced
photos** brings them back with their edits. When you stop sending such a photo from
the map and choose it there again later, it comes back as well. A removal is about the kind
of sheet you removed the photo from: if a track photo is marked as a turning point on the
map, it moves to the turning-point sheet by itself, with its edits. It works the other way
round too.

### 4.5 Export the PDF

The button **Create PDF** on the right of the bar at the top offers:

- **PDF: everything (3 sheets)**: one file, track photos first, then turning points,
- **PDF: track photos (2 sheets)**,
- **PDF: turning points (1 sheet)**.

With photos of one kind only, the button says right away what it prints and opens no menu. On a
phone it says only **PDF**.

The grids print at the chosen layout (portrait/landscape) with Czech characters supported. Every
sheet has an empty margin of 5 mm, so that a common printer does not cut the photos. Print at
actual size (100%). When
the PDF is ready, the editor shows the name of the file under the bar. If any photo's image
data is missing, the export shows a clear, actionable message (re-import or remove the affected
cells) rather than a raw error.

Right before the export the editor reads the map again. If that changes something on the
sheets, the PDF is not made yet: compare the listed changes with the sheets, click
**Checked** and export again. The PDF also waits while photos you have just added are being
checked and saved.

**One check before the PDF.** When something would be missing or would not match, the editor
lists it all at once in **Before you create the PDF**. Choose **Add them** (or **Correct it**)
to go back to the photos, or **Create anyway**. For a PDF with everything it says whether each
finding is about the track photos or the turning points, and **Add them** switches to those
sheets. It lists:

- photos left **unplaced** that the PDF will not have,
- empty cells on the first sheet although the second one already has photos you added yourself,
- a sheet title that still says **TPX**.

These three may be on purpose, so after **Create anyway** it does not ask about them again until
they change. It asks about anything that contradicts the map before every PDF.

For **track photos**:

- a track photo chosen on the map is missing on the sheets, because it waits
  among the **unplaced photos** or lies on a turning-point sheet,
- a label is on more than one photo, or a photo has none,
- a label from the map is not in the answer sheet of this discipline,
- a photo on a track sheet is a turning-point photo on the map, so the answer sheet has
  no distance for it,
- a photo added in the editor would print the label of a marker on the map.

Labels are fixed in Course and photos.

For **turning-point photos**:

- a photo marked on the map as a turning point is missing on the sheet, because it still
  waits among the **unplaced photos** or lies on a track sheet,
- a photo on the sheet is no longer a turning point on the map, or is not chosen there,
- a photo would be printed with another label than its name says.

If the map cannot be read, the PDF is still made from what the editor read last. A warning
then says what to check.

---

## 5. Data & persistence

- Everything is stored locally in the browser/Electron **OPFS** (Origin Private
  File System), per competition — photos, route, decisions, labels, and the
  split all survive restarts.
- If a photo or a change **cannot be saved** (for example, the disk is full), it
  stays on screen and a red message lists the photos concerned. Free up some space
  and click **Retry**; closing the page before that loses them. When you go back to
  the menu or to the map, the editor asks first.
- The two tools hand off through a single `map-picks.json` file per competition
  (one-way, Map Corridors → Photo Helper). **Unpicking** a photo in Map Corridors
  removes it from the unplaced photos on the next sync. A photo already on a sheet, or one you
  took off it, stays there.
- **Several browser tabs:** you can have the map in one tab and the editor in another. The
  same tool with the same competition works in one tab only, so that the tabs do not
  overwrite each other's changes. The second tab says so, and **Continue here** takes the
  competition over: the first tab saves its work and then saves nothing more.
- **The Windows app** runs only once. Starting it again shows the window you already have
  open.
- No backend, no account, no internet (beyond map tiles) is required. The data for drawing
  along roads and rivers and the airspace are part of the Windows app; the web version
  downloads only the part around the course.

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
  download as finished, and do not delete the competition before that. Neither a delete nor
  another tab that takes the competition over waits for a download.
- Safari on a Mac may unpack a downloaded ZIP by itself. Just compress the folder again.

**Opening:** on the start page **Open from a file**, or drop the file on the page.

- The competition is added to the others and opened. No other one is deleted or overwritten;
  if there already is a competition of the same name, the new one gets “(2)” after its name.
- **On the web** you will find the previous competition below under **Older competitions**. It
  takes up space until you delete it there.
- When photos are missing in the file, the app lists them and you decide whether to open it
  without them.
- Opening can be cancelled; your stored competitions stay as they were.
- An older version of the app does not open a file with a drawn or unfinished course and asks for
  an update. A competition with a course from a file for which you only set the **Rules** does open
  there, but without the rules, and nothing says so. Set them there again.

On the web, **Start a new competition** offers to save the current one to a file as well. A
browser may delete its data after some time, the file stays with you.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| *"Windows protected your PC"* on launch | Click **More info → Run anyway** (the app is unsigned by design). |
| "The list of competitions was damaged" | The app rebuilt the list from the saved competitions; your photos and tracks were not changed. If the notice names competitions, check their discipline (Rally / Precision flying) before you open them. |
| "The list of competitions could not be loaded" | Nothing was changed. Press **Try again**; if it does not help, restart the app. |
| "The saved map data is damaged" | Nothing was changed. Press **Try again**. If it does not help, **Start with an empty map** keeps the damaged file as a copy next to the new one, but you will have to load the route and place the photos again. |
| "The competition data could not be loaded" | Nothing was changed. Check the free disk space and press **Try again**. |
| "The latest changes could not be saved" | The changes exist only in the open window, so do not close it. Free some disk space and press **Save again**. |
| "This is not a saved competition" | Choose the ZIP made by **Save to a file**. Routes (KML, GPX) and photos are loaded in Course and photos. |
| "The file is damaged" when opening a competition | It was not downloaded or copied completely. Copy it again from where it came from. |
| "The file is from a newer version of the app" | Install the new version of the Windows app; on the web, reload the page. |
| "There is not enough space for the competition" | Free some disk space. On the web there must be room for the old and the new competition for a moment: save the old one to a file, delete it and open the file again. |
| A competition cannot be saved to a file because the latest changes were not saved | The file would miss them, so none was made. Free some disk space and press **Try again**. |
| "This competition is already open in another tab" | Press **Continue here**, or go back to the other tab. When you close that tab, the competition opens by itself after a few seconds. |
| "The other tab does not answer" | Switch to the other tab, which wakes it up. **Continue without waiting** loses the changes it has not saved. |
| "The other tab is still saving" | Wait. The other tab is finishing an import of photos or saving the competition to a file; the window for choosing the place of the file may also still be open there. **Continue without waiting** loses its unsaved changes, and the file is not finished. |
| "Saving the competition to a file was not finished" | Another tab took the competition over before the file was ready. Save it to a file again; the first one may be missing or have its old content. If you deleted the competition without waiting, the file cannot be used. |
| "Another tab is still saving the competition" when deleting | Nothing has been deleted yet. Wait until the other tab has saved the photos or the file; the window for choosing the place of the file may also still be open there. The competition is then deleted by itself. **Cancel** keeps it, and you can go on in the other tabs. With **Delete without waiting** the file is not finished and the competition is gone. |
| "The other tab could not save all changes" | The competition stayed in the other tab and nothing was lost. Switch to it, save the changes and try again. |
| A KML exported by an older version has no start point (SP) or corridors | Versions 2.1 to 2.31 wrote the name of the competition over the start point. Load the original route file and export it again, or rename that point back to `SP` in Google Earth. Files from versions before 2.1 can be loaded as they are; the app only reports a point with an unknown name (`corridors_export`). |
| "The original route file could not be read" after an export | The exported KML contains the whole route, but not the colours, folders and notes of your file. To get them back, load the original route file again and repeat the export. |
| "The file … is damaged or is not a valid KML/GPX file" | The current route was not changed. Export the route again from the program it was made in. |
| "The app has been updated in the meantime" while drawing | Press **Save and reload**. The course stays as it is, and the page also waits for photos still being imported; until then you can draw straight legs. |
| "Map data did not load" while drawing | Check the connection and press **Try again**, or keep the leg straight. |
| "The chosen map cannot be loaded now" | You see the ESRI map instead and can go on. Your choice of the map stays saved. |
| "Before you use the course" appears instead of using it | Below it is what is missing: another point, or a leg for which no way was found. Choose another way for it, or **Keep straight**. |
| Map background is blank | Check the internet connection. When it is back, the map loads by itself, or press **Try again**. The ESRI maps need nothing else. If you have set a **Mapbox token**, it may be wrong or expired, and then not even the ESRI map is drawn: open **Settings → Mapbox Token**, enter a valid token or clear the field, save it and press **Load again** above the map. |
| "The map could not be printed: the graphics card did not keep up" | No file was saved, because it would be blank. Close other demanding programs and print the map again. |
| "HEIC format from an iPhone" | The tools cannot open HEIC. On the iPhone set **Settings › Camera › Formats › Most Compatible**, then new photos are JPG. For photos you already have, export them as JPG and add them again. |
| A no-GPS photo didn't reach the editor | It's still in the **No GPS tray** — drag it onto the map (on a phone tap it) to place it, then re-send. |
| A photo you know has GPS landed under **No GPS** | Most often it's a *copy* of the original (from a messaging app, or an export) — those are stripped of GPS on the way and import as a separate photo. Check the filename against the one on the map. If the import instead reported *"could not be opened"*, the file wasn't readable at that moment (moved, or on a card/network drive that dropped out) — put it back and import it again. |
| The printed map shows only camera filenames | Nothing was renamed or labelled. Rename the photos in the list (pencil icon), or give them answer-sheet labels — either one replaces the filename on the print. See [3.7](#37-print-the-map-or-export-it-to-google-earth). |
| The map says some turning-point photos are to be sorted in the Photo Editor | Their names do not say which point they belong to. Rename them in the list (for example `TP4`), or drag them to the right sheet in the editor. In both cases check the order on the sheet in the editor: labels go by position. See [3.6](#36-choose-where-sheet-2-starts-rally). |
| "Sheet 2 starts at" selector is missing | You're in **precision flying** (one sheet), or the **route has no turning points** loaded. |
| Fewer photos arrived than expected | Check the panel's no-GPS warning; only **picked** photos transfer. |
| *"The list of competitions … another tab with this app is holding it"* (on the web) | Close the other tabs with the app and press **Try again**. If it does not help, restart the browser. Nothing is deleted. |
| *"The browser did not open the storage"* (on the web) | Your saved data was not changed. Mostly this is a private window or tab: open the page in a normal one. If you are in a normal one already, restart the browser and check in its settings that the site is allowed to store data. |
| *"iOS or iPadOS 26 is needed"* | An older iPhone or iPad cannot store competitions in any browser. Update the system in **Settings › General › Software Update**, or use a computer. |
| *"This browser cannot store competitions"* | Use Chrome or Edge 111 or newer, Firefox 114 or newer, or Safari 26 or newer. On Windows you can also use the Windows app. |
| *"Competition not found"* or *"could not be read"* instead of the editor | Click **Retry**. If it stays, click the competition on the left of the top bar and open it from the start page. Nothing is deleted or replaced by an empty competition. |
| A warning says a sheet holds more photos than it has cells | An older version could overfill a sheet. Return photos to the **unplaced** ones until as many are left as the warning says (10, or 9 for turning points in precision flying); PDF export is blocked until then so that no photo goes missing. |
| *"The photos from the second sheet were returned to the unplaced photos"* | Precision flying has only one sheet, and photos on the second one were neither visible nor printed. They are now **unplaced** with their edits; drag onto the sheet those that belong there. |
| *"A turning-point sheet takes at most 9 photos …"* (10 in Rally), or *"Photos from the map are missing on the sheet"* in *"Before you create the PDF"* | More photos are marked as turning points on the map than fit on the sheet, and the last photo on the sheet would be printed as FP. Swap the photos, or remove the turning-point mark of the extra ones on the map and return to the editor. The question also comes when a turning-point photo lies on a track sheet: select it (Ctrl and a click) and choose **Turning points** at the bottom. |
| *"Track photos from the map are missing on the sheets"* in *"Before you create the PDF"* | Some photos chosen on the map as track photos are on no track sheet, mostly because they did not fit. The question says where they are. Drag them onto a sheet, or delete those you do not want to print among the unplaced ones. |
| *"The photos on the sheets have changed to match the map"* and the PDF is not created | Something was changed on the map in the meantime. Compare the listed changes with the sheets and click **Checked**, then export again. |
| *"The PDF was not created yet: the photos on the sheets have changed meanwhile"* | The sheets changed while the PDF was being prepared, for example because photos you had added got on them. Check them and export again. |
| A photo chosen on the map is missing in the editor | You may have removed it there. Look at the line with removed photos below the **unplaced photos** and click **Return to unplaced photos**. |
| PDF export reports missing images | Re-import the affected photos in the editor, or remove those cells, then export again. |

---

## 7. Glossary

- **SP / TP / FP** — Start Point / Turning Point / Finish Point of the route.
- **VBT / OB / KBT** — the Czech names of the same three points in a competition of ultralights.
- **Axis of the course** — the line of a leg between two points; a UL competition measures from it how far a photo lies.
- **Corridor** — the strip along a leg in which photos are looked for.
- **Track photo** — an en-route photo (between turning points).
- **Turning-point photo** — a photo of a turning point.
- **Sheet 1 / Sheet 2** — the two answer-sheet pages (Rally).
- **The break / set-split** — the route turning point where Sheet 1 ends and Sheet 2
  begins.
- **Unplaced photos** — photos in the editor that are on no sheet and will not be printed.
- **Placeholder** — a reserved "no photo" slot for a missing turning point.
