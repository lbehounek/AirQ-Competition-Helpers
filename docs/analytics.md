# Usage statistics: event catalogue

What the web apps report about their use, and which question each report answers.
How it works and what is never collected: [architecture/web-statistics-design.md](architecture/web-statistics-design.md).

- **Web only.** The Windows app sends nothing. Preview channels and local copies are
  not counted. Visitors with a strict blocker or with Global Privacy Control switched
  on are missing.
- Page views are reported by the page script; the page is `/`, `/photo-helper/` or
  `/map-corridors/`. The page also tells the apps apart where they share an event.
- Values are fixed words. Counts and times are ranges: `0`, `1`, `2-5`, `6-10`,
  `11-20`, `21+`; seconds `0-2`, `3-10`, `11-30`, `31-60`, `61+`.
- **Once per visit** means once per page load for the same data, however often the
  step is repeated.

**Adding an event:** add the name and its closed values to
`frontend/shared-usage/src/events.ts`, call `track()` from ONE place, add a row
here. Then write the relay's list anew:

```bash
pnpm --dir frontend/shared-usage exec vitest run -u __tests__/catalogue.test.ts
```

It rewrites only the list inside `relay/a.php`. A test compares the four and fails
when one differs. **Upload the relay before deploying the pages** (`web-deploy`
skill): it drops every event and value it does not know.
Report a decision or an outcome, not every click, and an outcome only once it has
happened.

## Several apps

| Event | Data | Fired when | Question | Added |
|---|---|---|---|---|
| `competition_created` | `total`: count of competitions now | a competition was created (start page, Photo Helper) | How many competitions do people keep? | 2026-12-23 |
| `competition_selected` | none | another competition was opened (start page, Photo Helper) | Do people work on several at once? | 2026-12-23 |
| `competition_deleted` | none | a competition was deleted | Do people tidy up by themselves? | 2026-12-23 |
| `cleanup_offered` | `count` | old competitions were offered for deletion; once per visit | How often does the offer appear? | 2026-12-23 |
| `cleanup_confirmed` | `count`; `result`: `ok`, `partial` | the clean-up ran | Is the offer useful, and does it work? | 2026-12-23 |
| `cleanup_cancelled` | `at`: `banner`, `dialog` | the offer was turned down | Does the offer annoy, or does the list scare people off? | 2026-12-23 |
| `save_failed` | none | saving started to fail (once until it recovers) | How often is work at risk? | 2026-12-23 |
| `save_retried` | none | "Try again" was used | Do people notice the warning? | 2026-12-23 |
| `save_recovered` | none | saving works again, also because the photo that failed was removed; not when the unsaved competition was deleted or left | Do failures go away? | 2026-12-23 |
| `leave_unsaved_choice` | `choice`: `stay`, `leave`, `retry` | answer to "not saved, leave anyway?" (`retry` on the map only) | Do people lose work knowingly? | 2026-12-23 |
| `tour_started` | `tour`: `main`, `editor`, `drawing` (the course drawing screen, since 2026-12-31); `start`: `auto`, `manual` | a guided tour began; `auto` from the offer shown on the first visit (until 2026-12-28 it started by itself), `manual` from the ? button | Do people come back to the tour? | 2026-12-23 |
| `tour_finished` | `tour` | the last step was reached | Is the tour short enough? | 2026-12-23 |
| `tour_skipped` | `tour`; `seen`: count of steps shown | the tour was closed earlier | Where do people give up? | 2026-12-23 |

## Start page

| Event | Data | Fired when | Question | Added |
|---|---|---|---|---|
| `language_changed` | `language`: `cz`, `en` | the language was switched | Is the default language right? | 2026-12-23 |
| `app_opened` | `app`: `photo_helper`, `map_corridors`; `discipline`: `rally`, `precision` | an app was opened from its card | Which app and which discipline is used? | 2026-12-23 |
| `discipline_changed` | `discipline` | the discipline was switched | Is the default (rally) right? | 2026-12-23 |
| `recovery_shown` | `cause`: `damaged`, `missing`; `count` | the list had to be rebuilt | Does storage get damaged in practice? | 2026-12-23 |
| `list_load_failed` | none | the list could not be read | How often is the app unusable? | 2026-12-23 |
| `competition_action_failed` | `action`: `create`, `select`, `delete`, `discipline` | such a change was not stored | Which action fails? | 2026-12-23 |
| `browser_unsupported` | none | the browser lacks the storage we need | How many visitors do we turn away? | 2026-12-23 |

## Map Corridors

| Event | Data | Fired when | Question | Added |
|---|---|---|---|---|
| `route_imported` | `format`: `kml`, `gpx`, `other`; `warnings`: count | a route was loaded | Which format matters? How often is a course odd? | 2026-12-23 |
| `route_refused` | `format`; `reason`: `read`, `app`, `damaged`, `no_track`, `build`, `storage` | a route file was refused | Why do imports fail? | 2026-12-23 |
| `map_style_changed` | `style`: `esri_streets`, `esri_satellite`, `mapbox_streets`, `mapbox_satellite`, `mapy_basic`, `mapy_aerial` | the user chose another map | Which maps are worth keeping? | 2026-12-23 |
| `marker_added` | `kind`: `photo`, `ground` | a point was placed by hand; once per visit | Is manual placing used? | 2026-12-23 |
| `ground_sign_changed` | `sign`: `letter_a` … `hook` (FAI list) | a ground sign got its shape; once per visit | Which signs are used? | 2026-12-23 |
| `map_photos_added` | `count`; `without_gps`: count | a photo import ended with new photos | How big are imports, and do photos carry GPS? | 2026-12-23 |
| `map_photos_refused` | `count`; `reason`: `heic`, `corrupt`, `unsupported`, `storage`, `read` | photos of an import were refused, one event per reason | Is HEIC support worth building? | 2026-12-23 |
| `map_photo_flagged` | `flag`: `track`, `turning`, `reject` | a photo got this category; for a photo without GPS, once it is really on the map; once per visit | Is sorting on the map used? | 2026-12-23 |
| `map_sent_to_editor` | `photos`, `picked`, `ground_signs`: counts | the user went on to Photo Helper | How much work goes through the map? | 2026-12-23 |
| `map_closed` | same as above | the user went back to the start page | Do people leave without going on? | 2026-12-23 |
| `variants_compared` | `count` | a comparison of similar photos was decided | Is the comparison used? | 2026-12-23 |
| `set_break_changed` | `state`: `set`, `cleared` | the start of set 2 was set or cleared | Is splitting by turning point used? | 2026-12-23 |
| `first_mile_option_changed` | `state`: `on`, `off` | the "1 NM after SP" option was switched | Is the option needed? | 2026-12-23 |
| `map_exported` | `kind`: `kml`, `map_print`, `answer_sheet`; `result`: `ok`, `failed` | an export ended (`answer_sheet` `ok`: the print dialog opened) | Which outputs are used, and do they work? | 2026-12-23 |
| `session_load_failed` | `kind`: `damaged`, `unavailable` | the stored map could not be opened | How often is stored work unreadable? | 2026-12-23 |
| `session_load_choice` | `choice`: `retry`, `start_empty` | answer to that message | Does retrying help? | 2026-12-23 |

The bundled sample competition exists only in the Windows app, so there is no
event for it.

## Photo Helper

| Event | Data | Fired when | Question | Added |
|---|---|---|---|---|
| `photos_added` | `source`: `import` (toolbar), `paste`, `drop` (sheet), `tray`, `map`; `count`; `to`: `set`, `tray` | photos were added; for `map` once per hand-over with new picks | Which way in do people use? | 2026-12-23 |
| `mode_changed` | `mode`: `track`, `turning` | the kind of sheet was switched | Are both kinds used? | 2026-12-23 |
| `layout_changed` | `layout`: `landscape`, `portrait` | the sheet orientation was switched | Is the default right? | 2026-12-23 |
| `sets_shuffled` | none | photos were shuffled | Is shuffling used? | 2026-12-23 |
| `set_overfilled` | `sets`: count | the "too many photos" warning appeared | How often do sets not fit? | 2026-12-23 |
| `photo_edited` | `tool`: `position`, `zoom`, `brightness`, `contrast`, `sharpness`, `white_balance`, `circle`, `label_position` | a tool changed a photo; once per photo while the editor is open. Going back to the default value, also with a reset button, does not count | Which tools are worth improving? | 2026-12-23 |
| `setting_applied_to_all` | `tool` | a value was copied to all photos | Is editing in bulk needed? | 2026-12-23 |
| `pdf_export_started` | `mode`; `layout`; `format`: `four_three`, `three_two`, `sixteen_nine`; `sets`, `photos`: counts | the export began | What do people really print? | 2026-12-23 |
| `pdf_export_finished` | `sets`, `photos`: counts; `seconds` | the PDF was created | How long does it take? | 2026-12-23 |
| `pdf_export_failed` | `reason`: `overfilled`, `app`, `photos`, `other` | the export was refused or broke off | Why do people end up without a PDF? | 2026-12-23 |
| `leftovers_choice` | `choice`: `delete`, `keep`; `count` | answer to "delete unused photos?" after an export | Is the question useful? | 2026-12-23 |
| `editor_start_failed` | `kind`: `not_found`, `unreadable`, `unsupported`, `storage` | no competition could be opened | How often does the editor not start? | 2026-12-23 |
| `editor_start_retried` | none | "Try again" was used there | Does retrying help? | 2026-12-23 |

## Sent by the page script itself

| Event name | Data that is stored |
|---|---|
| page view | page, language, screen size, origin of the referring site (our own pages included: which of them it was is not known) |
| scroll_depth | `percent`: 50 or 90 |
| external_link | `url`: origin of the target only |
| cta_email, cta_phone, file_download | nothing but the name; the relay drops the address, number and file |
