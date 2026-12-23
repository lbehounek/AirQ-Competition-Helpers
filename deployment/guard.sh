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

# subfolder_problem <remote folder>
# Print why the folder must not be the target of `rsync --delete`; print nothing
# when it is a real subfolder. The path is reduced to its real segments first,
# because `/.`, `//` or `~/./` name the same folder as `/` and `~`.
subfolder_problem() {
    local path="$1" part parts=() absolute="" LC_ALL=C

    # `~/` is the home directory, so only what follows it counts. A bare `~` or
    # `~name` (somebody's home directory) keeps its `~` and fails the next check.
    path="${path#"~/"}"

    # Everything else a remote shell may expand or split is refused: `$HOME`, `*`
    # and spaces turn a harmless looking value into another folder, or into two.
    case "$path" in
        *[!A-Za-z0-9._@+/-]*)
            echo "may contain only letters without accents, digits, / . _ @ + - and a leading ~/"
            return ;;
    esac

    # Only a value that did not start with `~/` can be absolute.
    case "$1" in /*) absolute=1 ;; esac
    while [ -n "$path" ]; do
        part="${path%%/*}"
        case "$part" in
            "" | .) ;; # adds nothing to the path
            # Where it ends up is only known on the remote side.
            ..) echo "must not contain '..'"; return ;;
            *) parts+=("$part") ;;
        esac
        case "$path" in */*) path="${path#*/}" ;; *) path="" ;; esac
    done

    if [ "${#parts[@]}" -eq 0 ]; then
        echo "must name a subfolder, not the home or root directory"
        return
    fi
    # The usual absolute spellings of a home directory. A host that keeps homes
    # elsewhere cannot be recognised from here.
    if [ -n "$absolute" ]; then
        case "${#parts[@]}:${parts[0]}" in
            1:root | 1:home | 2:home | 1:Users | 2:Users)
                echo "must name a subfolder of the home directory, not the home directory itself" ;;
        esac
    fi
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

    # A folder that resolves to the home or root directory is as dangerous as an
    # empty one. An empty one was reported above.
    name="${prefix}_REMOTE_DIR"
    value="${!name:-}"
    if [ -n "${value//[[:space:]]/}" ]; then
        local problem
        problem="$(subfolder_problem "$value")"
        if [ -n "$problem" ]; then
            echo "❌ $name $problem (now: '$value')." >&2
            problems=1
        fi
    fi

    if [ "$problems" -ne 0 ]; then
        echo "Nothing was built or uploaded." >&2
        exit 1
    fi
}
