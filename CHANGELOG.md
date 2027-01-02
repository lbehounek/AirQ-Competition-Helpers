# Changelog

All notable changes to the AirQ Competition Helpers desktop app are documented
in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This file tracks the **Windows desktop bundle** (tagged `desktop-v*`). Sub-app
changes (Photo Helper, Map Corridors) reach end users only when bundled into a
new desktop release.

## [Unreleased]

### Added
- **Ultralight flying (UL) by the rules of LAA ČR**, a third discipline beside rally and
  precision flying. It is chosen on the start page together with the class, **A** or **B, C**
  (B, C preselected); one competition has one class, shown beside the discipline as
  "UL · B, C" in the list, the top bar and the dialogs for saving and opening a file. In such a
  competition distances are in km and speed in km/h, photos are numbered 1 to 20 on two sheets,
  and in Czech the points are called VBT, OB 1… and KBT on the map, in lists, in the printed
  map and on the answer sheet. The window of a photo or a sign says how far it lies from the
  point before and from the axis of the course. The menu of signs has the 7 letters for turning
  points and the 9 symbols to find. A small button on the map, **Check by the LAA rules**, opens
  a list of what the course, photos and signs do not keep (art. 2.8.7 and 2.10), each line with
  its article; choosing a line shows the place. It never opens by itself and forbids nothing.
  The answer sheet names the class and the unit. Rally and precision competitions, their
  sheets and prints are unchanged.
- **Renumbering photos after a switch to UL.** A competition switched from a rally keeps the
  letters of its photos; the map offers once, in the page, to renumber them to 1, 2, 3… in the
  order of the letters, as one step that can be taken back.
- **Map sheet.** While drawing a course, the new **Map sheet** button lays an A4 or A3 sheet on
  the map, landscape or portrait, at 1 : 200 000, 1 : 250 000, 1 : 100 000 or 1 : 50 000. Drag it by
  its label or its edge, or move it with the arrow keys. A dashed line marks a free margin of 0 to
  10 NM, and the app says which points or legs are off the sheet or in the margin. **Place around
  the course** centres it and says when the course does not fit. **Print the sheet** saves a PDF
  whose page is exactly the paper with the map at true scale (1 km is 5 mm at 1 : 200 000), a
  scale bar in km and NM and the credits; print it at 100 %. The map has 5 mm of white around it,
  so no printer cuts it. **Print Map** on the photo map offers the same sheet with the photos and
  ground markers, its frame is drawn on the photo map, and **More → Map sheet** opens it from
  there. The sheet stands upright, with north up in the middle of the page, and the names of the
  points are printed on white plates beside them. The sheet is saved with the competition and in
  its file; older versions of the app open such a file and leave the sheet out. Undo takes back
  steps with the sheet too, in the order they were made, and opening another variant of the
  course does not move it.

### Changed
- **A competition from a newer version of the app is named as such.** A competition whose
  discipline this version does not know used to open as a rally without a word, with the
  letters, sheets and corridors of another discipline. The start page, the map and the Photo
  Editor now say that it is from a newer version and leave it as it is stored.
- **A leg goes along a road, farm track, railway, river or power line only when both its points
  lie on it.** The course no longer jumps from a point to a line up to 4 km away. When a point
  is off the line, the leg says so and offers to move it there, for example "Move both points to
  the road (120 m and 40 m)"; the map shows the place first, and one Undo takes it back. Every
  offered move has been tried, also on the next railway or power line when the nearest one leads
  nowhere, and says when a neighbouring leg would lose its way. Legs drawn in an older version
  stay as they are and say how far they go straight. "Follow the map" says how many points lie
  on no line, and never makes a leg straight that already goes along something.
- **Photo Placement is now called "Course and photos"** ("Trať a fotky" in Czech), because the
  course can be made there too. The start page says when the course is ready and when an
  unfinished one is waiting.
- **Web version: the map is Mapy.com** in a new competition, and in older ones whose saved map
  the web does not have. A map you chose and which works stays. When Mapy.com cannot be loaded,
  the ESRI map takes its place with a message, and your choice stays saved. **The Windows app
  does not have Mapy.com yet** and stays on the ESRI maps.
- **The printed map never uses Mapy.com,** ESRI takes its place. The credit of
  OpenStreetMap is printed with a course that goes along roads or rivers.
- **A route file asks before it replaces** a course drawn in the app or an unfinished drawing.
  A replaced course can be brought back until the page is closed.
- **Course and photos on a phone:** a photo, a ground marker or a point opens as a sheet over
  everything, and **Back to the list** returns to the same place in the photo list. A photo
  without GPS, a photo place and a ground marker are placed with a cross in the middle of the
  map and **Place here**. Held sideways, the list stands beside the map. Buttons are large
  enough for a finger, and a photo is renamed in a window of its own.
- **On a phone the map of Course and photos has nearly the whole screen.** The photo list is a
  sheet at the bottom, the same as the list of the course while drawing: one line that says how
  many photos there are and how many have no GPS, pulled or tapped up in two steps. On a phone held
  sideways the same list stands beside the map, and the photos without GPS are the first in both.
- **The tools of Course and photos** are always one row. What has no room there, on a phone most
  of it, is under **More** at the end of the row, in groups and with whole words.
- **Turning the phone** in Course and photos keeps the photo list as it was, with the folded groups
  and the selection, and also an open **More** and the name you are just writing.
- **The logo and the credits of the map** do not cover each other, no message lies over them, and
  the course with the names of its points is shown beside them in Course and photos.
- **A tap on the map right after the list of a phone was folded** counts also in the part that the
  list had covered, in Course and photos and while drawing.
- **The chosen kind of a photo** has the colour of its pins on the map. All chosen kinds were blue.
- **Course and photos speaks as the Photo Editor does:** the sheets are "Sheet 1" and "Sheet 2"
  (they were sets), and photos on no sheet there are "Unplaced photos" (they were Candidates).
- **Course and photos:** one window at a time, always whole on the screen, closed with Esc or
  with a click on the map. A point of the course is a dot exactly at its place with the name
  beside it, as while drawing; the name used to lie over the place.
- **Show the whole course** is a button on the map with the photos too. After an import the map
  shows the course with the photos, and the message says how many are on the map and how many
  have no GPS.
- **Warnings about a course** are one line with the details on demand.
- **Airspace** chosen on the map with the photos is remembered. Prohibited, restricted and danger
  areas are always there, and while drawing, too; they cannot be switched off.
- **The tour of Course and photos** is shorter, points only at what is on the screen and speaks
  about tapping on a touch screen.
- **One bar in both tools:** competition › Course and photos › Photo Editor, then the
  save state, language and help. It replaces two different headers. The competition
  name is now visible in Course and photos too, and the language can be switched in
  both tools. The tools are called the same everywhere ("Foto editor" in Czech).
- **The guided tours of both tools no longer start by themselves.** They are offered on the first
  visit and start from the question mark in the bar.
- **New start page:** it shows how far the competition is and which step comes next. The
  first start begins with a form instead of an empty menu. The Windows app and the web
  have the same page now.
- **Windows app:** your other competitions are listed on the start page under "Other
  competitions", with the last change and the number of photos, and can be searched when
  there are more than 8. On the web, earlier competitions stay under "Older competitions".
- **Windows app:** the folder of a new competition is chosen in the form and is optional;
  the folder window no longer opens by itself. Course and photos opens right after the
  competition is created. The tour of the old start page is gone.
- **Windows app:** the question before a delete names the last change and the number of
  photos, so that competitions of the same name can be told apart.
- **The photo opens over the whole window.** It is as large as the window allows, all settings
  are in one column beside it (below it on a phone), and the arrows to the previous and next
  photo are always in sight. "Apply to all" says on how many photos the value was set, and the
  red "Reset all" is a quiet "Reset this photo".
- **One check before the PDF** instead of several questions in a row. It also lists unplaced
  photos, empty cells on the first sheet and a title that still says "TPX".
- **The PDF button says what it prints**, for example "PDF: track photos (2 sheets)". With track
  photos and turning points it offers each of them, or **everything in one PDF**, track photos
  first. The check before such a PDF covers both. When the PDF is ready, its name is shown.
  Czech PDF files have Czech names, with the local time instead of UTC. The offer to delete
  unused photos after an export is gone; "Delete all" above the unplaced photos does it when
  you want, after one question, and can be undone.
- **Web version only:** competitions are created, renamed and deleted on the start
  page only; the Photo Editor no longer has its own second set of these controls.
- **Photo Editor:** the X on a sheet takes the photo off it, back to the unplaced ones, with its
  edits. It used to delete it for good. Only the bin of an unplaced photo deletes, and that can be
  undone too.
- **Every PDF page has an empty margin of 5 mm**, so that a common printer does not cut the
  photos. They are a little smaller; their shape, crop and order are the same.
- **PDF:** a very long competition name no longer runs off the page and no longer adds pages
  with nothing but a part of the title. It is printed smaller instead.
- **Photo Editor:** all tools are in one bar that stays in sight, with the PDF button always
  there; the layout, photo format and labels are under "Sheet settings". An empty editor says
  how to begin and shows small previews of the sheets instead of two large empty boxes.
- **Photo Editor:** dragging shows what will happen before you drop: swap, insert before or after,
  replace, or move to the end. Unplaced photos stay in sight while you scroll the sheets.
- **One name for one thing:** the sheets are "Sheet 1" and "Sheet 2" for track photos and turning
  points alike (they were "Set 1" and "Page 1"), photos that are on no sheet are "Unplaced photos"
  (they were "Candidates"), and the discipline is "Precision flying". In Czech "List 1", "List 2",
  "Nezařazené fotky" and "Přesné létání". Titles you have written, files and what is printed
  stay as they were.

### Added
- **Draw the course on the map.** Click SP, the turning points and FP, and choose for each leg
  whether it goes straight or along a road, farm track, railway, river, power line or a
  combination of them. Lengths are shown at once. The data cover Czechia, and the Windows app
  has them inside. The drawing is saved with every step and can be finished another day.
  The ways are searched beside the page, so you can go on drawing while a long leg is searched.
  With a mouse the next leg and its length are shown before the click, a plus on every leg
  inserts a point, and the way you point at stands out. Delete removes the selected point, Esc
  goes one step out and Enter ends adding. The question mark shows a short tour of this screen.
  The corridors and gates are on the map while you draw, exactly as the course will get them.
  Straight legs show their true heading, and with a ground speed typed in, all legs their time.
  A point is a dot exactly at its place with the name beside it, and names do not cover each other.
  On a phone the map has nearly the whole screen, and the list is a sheet you pull up.
  "Find an airfield" moves the map there, and a new competition opens the drawing where you drew last.
  "Follow the map" suggests ways for all legs, shows them first and says what they would change.
- **Save the course, and keep variants of it.** "Save" (Ctrl+S) is first in the bar of the drawing.
  The first time it asks for a name, then it saves to the variant on screen; "Save as a new
  variant" (Ctrl+Shift+S) makes another one. The button above the list opens all of them: open,
  compare, rename, duplicate, delete, or go back to the saved state. "Compare" shows the
  other course as a dashed grey line with a table of lengths, legs, rules, airspace and photos
  outside the corridor. Before an edited course is replaced by another variant, the app asks.
  Everything can be undone, a deleted variant too. Variants are in the file of the
  competition, and such a file needs this version or a newer one.
- **Undo and Redo say which step they are about,** such as "Undo: moving TP 3", and a short message
  after a step offers the opposite. In the drawing the steps last until the page is closed: also
  after the drawing was closed or the course used. The buttons can be read even when there is
  nothing to undo. In Czech they are "Zpět" and "Znovu" in the whole app.
- **The lines a leg can follow are closer to what you see from the air.** Power lines are those of
  110 kV and more, and they go on through a substation. Streams and rivers go on under a road or a
  short bridge over them. On a railway with more tracks a way can change to the other one where
  it has to, instead of running to the next switch and back. Roads have their numbers, so that a
  leg can stay on one road.
- **Airspace** over the map, by kind, with the heights, and at each leg it crosses. Legs are
  checked against all airspace, also the kinds switched off on the map, and the app says when it
  is still loading or missing. Also on the map with the photos. For planning only.
  An area is an outline with a soft band on its inner side, and each kind has a line of its own
  (full, dashed, dotted), so the kinds can be told apart without colour. Nothing is filled but
  the prohibited areas, lightly and with a sparse hatching. The areas the course crosses or the
  mouse is over have a stronger outline and a bolder name. The towns and roads under them stay
  readable also where several areas lie over each other; each area has its name on the screen
  once. The legend in the choice of kinds shows the same lines as the map.
  In the drawing a click on airspace lists all of it at that place, and the choice of kinds
  lies over the list and never over the map.
  **The data hold only Czechia, and only airspace that begins below 5,000 ft or FL 50.** A leg that
  goes abroad says that there are no data, and so does the list above the legs.
- **Change a course,** drawn or loaded from a KML or GPX. The app first lists what the change
  will do: photos and ground markers outside the corridor or at another point, distances on the
  answer sheet, the start of Sheet 2, names of photos and sheet titles that will no longer fit. Photos are
  named by their labels, and those without one by their leg. Photos stay where they
  are, and the previous course can be restored. Afterwards **Show on the map** highlights those
  outside the corridor until you move or reject them.
- **Suggest** finds a more interesting way through your points and leaves the legs you chose
  yourself and those from a file alone, and **Rules** check the legs
  against rally, precision flying or your own limits. They are off at first.
- **A drawn course in a KML** comes back the same when it is loaded again, including the legs
  without a corridor, which are now dashed on the map and on the print. **An older version of the
  app gives these legs a corridor** when it loads such a file, without a word; update the app on
  the other computer first.
- **Photo Editor: undo and redo** of every change of the sheets and the unplaced photos, by the
  buttons in the bar or Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y. After a removal and after changes of many
  photos a message offers Undo, also in the photo dialog after "Apply to all" and "Same corner
  on all photos". The photo files are kept until undo is not possible any more.
- **Photo Editor: swap two photos.** Drop a photo on the middle of another one and they change
  places, also between the two sheets; on its edge it goes before or after it, as until now.
- **Photo Editor: select several photos,** on the sheets and among the unplaced ones, with Ctrl or
  Shift and a click, by the keyboard, or with "Select" on a tablet. Then move them together to a
  sheet, off it, or to the other kind of photos, swap two of them, or delete unplaced ones.
  Each is one step for Undo.
- **Photo Editor: "Place on sheets"** above the unplaced photos fills the free places in the order the
  photos were taken.
- **Photo Editor:** a line says how many photos on the map have not been sent to the editor yet
  and leads to the map.
- **Photo Editor by the keyboard:** Tab and the arrows go from photo to photo, Enter opens one
  and Delete takes it off its sheet. An empty editor has its own short tour.
- **A competition in one file:** save the route, photos, sheets and settings to one ZIP
  file, as a backup or for another computer, and open it again. Files from the web open
  in the Windows app and the other way round. Saving is on the start page next to every
  competition and in the menu of both tools, opening is on the start page, also by dropping
  the file there. Photos missing in the file are listed before it is saved or opened.
  Photos from the map that you removed in the Photo Editor are in the file too, so they stay
  removed and you can still return them.
  An opened file is added to your competitions and nothing else is deleted; on the web the
  previous competition stays among the older ones.
- **Web version:** starting a new competition offers to save the current one to a file first.
- **Web version only:** anonymous usage statistics on our own server: which
  tools, imports and exports are used, and how often saving or exporting fails.
  Names of competitions and files, photos, positions and exact counts are never
  part of an event, and the id of the open competition is in no report.
  The reports go to another website of ours, so a strict blocker may stop them; the
  apps work the same. The Windows app sends nothing. Inactive until the relay is
  uploaded; see
  `docs/architecture/web-statistics-design.md`.
- **Web version only:** the start page tells visitors what is measured, and a
  browser that signals Global Privacy Control is not measured at all.

### Fixed
- **A message stays until you close it or its time is up.** Any click on the map or in the photo
  editor took it away, also an error that nobody had read yet.
- **Web version:** the browser keeps the files of the app and the map data again, instead of
  asking for each of them at every visit. The hosting ignored the rule once there were many files.
- **Course and photos:** the end of the course stayed under the photo list or outside the
  screen, because the map did not count with what lies over it and stopped half way when its
  size changed.
- **Course and photos:** a photo without GPS still counted as not placed until its kind was
  chosen.
- **On a phone** the credits of the map no longer cover the logo of its maker.
- **Print Map** shows that the map is being prepared and cannot be started twice.
- **A map opened without the internet** loads as soon as the connection is back, or with "Try
  again". The Windows app with a Mapbox token now also says when its map did not load.
- **Windows app with a Mapbox token:** the names of the points no longer vanish after a change
  from a Mapbox map to another one. Names on Mapbox maps are in another font now.
- **On a phone** the messages about the map and the course fold into one line, so the map stays
  in view.
- **Start page:** a "no photo" place on a turning-point sheet is no longer counted as a photo,
  neither in the list of the other competitions.
- **Photo Editor:** an unplaced photo dropped on a "no photo" place left behind an entry that could
  not be shown. The place is now simply taken.
- **Photo Editor:** sending a photo to the other kind of sheets says whether they are full or the
  photo is there already; until now one message said both. "Add photos" is no longer cut short on
  a notebook.
- **Photo Editor:** a photo deleted in Course and photos kept its picture only when the editor
  had already saved it. With a full storage, a photo that lay on a sheet could lose its only
  file. The file now stays as long as the editor in another tab has anything unsaved.
- **Photo Editor:** a PDF that cannot be made names the photos without a picture and says whether
  they are track photos or turning points. It gave only their number.
- **Photo Editor:** the keyboard goes on at the next photo after an unplaced one was deleted or
  sent away, and at the selected photo after selecting was ended. It fell to the top of the page.
- **Photo Editor:** of more photos sent to the other kind of sheets, those without room stay
  selected. A sheet with one photo too many can be put in another order, and a photo which was
  on a sheet and unplaced at once is no longer doubled by a move.
- **Photo Editor:** the PDF no longer begins with "photo 0 of 0", and the letters or numbers
  switch is hidden on turning-point sheets, where it changed nothing.
- **Labels are readable on bright photos:** the white letter has a dark outline, on the
  screen, in the photo dialog and in the PDF. "No photo" cells are printed with their label;
  it was missing in the PDF.
- **An arrow key on a slider in the photo dialog** changed the value and also went to the next
  photo, so a few presses edited a row of photos.
- **Leaving Course and photos while photos or a route were still being imported** opened the next
  page at once and the rest of the import was lost without a word. The page now waits for it,
  also when it is loaded anew after an update of the app, and also for files added during the
  wait. It stays when a file was refused, so that the message can be read, and a question about
  replacing the course waits for your answer.
- **After the update,** open each competition you still work on once in Course and photos and
  then in the Photo Editor. The labels and the split into sets are then passed on by the new
  rules. If its course has curved or dashed legs, crosses itself or uses the split into sets,
  print the answer sheet and the photo sheets again.

*Which turning point a photo is measured from*

- **Course and photos:** a photo or ground marker on a curved leg could get the previous
  turning point, and a distance from it, on the answer sheet. The leg is now found by the
  drawn route, not by the straight line between the turning points. It does not matter in
  which order and direction the lines are drawn in the file. How the distance is measured
  did not change.
- **Course and photos:** where the route crosses itself, a photo inside two corridors got the
  turning point of whichever came first; now the nearer leg decides. A photo on a dashed leg
  that crosses a corridor stays with the dashed leg, except right after SP and after a
  turning point, where the rules allow no photos.
- **Course and photos:** a leg also takes no photo right after SP or after a turning point
  when another leg may hold it and has no corridor there, for example a dashed leg
  crossing the first one 2 NM after SP.
- **Course and photos:** a gate that crosses the route exactly in one of its points could be
  overlooked. The finish was then reported as having no gate, and in one order of the
  lines it moved by 300 m.
- **Course and photos:** a course file with hundreds or thousands of separate lines no
  longer freezes the page. When there are too many to follow, the legs are measured as
  straight lines and a warning above the map says so.
- **Course and photos:** a dashed leg whose dashes are drawn backwards or stored out of
  order was lost, and its turning point could move by kilometres. It is now joined like
  any other dashed leg.

*Labels of the photos*

- **Photo Editor:** the map alone decides the label (letter or number) of its photos. One
  changed, swapped or removed there now also reaches photos that are already on a sheet;
  the sheet used to keep the old one and did not match the answer sheet.
- **Photo Editor:** the sheets on screen, the edit window and the PDF show the same
  labels. The screen used to show A, B, C by position while the PDF printed the labels
  from the map, and photos without one could be printed with a label already used.
- **Photo Editor:** a photo from the map that has no label there is printed without one
  when the map uses labels. It used to get the next free letter, which could be the one of
  a marker placed on the map without a photo, and was then scored by that marker.
- **Course and photos:** a rejected photo releases its label and is no longer in the
  answer sheet. When comparing photos, the winner takes over the label of a rejected
  one if it has none. A turning-point winner takes none, because it is not measured.

*Photos on the right sheet*

- **Course and photos:** a track photo near the turning point where set 2 starts could be
  printed with the previous turning point and still go to set 2. The set now follows the
  answer sheet.
- **Course and photos:** with "Set 2 starts at", turning-point photos were split by where they
  were taken, so a photo could land on the wrong sheet. They are now split by their name
  (`tp4`, `TP 4`, `SP`). The map says how many photos have a name that does not tell the
  point; these you sort in the Photo Editor or rename. Check the order inside each set in
  the editor, because labels go by position.
- **Photo Editor:** turning-point photos that the map moved to the other page, or that were
  picked later, were put at the end of the page and the last one was printed as FP. A photo
  whose name says its point (`tp4`, `SP`, `fp`) now comes at its place on the route, also
  when the photos are sent for the first time: by the alphabet, `fp` used to come first. A
  photo with another name, or any photo once you have sorted the page yourself, goes to the
  end; a message then asks you to check the order before the PDF.
- **Photo Editor, turning points:** a second photo of one point, a point without a photo or
  two swapped photos shifted the labels behind them without a word. The editor now lists
  before the PDF every photo whose label differs from the point in its name.
- **Photo Editor:** a photo renamed on the map keeps up with the new name also when it is
  already on a sheet, not only an unplaced one.
- **Photo Editor:** the texts shown in place of a picture are no longer in English in the
  Czech app.
- **Photo Editor, precision flying:** there is one set of photos, so no photo can be sent
  to a set 2 any more. Photos sent there disappeared from the screen and from the printed
  sheet. When you open a competition that still has some, they become
  unplaced photos with their edits, and a message says how many.
- **Photo Editor, precision flying:** a sheet takes at most 9 turning-point photos (SP, up
  to 7 turning points and FP) everywhere: when adding files, sending from the map or placing
  them by hand. The rest waits among the unplaced photos. A sheet saved earlier with 10
  opens, says so, and can be exported once one photo is taken off.
- **Photo Editor:** when turning-point photos from the map do not fit on the sheet (more than 9
  in precision, more than 10 on a page in rally), a message says how many are left unplaced.
  In rally such photos used to be left out without a word.
- **Photo Editor:** switching a set of 10 photos to landscape no longer warns that the 10th
  photo will be hidden. All ten are shown and printed there (5×2). The tour said the same.
- **Photo Editor:** a photo from the map that you removed came back at the next visit or
  right before the PDF. It now stays removed. A line under the unplaced photos says which photos
  you removed and can return them with their edits.
- **Photo Editor:** a photo removed from the track sheet that is a turning point on the map
  comes to the turning-point sheet by itself, with its edits, and the other way round.
- **Photo Editor:** a photo picked on the map at the same time as the split was changed could
  stay unplaced, although its sheet had free places. It is now placed after the others
  have moved.
- **Photo Editor:** the buttons under an unplaced photo no longer push the last photo off a full
  sheet. A message says that the sheet is full; drop the photo on the one it should replace.
- **Photo Editor:** the offer to delete unused photos after a PDF no longer includes
  photos from the map that belong to the other kind of sheets. After the track PDF it offered
  to delete a turning point that was still waiting for its own.
- **Photo Editor:** a photo open for editing kept its old place when the map moved it to
  another sheet, and edits made after that were lost.
- **Photo Editor:** a photo taken off a sheet stays among the unplaced ones when it is
  deleted or no longer picked on the map. It used to disappear with its picture. Picked on
  the map again, it comes back to its sheet, or a message says that there is no room for it.
- **Photo Editor:** a photo you moved to the other set by hand was moved back, or taken
  off the sheets, when the map had a split. It now moves only when its set changes on the map,
  and never leaves its sheet because the other one is full.
- **Both tools:** deleting a photo on the map also destroyed its picture on the sheet in the
  Photo Editor. It now stays on the sheet, without a label from the map, and the question
  before deleting says so. The picture file is deleted once neither tool needs it.

*Adding photos*

- **Photo Editor:** files are never left out without a word. When more photos are added than
  fit, the sheet is filled and the rest stays unplaced, and a message says how many went
  where. Until now the whole batch could disappear.
- **Photo Editor:** files that cannot be used (HEIC from an iPhone, another type, over 20 MB,
  empty or damaged) are listed by name with the reason, and the good ones are added. For HEIC
  the message says how to get a JPG. An empty or damaged file is no longer put on the sheet.
- **Photo Editor:** the rules are the same for every way of adding photos, and a drop anywhere
  in the window works; those photos become unplaced ones. A JPG without a proper type, for example
  from a network folder, is recognised by its content.
- **Photo Editor:** several photos dropped on one free place were added twice.
- **Photo Editor:** on a phone, long file names made the sheet several times wider than the
  screen.
- **Photo Editor (Windows app):** when more than 200 files are chosen at once, the ones left
  out are named. The file window also offers "All files".
- **Course and photos:** the message after an import names each refused file with the reason, in
  the same words as the editor. An unknown type used to be reported as "0 photos are damaged".

*Check before the PDF*

- **Photo Editor:** the map is read again right before the PDF and when you click into the
  editor window. With the map and the editor open side by side, the PDF could be printed
  with labels already changed on the map.
- **Photo Editor:** when the map adds, moves or takes off a photo on a sheet, or a label
  shifts because of it, a message lists the changes and the PDF waits until you click
  "Checked". A click that only brings the window to the front, or a double click, does not
  confirm it.
- **Photo Editor:** the PDF waits until photos you are adding are on the sheet. It could be
  printed without them, with FP on the wrong photo.
- **Photo Editor, track photos:** photos with a duplicate label, without a label or missing
  from the answer sheet are listed, and you decide whether to go back or to export anyway.
  The list also has photos that were changed to turning-point photos on the map, and photos
  added in the editor that would print the label of a marker on the map.
- **Photo Editor, track photos:** when a track photo picked on the map is on no sheet, a
  message says so and the editor asks before the PDF. It used to be left out without a word.
  Photos you put aside or removed yourself are not asked about.
- **Photo Editor, turning points:** the editor asks when a photo marked on the map as a
  turning point is not on the sheet, because the last photo there is always printed as FP.
  It also asks about photos on the sheet that are no longer turning points on the map.
- **Photo Editor:** a photo picked on the map whose picture could not be read was missing in
  the PDF without a word. The editor now names it before the PDF, for track photos and for
  turning points, and you decide whether to go back or to export anyway.

*Map*

- **Course and photos (Windows app):** without a Mapbox token the map was blank, although
  an ESRI map was selected and its tiles were downloaded. The ESRI maps are now drawn
  without any token, on screen and on the printed map; the token only adds the Mapbox maps.
- **Course and photos (Windows app):** a Mapbox token saved while the map was open did
  nothing until the next start of the page. A message now offers to load the map again
  and saves your work first.
- **Course and photos:** when the graphics card gave up during the print of the map, an
  empty sheet was saved as if it had worked. The app now says so and saves nothing, and
  it says so at once, also when it happens while the map is still loading.
- **Course and photos:** the printed map always named Mapbox and OpenStreetMap as its source,
  also when an ESRI or a Mapy.com map was printed. It now names the source of the printed map.
- **Windows app:** the window for the Mapbox token said that satellite imagery requires it.
  It now says that the token is optional and only adds the Mapbox maps. This window and
  the one for the Mapy.cz key are in the chosen language; they were always English.

*Everything else*

- **Web version, list of competitions:** another tab that hung no longer keeps you out. The
  list is shown at once and any competition can be opened. A change that has to wait for the
  other tab says so after a while.
- **Web version:** when the list cannot be loaded, the page says why and what helps: another
  tab is in the way, or the browser does not allow storage (typically a private window). A
  small line with the technical name of the error can be sent to us.
- **Web version, iPhone and iPad:** before system version 26 the browser cannot store
  competitions. The page now says so and advises an update of the system or a computer; it used
  to say only that the list could not be loaded. The browser versions in this message were
  wrong and are corrected: Chrome and Edge 111, Firefox 114, Safari 26.
- **Web version, two tabs:** a file that another tab was just saving could look missing for a
  moment. In rare cases a finished competition opened from a file was then emptied, or an empty
  map was saved over the real one. Such a file is now read again, and nothing is deleted or
  replaced until it is certain.
- **Start page:** an older competition opened while another tab held the list stays the open
  one on the way back from a tool, in the Photo Editor opened without a competition in the
  address, and after another competition is deleted, also in another tab. Another one used to
  be shown in its place.
- **Start page:** when the browser refuses its storage, the message now also says that the
  saved data was not changed, and what to do in a normal window.
- **Clean-up:** a competition whose map cannot be read is no longer suggested for deletion by
  the older date in the list.
- **Start page:** one competition with unreadable progress or dates, or a clean-up that does
  not finish, no longer hides the whole list.
- **Web version:** after the discipline was changed on the start page, a tool started from an
  older address, for example a bookmark, still worked by the old one: other labels, sheets and
  corridors. It now starts with the discipline set on the start page. The same goes for the
  Photo Editor opened from an address without a competition, which opens the active one.
- **Course and photos:** a damaged point in the stored corridors or route no longer stops or
  freezes the page.
- **Photo Editor:** the page layout of a competition where it was never chosen was known
  only to the browser it was open in. It is stored with the competition now.
- **Web version:** the same competition open in the same tool in two tabs overwrote
  its own changes. Now one tab has it; the other one says so and can take it over, after
  the first one has saved its work and finished writing the competition to a file. (Firefox
  and Safari download the file and do not say when they are done, so nothing waits for that.)
  The map in one tab and the editor in another work together as before.
- **Windows app:** it could be started twice, and the two windows overwrote each other's
  changes. A second start now shows the window that is already open.
- **Both versions:** a change of the list of competitions could be lost when the start
  page and the Photo Editor changed it at the same moment.
- **Web version:** deleting a competition that is open in another tab closes it there; the
  question before the delete says where it is open. While that tab is still saving, for
  example to a file on a slow disk, the delete waits and says so. You can cancel it, or
  delete without waiting. Until the delete is certain, no tab closes the competition, so
  after a cancel you go on in each of them.
- **Both tools:** a competition deleted on the start page while a tool still had it
  open came back into the list. The tool now says that it no longer exists.
- After deleting the open competition, the one worked on last opens, not the oldest one.
- **Start page:** a competition whose photos could not be counted no longer claims
  "Photos: 0", neither in the list nor in the questions before a delete. It says that the
  number could not be read, and while the photos are still being counted it says that.
- **Start page:** the other competitions keep their numbers and order while the list is
  read again after a delete or a rename; for a moment they used to jump.
- **Start page:** a competition whose progress could not be read offers "Open" instead of
  "Start", which said that nothing was there yet.
- **Start page:** working by keyboard, the focus stays where the work goes on after a
  rename, a change of discipline, a delete, a cancelled new competition or opening
  another one. It used to be lost.
- **Start page:** the two buttons of the clean-up offer have icons like all the others.
- **Start page (web version):** an older competition with an unreadable date showed
  "Changed Invalid Date"; it shows the date it was created. "Open" shows that it is working.
- **Course and photos (web version):** the name of the competition was missing in the
  header, in the exported KML and on the printed map.
- **Both tools (web version):** the browser tab has an icon and a name in the chosen
  language; the icon used to be a missing file.
- **Course and photos:** a route loaded from a GPX can be exported to KML, with the names of
  its points and the corridors. The button used to answer that the original KML is not
  available. It is now there for every route, also without corridors, and for a map with
  photos or ground markers only.
- **Course and photos:** the KML export no longer writes the name of the competition over the
  start point. The exported file had no SP, and no corridors when it was loaded again.
  Files exported by versions 2.1 to 2.31 have this fault: export them again from the
  original. Files from versions before 2.1 contain the start point twice, so they still
  load with all corridors.
- **Course and photos:** an exported KML loaded as a route gives the same course. A photo
  named like a turning point was read as one and a real corridor disappeared. Photos,
  ground markers and corridors of an earlier export are left out, the app says how many
  photos and markers that was, and the next export replaces them instead of adding a
  second copy.
- **Course and photos:** Czech letters in the names of a route file saved as windows-1250 are
  read correctly.
- **Czech texts:** "answer sheet", "Editor fotek" and the "1 of 11" of the tours were
  English or named differently from the rest.
- **Course and photos:** the warnings about a loaded route (a leg without a corridor, a
  moved gate, an unrecognised point) are in the chosen language; they were always English.
- **Start page (web version):** on phones the "New competition" button was beyond
  the right edge of the screen; the competition bar now wraps.
- **Photo Helper:** switching between track and turning-point sheets while photos
  were still being saved no longer removes them, and a title typed just before
  the switch no longer reverts.
- **Photo Helper:** a change made while an earlier one was still saving could
  silently undo it — a title, an adjustment or a whole batch of photos. Every
  change now builds on the previous one.
- **Photo Helper:** two quick drops can no longer put more photos into a set than
  fit; what does not fit goes to Candidates. A competition already saved with an
  overfilled set opens again instead of showing a blank page, says which set it
  is, and blocks the PDF export until it fits. A rally turning-point page showing
  nine photos now says that a tenth still fits.
- **Photo Helper (web build):** adding or moving photos no longer turns pictures
  already on the sheet into "Failed to load image". Each photo file is now
  written only once, which also makes saving large competitions faster.
- **Photo Helper:** photos and changes that could not be saved are no longer
  reported as saved. They stay on screen, a message lists the photos and offers a
  retry, and an image file is deleted only once its removal has been saved. The
  message disappears as soon as everything is saved.
- **Photo Helper:** leaving the editor (back to the menu or to photo placement)
  while photos were still being saved could lose them without a word. The editor
  now waits for them, and when they cannot be saved it asks before leaving.
- **Photo Helper:** photos added while another competition was opening or being
  created are no longer lost when they cannot be saved; the open competition stays
  open and says so.
- **Photo Helper:** a photo sent from the map at the moment you switch between
  track and turning-point sheets no longer ends up without its picture.
- **Photo Helper:** the endless "Creating New Session..." screen is gone. A
  competition that is loading, missing or unreadable now says so in Czech or
  English, with a retry and a way back to the start, and is never replaced by a
  new empty one. A browser that cannot save files is told so instead of being
  asked to free up disk space.
- **Photo Helper:** the first competition created in the editor is no longer
  listed twice, and deleting the last one opens a new one instead of a waiting
  screen.
- **Start screen (Windows app and web):** cleaning up old competitions no
  longer deletes anything on the first click. In the Windows app one press of
  "Vyčistit" used to remove every old competition with its photos at once. A
  dialog now lists each competition with its name, the date of its last change
  and its number of photos, and deletes only after you confirm. It shows which
  one is being deleted, and if one cannot be deleted it names it and lets you
  try again. The banner announces as many competitions as the dialog lists, and
  each one says why it is there (not changed for a long time, or over the limit
  of 10).
- **A competition you opened or edited in another tab while the clean-up dialog
  was open is no longer deleted.** Each one is checked again just before its
  deletion, and those that were kept are named separately from those that could
  not be deleted. This applies to Photo Helper on the web as well.
- **Old competitions are recognised by their last change, not by the day they
  were created.** An event prepared five weeks ahead and edited yesterday was
  being offered for deletion. Editing only the route in Map Corridors now counts
  as a change too. The competition you have selected is never offered.
- **Photo Helper (web build):** the clean-up window that opens with the editor
  no longer lists the open competition, and nothing is ticked in advance. It
  shows that a delete is running and names what could not be deleted. In the
  Windows app the window no longer appears; clean-up is on the start screen.
- **Start screen (web build):** the "Vyčistit" button no longer does nothing
  when the only old competition is the selected one. If some files of a
  competition cannot be removed, the page says so and keeps the competition in
  the list so you can try again, instead of reporting success.
- **Web build:** deleted competitions no longer come back as nameless "comp-…"
  entries that cannot be opened. A competition whose main file is damaged but
  whose photos or route are still there stays in the list, so its data is not
  hidden and can be deleted.
- **Your competitions no longer disappear when the list of competitions gets
  damaged** (for example by a power cut). The app used to replace a list it could
  not read with an empty one, or with one that contained only the sample
  competition. It now keeps the damaged file, rebuilds the list from the
  competition folders and tells you how many competitions it found. If a
  competition's discipline is not recorded anywhere, the app asks you to check it.
  This happens on the start page. Opening the photo editor directly (by a reload or
  a bookmark) does not follow this rule yet.
- **When the list cannot be read at all, the start page says so** and offers "Try
  again". It used to stay on "Loading…". Nothing is changed or created until the
  list can be read.
- **A power cut or a full disk while saving no longer destroys the previous
  version** of a competition, a photo, the settings or an exported file. The new
  version replaces the old one only when it is completely written.
- **Map keys survive a damaged settings file.** They are restored from a copy. If
  that is not possible, the app says that they need to be entered again.
- **Saving a map key that fails now says so** and keeps the window open. It used to
  close as if the key had been saved.
- **The sample competition is no longer reset** to its original state, losing your
  changes, when the list of competitions is lost.
- **Failed changes on the start page are reported:** switching, deleting or changing
  the discipline of a competition used to fail silently.
- **Web build:** the start page follows the same rules for the list of competitions.
  A browser that temporarily refuses access to its storage gets an error with "Try
  again" instead of a message that the browser is not supported.
- **Map Corridors no longer replaces a damaged map with an empty one.** When the
  saved route and photo positions cannot be read, the app says so and changes
  nothing. You can try again, or start with an empty map; the damaged file is then
  kept as a copy.
- **Map Corridors shows whether your changes are saved** (saving, saved, not saved).
  A failed save stays on screen with a "Save again" button. It used to be visible
  nowhere. This includes the selection of photos for the photo editor, which could
  stay out of date after a failed save without any message.
- **A photo import no longer reports success when the photos were not saved to the
  competition.** Large imports are saved as they go, so closing the app halfway
  keeps what has been imported. A photo file is no longer deleted when removing the
  photo could not be saved.
- **A damaged KML/GPX file no longer fails silently.** The app says what is wrong and
  keeps the current route together with its original KML, which used to be replaced
  before the new file was checked.
- **When you load several route files at once,** the app says which one it used and
  which it did not. The map shows one route at a time.
- **Going from the map to the menu or the photo editor waits for the last save.** If
  saving fails, the app asks whether to stay or to leave without saving. A photo you
  select during that wait reaches the editor too.
- **Web version:** a page left open while a new version was published could later
  load a web page instead of the program part it needed, and the browser could
  remember that wrong answer for a year. Choosing a route file then did nothing,
  without any message. The server now answers that a missing part is missing, and
  the browser no longer remembers it, so reloading the page is enough. Takes
  effect on the next web deployment.
- **Web version:** a new version now shows up on the next page load. Until now
  the browser could keep the old start page and tools for up to an hour after a
  deployment.
- **Windows app:** fixes made only in the code shared by both tools (for example
  in how photos and competitions are saved) now produce a new Windows release.
  Until now such a fix could be finished without ever reaching the download page.
- **A deleted competition no longer comes back** under a technical name when an old
  Map Corridors tab or bookmark of it is opened again. This holds for the start
  page; going on from such a tab to the photo editor can still bring it back.
- **"Send to editor" shows that it is saving** and cannot be clicked twice. With a
  slow save it seemed to do nothing.
- **Map Corridors says "Loading…" until the competition is open.** A file dropped
  before that is ignored; it used to report a problem with the disk.
- **On a phone, the "not saved" message of Map Corridors** has its button below the
  text, so it no longer covers much of the map.
- **Photo Helper (web build):** a competition is no longer reported as deleted when
  the browser could not remove all its files. It stays in the list and is named, so
  you can try again.
- **Photo Helper:** when a competition cannot be deleted, the message is in the
  language of the app and gives the name of the competition. It used to be in English
  with a technical name.
- **Start page (web build):** the clean-up notice is readable on a phone; its buttons
  are now below the text.
- **Photo Helper (web build):** when deleting the open competition fails, its photos
  stay visible instead of turning into broken images.
- **Photo Helper:** on a phone, the "Saving photos…" notice is no longer cut off at
  the edge of the header.
- **Photo Helper:** "Saving photos…" now appears as soon as you import photos, not
  only after all of them have been read.
- **Photo Helper:** opening a damaged competition by link no longer makes it the one
  that opens next time; the one you used before stays selected.

### Changed
- **Windows app:** a new version appears on the download page only after all
  automatic tests have passed on exactly that version. Until now it was published
  while the tests were still running. When a version is held back, an issue in the
  project says so and names the reason.
- **Web version:** every change is now tried out automatically in a real browser,
  from the start page through both tools and back.
- Automatic tests of both tools get 30 seconds per test instead of 5, so a busy
  test machine no longer reports failures that are not real.

### Security
- Special names such as `..` can no longer make the app delete or overwrite its whole
  data folder instead of one competition.
- Links are handed over to Windows only when they are web addresses or e-mail
  addresses. Blocked navigations used to be passed on whatever they pointed to.
- **Web version:** after each deployment, all published program files are checked
  for map access keys. Until now only one of them was.
- The outdated scripts for uploading the web to the old server refuse to run with
  incomplete settings, or with a target folder that is the account's home or root
  directory in any spelling. They could delete everything in the server account.
- Updated the desktop runtime to Electron 42.11.16 and refreshed web, build,
  and test dependencies. The dependency audit now reports no known
  vulnerabilities, including the previously unpatched archive-extraction
  dependency removed by Electron.
- Updated the UI components to Material UI 9, preserving photo controls,
  competition forms, dialogs, menus, and the light appearance.
- **Web build (Firebase Hosting):** every page — landing, Photo Helper, Map
  Corridors and the 404 page — now refuses to be framed by another site
  (`Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`),
  closing a clickjacking gap. Takes effect on the next manual
  `scripts/deploy-web.sh live`. The desktop app is unaffected.

## [2.31.6] - 2026-09-14

### Fixed
- **Map Corridors:** the keyless street basemap is now **ESRI Streets** instead
  of OpenStreetMap/CARTO. CARTO withdrew keyless access to their tile CDN and
  enforce it by stamping **"API KEY REQUIRED"** across every tile image — the
  requests still return a perfectly valid image, so the map simply went
  illegible rather than failing. Sessions saved with the old style are migrated
  automatically.
- **Map Corridors (web build only):** the map vanished as soon as it was
  zoomed, panned or rotated. The browser build's renderer wrapper was reading a
  property that the map library removed in its latest major version, so the
  very first camera movement threw and aborted the redraw. Pinned to the
  wrapper release that supports it.
- **Map Corridors (web build only):** the map rendered a grey canvas and
  requested no tiles at all. The MapLibre renderer used by the browser build
  locates its worker at runtime, so the bundler never shipped it; the map is now
  pointed at the worker that is actually built, and the web build refuses to
  publish without it.

## [2.31.5] - 2026-09-12

### Fixed
- **Map Corridors:** no corridor is drawn along a leg the course draws as a
  **dashed** line. A dashed leg is a scenic leg and has never carried a
  corridor; version 2.31.1 started drawing them, which was wrong. On the MZB
  2026 course that meant eight corridors where there should be three — one for
  each of the three legs actually drawn solid.

  What 2.31.1 got right is kept: the dashed legs' geometry is still
  reconstructed, so every turning point still snaps to its own position (TP 5
  was 6.4 km out before that fix) and the course still measures its true length
  rather than 13 km short. The warning banner now says which legs carry no
  corridor and why.

## [2.31.4] - 2026-09-12

### Security
- **Map Corridors:** updated the map engine (MapLibre GL) past a critical
  cross-site-scripting flaw in its HTML sanitiser. No fix exists in the old 5.x
  line, so this is a major engine update, 5.19 to 6.9.
- **Desktop launcher:** updated Electron to 39.8.10, closing three flaws in the
  framework itself — a context-isolation bypass, a custom-protocol issue and a
  sandboxed-iframe popup bypass.
- Refreshed the build- and test-time dependency tree. The project's own security
  pins had aged into the vulnerable range and, being exact rather than
  conditional, were blocking the very patches they existed to deliver. Known
  advisories across the project drop from 90 to 7 — none critical, and the two
  remaining are in a build-time package with no published fix.

Nothing here changes how the apps behave. The map engine update is the only
change that touches what you see, and it is a like-for-like replacement.

## [2.31.3] - 2026-09-12

### Fixed
- **Map Corridors:** turning-point photographs are no longer measured. A photo
  flagged as a turning-point pick used to get a corridor match and a distance
  like any en-route photo, and printed that distance on the answer sheet
  whenever the photo carried a letter. Turning-point photographs are a
  correct/incorrect task — the organiser supplies 11-17 of them and some
  deliberately show a feature more than 1.0 NM from the turn point, for the crew
  to identify — so the number was meaningless, and worse, it pointed at the
  answer: the false photographs are exactly the ones that land far from the
  route. Their distance and "from TP" cells are now blank. En-route photographs
  are unaffected; photos marked as rejected are still measured.

## [2.31.2] - 2026-09-09

Documentation only, no user-visible change. Records why turning-point
photographs must never be validated against their waypoint's position: some are
deliberately wrong, and spotting them is the crew's task. See
`docs/RALLY_TP_PHOTOS.md`.

## [2.31.1] - 2026-09-09

Fixes a serious map error found in the real course files from the **MZB 2026
rally**. Where a course draws a leg as a *dashed* line — many short separate
line pieces instead of one continuous line — the app used to delete those
pieces and join whatever survived with a straight line. On that course it drew
one straight corridor from TP 4 to TP 6, ignoring TP 5 entirely, put the TP 5
marker 6.4 km away from where TP 5 actually is, and measured the route 13.4 km
(11 %) shorter than it really is. Five of the eight legs were wrong, and
nothing warned about any of it.

**If you have printed maps, answer sheets or distance tables from a course
whose legs are drawn dashed, re-generate them.** The new warning banner tells
you when a file is of that kind.

### Fixed
- **Map Corridors:** legs drawn as dashed lines are recognised and rebuilt into
  one continuous route before anything else runs. Previously each dash shorter
  than 500 m was discarded as map decoration, and dashes longer than that were
  each treated as a separate piece of route with a hole between them — so a
  dashed leg either vanished or produced no corridor at all, whatever the dash
  length. Isolated decorative marks are still discarded as before.
- **Map Corridors:** no corridor is ever drawn along a straight line the app
  invented to bridge a hole in the route. One case slipped through this check —
  the case where both ends of the corridor landed on the same invented line,
  which is exactly what produced the straight TP 4 to TP 6 corridor.
- **Map Corridors:** en-route photos are matched to the nearest leg. A photo
  falling just outside its own leg's corridor — 42 m outside, in one measured
  case — used to be barred from that leg entirely and attached to a completely
  different one, up to 26 km away. On the MZB course 6 of 18 photos were
  attributed to the wrong turning point.
- **Photo Helper:** the answer-sheet letter you assign to a photo on the map is
  kept when the photo sheet is generated. It used to be replaced by a letter
  derived purely from the photo's position in the grid, so the printed sheet
  could disagree with the answer sheet. Photos with no assigned letter still
  get one from their position.
- **Map Corridors:** where a course passes close to itself, a turning point's
  gate line can cross the route twice. The app now takes the crossing nearest
  the turning point instead of an arbitrary one.
- **Map Corridors:** a leg shorter than the gate distance (5 NM after SP, 1 NM
  after each turning point) no longer pushes its gate past the next turning
  point, which used to produce a corridor running backwards, or silently delete
  two legs at once. The gate is placed within its own leg; if the leg is too
  short for even that, you are told.
- **Map Corridors:** GPX files recorded with the receiver paused (several track
  segments inside one track) now load. They previously produced an empty track
  and nothing rendered at all.
- **Map Corridors:** turning points named `TP-3`, `CP_15` and similar are
  recognised, and `TP 10` now sorts after `TP 9` rather than by its digits
  alone. Any placemark that looks like a waypoint but is not recognised is
  reported instead of silently ignored.

### Added
- **Map Corridors:** a warning banner above the map listing everything the app
  had to work around in your course file — legs rebuilt from dashes, holes in
  the route, unrecognised placemarks, and every leg for which no corridor could
  be drawn, with the reason. Every one of these used to happen silently, which
  is why a whole competition could be flown on a wrong map without anyone
  seeing a problem.

## [2.31.0] - 2026-09-05

The desktop app now ships as a proper Windows **installer** alongside the
portable `.exe`. The installer is the recommended download: the portable build
unpacks its whole contents into a temporary folder on every launch, which is
the main reason the app felt slow to open on older laptops; the installed build
does not. Internally, the launcher also no longer copies the developer-only
sample competition before opening its window (release builds bundle none).

### Added
- **Desktop launcher:** `photo-helper-vX.Y.Z-setup.exe` — an installer that
  installs for the current user only (no administrator rights needed), lets you
  choose the install folder, and creates Desktop and Start-menu shortcuts.
  Existing competitions are untouched: both builds keep their data in the same
  per-user folder, so switching from the portable build to the installer keeps
  everything, and uninstalling never deletes it.

### Changed
- **Desktop launcher:** the portable build is still published, now named
  `photo-helper-vX.Y.Z-portable.exe`, for USB sticks and machines where
  installing is not allowed.
- **Map Corridors:** render performance. The map view and the photo list panel
  are now memoized, and App hands them referentially stable props, so the eleven
  App state values neither of them reads (import progress, snacks, dialogs, the
  drop-hint overlay, preview/compare state) no longer re-render either one.
  Previously a single imported file re-rendered the whole map tree and every
  list row.
- **Map Corridors:** photo pins. Each photo marker is now its own memoized
  `PhotoMarkerPin` with a value-comparable prop contract, so dragging one pin, a
  zoom frame, or an unrelated state change re-renders only the pins whose own
  values changed instead of rebuilding all N marker subtrees. Pin styling moved
  into a pure, unit-tested `photoMarkerStyle` module; the rendered map is
  pixel-identical.
- **Map Corridors:** photo list rows. Rows are memoized on a closure-free
  contract, so a typical panel re-render touches only the one or two rows whose
  highlight changed rather than rebuilding ~120 MUI rows with three fresh
  closures each.
- **Map Corridors:** thumbnail loading. A photo row now loads its thumbnail only
  once it is (nearly) on screen, instead of every mounted row fetching at mount
  — including rows inside the default-collapsed "Odmítnuté" group. On the
  desktop app each of those was an IPC round-trip plus a synchronous file read
  on the main process. Viewers without IntersectionObserver keep the old eager
  behaviour.
- **Map Corridors:** corridor matching. Marker↔corridor matching is now
  incremental: a flag toggle, label or rename costs no geometry work at all, and
  a marker drag re-matches only that one marker. A session load or a corridor
  change still matches everything.
- **Map Corridors:** marker auto-fan. The per-frame recompute during a zoom now
  runs only while overlapping markers are actually fanned out. Fanned dots still
  track the basemap every frame (the placed-photo-drifts-on-zoom fix is intact);
  a cluster that first forms while zooming out now fans when the zoom settles
  rather than mid-animation.
- **Photo Helper:** editing a photo is now noticeably smoother on large sheets.
  Dragging a slider updates the photo you are editing live, but the change is
  saved once when you let go instead of on every pixel of the drag — so the grid
  behind the editor no longer stutters while you adjust brightness, zoom,
  sharpness or white balance.
- **Photo Helper:** the competition list file is no longer rewritten on every
  single edit. It is still updated immediately when you rename a competition or
  add/remove photos, and always before you switch competition, close the app, or
  go back to the menu.
- **Photo Helper:** the photo sheet is much lighter to work with. Previously
  every single change — even just moving the mouse and pausing — made every
  photo on the page redraw itself. Now only the photo you actually touched
  redraws, so editing a full sheet no longer slows the whole window down.
- **Photo Helper:** photo previews in the grid are now rendered at the size they
  are actually displayed at, instead of always at the largest size. Small
  thumbnails (the candidate tray) do far less work, and previews stay just as
  sharp on high-resolution and scaled Windows displays — including when you drag
  the window to a second monitor with different scaling.
- **Photo Helper:** the candidate tray now renders lightweight thumbnails
  instead of a full photo editor per candidate. Each tray thumb is a ~20 KB
  320x240 JPEG, generated once from the photo in memory, persisted at
  `competitions/{id}/photos/thumbs/{photoId}.jpg` and cached (≤400 in memory, 2
  generations in flight). A 40-candidate session no longer pays 40
  full-resolution decodes, 80 canvases, 40 window listeners and 40 idle timers.
  Map-originated (`pm-`) candidates reuse the thumbnail the map app already
  wrote at import.
- **Photo Helper:** tray thumbs show the **source photo, centre-cropped** —
  pan/zoom/brightness/white-balance/circle adjustments are visible when you open
  the photo, not in the tray. Thumbs no longer stretch the image into the tile.
- **Photo Helper:** thumbnail synthesis (`generateThumb`/`fitWithin`) moved into
  `@airq/shared-storage` so the editor and the map app share one implementation;
  the map app's import path is unchanged.
- **Photo Helper:** PDF export now matches what you see. Photo adjustments in
  the exported PDF are rendered with the same GPU shader the live preview uses,
  so the printed sheet matches what you tuned in the editor. Previously the
  export used a separate CPU implementation with a different white-balance gain,
  an inverted tint direction and a different sharpen kernel. Consequences:
  re-exporting an existing competition will look different from older exports
  (intended); sharpen strength is resolution-relative, so the 1600 px export
  sharpens more finely than the 600 px editor view for the same slider value;
  Auto white balance is resolved into explicit temperature/tint by the editor
  before export.
- **Photo Helper:** the window no longer freezes during a PDF export. The export
  renders one photo at a time and yields between them, so the app stays
  responsive, shows a progress bar with "Rendering photo 3 of 9…", and a second
  click on Generate during an export no longer starts a parallel one.
- **Photo Helper:** starts with 65% less JavaScript. The PDF export engine
  (@react-pdf/renderer and its pdfkit/fontkit tree, ~1.6 MB) and the guided-tour
  library are now downloaded the first time you actually export or start a tour,
  instead of on every launch. Eager JavaScript drops from 2,482 kB to 868 kB
  (802 kB to 266 kB compressed) — the difference is most noticeable on the first
  launch after installing or updating.
- **Both apps:** now split their bundles into cache-stable vendor chunks (React,
  MUI, pica / the map engine), so a release that only changes app code no longer
  invalidates the ~2 MB of library code in the browser cache, and the browser
  compiles the chunks in parallel.
- **Map Corridors:** first-load size is essentially unchanged (-1.7%): the map
  engine is needed by the very first screen and cannot be deferred. Its startup
  cost is a map-runtime issue, not a bundling one.
- **Internal:** New shared build helper `frontend/vite.chunks.ts` with a
  build-time guard (`assertLazyOnly`) that FAILS `vite build` if a lazily-loaded
  library (@react-pdf/*, driver.js) ever becomes part of the initial download
  again, or if the chunk graph gains a cycle. This closes a trap in which an
  innocuous manualChunks rule silently re-attached the whole PDF renderer to the
  first paint while the build stayed green.
- **Internal:** The PDF generator moved to `utils/pdfGeneratorImpl.ts` behind a
  lazy facade at the original `utils/pdfGenerator.ts` path, so every current and
  future importer gets the deferred load automatically.
- **Internal:** The onboarding tours split into a pure `run*Tour(driverFactory,
  ...)` and a lazy `start*Tour(...)`, which finally makes the open/close-editor
  choreography (the 450 ms / 80 ms timers, the boolean back-compat argument,
  onDestroyed) unit-testable.
- **Internal:** Map Corridors now imports individual `@turf/*` subpackages
  instead of the `@turf/turf` barrel, and drops the unused `maplibre-gl` /
  `@vis.gl/react-maplibre` dependencies (119 packages out of the lockfile; zero
  bundle impact — every map import already went through `react-map-gl/mapbox`).

### Fixed
- **Desktop launcher:** when a window asked for a program file left over from an
  older build, the app answered with its own start page instead of saying the
  file was missing, which surfaced as a baffling script error. It is now
  reported as a plain "not found".
- **Photo Helper:** the zoom slider sometimes failed to keep the value you
  dragged it to — releasing the handle could leave the old zoom saved. The final
  value is now always the one that is stored.
- **Photo Helper:** a change made just before closing the editor, switching
  photo with the arrows, switching competition or leaving the app could be lost.
  Every one of those now saves what you had in progress first.
- **Photo Helper:** editing the same photo from both control panels (right side
  and bottom) could make one panel silently undo a setting the other had just
  changed. Each panel now saves only the setting you touched.
- **Photo Helper:** photos are no longer loaded and decoded twice when a
  competition opens, and a photo that is already loaded is no longer re-loaded
  from scratch every few minutes. Opening the editor, switching aspect ratio and
  moving a photo out of the tray are all quicker, with fewer "Loading…" flashes.
- **Photo Helper:** when the high-quality redraw of a photo took a moment, an
  older version could occasionally finish last and paint over the newer one,
  showing a stale image. The newest version now always wins.
- **Photo Helper:** switching competitions no longer leaves the previous
  competition's photo directory in use for a moment — the editor clears the
  resolved directories before resolving the new ones, so nothing can be read
  from or written into the wrong competition.
- **Photo Helper:** deleting a candidate now removes its thumbnail file too,
  instead of leaving ~20 KB stranded per deleted photo; an in-flight thumbnail
  generation for a just-deleted photo can no longer resurrect it.
- **Desktop:** a missing photo file is now reported as a proper 'not found'
  instead of a generic error, so a first-time thumbnail read is no longer
  indistinguishable from a real read failure (it also stops the map app logging
  a warning for every thumbnail it has yet to create).
- **Desktop:** loading photos is faster and much lighter on memory — decoding a
  photo received from the app's file layer no longer builds a
  multi-million-entry temporary array per photo.
- **Photo Helper:** high-quality resizing no longer copies the full-resolution
  photo into an intermediate canvas before every resize (a ~48 MB allocation per
  resize, twice for the multi-pass path) — the decoded image now goes straight
  to pica.
- **Photo Helper:** the resize cache is bounded by a 16 MP pixel budget (≈64 MB)
  instead of an unbounded 20 entries, which could hold well over a gigabyte
  after one PDF export on a 4 GB laptop. The PDF export no longer evicts the
  editor's cached photos.
- **Photo Helper:** the PDF export releases its GPU context as soon as the last
  photo is rendered rather than holding it through PDF composition and the save
  dialog, and refuses to use the GPU when a photo exceeds the driver's texture
  limit or the context is lost — those cases fall back to the CPU path instead
  of printing a black or stretched cell.

## [2.30.1] - 2026-07-28

Maintenance release. Nearly all of the work is internal — the Photo Helper build
now genuinely typechecks, roughly 2,100 lines of unreachable code are gone, and
every `any` has been removed from the package — and the desktop build is now
tagged *and* built automatically on merge, where previously the tag was created
but the build had to be started by hand. That sweep uncovered the handful of real
defects below.

### Fixed
- **Photo Helper:** the close button on the photo editor showed an untranslated
  tooltip in Czech — the English string was there, the Czech one was missing.
- **Photo Helper:** a competition whose `session.json` was malformed — hand-edited,
  or left half-written by a crash — could poison the rebuilt competition list with
  a nonsense title or date, which then misordered the list. The recovery path now
  validates each field and falls back to the folder name and the current time
  rather than propagating bad data.
- **Photo Helper:** a failed write to the desktop config file (where the language
  setting is stored) was discarded without a trace, so a language that quietly
  reset on next launch left nothing to diagnose it by. The failure is now
  reported to the console. The write itself can still fail — this only makes it
  visible.

### Removed
- **Photo Helper:** the **Reset session** button, which was permanently greyed out
  and could never be clicked — it was wired to a function the competition system
  no longer provides. Nothing changes in practice; the underlying feature has to
  be built on the competition system before the button can return.

## [2.30.0] - 2026-07-26

### Fixed
- **Photo Helper:** in a **precision** competition, a set holding **10 photos**
  in landscape showed only **9 on screen** — the 10th was hidden behind the 3×3
  grid, then appeared on the exported PDF, which lays 10 photos out as 5×2. The
  screen now uses the same grid as the printed sheet, so what you arrange is
  what you get. (Precision sheets can hold 10; the layout switch warns before
  moving a full portrait set to landscape.) The empty-set drop zone also no
  longer advertises room for 10 photos in landscape when only 9 fit.
- **Map Corridors:** **photo names now appear on the exported / printed map.**
  Previously the print drew only the answer-sheet label (A…T / 1…20), which is
  set only by clicking through the marker popup grid — so a photo you renamed
  to *TP1* printed as an anonymous yellow dot, and so did every un-labelled
  track photo. Each dot now carries the most useful identifier it has: the
  custom name with the answer-sheet label in front when both are set
  (`A - TP1`), the custom name on its own, the label on its own when the photo
  was labelled but never renamed (`A`), and the camera filename when it has
  neither. So no dot stays anonymous, and a labelled dot is not padded out with
  a camera serial number nobody reads — a 20-photo rally where nothing was
  renamed no longer prints a wall of `DSC_…` pills across the track. (The
  **KML** export additionally keeps the original filename in parentheses;
  Google Earth is where you trace a pin back to a file.) Names that would land
  on top of each other — photos shot at the same turning point, which the print
  draws without the on-screen marker fan — are stacked downwards so they stay
  readable.
- **Map Corridors:** renaming a photo or marker quickly could save a **truncated
  name**. Each keystroke saved the whole competition, and on the web build those
  saves could finish out of order — so the file ended up holding whichever one
  happened to land last, not the one you typed last. Saves are now written
  strictly in order.
- **Map Corridors:** dropping a second batch of photos **while the first import
  was still running** could import the same files twice, as two blobs and two
  markers. The second batch now waits for the first to finish, so re-dropping a
  folder mid-import is correctly reported as duplicates instead of doubling
  them. Photos are never discarded — they queue, and the progress bar counts the
  whole burst.
- **Photo Helper (web build only):** opening the editor from Map Corridors in a
  browser lost the **discipline**, so a precision competition was laid out as a
  rally — letter labels instead of numbers, and a spurious second answer sheet.
  The desktop app was never affected.
- **Map Corridors:** importing a folder where **some** photos have GPS and some
  don't could **lose every photo that landed on the map**, leaving only the
  no-GPS ones in the tray. The map pins and the "Bez GPS" list were saved as two
  separate writes, and the second one could be built from a copy of the
  competition taken before the first — silently undoing it. Both are now saved
  together, so either the whole import lands or none of it does. An import where
  every photo has GPS was never affected, which is why this went unnoticed.
- **Map Corridors:** a photo whose file could not be **read** during import is
  now reported as a failed import ("could not be opened — check it is still
  available") instead of being silently filed under **Bez GPS**. A failed read
  looks exactly like "this photo has no coordinates" to the EXIF reader, so a
  GPS-tagged photo could quietly land in the no-GPS tray — and stay there for
  good, since re-importing the file was then rejected as a duplicate.
- **Map Corridors:** a photo can no longer appear **both** on the map and in the
  **Bez GPS** list. A session carrying that state showed a permanent ghost tray
  row duplicating a photo that was already placed, and the photo-count badge
  double-counted it; the tray entry is now dropped when the session loads.

### Added
- **Map Corridors:** **Ctrl + arrow keys** now rotate and tilt the map, matching
  what organizers expect from Google Earth's Ctrl+drag look-around. `Shift +
  arrows` continues to work and remains the documented binding (macOS reserves
  Ctrl+←/→ for switching desktops). Every other Ctrl combination stays with the
  browser — Ctrl+R still reloads, Ctrl+←/→ still moves the caret while renaming
  a photo.

## [2.29.0] - 2026-07-20

### Fixed
- **Map Corridors:** fixed **Print map** failing with *"Image data too large"*
  on machines with Windows display scaling above 100 %. The A4 print capture
  rendered at the display's pixel ratio (up to 4× the pixels at 200 % scaling)
  and the resulting PNG blew past the desktop app's transfer limit. The
  exported image is now always exactly A4 at 300 DPI regardless of display
  scaling, and it travels to the save dialog as raw bytes instead of an
  inflated base64 string. ([#110])

### Added
- **Map Corridors:** the map now answers **Google Earth keyboard controls**
  regardless of where you last clicked — arrow keys pan, **Shift+←/→** rotates,
  **Shift+↑/↓** tilts, **Page Up/Page Down** and **+/−** zoom, **N** faces
  north, **U** looks straight down, **R** resets the view. Hold a key to keep
  moving. Keys never interfere with typing or open dialogs/dropdowns. ([#111])

[#110]: https://github.com/lbehounek/AirQ-Competition-Helpers/pull/110
[#111]: https://github.com/lbehounek/AirQ-Competition-Helpers/pull/111

## [2.28.0] - 2026-06-30

### Added
- **Guided onboarding tour.** The launcher, Map Corridors and the Photo Editor
  now walk new organizers through the whole workflow — starting with the basics
  (load route & photos → sort track/turning → split the sets → send → lay out &
  export the PDF) and then the detailed features: placing No-GPS photos on the
  map, answer-sheet labels, comparing variants, map tools, page layout, and the
  photo-editing modal (brightness/contrast/sharpness/white balance/zoom/crop).
  It appears once automatically and can be replayed anytime from the **?**
  button. Discipline-aware (rally vs precision) and available in English and Czech.

## [2.27.1] - 2026-06-30

### Fixed
- **Photo Helper:** fixed the editor opening to a **blank white screen** (most
  often right after *Send to editor*, including when a set split was set). An
  initialization-order bug crashed the editor before it could render; it now
  loads normally. Added an automated guard so this class of crash can't ship
  unnoticed again.

## [2.27.0] - 2026-06-30

### Added
- **Map Corridors → Photo Helper:** you can now choose *where the answer-sheet
  pages split*, by the **route's turning point**. In Map Corridors' right-side
  photo list, use the **"Set 2 starts at"** selector and pick a turning point
  (TP1, TP2, … — read straight from the loaded route, so it works even when none
  of your photos are turning-point photos). Every photo whose position **along
  the route** is at or after that TP goes to **set 2**; the rest stay in **set 1**
  (rally only; precision is single-set). The chosen TP is marked with a scissors
  badge on the map, and a **"Set 2"** divider appears in the pick groups so you
  can see the cut without opening the editor. Change the selection later and the
  editor re-flows the already-placed photos to match, keeping each photo's crop
  and label; anything that doesn't fit a full sheet lands in the candidate tray.
  Choose **"No split"** for one set (the prior set 1 → set 2 → tray fill).
- **Photo Helper:** if re-sorting photos into the new set split can't be saved
  (e.g. storage full), the editor now shows a recoverable warning instead of
  silently leaving photos on the wrong sheet — and the rest of the sync still
  completes. It retries automatically on the next sync.

## [2.26.8] - 2026-06-19

### Changed
- **Map Corridors:** the side-panel photo list now splits selected photos into
  two groups — **"Turning points – selected"** and **"Track photos – selected"** —
  instead of one combined "Picks" group, so it's clear at a glance which picks are
  turning-point photos and which are track photos. Dragging a row between the two
  pick groups re-flags the photo (turning ↔ track). The Neutral / Rejected /
  No-GPS groups and the "Send to editor" handoff are unchanged.

## [2.26.7] - 2026-06-19

### Fixed
- **Map Corridors:** a photo placed from the no-GPS tray is now covered by
  re-import dedup too — its content hash carries onto the map marker, so
  re-importing the same file no longer creates a duplicate.

## [2.26.6] - 2026-06-19

### Added
- **Photo Helper:** turning-point sheets can now hold a **"no photo" placeholder**
  for a genuinely missing photo. Click **"Insert 'no photo'"** on an empty slot to
  reserve that position — the surrounding SP/TP/FP numbering stays correct, the
  cell shows a blank frame with "No photo", and it prints the same blank labeled
  cell in the PDF (no more padding the gap with a white image). Drag to reorder or
  delete it like any photo.

## [2.26.5] - 2026-06-19

### Changed
- **Photo Helper:** the burned-in photo labels are now sized per discipline —
  track-photo numbers are 20% smaller and turning-point labels 35% smaller than
  before — in both the editor preview and the printed PDF.
- **Photo Helper:** when a PDF export can't render some photos it now shows a
  clear, actionable message (how many photos and how to recover them) instead of
  a raw technical alert. Render failures usually mean a photo's image bytes were
  lost — re-import those photos or remove the affected cells, then export again.

## [2.26.4] - 2026-06-19

### Fixed
- **Map Corridors:** a photo imported **without GPS** can now be re-categorised
  after you place it on the map. Clicking its marker opens the full
  Track / Turning-point / Skip / Reject + label popup — previously that popup
  only appeared for photos that had EXIF GPS, so a placed no-GPS photo was stuck
  on whatever category it was dropped with.
- **Map Corridors:** the *Poslat do editoru* panel now warns when no-GPS photos
  are still sitting in the tray (they only transfer once dropped on the map), and
  a failed tray placement shows an error instead of silently dropping the photo —
  addressing "one fewer photo reached the editor than I selected".
- **Map Corridors:** *Poslat do editoru* now writes the current selection at the
  moment you click it, fixing a case where a photo placed just before pressing it
  (typically a no-GPS photo dragged onto the map — often the last one, the finish
  point) was counted in the button but didn't actually transfer to the editor.
- **Photo Helper:** deleting a photo from a print set no longer deletes the
  shared image file it came from, so re-sending those photos from Map Corridors
  brings them ALL back. Previously, deleting placed photos and then re-sending
  returned fewer than were picked (e.g. 9 picked → 7 returned), because the
  set-delete stranded the map's image bytes (the same guard already protected the
  candidate-tray delete; the set-delete path was missed).
- **Map Corridors:** a placed photo no longer drifts from its spot while you
  zoom. Co-located ("fanned") photos kept a stale screen offset during a
  continuous zoom; the offset now updates every frame so the dot stays anchored
  to the map.
- **Map Corridors:** the no-GPS photo tray auto-scrolls while you drag a
  thumbnail — nudge the cursor to the strip's left/right edge and it rolls that
  way, so thumbnails outside the visible window are reachable mid-drag.
- **Photo Helper:** the TP / track-photo number labels are smaller; they had
  grown oversized on both the on-screen previews and the printed sheets.

### Added
- **Map Corridors:** importing the same photo twice is now a no-op — a file whose
  contents match a photo already in the competition (or another file in the same
  drop) is skipped instead of creating a duplicate, and the original (with its
  placement, flag, and edits) is left untouched. A short note reports how many
  duplicates were skipped.
- **Photo Helper:** the editor's **Add photos** import also skips duplicates now —
  re-adding a file already in the competition (the candidate tray or any print
  set) is a no-op instead of creating a second copy, with a short note on what was
  skipped.
- **Photo Helper:** candidate-tray thumbnails now show the photo filename next to
  the move/delete buttons, for easier orientation.
- **Photo Helper:** the toolbar **Add photos** control is more prominent so the
  manual-import entry point is easy to find.

## [2.26.1] - 2026-05-31

### Fixed
- **Photo Helper:** you can now drag a photo from the candidate tray onto an
  **empty** set. Previously the drop only worked once the set already had at
  least one photo — dropping onto an empty set did nothing. The empty-set drop
  zone now accepts tray drops (landing in the first slot) and shows the same
  highlight, while native file drops keep working as before. (#102)

## [2.26.0] - 2026-05-31

### Changed
- **Photo Helper:** photos sent from Map Corridors now land directly in the
  matching set instead of all piling into the candidate tray. A **track** pick
  fills the track sets and a **turning** pick fills the turning sets (set 1
  first, then set 2; once both are full the rest stay in the tray for manual
  placement). The editor never switches discipline on you — picks for the view
  you're not currently looking at fill silently and appear when you switch to
  that discipline. Once a photo is in a set it belongs to the editor: later
  re-categorising or un-picking it on the map no longer moves it.

## [2.25.3] - 2026-05-31

### Fixed
- **Map Corridors:** photos in the side-by-side compare view now appear in
  shooting order (by original filename, then EXIF capture time) instead of the
  order you happened to click or select them. Affects both compare routes — the
  right-panel selection and the map's **⇄ N** cluster pill / Compare bar — and
  the 1/2/3 keyboard shortcuts stay aligned with the tile numbering. (#99)

## [2.25.2] - 2026-05-31

### Fixed
- **Map Corridors:** a precisely-placed photo marker no longer drifts off its
  true point when you zoom out past a transient overlap and back. The marker now
  snaps back to its anchor once it un-fans, instead of staying stuck at its last
  fan offset. (#98)

## [2.25.0] - 2026-05-31

### Added
- **Map Corridors:** you can now drag a "Bez GPS" photo row from the right-side
  panel straight onto the map to place it — it lands at the drop point as a
  track pick (blue), the same as dragging from the bottom no-GPS tray. Clicking
  the row (provisional pin at map centre) and double-clicking it (full-res
  preview) still work as before. (#95)

## [2.24.0] - 2026-05-31

### Added
- **Map Corridors:** compare co-located photos straight from the map. Each
  fanned cluster shows a small **⇄ N** pill at its centre — click it to open the
  photos side-by-side and pick the best one (2–3 open immediately; larger groups
  drop into a selection to trim down). You can also **Ctrl/Cmd/Shift-click** any
  dots to multi-select them (highlighted with a ring); a floating **Compare**
  bar then opens the side-by-side view. Both routes feed the existing compare
  modal (winner stays, the rest move to Odmítnuté). (#94)

## [2.23.1] - 2026-05-31

### Fixed
- **Map Corridors:** rejected photos no longer reappear in PNG and KML exports.
  The live map already hid them, but both export paths rendered the unfiltered
  marker list, so a rejected co-located variant reprinted as a duplicate dot at
  its original EXIF location. Exports now ship exactly what is visible on the
  map. (#93)

## [2.23.0] - 2026-05-31

### Fixed
- **Map Corridors:** fixed a white-screen crash when rotating the map and then
  tilting it (an `Invalid LngLat (NaN, NaN)` error thrown by the auto-fan
  projection). The fan now guards against off-screen / NaN projections. (#92)

## [2.22.0] - 2026-05-31

### Added
- **Map Corridors:** when zoomed in, dragging a marker (photo, KML/click,
  ground, or no-GPS provisional pin) toward the edge of the map now auto-pans
  the map in that direction, with the dot staying under the cursor — so you can
  move a marker anywhere, even off the current screen, in one continuous motion
  (no more zoom-out / place / zoom-in / nudge dance). (#91)

## [2.21.0] - 2026-05-30

### Added
- **Map Corridors:** a Google-Earth-style **compass** button appears at the
  top-left of the map whenever it is rotated; its needle shows the live bearing
  and clicking it eases the map back to north-up. Pressing **N** does the same
  (suppressed while typing in an input). (#90)

## [2.20.0] - 2026-05-30

### Added
- **Map Corridors:** picked photos can now be categorised as **track** or
  **turning-point** photos. The marker popup's single *Vybrané* button is
  replaced by two pick buttons — *Fotka trati* / *Fotka otočného bodu*
  (English *Track photo* / *Turning-point photo*). The chosen category shows in
  the marker's ring colour — blue for track, purple for turning-point — and is
  highlighted in the popup. The category travels with the photo across the
  handoff into Photo Helper, so the editor knows which print set each photo
  belongs to. Picking does not auto-place the photo; the existing "Send to set"
  / "Send to TP photos" controls still do that. Sessions saved before this
  release load their existing picks as track photos (no picks are lost). (#87)

## [2.19.0] - 2026-05-30

### Added
- **Map Corridors:** double-click a photo to open a full-resolution preview
  (single-photo lightbox). Works on the thumbnail inside a map dot's popup and
  on a photo row in the right-side panel — press Esc or click outside to close.
- **Map Corridors:** photos taken at the same or a nearby point no longer stack
  into one unclickable blob. Overlapping dots now automatically fan out into a
  small circle around their shared location, with thin leader lines tying each
  one back to the spot, so every photo stays individually clickable. The fan
  recomputes as you zoom and pan, and collapses once the dots are far enough
  apart on their own.
- **Map Corridors:** neutral / unselected photo dots are now high-contrast
  **amber** instead of near-invisible grey, and all markers are bigger (18px)
  with a larger transparent click/tap halo so they are easier to grab.
- **Photo Editor:** the photo modal gains prev/next arrows and
  ArrowLeft/ArrowRight keyboard navigation within the current set/pool, plus a
  new "Send to TP photos" candidate-tray button that switches to turning-point
  mode and places the photo.
- **Desktop launcher:** you can now rename an existing competition inline.

### Changed
- **Map Corridors / Photo Editor:** the app-switch button moved to the top-left
  and is now a labelled button ("Editor fotek" / "Umístění fotek") instead of a
  bare icon.
- **Photo Editor:** the editor expands full-width on wide screens (removed the
  previous 75% cap); the candidate-tray star/deny flagging UI is hidden (that
  workflow lives in Map Corridors).
- **Desktop launcher:** the app now opens maximised (filling the screen) on
  every launch instead of a fixed-size window. (#85)

## [2.18.0] - 2026-05-24

### Added
- **Map Corridors:** no-GPS photos can now be placed by clicking. A no-GPS row
  (no longer greyed out) drops a draggable pin at the centre of the current map
  view; the photo stays under "Bez GPS" until you pick a category in the popup
  (Vybrané/Neutrální/Odmítnuté), which places it at the dragged spot. Closing
  the popup cancels.
- **Map Corridors:** drag a photo row from one group onto another to
  recategorise it — drag a row onto Vybrané, Neutrální or Odmítnuté to change
  its flag. (Dropping onto its own group or onto "Bez GPS" does nothing.)

## [2.17.2] - 2026-05-24

### Fixed
- **Map Corridors:** rejecting a photo and then trying to re-allow it no longer
  fails — clicking a rejected photo's row now re-opens its popup (it had closed
  instantly), so you can set it back to Vybrané/Neutrální. Regression from 2.17.0.

## [2.17.1] - 2026-05-24

### Changed
- **Map Corridors:** the marker popup's action buttons now use the same names as
  the photo-list groups — *Vybrané / Neutrální / Odmítnuté* (was *Vybrat /
  Přeskočit / Odmítnout*; English *Picked / Neutral / Rejected*). Behaviour is
  unchanged; rejecting a photo still moves it to the "Odmítnuté" group and
  removes its pin from the map.

## [2.17.0] - 2026-05-24

### Added
- **Map Corridors:** the currently active photo is now highlighted on both the
  map and the right-side list, kept in sync. Clicking a photo's marker (or its
  list row) gives the marker a glow + slight zoom and tints its row; the list
  scrolls to that row and expands its group if collapsed. Closing the popup
  clears the highlight. Rejecting or deleting the active photo clears it too.

## [2.16.0] - 2026-05-24

### Added
- **Map Corridors:** side-by-side variant compare. When organisers shoot the
  same turn point 2–3× for insurance, Ctrl/Cmd+click (Shift+click for a range)
  the rows in the photo list to select the variants, then "Srovnat varianty (N)"
  opens a modal showing them full-res next to each other. Picking a winner
  (click or keys `1`/`2`/`3`) promotes it to a pick and rejects the others in a
  single atomic write. Rejected losers stay in the "Odmítnuté" list group as the
  undo path — files are never deleted.

### Changed
- **Map Corridors:** rejected photos are now hidden from the map entirely
  (pin, ghost capture dot and dashed line all disappear) instead of rendering as
  a faded red `×`. The row remains under "Odmítnuté" so the reject is reversible.

## [2.15.1] - 2026-05-24

### Fixed
- **Map Corridors:** hardened the photo `displayName` invariants introduced in
  2.15.0 (neither shipped in a Windows build yet, so no user impact). The
  KML `<name>` composition is now a single unit-tested helper
  (`buildPhotoMarkerKmlName`), and loading a session strips an empty or
  redundant custom name so the photo list and the KML export can't disagree
  about what a corrupt label means. The no-GPS list and tray also share one
  sort comparator, so identical filenames tie-break the same way everywhere.

## [2.15.0] - 2026-05-24

### Changed
- **Map Corridors:** renaming an imported photo now keeps the original camera
  filename instead of overwriting it. The custom name (e.g. `TP1`) shows as the
  primary label in the photo list, marker popup, KML export and the Photo
  Helper tile, while the original filename (`DSC_0123.JPG`) is preserved
  underneath. KML `<name>` becomes `TP1 (DSC_0123.JPG)`. Reported by Martin
  Hrivna 2026-05-17.
- **Map Corridors:** the right-side photo list and the no-GPS tray are now
  ordered by the original camera filename (numeric-aware, so `IMG_9` precedes
  `IMG_10`). Because ordering keys on the immutable filename, renaming a photo
  no longer moves it — previously the no-GPS tray re-sorted on the new name.
  Capture time becomes the tie-break for identical filenames.

## [2.13.6] - 2026-05-17

### Changed
- **Map Corridors:** clicking the X badge on a photo (either in the
  right-side list or in the no-GPS tray) now opens a confirmation
  dialog before removing. The pencil rename icon sits right next to
  the X and a misclick used to be irreversible; user feedback
  2026-05-17 asked for the safety net. Cancel restores the prior
  state; the dialog header is "Smazat fotografii?" and shows the
  current display name (incl. any rename made before clicking X).

## [2.13.5] - 2026-05-17

### Fixed
- **Photo Helper:** filename renames performed in Map Corridors AFTER
  the first "Poslat do editoru" now propagate to the candidate tile
  in the editor instead of being silently dropped. `syncMapPicksOnce`'s
  update branch previously diffed only `flag` and `label`; a renamed
  photo already in the editor pool kept its old filename forever.
  Adds `setCandidateFilename` to the session contract and a filename
  diff in the update branch (one-way: map authoritative for `pm-`
  filenames). User feedback 2026-05-17.

## [2.13.4] - 2026-05-17

### Added
- **Map Corridors:** rename imported photos directly in the right-side
  photo list. Click the new pencil icon on any row, type a workflow-
  friendly name (e.g. `TP1`), press Enter to save or Esc to cancel.
  The new name replaces the camera-assigned filename throughout: KML
  export, the marker tooltip, and Photo Helper's candidate tile (via
  the existing `entry.filename` field in `map-picks.json` — no schema
  change). Reported by Martin Hrivna 2026-05-16.

## [2.13.3] - 2026-05-17

### Fixed
- **Map Corridors → Photo Helper handoff (round 2):** "Poslat do editoru
  (N)" now actually transfers only the N picks shown in the button
  count, not the entire marker set. Reported by Martin Hrivna after
  2.13.2 testing: with 4 photos and 2 flagged, all 4 were arriving in
  the editor. Fix filters `buildMapPicks` to `flag === 'pick'`; the
  cleanup pass in `useMapPicksSync` then drops a photo from the editor
  whenever it's un-picked on the corridor side.
- **Photo Helper:** deleting a `pm-`-prefixed candidate (i.e., one
  pushed in from Map Corridors) no longer destroys the underlying OPFS
  file. The bytes live under the shared `competitions/{compId}/photos/`
  directory and Map Corridors needs them to re-serve the photo on the
  next handoff. Symptom pre-fix: delete in editor + re-Send → silent
  skip → "nepropíše se žádná". Map Corridors' photo-list X button
  remains the canonical place for permanent pm- deletion.

## [2.13.2] - 2026-05-16

### Fixed
- **Photo Helper:** map → editor handoff now lands all selected photos
  instead of just the last one. Reported by Martin Hrivna: selecting 3
  photos in Map Corridors and clicking "Poslat do editoru (3)" delivered
  only the last one, with the remainder appearing one-per-minimize cycle
  thereafter. Root cause was a stale-closure read of `currentCompetition`
  inside `updateCurrentCompetition`; sequential `addExistingCandidate`
  calls during `syncMapPicksOnce` each rebuilt their update on the same
  pre-update snapshot, so `setCurrentCompetition`'s last-write-wins
  dropped the earlier inserts. Fixed by routing the read through a
  synchronously-updated ref so chained async calls see prior updates.

## [2.8.3] - 2026-05-06

### Fixed
- **Desktop launcher:** include `lib/**/*` in the electron-builder `files`
  allowlist so `lib/pathValidation.js` (extracted from `main.js` in the
  silently-tagged `desktop-v2.8.1` / `desktop-v2.8.2`) ships inside the
  asar. Without it, the .exe crashes on launch with
  `Error: Cannot find module './lib/pathValidation'`. The 2.8.1 / 2.8.2
  desktop tags were never released to GitHub, so end users were
  unaffected — 2.8.3 is the first release that would have actually
  shipped the latent bug.

## [2.8.0] - 2026-04-25

This release consolidates the silently-tagged `desktop-v2.7.0`–`v2.7.5`
range (no per-tag CHANGELOG entries were written). Major themes:
**security hardening of the Electron main process**, **persistent
per-competition working folders**, and **round-1/round-2 user
feedback**.

### Security
- **Photo-import IPC hardening (defence-in-depth):** every renderer-supplied
  path is now mediated through a per-window `photoOpenAllowlist` populated
  by `open-photos` and gated in `read-photo-file`. Closes a renderer-XSS-
  to-arbitrary-file-read primitive (≤30 MB) that the prior comment
  *claimed* was protected but wasn't.
  - `lstatSync` + `isSymbolicLink()` rejection prevents symlink redirection
    from a legitimately-picked file under `~/Pictures` to e.g.
    `~/.ssh/id_rsa`.
  - Explicit `.jpg`/`.jpeg`/`.png` extension allowlist closes the
    Windows `*.*` filter bypass (renderer could otherwise label arbitrary
    bytes as `image/jpeg`).
  - Hard server-side cap of 200 photos per `open-photos` call stops a
    `Number.MAX_SAFE_INTEGER` `maxFiles` from base64-OOM'ing the renderer.
  - Single `validateUserDir(input)` helper now applied uniformly to
    `competition-set-working-dir`, `competition-get-working-dir`,
    `open-photos`, `save-map-image`, `save-pdf`, **and** `save-kml`
    (4096-char length cap, UNC/device-namespace rejection, on-disk
    existence). Previously only `save-kml` had the UNC guard, leaving the
    other handlers exposed to NTLMv2 hash-leak primitives via poisoned
    `defaultPath`.
  - Allowlist Set keys normalized via NFC + lowercase-on-Windows so
    case- and Unicode-form variations of the same FS-equivalent path
    collide on lookup (eliminates self-DoS false-negatives).
  - `safeHandle` IPC sender gate tightened: `data:text/html` callers must
    now be in a `trustedDataWebContentsIds` Set populated by the legitimate
    Mapbox/Mapy token dialogs and cleared on `closed`. URL-prefix matching
    alone is no longer sufficient.
  - `setWindowOpenHandler` flipped to default-deny (only http(s) routes
    to `shell.openExternal`). (PR #50, plus follow-up review fixes)
- **Dependencies:** Bumped `@xmldom/xmldom` 0.8.12 → 0.8.13 (closes
  [GHSA-j759-j44w-7fr8](https://github.com/advisories/GHSA-j759-j44w-7fr8),
  [GHSA-x6wf-f3px-wcqx](https://github.com/advisories/GHSA-x6wf-f3px-wcqx),
  [GHSA-f6ww-3ggp-fr8h](https://github.com/advisories/GHSA-f6ww-3ggp-fr8h),
  [GHSA-2v35-w6hq-6mfw](https://github.com/advisories/GHSA-2v35-w6hq-6mfw))
  and `postcss` 8.5.8 → 8.5.10 (closes
  [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93)).
  Both are dev-only / build-time, but the previous workspace-root
  override `@xmldom/xmldom: "^0.8.12"` was actively pinning the
  resolution inside the vulnerable range — bumped to exact `"0.8.13"`
  per the post-axios 2026-03-31 exact-pin rule. (PR #51)

### Added
- **Photo Helper:** Persistent per-competition working folder across all
  open/save dialogs. The folder the user picks in *any* dialog (KML
  import, PNG save, PDF save, photo open) is promoted to the
  competition's working dir, and every subsequent dialog defaults
  there — so a user can steer the persistent default by simply
  navigating in any dialog. (PR #48)
- **Photo Helper:** Per-file failure surfacing on photo import. The
  `openPhotosViaElectron` flow now returns
  `{ files, failures, cancelled, workingDirPersistFailed }`; the new
  `useElectronPhotoImport` React hook (shared by `DropZone`,
  `GridSizedDropZone`, `PhotoGridSlotEmpty`) renders distinct user-
  visible Alerts for dialog failure, partial-read failure (e.g.
  4-of-9 photos couldn't be read), and working-folder persistence
  regression. Previously all three failure modes were silently swallowed
  into `console.error`. (PR #50)
- **Photo Helper / Map Corridors:** Round-1 and round-2 user feedback
  changes — KML signs pin, PDF header improvements, export tweaks,
  i18n strings, plus dropzone disable when an import is in flight
  (cross-component shared via `useSyncExternalStore` to prevent
  concurrent slot-empty instances racing the photo-open allowlist).
  (PR #46, PR #47)

### Fixed
- **Photo Helper:** Photo-set overflow error messages were
  English-only — translated. Czech with proper diacritics. (PR #49)
- **Photo Helper:** Parallelized per-file `readPhotoFile` calls
  (`Promise.all`) so a 9-photo import overlaps the renderer-side
  base64 decode with main-side reads — shaves several seconds off
  large imports. (PR #50)
- **Internal:** Three inline copies of dirname extraction (in
  `App.tsx`, `pdfGenerator.ts`, `electronPhotoImport.ts`) disagreed
  on edge cases — drive-letter root (`C:\file.txt`), POSIX root
  (`/file.kml`), UNC, mixed/trailing separators. Consolidated into
  a single `dirnameOf` in `@airq/shared-storage` with 15 unit tests
  pinning every previously-divergent edge case. (PR #50)

### Changed
- **Repo hygiene:** `.gitignore` extended to cover Claude Code
  scheduled-tasks lock files (`.claude/*.lock`), local PR diff
  dumps (`/pr*.diff`), and the root-level `/public/` static deploy
  bundle. None of these had ever been intended for the repo; they
  were just cluttering `git status` after every review session.
  (PR #52)

## [2.6.2] - 2026-04-18

### Security
- **Dependencies:** Patched `protocol-buffers-schema` prototype pollution
  ([GHSA-j452-xhg8-qg39](https://github.com/advisories/GHSA-j452-xhg8-qg39),
  CVE-2026-5758, CVSS 6.5). Pulled in transitively via `pbf` →
  `mapbox-gl` / `maplibre-gl` / `@mapbox/vector-tile`, all consumed by
  Map Corridors. Applied as a pnpm workspace override pinning
  `protocol-buffers-schema@<3.6.1` to exact `3.6.1` — matching the
  supply-chain rule of exact-version pinning after the axios 2026-03-31
  incident. (PR #45)

## [2.6.1] - 2026-04-18

### Changed
- **Internal:** Removed the legacy Python backend and associated
  backend-mode frontend code. Electron-only distribution is the sole
  supported path. Also deleted a stale migration doc. No user-visible
  behaviour change, but the bundle is leaner. (PR #44)

## [2.6.0] - 2026-04-18

### Note
Re-tag of the 2.5.0 content plus post-merge CHANGELOG commit. No
user-visible changes beyond 2.5.0.

## [2.5.0] - 2026-04-18

### Added
- **Map Corridors:** Multi-provider map style selector replacing the old
  Streets/Satellite toggle. Users can now pick between **Mapy.com**, **Mapbox
  Streets**, and **OpenStreetMap (CARTO Voyager)** for street maps, and
  **Mapbox Satellite**, **Mapy.com Aerial**, and **ESRI Satellite** for
  aerial imagery. Each category shows a dropdown when more than one provider
  is configured. Mapy.com is the default street layer because its
  village-level Czech labels are denser than Mapbox defaults. (PR #42)
- **Map Corridors:** Prominent city labels on printed A4 — settlement /
  place / town / city symbol layers on vector styles get `text-size` boosted
  1.8× with a 2 px white halo so small towns remain legible at print scale.
  Raster styles (Mapy.cz, OSM, ESRI) bake labels into their tiles and read
  well as-is. (PR #42, feedback 2026-04-18)
- **Desktop launcher:** New **Settings → Mapy.cz API klíč…** menu entry that
  mirrors the existing Mapbox Token dialog. Enables Czech-focused street /
  aerial maps. Token persists in the Electron user config. (PR #42)
- **Monorepo env:** Root `.env` at the repo root is now read by both
  map-corridors and photo-helper sub-apps (`envDir: <repo-root>`), so
  `VITE_MAPBOX_TOKEN` / `VITE_MAPYCZ_TOKEN` can be configured once.

### Fixed
- **Map Corridors:** Mapbox GL race fix — `setStyle('mapbox://…')` could
  throw "An API access token is required" when both the style URL and the
  token arrived in the same React commit, because react-map-gl's mirror of
  `mapboxgl.accessToken` lags one microtask behind its `mapStyle` prop.
  `setProviderToken('mapbox', …)` now writes the Mapbox GL module singleton
  synchronously, closing the race.
- **Map Corridors:** `import.meta.env.VITE_*` reads were cast through
  `(import.meta as any)?.env?.VITE_…` which defeated Vite's static-replace
  regex, leaving literal `"VITE_MAPY_TOKEN"` string lookups in the bundle.
  Symptom: Mapy.com never appeared in the selector regardless of `.env`
  content. Reads are now in the direct dot-form Vite recognises.
- **Desktop launcher:** Stale-bundle episodes after a rebuild traced back to
  V8's code cache (separate from Electron's HTTP cache). `clearCache()` only
  flushes (1). Fixed with `webPreferences.v8CacheOptions: 'none'` in dev
  plus a per-`loadURL` `session.clearCache()` call on navigation — documented
  in `.claude/skills/windows-app/SKILL.md` under a new "Known Issue"
  section. Production builds are unaffected.
- **Map Corridors:** Session migration from legacy
  `baseStyle: 'streets' | 'satellite'` to the new `mapStyleId` field no
  longer silently discards corrupted values. Malformed records now log a
  warning and fall back to a default instead of pretending to succeed.
  The migration logic was extracted to a pure helper with unit tests so
  this code path — which touches every upgrading user's persisted state —
  is pinned against regressions.

### Security
- **Desktop launcher:** Both token-input dialogs (Mapbox + Mapy.cz) hardened:
  - HTML-attribute escaping now covers `& < > " '` instead of only `"`.
  - Each dialog's inline HTML now carries a strict `Content-Security-Policy`
    meta tag with a crypto-random per-dialog nonce, so inline scripts can
    only run from the template we shipped.
  - Inline `onclick=` handlers replaced with `addEventListener` bindings that
    the CSP explicitly permits, removing the most common XSS foothold.
- **Map Corridors:** Mapy.cz API key is now `encodeURIComponent`-wrapped in
  tile URLs so a key containing `&`, `#`, or whitespace cannot inject extra
  query parameters or corrupt the URL. Defense-in-depth against tampered
  config values.
- **Map Corridors:** Production bundles no longer log token prefixes — the
  four-char debug preview is now guarded by `import.meta.env.DEV`.

### Changed
- **Map Corridors:** `CorridorsSession.baseStyle` field renamed to
  `mapStyleId` (string). One-way migration reads either field from legacy
  sessions on load; `baseStyle` is no longer written to new sessions.
  Readers of the session type should use `mapStyleId` via `getStyleForId()`
  from `config/mapProviders`.
- **Map Corridors:** Error handling audit from the PR code review — fire-
  and-forget OPFS writes, swallowed IPC errors, and bare `.catch(() => …)`
  token-fallback branches now log on failure so broken persistence no
  longer looks like a silent success in the console.

### Tests
- **Map Corridors:** Test count 99 → 132 (+33 cases, 3 new files):
  - `mapProviders.test.ts` extended — token-clearing paths, subscribe/notify
    leak check, monotonic snapshot, `isMapStyleId` / `normalizeStyleId`,
    Mapbox-URL-never-embeds-token invariant, URL-encoded Mapy API key,
    `MAP_STYLE_IDS` drift guard.
  - `sessionMigration.test.ts` — migration precedence (new schema > legacy
    baseStyle > default), malformed records, empty-string and non-string
    mapStyleId handling.
  - `boostSettlementLabels.test.ts` — layer matching, expression wrapping,
    undefined-text-size skip, partial-mutation fix (halo applied even when
    text-size write throws).
- `pnpm audit` still reports **zero vulnerabilities** across the workspace
  (trivy `pnpm-lock.yaml` scan confirms 0 in shipped deps). Semgrep baseline
  scan against `main`: 0 findings on changed files.

## [2.4.1] - 2026-04-16

### Security
- Resolved all 64 Dependabot vulnerabilities (3 critical, 32 high, 25 moderate,
  4 low) flagged on `main`:
  - **Removed** unused direct deps `jspdf` and `fabric` from `photo-helper` —
    neither was imported anywhere in the codebase. Kills both criticals and
    most jspdf/fabric highs at the source.
  - **Bumped direct deps to exact patched versions:** `vite` 7.3.0 → 7.3.2
    (photo-helper + map-corridors; fixes CVE-2026-39363/39364/39365);
    `electron` ^39.2.7 → 39.8.8 (fixes 11 Electron CVEs).
  - **Added pnpm `overrides`** in the workspace root for remaining
    transitive-only chains (all dev/build-time, not shipped in the .exe):
    `@xmldom/xmldom` ≥ 0.8.12, `flatted` ≥ 3.4.2, `lodash` ≥ 4.18.1,
    `picomatch` ≥ 4.0.4, `tar` ≥ 7.5.11, `yaml@<1.10.3` → ≥ 1.10.3,
    `brace-expansion` per-major patched versions.
- `pnpm audit` now reports **zero vulnerabilities** across the workspace.

## [2.4.0] - 2026-04-16

### Fixed
- **Photo Helper:** `Apply to All` button in competition / desktop mode silently
  did nothing. The handler was a no-op stub added in `497870d` to satisfy the
  interface but never implemented; all photo adjustments now propagate across
  both sets as expected.

### Changed
- **Photo Helper:** Extracted duplicated canvas-patch logic from all three photo
  session hooks (`useCompetitionSystem`, `usePhotoSessionOPFS`,
  `usePhotoSessionApi`) into a shared, typed `canvasStatePatch` utility. Setting
  names are now a compile-checked `CanvasSetting` union (typos → compile errors),
  values are narrowed to `number`, non-finite values (NaN/Infinity) are rejected,
  and `DEFAULT_CANVAS_STATE` is frozen with independent nested objects to prevent
  shared-reference leaks.

### Added
- **Photo Helper:** Vitest test suite — 32 unit tests covering the canvas-patch
  utility and session-level transformer, including NaN handling, nested-reference
  independence, set-level patching and immutability.

## [2.3.0] - 2026-04-16

### Added
- **Map Corridors:** Ground markers (canvas markers) with FAI-standard shapes —
  users can place markers with correct competition dimensions alongside existing
  corridor features. (PR #38)

### Fixed
- **Map Corridors:** Correctness, validation and type issues flagged in the
  ground-markers review, including a pass to eliminate `any` from the touch-input
  surface.

## [2.2.0] - 2026-04-16

### Added
- **Map Corridors:** Map print with A4 300 DPI offscreen rendering — users can
  export print-ready A4 maps at the resolution required for paper navigation.
  (PR #37)

### Fixed
- **Map Corridors:** pixelRatio handling, path-traversal input validation, error
  handling and test coverage (PR #37 review).

## [2.1.0] - 2026-04-16

### Added
- **Map Corridors:** Precision vs. rally discipline selector per competition —
  corridor generation, KML naming and pin styling now adapt to the selected
  discipline. (PR #36)

### Fixed
- **Map Corridors:** TP1 naming (no space) in precision KMLs, with added test
  coverage for the naming pattern.
- **Map Corridors:** SC-gate geometry interference, KML pin colors, overlapping
  labels, and bright-yellow pin visibility.
- **Map Corridors:** Input validation for discipline selection; build script
  switched to pnpm.

## [2.0.2] - 2026-04-03

### Added
- Shared storage across competitions, in-app navigation buttons,
  delete-competition flow, and removal of the in-app language switcher (locale
  now persists at the Electron-config level across all apps). (PR #34)
- Unified competition management: the desktop launcher owns the active
  competition and passes it to sub-apps via URL params.
- Cleanup banner in the launcher; competition name displayed in Photo Placement.
- Apps renamed: **Photo Helper → Photo Editor**, **Photo Corridors → Photo
  Placement** (display names only; internal package names unchanged).

### Changed
- Homepage header flattened to `#1565C0` across all apps; Photo Placement header
  now matches Photo Editor style.
- Release-artifact naming convention: `photo-helper-vX.Y.Z.exe`.
- CI: replaced `anothrNick/github-tag-action` with an in-repo composite action.

### Fixed
- CSP relaxed to allow WebAssembly (required for PDF generation).
- Path validation, sessionId bug, cleanup edge case (PR #34 review).
- White text color on the Photo Placement title.

## [2.0.1] - 2026-03-05

### Changed
- Migrated the frontend monorepo to **pnpm workspaces** for shared dependency
  management across the three packages (photo-helper, map-corridors, desktop).
  (PR #31)

## [2.0.0] - 2025-12-30

First v2 release — Windows desktop bundle becomes the primary distribution
format.

### Added
- **Electron desktop wrapper** that bundles Photo Helper and Map Corridors into
  a single Windows portable `.exe`, with a landing page that routes to each
  sub-app.
- **Storage abstraction layer** providing OPFS for the web build and Electron
  native filesystem for the desktop build — same API, two backends. (PR #25)
- **Language persistence** (Czech/English) shared across all apps via Electron
  config; menu labels update on locale change.
- **Mapbox token configuration dialog** in the desktop launcher.
- Auto-generated app icons (multi-resolution `.ico` / `.png`).
- GitHub Actions workflow for Windows builds, with auto-tagging of `desktop-v*`
  releases on PR merge (`#major` / `#minor` / default `patch`).
- `app://` custom protocol registered as privileged to support OPFS in Electron.

### Fixed
- React hooks rule violation (`useImperativeHandle` before early return) in the
  map provider.
- FP naming and drag/drop in OPFS mode.
- Mapbox token dialog height (no longer scrolls on small screens).
- Blob-URL revocation leaks across mode switches; layout mode, mode-specific
  photo buckets and migration references in Photo Helper.

### Security
- Harden Vite dev server against path-traversal.
- Tighten photo-helper types (remove `any` on idle-timer surface, add global
  activity listeners).

[2.4.1]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.4.1
[2.4.0]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.4.0
[2.3.0]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.3.0
[2.2.0]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.2.0
[2.1.0]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.1.0
[2.0.2]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.0.2
[2.0.1]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.0.1
[2.0.0]: https://github.com/lbehounek/AirQ-Competition-Helpers/releases/tag/desktop-v2.0.0
