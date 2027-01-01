#!/usr/bin/env bash
# Manual web deploy to Firebase Hosting, run from a developer machine.
#
# CI deliberately does NOT deploy. The GitHub workflow builds and runs the
# artifact guards, but publishing happens from here, by hand. That was a
# deliberate call: the only GitHub-native options were a long-lived service
# account JSON in a repo secret (which FirebaseExtended/action-hosting-deploy
# requires — `firebaseServiceAccount` is a required input, and it has no OIDC
# support at all) or standing up Workload Identity Federation. Neither was worth
# it for a project that ships on a human's say-so.
# See .claude/skills/web-deploy/SKILL.md for the reasoning and the runbook.
#
# Usage:
#   bash scripts/deploy-web.sh                 # -> web-preview channel, 7d
#   bash scripts/deploy-web.sh web-preview     # -> named preview channel
#   bash scripts/deploy-web.sh live            # -> production
#
# Environment:
#   WEB_OUT   output dir (default `public`). Point this at a path that does NOT
#             exist yet when the caller cannot clean `public` — see build-web.sh.
#   EXPIRES   preview channel lifetime (default 7d). Ignored for `live`.
#   MAPYCZ_TOKEN_WEB        key of Mapy.com, see build-web.sh. `live` stops without it.
#   LIVE_WITHOUT_MAPY_KEY   set to 1 to publish `live` without the key, with maps of Esri.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

CHANNEL="${1:-web-preview}"
PROJECT="airq-competition-helpers"
WEB_OUT="${WEB_OUT:-public}"
EXPIRES="${EXPIRES:-7d}"
# Use the firebase-tools pinned in frontend/package.json and locked in
# pnpm-lock.yaml. `pnpm dlx` would resolve `latest` from the registry on every
# run, executing unreviewed third-party code against live credentials with
# publish rights — exactly the auto-updating-dependency shape the exact-pinning
# rule exists to prevent.
FIREBASE="pnpm --dir frontend exec firebase"

# direnv/.envrc may carry gcloud or firebase context. Tolerate its absence.
# shellcheck disable=SC1091
source .envrc 2>/dev/null || true

# Without the key everything works, only with other maps than users have, so a forgotten key
# would look like a good release. Asked the way the build will see it: a variable that is set
# but not exported would not get there. The value is never printed.
if [ "$CHANNEL" = "live" ] && ! bash -c '[ -n "${MAPYCZ_TOKEN_WEB:-}" ]'; then
  if [ "${LIVE_WITHOUT_MAPY_KEY:-}" != "1" ]; then
    echo "REFUSING TO CONTINUE — MAPYCZ_TOKEN_WEB is not set, so production would lose Mapy.com." >&2
    echo "Export the key (.claude/skills/web-deploy, \"Map keys\"), or set" >&2
    echo "LIVE_WITHOUT_MAPY_KEY=1 to publish with the maps of Esri on purpose." >&2
    exit 1
  fi
  echo "=== WITHOUT the key of Mapy.com on purpose: production gets the maps of Esri ==="
fi

# Data without the list of airfields or without the border of the country build without an
# error, and the app would only say "not loaded". Before the build, which takes minutes.
if [ "$CHANNEL" = "live" ]; then
  node scripts/fetch-course-data.mjs --release
fi

echo "=== Building (channel: $CHANNEL, out: $WEB_OUT) ==="
WEB_OUT="$WEB_OUT" bash scripts/build-web.sh

# The deployed config is ALWAYS generated from firebase.json, for two reasons:
#   - the one-year immutable cache rules must name the files this build really
#     shipped, otherwise a missing chunk's 404 is cached for a year as well
#     (SEC-04, see scripts/hosting-config.mjs);
#   - firebase.json hard-codes `"public": "public"`, so a non-default WEB_OUT
#     needs its own config. `firebase deploy` has a `--public` flag since
#     firebase-tools 16, `hosting:channel:deploy` still has none.
#
# Absolute path: $FIREBASE runs as `pnpm --dir frontend exec firebase`, so the
# CLI's cwd is frontend/ and a relative --config would be looked up as
# frontend/.firebase-deploy.generated.json ("Could not load config file"). The
# file itself stays beside firebase.json because Hosting resolves `public`
# relative to the config file's own directory.
GENERATED_CONFIG="$REPO_ROOT/.firebase-deploy.generated.json"
# Removed however the script ends: `set -e` leaves at a failed deploy, long before
# the last line. Single generated file, safe to remove; every run writes it anew.
trap 'rm -f "$GENERATED_CONFIG"' EXIT
node scripts/hosting-config.mjs "$WEB_OUT" "$GENERATED_CONFIG"
CONFIG_ARG=(--config "$GENERATED_CONFIG")
echo "=== Generated $GENERATED_CONFIG (public -> $WEB_OUT) ==="

if [ "$CHANNEL" = "live" ]; then
  echo "=== DEPLOYING TO PRODUCTION ($PROJECT) ==="
  $FIREBASE deploy --only hosting --project "$PROJECT" "${CONFIG_ARG[@]}" \
    --message "manual deploy from $(git rev-parse --short HEAD)"
  BASE="https://${PROJECT}.web.app"
else
  echo "=== Deploying to preview channel '$CHANNEL' ($PROJECT, expires $EXPIRES) ==="
  $FIREBASE hosting:channel:deploy "$CHANNEL" --project "$PROJECT" \
    "${CONFIG_ARG[@]}" --expires "$EXPIRES"
  # The channel URL carries a per-site hash, so read it back rather than guess.
  BASE=$($FIREBASE hosting:channel:list --project "$PROJECT" 2>/dev/null \
    | grep -F "$CHANNEL " | grep -oE 'https://[a-z0-9.-]+\.web\.app' | head -1)
fi

# ---------------------------------------------------------------------------
# Post-deploy verification against what the ORIGIN actually serves.
#
# Every web defect this project hit was invisible to a local build check and
# visible only in the served bytes: a worker chunk that Hosting's SPA rewrite
# answered with index.html, map tiles watermarked "API KEY REQUIRED" behind a
# perfectly healthy HTTP 200, and a renderer that threw on the first zoom.
# A green local build is not evidence. This re-checks the deployed origin.
# ---------------------------------------------------------------------------
if [ -z "${BASE:-}" ]; then
  echo "Deployed, but could not determine the URL to verify. Check manually." >&2
  exit 0
fi

echo "=== Verifying $BASE ==="
FAIL=0

# Entry pages and their cache headers, missing chunks, every shipped asset (the
# MapLibre worker included) and a token scan of EVERY served page and script.
# The scan used to read only vendor-map, although the app's tokens are inlined
# into its index chunk (SEC-20). The script fails closed: a request that errors
# is a failure, never "clean". `|| FAIL=1` keeps `set -e` from ending the run
# before the verdict below is printed.
node scripts/check-web-hosting.mjs "$BASE" "$WEB_OUT" || FAIL=1

[ "$FAIL" = "0" ] || { echo "=== VERIFICATION FAILED — investigate before announcing ===" >&2; exit 1; }
echo "=== Deployed and verified: $BASE ==="
