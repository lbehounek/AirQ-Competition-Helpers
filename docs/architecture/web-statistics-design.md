# Web usage statistics

Status: implemented on 2026-12-23, **not deployed**. The owner's decisions of 2026-12-24 are at the end.

**Decision of 2026-12-24 (owner):** the web stays on Firebase Hosting, and the
relay is one PHP file on our own PHP hosting, not a Firebase function. Reasons:
§ Alternatives.

## Goal

Decide what to improve from what people really do: which way in they use, where
they give up, which outputs they need, how often saving or exporting fails.
Today there is no such information about the web version at all.

Success: for each question in [../analytics.md](../analytics.md) there is a number
after one competition season, and no competition, file or person can be found in
the data.

Not a goal: measuring the Windows app, following individual people, advertising.

## What is measured and what never is

Measured: page views of the three pages and about fifty events, all listed in the
catalogue. Every value is a fixed word or a range.

Never in an event: names of competitions, files and photos, titles, ids,
coordinates, exact counts, error messages, anything typed by the user.

In no report: the competition id. The apps carry it in their address, so three
things keep it out: the page script as we ship it reports the address without the
query string, the browser shortens the `Referer` header (layer 4), and the relay
would remove an id that came all the same (layer 3). Only the host of the web
itself sees the id, each time such a page is opened, as it did before there were
any statistics.

Four independent layers keep it so:

1. **Types.** `track(event, data)` in `@airq/shared-usage` accepts only the closed
   union in `events.ts`. A `string` or a `number` does not compile.
2. **Tests.** Every call names its event with a literal, no report is made in two places, and the types, the
   calls, the catalogue and the relay's list must agree. The browser smoke test
   searches every whole report for the id and the name of the competition.
3. **The relay.** It rebuilds the report from known fields. The page address
   becomes one of three constants, so `?competitionId=…` cannot pass. It stores
   only events, fields and values of its own list, which is written into
   `relay/a.php` from the types. Anything else is dropped, even when it looks
   harmless. Free within a strict pattern are only the browser language, the screen
   size and the origin of another site (a link's target or the referrer).
4. **The browser.** Browsers attach the address of the page to every request
   (`Referer`). `Referrer-Policy: strict-origin` in `firebase.json` cuts it to our
   origin. Map providers get the origin as before.

## How it works

```mermaid
flowchart LR
  A["Web apps<br/>track()"] --> B["/t.js<br/>page script"]
  B -->|"POST behounek.it/a.php"| C["Relay<br/>one PHP file"]
  C -->|"checked and reduced"| D["Our statistics server"]
```

- **Tag.** A Vite plugin (`frontend/shared-usage/vitePlugin.ts`) used by the three
  apps adds one tag to `index.html` in web builds. `/t.js` ships with the start
  page because that app is the site root.
- **Page script.** `vendor/t.js` is an unchanged copy from its own repository, where
  it serves other sites as well. The plugin makes exactly two replacements when it
  writes `/t.js`: the address the reports go to, and the query string left out of
  the reported page address. Each must match exactly once, otherwise the build
  fails, so a new version of the script cannot quietly undo them.
- **Desktop.** With `VITE_DESKTOP_BUILD=true` the plugin adds neither tag nor
  script. `track()` finds no sender there and does nothing. The same holds in
  development, in tests, when a browser blocks the script and when it signals Global
  Privacy Control. The local servers for
  a finished build (`vite preview`, `scripts/serve-web.mjs`, which is also
  `pnpm hosting:emulate`) hold the script back, because it would report to the real
  host. A server that does not, such as the Firebase emulator, pollutes nothing: the
  relay drops reports from `localhost`.
- **Relay.** `relay/a.php`, served as `https://behounek.it/a.php`. It answers an
  empty 204 for every proper report, stored or dropped. It is uploaded separately,
  so a **new event is dropped until the relay is uploaded again**; that is the
  price of the closed list.
- **Across sites.** The page and the relay are different sites. Neither way the
  script sends needs permission for that: `sendBeacon` with a form body and the
  `XMLHttpRequest` it falls back to are both "simple" requests, which are sent
  without asking first. The relay names our two hostnames in
  `Access-Control-Allow-Origin` only so that the fallback writes no error into the
  console. Checked in Chromium on 2026-12-24 with the real files and headers.
- **Failure.** The page script sends in the background and ignores the answer. A
  relay that is missing, down or blocked is never visible to the user; the browser
  smoke test covers it.

### Why the names say nothing

Filter lists block addresses and names that look like statistics, and then the
numbers describe only visitors without a blocker. So nothing a visitor downloads
explains itself: neutral file names, no comment beside the tag. The one exception is
on purpose: the notice for visitors on the start page says it openly. This documentation
and the source are public, so it is not a secret, only no invitation.
`scripts/check-web-bundle.mjs` guards the built bundle.

It does not help against everything: the reports go to another site than the page,
and a strict blocker or browser setting stops such requests whatever their name is.
**Some visitors will be missing from the numbers.** Read them as shares and trends,
not as exact counts of people.

### Addresses and keys

This repository is public. The address of the statistics server and the key it
asks for are never in it, nor in the bundle. The relay reads them from two files
one level above the web root of the PHP hosting: `umami-backend.php` returns the
address, `umami-ingest.php` the key. The second one existed already, the site's own
relay uses it. Without the address nothing is sent; without the key the report goes
out without it. The website id (in every page) and the address of the relay (in
the page script) are public.

## Privacy

- No cookie, no advertising id, no profile across sites.
- The visitor's IP address goes to our own server, which derives country and city
  and a session key from it. The relay takes it from the connection, never from
  something the client says, and never logs it. The session key is a hash of the
  address, the browser and a salt that changes every month, so visits of one
  browser within a month are linked. The notice for visitors says so.
- **Access log of the PHP host.** Like any web server, that host writes one line per
  request with the visitor's IP address, time and browser, and with the origin of
  our web as `Referer`. The line holds no event and no competition id: the report
  is in the body, which is not logged. How long the lines are kept is up to the
  hosting and has not been checked.
- **What layer 4 costs.** A page view no longer says from which of our three pages
  the visitor came. `app_opened`, `map_closed` and `map_sent_to_editor` do.
- **Browser storage.** The page script neither reads nor writes it, so the question
  of consent for that does not arise. (Until 2026-12-24 it read one value from
  `sessionStorage` on every load and never used it.)
- **Global Privacy Control.** The tag carries `data-gpc`: when the browser sends that
  signal, the page script ends before it sends anything, and `track()` finds no
  sender. Such visits are missing from the numbers completely.
- **What visitors are told.** One sentence in the footer of the start page, with the
  details behind a link (`MeasuringFooter.tsx`). **Its texts must stay true**: when
  this section or the catalogue changes what is sent, change them in both languages.

## Alternatives

| Option | Why not |
|---|---|
| Load the script from the statistics server | Blocked by filter lists; reveals the server; nothing could check a report before it is stored |
| Google Analytics | Needs a consent banner; data leaves our servers |
| Only page views | Three pages without sub-pages: it would say almost nothing |
| Relay as a Firebase function (built on 2026-12-23, removed on 2026-12-24) | The address would be on the same site and blocked less often, but functions need the paid Blaze plan with a billing account. Google would also log every request |
| The whole web on our PHP hosting | The relay would be on the same site for free. But the hosting ignores `Header` rules in `.htaccess`, so static files would lose the security and cache headers, and previews and deploy checks are built for Firebase |
| The existing `/c.php` of the PHP hosting | It forwards whatever it gets. This relay has to refuse everything it does not know, and other sites depend on that file |

## Deploying

Relay first, pages second; prerequisites and commands are in
`.claude/skills/web-deploy/SKILL.md` § Statistics relay. The pages work the same
without the relay, there are just no numbers. Preview channels are not counted:
their pages do report, but the relay drops every hostname that is not ours.

## Owner's decisions of 2026-12-24

1. **Browser storage:** the unused read was removed from the page script, in its own
   repository.
2. **Telling visitors:** a short sentence with a link in the start page footer.
3. **Windows app:** stays unmeasured. It would need its own consent question and a
   different transport.
4. **Privacy signal:** Global Privacy Control is respected. It is switched on by an
   attribute of our tag, because the page script serves other sites as well.
