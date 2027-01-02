#!/usr/bin/env bash
# Build all web-deployable parts and assemble them into `public/` for Firebase Hosting.
#
# Usage:
#   bash scripts/build-web.sh
#
# Output:
#   public/                       — landing SPA at root
#   public/photo-helper/          — Photo Editor SPA under /photo-helper/
#   public/map-corridors/         — Map Corridors SPA under /map-corridors/
#
# Prerequisites:
#   - pnpm installed
#   - `pnpm install --frozen-lockfile` has run (or `pnpm install` for local dev)
#   - The map data of course drawing are published. The build of Map Corridors
#     downloads them (scripts/fetch-course-data.mjs) and fails without them. It only
#     warns about the last version without all parts; deploy-web.sh live refuses that.
#
# Environment:
#   MAPYCZ_TOKEN_WEB   optional key of Mapy.com restricted to the web's addresses. It ends
#                      up readable in the shipped JS, because Vite inlines
#                      `import.meta.env.VITE_*`; the restriction is what protects it.
#                      Without it the maps are those of Esri, and deploy-web.sh refuses to
#                      publish them to production. No other map token is ever taken from the
#                      environment or from a .env file.
#   GOOGLE_CLIENT_ID_WEB  optional id of the Google OAuth client of type "Web application".
#                      Public by nature (it is in the shipped JS). With it the start page
#                      offers the backup to the user's Google Drive; without it nothing of
#                      that is shown. Only the start page is built with it.
#   PRIVACY_OPERATOR, PRIVACY_EMAIL
#                      who runs the app and the address made for it, printed on
#                      /privacy.html. Required together with GOOGLE_CLIENT_ID_WEB, never
#                      written into the repository.
#   WEB_OUT            output directory, see below.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

# Output directory. Defaults to `public`, which is what firebase.json serves.
#
# It is overridable for one specific reason: cleaning `public` needs `rm -rf`,
# and a Claude Code session is forbidden from running that (see
# .claude/skills/web-deploy). Pointing WEB_OUT at a path that does not exist yet
# gives a guaranteed-clean tree with no deletion, which matters because a stale
# file left behind can make the artifact guards below pass for the wrong reason
# — a leftover worker chunk would satisfy the worker check while the current
# build had failed to emit one.
WEB_OUT="${WEB_OUT:-public}"

# @airq/competitions has no build step: it is an ESM workspace package that
# exports ./src/index.ts directly, like @airq/shared-discipline. The CJS `dist`
# output only ever existed to feed Electron's main.js, which this web bundle
# does not involve.

# Map tokens are stripped from the build environment, not merely "not set".
# Vite substitutes `import.meta.env.VITE_*` with the literal value at build
# time, so a token present in the shell or in any .env the configured `envDir`
# picks up ends up as plain text in the shipped JS. Desktop builds legitimately
# carry a token; this web build must never inherit it just because the machine
# happens to be set up for desktop work.
export VITE_MAPBOX_TOKEN=
export VITE_MAPYCZ_TOKEN=
# The one key the web may have comes from a variable of its own name, because
# VITE_MAPYCZ_TOKEN is what a .env for desktop work sets, with a key not restricted to the
# web. The name has no VITE_ in front, otherwise Vite could publish it by itself. Only the
# map tool is built with it, see below.
if [[ -n "${MAPYCZ_TOKEN_WEB:-}" && ! "$MAPYCZ_TOKEN_WEB" =~ ^[A-Za-z0-9_-]{20,200}$ ]]; then
  # A pasted quote, space or line break would only show as maps that do not load.
  echo "REFUSING TO CONTINUE — MAPYCZ_TOKEN_WEB does not look like a key of Mapy.com." >&2
  echo "It may hold only letters, digits, '-' and '_'. The value is not printed." >&2
  exit 1
fi
export -n MAPYCZ_TOKEN_WEB # from here on only for this script, not for what it starts
if [ -n "${MAPYCZ_TOKEN_WEB:-}" ]; then
  echo "=== Mapy.com key of the web: set ==="
else
  echo "=== Mapy.com key of the web: not set, the maps will be those of Esri ==="
fi
# Read only by map/providers.ts, which nothing imports today. Blanked as well so
# that a future import cannot publish the key unnoticed (SEC-20): like the Mapy.com
# key it has no recognisable shape, so the scan below could not find it.
export VITE_MAPTILER_KEY=

# The id of the Google client, like the map key: from a variable of its own name, never
# from a .env, and only into the one app that signs in.
export VITE_GOOGLE_CLIENT_ID_WEB=
if [[ -n "${GOOGLE_CLIENT_ID_WEB:-}" && ! "$GOOGLE_CLIENT_ID_WEB" =~ ^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$ ]]; then
  # The page would silently show no sign-in at all.
  echo "REFUSING TO CONTINUE — GOOGLE_CLIENT_ID_WEB does not look like the id of a Google OAuth client." >&2
  echo "Expected <digits>-<letters and digits>.apps.googleusercontent.com" >&2
  exit 1
fi
export -n GOOGLE_CLIENT_ID_WEB
# Who runs the app goes to the build of the privacy page and to no other program.
export -n PRIVACY_OPERATOR PRIVACY_EMAIL
# All three apps learn only THAT there is a backup: the map and the editor have a menu item for it.
export VITE_DRIVE_BACKUP="${GOOGLE_CLIENT_ID_WEB:+1}"
if [ -n "${GOOGLE_CLIENT_ID_WEB:-}" ]; then
  echo "=== Backup to Google Drive: on ==="
  if [ -z "${PRIVACY_OPERATOR:-}" ] || [ -z "${PRIVACY_EMAIL:-}" ]; then
    echo "REFUSING TO CONTINUE — a web with the sign-in to Google needs its privacy page." >&2
    echo "Set PRIVACY_OPERATOR (who runs the app) and PRIVACY_EMAIL (the address made for it)." >&2
    exit 1
  fi
else
  echo "=== Backup to Google Drive: off, no GOOGLE_CLIENT_ID_WEB ==="
fi

echo "=== Building sub-apps (photo-helper, map-corridors, landing) ==="
pnpm --dir frontend --filter @airq/photo-helper build
VITE_MAPYCZ_TOKEN="${MAPYCZ_TOKEN_WEB:-}" pnpm --dir frontend --filter @airq/map-corridors build
VITE_GOOGLE_CLIENT_ID_WEB="${GOOGLE_CLIENT_ID_WEB:-}" PRIVACY_OPERATOR="${PRIVACY_OPERATOR:-}" PRIVACY_EMAIL="${PRIVACY_EMAIL:-}" \
  pnpm --dir frontend --filter @airq/landing build

echo "=== Assembling $WEB_OUT/ tree ==="
if [ "$WEB_OUT" = "public" ]; then
  # The normal path: wipe and rebuild, so no stale asset can survive.
  rm -rf public
elif [ -e "$WEB_OUT" ]; then
  # A custom WEB_OUT exists only to AVOID a delete, so merging into an existing
  # one would defeat the point and risk stale files masking a guard.
  echo "REFUSING TO CONTINUE — WEB_OUT='$WEB_OUT' already exists." >&2
  echo "Point it at a path that does not exist yet, or remove that directory" >&2
  echo "yourself and re-run." >&2
  exit 1
fi
mkdir -p "$WEB_OUT"
cp -a frontend/landing/dist/.        "$WEB_OUT"/
cp -a frontend/photo-helper/dist     "$WEB_OUT"/photo-helper
cp -a frontend/map-corridors/dist    "$WEB_OUT"/map-corridors

# Belt and braces: verify the ARTIFACT, not the intent. The export above can be
# defeated — someone edits this script, adds a .env.production, or Vite changes
# precedence — and the failure is silent and public. This check does not care how
# a token got in; it refuses to let one leave the machine. Only file NAMES are
# printed; the matched value is never echoed.
echo "=== Checking the bundle for leaked Mapbox tokens ==="
# Fail closed. `grep -r ... 2>/dev/null || true` over a missing or empty tree
# prints nothing and would otherwise be reported as "no tokens found" — a clean
# verdict reached without reading a single byte. Establish there is something to
# scan before trusting the scan.
FILE_COUNT=$(find "$WEB_OUT" -type f 2>/dev/null | wc -l)
if [ "$FILE_COUNT" -eq 0 ]; then
  echo "REFUSING TO CONTINUE — $WEB_OUT contains no files to scan." >&2
  exit 1
fi
# Mapbox public (pk.) and secret (sk.) tokens are JWTs with a fixed prefix.
LEAKED=$(grep -rlE '(pk|sk)\.ey[A-Za-z0-9_.-]{20,}' "$WEB_OUT" 2>/dev/null || true)
if [ -n "$LEAKED" ]; then
  echo "REFUSING TO CONTINUE — a Mapbox token is present in the built bundle." >&2
  echo "Anything in $WEB_OUT/ is world-readable once deployed. Affected files:" >&2
  echo "$LEAKED" | sed 's/^/  /' >&2
  echo "Rebuild in a shell without VITE_MAPBOX_TOKEN set," >&2
  echo "and check for a .env the sub-apps' envDir may be loading." >&2
  exit 1
fi
echo "No Mapbox tokens found in $WEB_OUT/ ($FILE_COUNT files scanned)."
# NOTE: this only detects MAPBOX-shaped tokens. It is not a general secret
# scanner — a Firebase API key or anything else would pass. Widen the pattern
# here if the web build ever starts carrying other credentials.

# Verify the MapLibre worker asset actually shipped.
#
# MapLibre v6 splits into entry + shared + worker and locates the worker at RUNTIME
# with `new URL('./maplibre-gl-worker.mjs', import.meta.url)`. Rollup cannot follow a
# constructed string, so before src/mapEngine/maplibreWorkerUrl.ts re-declared it with
# `?worker&url`, the chunk was simply never emitted. The failure was invisible:
# Firebase's SPA rewrite answered a missing asset with index.html (a 404 since
# 2026-12-23, see scripts/hosting-config.mjs), so the worker
# "loaded" as HTML, died silently, and the map rendered a grey canvas having
# requested ZERO tiles. No console error, no build warning, full green test suite.
#
# Checking the ARTIFACT is the only thing that catches this — a unit test cannot see
# the bundle, and the tile providers looked healthy the whole time.
echo "=== Checking the MapLibre worker asset shipped ==="
if ! ls "$WEB_OUT"/map-corridors/assets/maplibre-gl-worker-*.js >/dev/null 2>&1; then
  echo "REFUSING TO CONTINUE — no MapLibre worker asset in $WEB_OUT/map-corridors/assets." >&2
  echo "Without it the map renders a grey canvas and requests no tiles, silently." >&2
  echo "Check that src/mapEngine/maplibreWorkerUrl.ts still imports the worker with" >&2
  echo "'?worker&url', and that maplibreEngine.ts hands it to setWorkerUrl()." >&2
  exit 1
fi
echo "MapLibre worker asset present."

# Without the tag every app works and only the usage numbers are missing, and without the
# map data only the offers for a drawn leg, and without its worker the search only stops
# the page for seconds, so nobody would notice either. Exits non-zero,
# which stops this script (set -e).
echo "=== Checking the page tag, the search worker and the map data ==="
node scripts/check-web-bundle.mjs "$WEB_OUT"

# What the shell had set says nothing about the files, and maps of Esri look like a success.
if [ -n "${MAPYCZ_TOKEN_WEB:-}" ]; then
  echo "=== Checking where the key of Mapy.com is ==="
  MAP_KEY="$MAPYCZ_TOKEN_WEB" node scripts/check-map-key.mjs "$WEB_OUT"
fi

# What the shell had set says nothing about the files: a start page without the sign-in
# looks like a success, and so does one without its privacy page.
if [ -n "${GOOGLE_CLIENT_ID_WEB:-}" ]; then
  echo "=== Checking the sign-in to Google and the privacy page ==="
  if ! grep -rqF -- "$GOOGLE_CLIENT_ID_WEB" "$WEB_OUT"/assets; then
    echo "REFUSING TO CONTINUE — the id of the Google client is not in the start page." >&2
    exit 1
  fi
  if grep -rqF -- "$GOOGLE_CLIENT_ID_WEB" "$WEB_OUT"/photo-helper "$WEB_OUT"/map-corridors; then
    echo "REFUSING TO CONTINUE — the id of the Google client is in an app that never signs in." >&2
    exit 1
  fi
  if ! grep -qF -- "$PRIVACY_EMAIL" "$WEB_OUT"/privacy.html 2>/dev/null; then
    echo "REFUSING TO CONTINUE — $WEB_OUT/privacy.html is missing or does not name the contact." >&2
    exit 1
  fi
  echo "Sign-in and privacy page present."
elif [ -e "$WEB_OUT"/privacy.html ]; then
  echo "REFUSING TO CONTINUE — a privacy page without the sign-in it belongs to." >&2
  exit 1
fi

echo "=== Web bundle ready at $REPO_ROOT/$WEB_OUT ==="
du -sh "$WEB_OUT"/* 2>/dev/null | sort
