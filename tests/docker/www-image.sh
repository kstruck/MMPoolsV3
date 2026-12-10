#!/usr/bin/env bash
# Runs the built `www` images and proves they work as non-root containers
# (Aikido scan 2026-12-08, ACP #79). CI's `www-image` job builds both images
# from the tracked Dockerfile and runs this; it also runs on any machine with
# Docker:
#
#   docker build --build-arg VITE_FIREBASE_PROJECT_ID=gridiron-gamble-uzuqo -t mmp-www:p .
#   docker build --build-arg VITE_FIREBASE_PROJECT_ID=mmp-staging-check     -t mmp-www:s .
#   bash tests/docker/www-image.sh mmp-www:p mmp-www:s mmp-staging-check
#
# Two images, because the difference between them is made at BUILD time:
#   1. production: started with no MMP_* variable, as Coolify starts it.
#      Nothing is rewritten, and the user that answers requests CANNOT write
#      the site files or the nginx config.
#   2. staging: built for a non-production project. The start script rewrites
#      the nginx config, writes the noindex include, replaces robots.txt and
#      removes sitemap.xml. A non-root user can make those writes only because
#      the Dockerfile gave a staging-built image those three places.
set -euo pipefail

PROD_IMAGE="${1:?usage: www-image.sh <production-image> <staging-image> <staging-project-id>}"
STAGING_IMAGE="${2:?usage: www-image.sh <production-image> <staging-image> <staging-project-id>}"
STAGING_PROJECT="${3:?usage: www-image.sh <production-image> <staging-image> <staging-project-id>}"
PROD_PORT="${MMP_TEST_PROD_PORT:-18080}"
STAGING_PORT="${MMP_TEST_STAGING_PORT:-18081}"
PROD_PROJECT="gridiron-gamble-uzuqo"
PROD="mmp-www-test-prod-$$"
STAGING="mmp-www-test-staging-$$"
WRONG="mmp-www-test-wrong-$$"

# On Git Bash for Windows, an argument that looks like a POSIX path is rewritten
# to a Windows path before the program sees it, which breaks every in-container
# path below. Docker calls go through `d`, which turns that off for the one
# command; on Linux and macOS the variable does nothing. curl keeps the
# rewrite, because it needs /dev/null turned into the host's own.
d() { MSYS_NO_PATHCONV=1 docker "$@"; }

cleanup() { d rm -f "$PROD" "$STAGING" "$WRONG" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
    echo "FAIL: $*" >&2
    for c in "$PROD" "$STAGING" "$WRONG"; do
        echo "--- logs: $c" >&2
        d logs "$c" 2>&1 | tail -30 >&2 || true
    done
    exit 1
}
pass() { echo "ok: $*"; }

# Does the container's log hold this text (fixed string) or pattern (-E)?
# The log is read whole first. `docker logs | grep -q` is wrong under
# `pipefail`: grep leaves at the first match, docker is killed by the closed
# pipe, and the pipeline then fails at random on a log that DOES match.
log_has() { # container, grep flags..., pattern
    local c="$1" text; shift
    text="$(d logs "$c" 2>&1)"
    grep -q "$@" <<<"$text"
}

wait_for() { # port
    curl -sS --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null "http://localhost:$1/" \
        || fail "nothing answered on port $1"
}
status_of() { curl -sS -o /dev/null -w '%{http_code}' "http://localhost:$1$2"; }
headers_of() { curl -sS -o /dev/null -D - "http://localhost:$1$2" | tr -d '\r'; }

# Can the container's own user write here? Tries to create a file in a
# directory, or to open a file for appending. Prints yes or no.
can_write() { # container, path
    d exec "$1" sh -c 'if [ -d "$0" ]; then t="$0/.mmp-write-test"; if (: > "$t") 2>/dev/null; then rm -f "$t"; echo yes; else echo no; fi
                       elif (: >> "$0") 2>/dev/null; then echo yes; else echo no; fi' "$2"
}

non_root_facts() { # container, label
    uid="$(d exec "$1" id -u)"
    [ "$uid" != "0" ] || fail "the $2 container runs as uid 0"
    # Every process, the nginx master included. Before this change the master
    # ran as root and only the workers were `nginx`.
    roots="$(d exec "$1" sh -c 'for p in /proc/[0-9]*; do awk "/^Uid:/ {print \$2}" "$p/status" 2>/dev/null; done | grep -c "^0$" || true')"
    [ "$roots" = "0" ] || fail "$roots process(es) in the $2 container run as uid 0"
    # The two lines a wrongly set up non-root nginx prints.
    if log_has "$1" -iE 'permission denied|"user" directive'; then
        fail "the $2 log has a permission error or a 'user' directive warning"
    fi
    pass "$2: uid $uid, no root process, no permission error in the log"
}

# --------------------------------------------------------------- the images
for image in "$PROD_IMAGE" "$STAGING_IMAGE"; do
    user="$(d image inspect --format '{{.Config.User}}' "$image")"
    [ -n "$user" ] && [ "$user" != "root" ] && [ "$user" != "0" ] \
        || fail "the user of $image is '${user:-<unset, which is root>}'"
    pass "$image: image user is '$user'"
done

# ----------------------------------------------------------- 1. production
d run -d --name "$PROD" -p "$PROD_PORT:80" "$PROD_IMAGE" >/dev/null
wait_for "$PROD_PORT"
non_root_facts "$PROD" production

[ "$(status_of "$PROD_PORT" /)" = "200" ] || fail "GET / is not 200"
pass "production: GET / is 200 on port 80, bound by a non-root nginx"

h="$(headers_of "$PROD_PORT" /assets/this-file-is-missing.js)"
grep -qE '^HTTP/[0-9.]+ 404' <<<"$h" || fail "a missing asset is not 404"
grep -iE '^cache-control:' <<<"$h" | grep -q 'no-store' || fail "a missing asset is cacheable"
pass "production: a missing asset is 404 and no-store"

h="$(headers_of "$PROD_PORT" /)"
if grep -qi '^x-robots-tag:' <<<"$h"; then fail "production sends X-Robots-Tag"; fi
d exec "$PROD" grep -q "$PROD_PROJECT" /etc/nginx/conf.d/default.conf \
    || fail "production's nginx config lost the production project id"
[ -z "$(d exec "$PROD" ls -A /etc/nginx/mmp-env)" ] || fail "production has a file in /etc/nginx/mmp-env"
log_has "$PROD" -F '40-mmp-environment: production, nothing to change' \
    || fail "the start script did not report production"
pass "production: nothing rewritten, not marked noindex"

# The user that answers requests must not be able to change what it serves or
# how it is configured. The nginx master is that same user now, so a writable
# config would be one a worker could rewrite and then have reloaded.
for path in /usr/share/nginx/html /usr/share/nginx/html/index.html /usr/share/nginx/html/assets \
            /etc/nginx /etc/nginx/nginx.conf /etc/nginx/conf.d /etc/nginx/conf.d/default.conf \
            /etc/nginx/mmp-env /etc/nginx/mmp-build-project /docker-entrypoint.d; do
    d exec "$PROD" test -e "$path" || fail "production has no $path"
    [ "$(can_write "$PROD" "$path")" = "no" ] || fail "production's serving user can write $path"
done
pass "production: the serving user cannot write the site files, the nginx config or the start scripts"

# A clean stop: nginx must be able to remove its own pid file and exit 0.
d stop -t 10 "$PROD" >/dev/null
code="$(d inspect --format '{{.State.ExitCode}}' "$PROD")"
[ "$code" = "0" ] || fail "nginx exited $code on stop"
pass "production: stops cleanly (exit 0)"

# -------------------------------------------------------------- 2. staging
d run -d --name "$STAGING" -p "$STAGING_PORT:80" \
    -e MMP_SITE_ENV=staging -e MMP_FIREBASE_PROJECT_ID="$STAGING_PROJECT" "$STAGING_IMAGE" >/dev/null
wait_for "$STAGING_PORT"
non_root_facts "$STAGING" staging

log_has "$STAGING" -F "40-mmp-environment: staging, project $STAGING_PROJECT, not indexable" \
    || fail "the start script did not finish its staging rewrite"
# The noindex header is sent with `always`, so it is also on a 403 or a 500:
# the status is checked on its own (codex r3).
[ "$(status_of "$STAGING_PORT" /)" = "200" ] || fail "staging GET / is not 200"
h="$(headers_of "$STAGING_PORT" /)"
grep -qiE '^x-robots-tag: *noindex, nofollow' <<<"$h" || fail "staging does not send noindex"
[ "$(curl -sS "http://localhost:$STAGING_PORT/robots.txt" | tr -d '\r' | tr '\n' '|')" = "User-agent: *|Disallow: /|" ] \
    || fail "staging robots.txt is not deny-all"
if d exec "$STAGING" test -e /usr/share/nginx/html/sitemap.xml; then fail "staging still has sitemap.xml"; fi
if d exec "$STAGING" grep -q "$PROD_PROJECT" /etc/nginx/conf.d/default.conf; then
    fail "staging's nginx config still names production's project"
fi
d exec "$STAGING" grep -q "$STAGING_PROJECT" /etc/nginx/conf.d/default.conf \
    || fail "staging's nginx config does not name the staging project"
pass "staging: the non-root start script made all four rewrites"

# Even on staging, the main config, the start scripts and the build record
# stay root's.
for path in /etc/nginx /etc/nginx/nginx.conf /etc/nginx/mmp-build-project /docker-entrypoint.d; do
    [ "$(can_write "$STAGING" "$path")" = "no" ] || fail "staging's serving user can write $path"
done
pass "staging: the main config, the build record and the start scripts stay read-only"

# ------------------------------ 3. a production image is never run as staging
# The read-only production image must refuse to start as staging (the bundle
# was built for production), and it must refuse BEFORE it tries any write.
if d run --name "$WRONG" -e MMP_SITE_ENV=staging -e MMP_FIREBASE_PROJECT_ID="$STAGING_PROJECT" "$PROD_IMAGE" >/dev/null 2>&1; then
    fail "a production image started as staging"
fi
log_has "$WRONG" -F "this image's bundle was built for project '$PROD_PROJECT', not $STAGING_PROJECT" \
    || fail "a production image run as staging did not stop on the build-project check"
pass "a production image refuses to run as staging"

echo "ALL PASSED: $PROD_IMAGE $STAGING_IMAGE"
