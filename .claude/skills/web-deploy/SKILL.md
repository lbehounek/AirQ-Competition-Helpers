---
name: web-deploy
description: Build and deploy the web bundle (landing + Photo Helper + Map Corridors) to Firebase Hosting, manually, from a developer machine. Use when publishing a preview channel or production, when diagnosing a deployed-only defect, when replacing a Mapy.com key, or when looking at the transfer limit.
---

# Web Deploy

The web bundle ships to Firebase Hosting **manually, from a developer machine**.
CI builds and guards it; CI does **not** publish.

```
public/                  landing SPA at /
public/photo-helper/     Photo Editor at /photo-helper/
public/map-corridors/    Map Corridors at /map-corridors/
```

Project: `airq-competition-helpers` · Live: https://airq-competition-helpers.web.app

## Commands

```bash
bash scripts/deploy-web.sh                 # -> web-preview channel, expires 7d
bash scripts/deploy-web.sh live            # -> production
bash scripts/build-web.sh                  # build + guards only, no deploy
```

The build needs the map data of course drawing and downloads them by itself. When it says
that they are missing, see the skill `course-data`. A deploy to `live` also stops when they have no airfields
or no border of the country (`REFUSING TO RELEASE`); a preview only says so. **New map data reach the web only by a
deploy from here**: merging the pull request with the new manifest changes nothing online.

`deploy-web.sh` builds, deploys, then **verifies the deployed origin** and exits
non-zero if that verification fails. Do not announce a deploy it did not pass.

## Why deploying is manual

Not an oversight. `FirebaseExtended/action-hosting-deploy` declares
`firebaseServiceAccount` as a **required** input and supports no OIDC
alternative, so CI deployment meant one of:

- a long-lived service-account JSON key sitting in a GitHub secret, or
- standing up Workload Identity Federation (pool, provider, attribute condition
  pinned to the repo, an impersonated service account).

WIF is the better of the two — the firebase CLI supports it, since
`firebase-tools` depends on `google-auth-library` ^11, which ships the
`external_account` clients, and its `autoAuth()` is plain ADC. It was rejected
on cost, not on merit: this project ships when a human says so, and there is no
release cadence that a keyless CI pipeline would pay for.

A deploy step that fails forever for want of a secret is worse than no deploy
step, which is why the workflow was reduced to building.

## The `rm -rf` constraint (read this before scripting around it)

`build-web.sh` cleans `public/` with `rm -rf` so no stale asset can survive.
**Claude Code sessions are forbidden from running that**, so a session cannot
run the script on its default path.

The escape hatch is `WEB_OUT`, pointing at a directory that **does not exist
yet**:

```bash
WEB_OUT=public-deploy-1 bash scripts/deploy-web.sh
```

The script refuses to reuse an existing custom `WEB_OUT`. That refusal is
load-bearing, not fussiness: merging a new build into a directory holding an old
one leaves stale files that can satisfy the artifact guards while the current
build has actually failed to produce them — a leftover worker chunk would pass
the worker check for the wrong reason.

The deployed config is always generated from `firebase.json` by
`scripts/hosting-config.mjs` (see "Routing and cache headers"). That is also how
a non-default `WEB_OUT` works, since `hosting:channel:deploy` has **no `--public`
flag** (`firebase deploy` got one in firebase-tools 16). The temporary file sits beside `firebase.json`, because Hosting resolves `public`
relative to the config file's own directory, and is deleted afterwards.

Those `WEB_OUT` directories accumulate and only a human can remove them.

## Verify the origin, never the local build

Every web defect this project has hit was invisible locally and visible only in
what the origin served. The pattern repeats, so distrust green local builds:

| Symptom | What it actually was | What a local check said |
|---|---|---|
| Grey canvas, **zero** tile requests | MapLibre's worker chunk was never emitted; Hosting's SPA rewrite answered the 404 with `index.html`, so the worker "loaded" as HTML and died silently | build succeeded, full suite green |
| "carto says it needs api keys" | CARTO withdrew keyless access and enforces it by painting **"API KEY REQUIRED" into the tile image** | `curl` returned HTTP 200, a valid PNG, and `Access-Control-Allow-Origin: *` |
| Map vanished on first zoom | maplibre-gl v6 removed `map.transform`; the react wrapper still read it | tests green — the peer range `>=4.0.0` admitted the broken pairing |

Rules that follow from that:

- **Check the pixels, not the status code**, when judging a tile provider.
- **Check the `content-type`**, not just the status, for any asset. A missing
  chunk is a 404 since 2026-12-23 and a missing file of the map data since
  2026-12-30, but other missing files under a sub-app still return
  `200 text/html` from its rewrite.
- Decode a minified stack against the **real sourcemap for the deployed bytes**.
  Rebuilding with `--sourcemap true` does not change the emitted JS, so the
  chunk hash stays identical and the map decodes exactly what the user ran.

## Guards that must never be weakened

`build-web.sh` refuses to finish if any fails:

1. **No Mapbox token in the artifact.** The build strips `VITE_MAPBOX_TOKEN` /
   `VITE_MAPYCZ_TOKEN`, then greps the built files for a `pk.`/`sk.` JWT. It
   checks the artifact rather than the intent, because the export can be
   defeated by an edited script or a stray `.env`. It only ever prints file
   *names*, never a matched value.
2. **MapLibre worker asset present.** Only an artifact check can catch its
   absence; no unit test can see the bundle.
3. **Map data of course drawing**: exactly those the manifest names, every file, in
   one version (`check-web-bundle.mjs`, which also checks the page tag). An older
   version beside them would only cost storage and transfer.

`deploy-web.sh` then runs `scripts/check-web-hosting.mjs` against the live origin:
every form of the entry URLs is the app with `no-cache`, a missing chunk is an
uncached 404, every shipped asset (the worker included) has its own content type
and the immutable header, and no Mapbox token is in **any** served page or script.
Of the map data it checks the index, the airspace, one tile, one tile that does not
exist and one version that does not exist; not every file, because of the transfer limit.
A Mapy.com key has no recognisable shape, so which one gets in is decided and checked at
build time, where it is known (see "Map keys").

4. **The key of Mapy.com, when there is one**, is in the map tool and nowhere else
   (`check-map-key.mjs`, see "Map keys").

**Every guard must fail CLOSED.** This bit us twice in review. Under
`set -euo pipefail` a non-matching `grep` inside `$(...)` kills the script
silently — after the deploy has already published — so the "VERIFICATION
FAILED" line never prints. And `curl -s ... | grep -c` over a failed fetch
yields `0`, which reads as "no tokens found" while having read nothing at all.
Both are now explicit failures: `curl -sf --max-time`, `|| true` on every
substitution, and an empty result treated as a FAILED check rather than a
passing one. If you add a check here, make "could not run it" loud.

`firebase-tools` is invoked as `pnpm --dir frontend exec firebase`, using the
version pinned in `frontend/package.json` and locked in `pnpm-lock.yaml` — NOT
`pnpm dlx`, which resolves `latest` from the registry on every run and would
execute unreviewed third-party code against live credentials with publish
rights.

## Routing and cache headers

Hosting matches header rules against the *requested* path, whether or not the file
exists. A plain `**/*.js` → `immutable` rule therefore froze missing chunks too
(measured live 2026-12-23, SEC-04): `200 text/html, immutable` through the SPA
rewrite, and `404, immutable` outside it. So:

- `firebase.json` sets `no-cache` on everything and keeps `assets/` and the map
  data in `course-data/` out of the sub-app rewrites. On its own it is safe, only slower.
- `scripts/hosting-config.mjs` adds immutable rules for each app and each directory
  of the map data, naming the files of that build. **Do not put an extension-based long-cache rule back.**
- **A rule with a long `source` is ignored, without an error** (measured 2027-01-01: 390 characters
  work, 410 do not; not documented, and the local engine obeys any length). So the names are split
  into rules of at most `MAX_SOURCE` characters. Only a preview channel shows such a fault.

Later rules override earlier ones for the same header. The emulator engine does
this; Firebase's documentation says only that rules apply in order. Deploy to a
**preview channel first**: `check-web-hosting.mjs` fails there if production
differs, and the worst case is that assets are revalidated.

```bash
node scripts/serve-web.mjs public 5180     # the bundle as Hosting serves it, on 127.0.0.1
node scripts/check-web-hosting.mjs http://127.0.0.1:5180 public
pnpm --dir frontend --filter @airq/landing run test:e2e:web    # browser smoke test; honours WEB_OUT
```

## Framing (clickjacking) headers

`firebase.json` sends `Content-Security-Policy: frame-ancestors 'none'` and
`X-Frame-Options: DENY` from one `source: "**"` rule, so the landing, both
sub-app rewrites and Hosting's 404 all refuse foreign framing. `**` because
header globs match the *requested* path — `/map-corridors/some/route` is served
from `map-corridors/index.html` but would miss a rule scoped to that file. No
other rule may set either header (Hosting keeps the last matching value per
key). Nothing embeds these pages over HTTP; the Map Corridors print frame is a
`srcdoc` document and is unaffected (browser-checked 2026-10-03). A `<meta>`
CSP cannot carry `frame-ancestors`.

```bash
node --test scripts/*.test.mjs                                     # in test.yml: committed firebase.json + checker cases
node scripts/check-framing-headers.mjs emulator --baseline origin/main   # Hosting emulator with the locked CLI
```

`emulator` serves the config from a throwaway fixture outside the repo and
asserts the policy, status and content type on `/`, both sub-apps, deep links,
a 404 and an asset; `--baseline <ref>` proves the change is framing-only by
diffing and serving the config at that git ref (any rewrite or cache-header
change fails). Preview channels get the same headers — they are deployed from
the same `firebase.json`. After `deploy-web.sh live`:

```bash
node scripts/check-framing-headers.mjs live \
  https://airq-competition-helpers.web.app/ https://airq-competition-helpers.web.app/photo-helper/ \
  https://airq-competition-helpers.web.app/map-corridors/ https://airq-competition-helpers.firebaseapp.com/ \
  --error-page https://airq-competition-helpers.web.app/no-such-page
```

PASS requires the bundle's own HTML (`<div id="root">`) at the requested origin
and path with exactly one `frame-ancestors 'none'` policy and one
`X-Frame-Options: DENY`; any redirect elsewhere, non-HTML response or fetch
error is UNKNOWN (exit 3).

**Legacy rsync host is NOT covered.** `deployment/deploy.{dev,prod}.sh` rsync
the sub-apps to the host in the git-ignored `deployment/deploy.conf`
(historically `zavody.behounek.it`). This repo holds no server config for it, so
the Firebase rule does not protect it. A GET on 2026-10-03 found it still
serving `/` and `/map-corridors/` (200, `server: LiteSpeed`) with neither
header. The same two headers must be set in that host's virtual-host
configuration — an `.htaccess` `Header` line is not enough on OpenLiteSpeed,
which ignores it — and verified with a GET there.

## Statistics relay (`relay/a.php`, uploaded separately)

The pages carry one tag (`/t.js`) that posts usage reports to
`https://behounek.it/a.php`, one PHP file on our own PHP hosting. The web itself
stays on Firebase Hosting. Design: `docs/architecture/web-statistics-design.md`;
events: `docs/analytics.md`.

**`deploy-web.sh` never uploads the relay.** Until it is there, the reports fail,
the apps work normally and there are no numbers. Order: relay first, then the web.
**Any `deploy-web.sh live` ships the tag**, also one made for an unrelated fix.

Once, two files **one level above the web root** of that hosting. They are never
served, never in git, and no deploy touches them:

| File | Content | |
|---|---|---|
| `umami-ingest.php` | `<?php return '<key>';` | exists, shared with the site's other relay |
| `umami-backend.php` | `<?php return 'https://<statistics server>';` | new; scheme and host only |

This repository is public, so neither value may appear in it, in a commit message
or in a PR. Write the file on the server or pipe the value there; do not print it.

Each time `relay/a.php` changes, which includes every new event or value
(`docs/analytics.md`):

1. Test it. Without PHP on the machine, in the image of the version the host runs:

   ```bash
   docker run --rm --network none -v "$PWD:/repo:ro" php:8.3-cli-alpine php /repo/relay/test/run.php
   ```

2. Upload **just that file** into the web root, as `a.php`. Nothing from
   `relay/test/` belongs there. Then compare `sha256sum` of the file on the server
   with `relay/a.php`: an old version answers the check below just as well and only
   drops the events it does not know.
3. Commit the same file to `public_html/` on `main` of that site's own repository,
   and deploy that site only from there. Its deploy deletes files it does not know,
   and then the numbers would stop without a word.
4. Check it with a broken form, which is refused and stores nothing:

   ```bash
   curl -s -w '%{http_code}\n' -H 'Content-Type: multipart/form-data' --data x https://behounek.it/a.php
   ```

   `400` and nothing else = the relay is there and the host is set up right. Text
   before the number (`Warning: Missing boundary…`) means that the host's PHP shows
   its messages to visitors: set `display_errors = Off` in the PHP settings of the
   hosting. PHP writes that text before the relay starts, so the relay cannot
   prevent it. Look at the text, not at the status: on LiteSpeed it is 400 both ways.

   This does not check the two settings files. After the first upload and web
   deploy open the live start page, in a browser without Global Privacy Control and
   without a blocker, and look for the visit in the statistics. If it
   is missing, the PHP error log of the hosting has a line starting with `a.php:`
   that says why (address missing, key invalid, server failed), without any values.

- **Preview channels are not counted.** Their hostname is not in `HOSTNAMES` of
  `relay/a.php`, so the relay answers 204 and drops the report. A custom domain has
  to be added there.
- **Local copies do not report.** `scripts/serve-web.mjs` (also behind
  `pnpm --dir frontend hosting:emulate`) and `vite preview` answer `/t.js` with a
  404, because the script would send to the real host. The smoke test asks for the
  script with `--page-script` and answers the reports itself. Do not open the bundle
  through `firebase emulators:start` or another file server: those serve the script,
  and each page view is then a request to the real relay (which drops it, because
  the hostname is not ours).
- **`Referrer-Policy: strict-origin`** in `firebase.json` must stay: the apps have
  the competition id in their address, and a laxer value could send it in the
  `Referer` header, which the access log of the PHP host keeps.
  `check-web-hosting.test.mjs` and the browser smoke test check it.
- **The bundle guard** `scripts/check-web-bundle.mjs` runs at the end of
  `build-web.sh`: the pages of all three apps are there and have exactly the bare
  tag, `/t.js` is the script the build plugin makes, and nothing downloadable
  explains it.
- **Desktop builds** (`VITE_DESKTOP_BUILD=true`) contain neither.

## CI

`build-web.yml` builds, runs the artifact guards, opens the built bundle in
Chromium (`landing/e2e-web`) and runs the landing's own e2e suite; it does not
deploy. `test.yml` runs the vitest suite and the typecheck of every package that
has one, the tests of the relay (PHP), plus `scripts/*.test.mjs`, and reports lint without blocking on it.
Until `test.yml` existed, **no workflow ran the unit
tests at all** — the only CI test invocation was the Playwright e2e suite, so
every regression guard in this repo ran solely on a developer's machine, and
Dependabot PRs (the exact thing `rendererPairing.test.ts` exists to catch) sailed
through untested.

## Map library (MapLibre, or Mapbox GL with a token)

`map-corridors/src/mapEngine` is the only place that imports a map library. MapLibre
draws in the web build and in the desktop app without a Mapbox token. Mapbox GL v2+
runs a billing handshake on every render and draws nothing without a token, not even
keyless raster styles, but its `mapbox://` styles may only be drawn with it. So the
desktop app loads it on demand when a token is saved. The choice is made once, before
the first render (`src/config/prepareMap.ts`); a token changed later needs a reload,
which the app offers.

Consequences worth remembering:

- The web build must not contain `mapbox-gl`: `assertNotBundled` in `vite.config.ts`
  fails the build. In the desktop build `assertLazyOnly` keeps it out of the start.
- Under test the library is MapLibre, as at the start of the app. For the Mapbox one
  stub `VITE_DESKTOP_BUILD` and call `chooseMapEngine` (see `mapEngine.test.ts`).
- That tiles are really DRAWN shows only in pixels: `desktop/e2e/mapEngine.spec.ts`.
- These three packages are pinned **exactly** (`maplibre-gl`, `mapbox-gl`,
  `react-map-gl`). Note what actually happened, because it is the stronger
  argument: `react-map-gl: "^8.0.4"` admitted **8.1.0** — a MINOR bump, not a
  major — and that was enough to break every camera event. maplibre-gl was
  already pinned exactly at 6.9.0. Semver minor is not a safety boundary when a
  package's own peer range (`maplibre-gl >=4.0.0`) predates the major it is
  being resolved against.
- maplibre-gl must stay **>= 6.4.1**: GHSA-jrc7-96c5-q579 is a critical
  `DOM.sanitize()` XSS affecting <= 6.4.0.

## Usage limits

10 GB of transfer **a month** are free, and 10 GB of storage. Above the transfer **the
whole site is switched off until the next month**, the photo editor included; above the
storage nothing more can be deployed. Look after a deploy with new map data, and weekly
while course drawing is new: Firebase console → Hosting → *Usage*, or for the whole project
https://console.firebase.google.com/project/airq-competition-helpers/usage

Every kept release may count into the storage with its map data. Limit how many are kept:
Hosting → Release history → menu ⋮ → *Release storage settings*.

## Map keys

| Build | Variable | Where it is set |
|---|---|---|
| web | `MAPYCZ_TOKEN_WEB` | environment of the machine that runs `deploy-web.sh` |
| Windows release | `MAPYCZ_TOKEN_WINDOWS` | secret of the GitHub repository, used by one step of `build-desktop.yml` |

- Each build takes only its own; without it the maps are those of Esri.
- **`deploy-web.sh live` stops without `MAPYCZ_TOKEN_WEB`**, before it builds anything: the
  release would look good and everybody would have another map. Publishing without the key on
  purpose: `LIVE_WITHOUT_MAPY_KEY=1 bash scripts/deploy-web.sh live`. A preview needs no key.
- With a key, `build-web.sh` looks for it in the finished files (`scripts/check-map-key.mjs`)
  and fails unless it is in a script of `map-corridors/` and nowhere else. It prints yes or no
  and names of files, never the value.
- **The Windows app has no key for now, by decision** (as of 2026-12-31): its maps are those of
  ESRI, or the user puts in a key of their own. A release build then shows the warning "No key
  of Mapy.com" on the page of its run; it is not a failure. Once the secret is set the next
  release has Mapy.com, and the manual and the changelog have to say so.
- `VITE_MAPYCZ_TOKEN` in the shell or in `.env`
  is for work on a developer's machine and never gets into the web.
- A key in a build **can be read by every visitor**. What protects it is its restriction
  in the Mapy.com console: map tiles only, for the web the addresses
  `airq-competition-helpers.web.app`, `airq-competition-helpers.firebaseapp.com` and the
  preview channels `airq-competition-helpers--*.web.app`, for Windows the User-Agent
  that the app sends.
- Never print a key, and never write one into git, a pull request or a log. Set the
  secret from standard input: `gh secret set MAPYCZ_TOKEN_WINDOWS < file`.

**Replacing a key** (misuse, or by mistake published without a restriction):

1. Make a new key with the same restriction. Leave the old one working for now.
2. Web: set `MAPYCZ_TOKEN_WEB` and run `bash scripts/deploy-web.sh live`. Windows: set the
   secret and release a new version.
3. Look at the maps in both.
4. Delete the old key. Pages open since before the deploy, and Windows versions without an
   update, change to the maps of Esri from then on. When the misuse costs more than that,
   delete it first.

The public build carries **no** Mapbox token, by decision.

## Google sign-in and the privacy page

Backup to the user's Google Drive: `docs/DRIVE_BACKUP.md`. What a deploy needs to know:

| Variable of `build-web.sh` | |
|---|---|
| `GOOGLE_CLIENT_ID_WEB` | OAuth client of type *Web application*. Not a secret. **Without it the bundle has no sign-in at all** and no privacy page, and nothing else changes. |
| `PRIVACY_OPERATOR`, `PRIVACY_EMAIL` | Who runs the app and the contact, printed on `/privacy.html`. Only in the environment, never in the repo. With the client id set and one of these missing, the build stops. |

- The start page (`/`, `/index.html`) carries a **Content-Security-Policy** in `firebase.json`
  and **no `Cross-Origin-Opener-Policy`**: Google's sign-in window must be able to answer the
  page. `scripts/start-page-policy.test.mjs` and `check-framing-headers.mjs` hold this.
  A new host the start page talks to has to be added to `connect-src`, or it is refused.
- No script or request of Google may load before the click on sign-in
  (`e2e-web/drive-backup.spec.ts` tests it on the bundle).
- The browser tests build the bundle with a made-up client id and route Google's hosts to a
  local stand-in. They never reach Google.
- **After changing what the app sends anywhere** (statistics, maps, Google), update
  `frontend/shared-drive/privacyPage.ts` in the same pull request.
- Before the first release with a real client id, walk the list "What only a trial with the
  real Google can confirm" in `docs/DRIVE_BACKUP.md` on a preview channel. A preview channel
  has another origin: add it to the JavaScript origins of the web client for the trial.

## Custom domains

Custom domain: Firebase Console → Hosting → Add custom domain. Adding one does
**not** authorise it for Firebase Auth — that needs Authentication → Settings →
Authorized domains as well.

Preview channels live on a different origin from live, so OPFS data does not
carry across. `hosting:channel:deploy` warns "Unable to sync Firebase Auth
state" when the channel domain cannot be registered; pass
`--no-authorized-domains` to silence it deliberately.
