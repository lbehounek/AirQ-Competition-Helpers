#!/bin/bash
# Sourced by deploy.dev.sh and deploy.prod.sh before they do anything.
#
# Both scripts run `rsync --delete`, which removes everything in the target that
# is not in the build. With an empty target folder that means the whole login
# directory of the hosting account (SEC-14).

# Tell the operator, every time, that this path is superseded.
print_deprecation_notice() {
    cat >&2 <<'NOTICE'
⚠️  DEPRECATED: these rsync scripts are superseded.
   The canonical web is https://airq-competition-helpers.web.app, deployed with
       bash scripts/deploy-web.sh          (preview)
       bash scripts/deploy-web.sh live     (production)
   The scripts here publish the OLD start page, which has no competition choice,
   and skip the checks of the current build. See README.md, section Deployment.
NOTICE
}

# require_complete_config <DEV|PROD>
# Exit with an error unless user, host and target folder are all set and the
# folder is a real subfolder. Reports every problem at once.
require_complete_config() {
    local prefix="$1" problems=0 name value
    for name in "${prefix}_USER" "${prefix}_HOST" "${prefix}_REMOTE_DIR"; do
        value="${!name:-}"
        # Spaces only counts as empty: rsync would treat it much the same way.
        if [ -z "${value//[[:space:]]/}" ]; then
            echo "❌ $name is empty in deploy.conf." >&2
            problems=1
        fi
    done

    # A value that resolves to the home or root directory is as dangerous as an
    # empty one. `..` is refused anywhere, because where it ends up is only known
    # on the remote side. Trailing slashes are dropped before comparing.
    name="${prefix}_REMOTE_DIR"
    value="${!name:-}"
    while [ "${value%/}" != "$value" ]; do value="${value%/}"; done
    case "/$value/" in
        //) [ -n "${!name:-}" ] && { echo "❌ $name must not be the root directory." >&2; problems=1; } ;;
        "/~/" | "/./" | */../*) echo "❌ $name must name a subfolder, not '${!name}'." >&2; problems=1 ;;
    esac

    if [ "$problems" -ne 0 ]; then
        echo "Nothing was built or uploaded." >&2
        exit 1
    fi
}
