# Web usage statistics

Status: implemented on 2026-12-23, **not deployed**. Open decisions are at the end.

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

Never stored: the competition id. The apps carry it in their address, and the page
script posts that address to our own site with every report. The relay replaces it
before anything is forwarded (layer 3) and does not log it. The host of the site
sees the same id anyway, each time such a page is opened.

Four independent layers keep it so:

1. **Types.** `track(event, data)` in `@airq/shared-usage` accepts only the closed
   union in `events.ts`. A `string` or a `number` does not compile.
2. **Tests.** Every call names its event with a literal, no report is made in two places, and the types, the
   calls, the catalogue and the relay's list must agree.
3. **The relay.** It rebuilds the report from known fields. The page address
   becomes one of three constants, so `?competitionId=…` cannot pass. It stores
   only events, fields and values of its own list, `functions/src/catalogue.json`,
   generated from the types. Anything else is dropped, even when it looks
   harmless. Free within a strict pattern are only the browser language, the screen
   size and the origin of another site (a link's target or the referrer).
4. **The browser.** The apps carry the competition id in their address, and
   browsers attach the address of the page to every request (`Referer`).
   `Referrer-Policy: strict-origin` in `firebase.json` cuts it to our origin, also
   for requests to our own site. Map providers get the origin as before.

## How it works

```mermaid
flowchart LR
  A["Web apps<br/>track()"] --> B["/t.js<br/>page script"]
  B -->|"POST /c.php, same site"| C["Relay<br/>Cloud Function"]
  C -->|"checked and reduced"| D["Our statistics server"]
```

- **Tag.** A Vite plugin (`frontend/shared-usage/vitePlugin.ts`) used by the three
  apps adds one tag to `index.html` in web builds. `/t.js` is our own page script,
  copied unchanged from its repository, and ships with the start page because that
  app is the site root.
- **Desktop.** With `VITE_DESKTOP_BUILD=true` the plugin adds neither tag nor
  script. `track()` finds no sender there and does nothing. The same holds in
  development, in tests and when a browser blocks the script.
- **Relay.** Firebase Hosting serves only files, so `/c.php` is rewritten to one
  small function in `functions/`. It answers an empty 204 for every proper
  report, stored or dropped. It is deployed separately, so a **new event is
  dropped until the relay is deployed again**; that is the price of the closed
  list.
- **Failure.** The page script sends in the background and ignores the answer. A
  missing relay (404), an error or a blocked script is never visible to the user;
  the browser smoke test covers the 404.

### Why the names say nothing

Filter lists block addresses and names that look like statistics, and then the
numbers describe only visitors without a blocker. So nothing a visitor downloads
explains itself: neutral file names, no comment beside the tag. This documentation
and the source are public, so it is not a secret, only no invitation.
`scripts/check-web-bundle.mjs` guards the built bundle.

### Addresses and keys

This repository is public. The address of the statistics server and the key it
asks for are secrets (`UMAMI_BACKEND_URL`, `UMAMI_INGEST_KEY`), never in the code.
The website id is in every page and therefore public.

## Privacy

- No cookie, no advertising id, no profile across sites.
- The visitor's IP address goes to our own server, which derives country and city
  and a session key from it. The code of the relay never logs it.
- **Google's request log.** Cloud Run writes one entry per request by itself, with
  the visitor's IP address, browser and `Referer`; our code cannot prevent it. An
  exclusion in Cloud Logging, set up once **before the first deploy**, keeps these
  entries from being stored (`web-deploy` skill, § Statistics relay). Without it
  they stay for the retention period of the project's log. Even then they hold no
  competition id, thanks to layer 4. Not yet checked on a real entry, because
  nothing is deployed.
- **What layer 4 costs.** A page view no longer says from which of our three pages
  the visitor came. `app_opened`, `map_closed` and `map_sent_to_editor` do.
- **Browser storage.** The page script reads one value (`_ts`) from
  `sessionStorage` on every load. It would also write it after a reply with a
  body; the relay never sends one, so in practice nothing is stored. Whether
  merely reading falls under the consent rule for "access to information in the
  terminal equipment" is **not settled**; see decision 1.

## Alternatives

| Option | Why not |
|---|---|
| Load the script from the statistics server | Blocked by filter lists; reveals the server; visitors talk to a second host |
| Google Analytics | Needs a consent banner; data leaves our servers |
| Only page views | Three pages without sub-pages: it would say almost nothing |
| Relay on another host of ours | Another site to run; the address would not be same-site |

## Deploying

Function first, pages second; prerequisites and commands are in
`.claude/skills/web-deploy/SKILL.md` § Statistics relay. The pages work the same
without the function, there are just no numbers.

## Open decisions

1. **`sessionStorage` read without consent.** Recommended: remove the read from
   the page script (the value is never used), in its own repository, before going
   live. That ends the question instead of arguing about it.
2. **Telling visitors.** The site says nothing about statistics today.
   Recommended: a short sentence with a link in the start page footer before going
   live.
3. **Windows app.** Not measured. Recommended: keep it so; it would need its own
   consent question and a different transport.
4. **Paid plan.** Functions need the Blaze plan. Recommended: yes, with a budget
   alert; the traffic fits the free allowance and `maxInstances` is 2.
5. **"Do not track" browser signals.** Not evaluated. Recommended: respect Global
   Privacy Control in the page script together with decision 1.
