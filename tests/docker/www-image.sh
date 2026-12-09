#!/usr/bin/env bash
# Runs the built `www` image and proves it works as a non-root container
# (Aikido scan 2026-12-08, ACP #79). CI's `www-image` job builds the image from
# the tracked Dockerfile and runs this; it also runs on any machine with Docker:
#
#   docker build --build-arg VITE_FIREBASE_PROJECT_ID=gridiron-gamble-uzuqo -t mmp-www:test .
#   bash tests/docker/www-image.sh mmp-www:test
#
# The image must be built for PRODUCTION's project id: the production case
# below starts it with no MMP_* variable, as Coolify does.
#
# Two containers are started:
#   1. production: no variables. Nothing may be rewritten.
#   2. staging: the start script rewrites the nginx config, writes the noindex
#      include, replaces robots.txt and removes sitemap.xml. Those are the
#      writes a non-root user can only make because the Dockerfile gave it
#      those three places. The build-project record is mounted over, because
#      the image was built for production.
set -euo pipefail

IMAGE="${1:?usage: www-image.sh <image>}"
PROD_PORT="${MMP_TEST_PROD_PORT:-18080}"
STAGING_PORT="${MMP_TEST_STAGING_PORT:-18081}"
STAGING_PROJECT="mmp-staging-check"
PROD_PROJECT="gridiron-gamble-uzuqo"
PROD="mmp-www-test-prod-$$"
STAGING="mmp-www-test-staging-$$"
WORK="$(mktemp -d)"

# On Git Bash for Windows, an argument that looks like a POSIX path is rewritten
# to a Windows path before the program sees it, which breaks every in-container
# path below. Docker calls go through `d`, which turns that off for the one
# command; on Linux and macOS the variable does nothing. curl keeps the
# rewrite, because it needs /dev/null turned into the host's own.
d() { MSYS_NO_PATHCONV=1 docker "$@"; }
# A host path in the form the Docker engine on this machine takes.
host_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

cleanup() {
    d rm -f "$PROD" "$STAGING" >/dev/null 2>&1 || true
    rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
    echo "FAIL: $*" >&2
    for c in "$PROD" "$STAGING"; do
        echo "--- logs: $c" >&2
        d logs "$c" 2>&1 | tail -30 >&2 || true
    done
    exit 1
}
pass() { echo "ok: $*"; }

wait_for() { # port
    curl -sS --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null "http://localhost:$1/" \
        || fail "nothing answered on port $1"
}
status_of() { curl -sS -o /dev/null -w '%{http_code}' "http://localhost:$1$2"; }
headers_of() { curl -sS -o /dev/null -D - "http://localhost:$1$2" | tr -d '\r'; }

# ---------------------------------------------------------------- the image
user="$(d image inspect --format '{{.Config.User}}' "$IMAGE")"
[ -n "$user" ] && [ "$user" != "root" ] && [ "$user" != "0" ] \
    || fail "the image's user is '${user:-<unset, which is root>}'"
pass "image user is '$user'"

# ----------------------------------------------------------- 1. production
d run -d --name "$PROD" -p "$PROD_PORT:80" "$IMAGE" >/dev/null
wait_for "$PROD_PORT"

uid="$(d exec "$PROD" id -u)"
[ "$uid" != "0" ] || fail "the container runs as uid 0"
pass "production container runs as uid $uid"

# Every process, the nginx master included. Before this change the master ran
# as root and only the workers were `nginx`.
roots="$(d exec "$PROD" sh -c 'for p in /proc/[0-9]*; do awk "/^Uid:/ {print \$2}" "$p/status" 2>/dev/null; done | grep -c "^0$" || true')"
[ "$roots" = "0" ] || fail "$roots process(es) in the container run as uid 0"
pass "no process in the container is root"

[ "$(status_of "$PROD_PORT" /)" = "200" ] || fail "GET / is not 200"
pass "GET / is 200 on port 80, bound by a non-root nginx"

h="$(headers_of "$PROD_PORT" /assets/this-file-is-missing.js)"
grep -qE '^HTTP/[0-9.]+ 404' <<<"$h" || fail "a missing asset is not 404"
grep -iE '^cache-control:' <<<"$h" | grep -q 'no-store' || fail "a missing asset is cacheable"
pass "a missing asset is 404 and no-store"

if headers_of "$PROD_PORT" / | grep -qi '^x-robots-tag:'; then fail "production sends X-Robots-Tag"; fi
d exec "$PROD" grep -q "$PROD_PROJECT" /etc/nginx/conf.d/default.conf \
    || fail "production's nginx config lost the production project id"
[ -z "$(d exec "$PROD" ls -A /etc/nginx/mmp-env)" ] || fail "production has a file in /etc/nginx/mmp-env"
d logs "$PROD" 2>&1 | grep -q '40-mmp-environment: production, nothing to change' \
    || fail "the start script did not report production"
pass "production: nothing rewritten, not marked noindex"

# The log must be free of the two lines a wrongly set up non-root nginx prints.
if d logs "$PROD" 2>&1 | grep -qiE 'permission denied|"user" directive'; then
    fail "the production log has a permission error or a 'user' directive warning"
fi
pass "production log has no permission error"

# A clean stop: nginx must be able to remove its own pid file and exit 0.
d stop -t 10 "$PROD" >/dev/null
code="$(d inspect --format '{{.State.ExitCode}}' "$PROD")"
[ "$code" = "0" ] || fail "nginx exited $code on stop"
pass "stops cleanly (exit 0)"

# -------------------------------------------------------------- 2. staging
printf '%s\n' "$STAGING_PROJECT" > "$WORK/build-project"
chmod 644 "$WORK/build-project"
d run -d --name "$STAGING" -p "$STAGING_PORT:80" \
    -e MMP_SITE_ENV=staging -e MMP_FIREBASE_PROJECT_ID="$STAGING_PROJECT" \
    -v "$(host_path "$WORK/build-project"):/etc/nginx/mmp-build-project:ro" "$IMAGE" >/dev/null
wait_for "$STAGING_PORT"

[ "$(d exec "$STAGING" id -u)" != "0" ] || fail "the staging container runs as uid 0"
d logs "$STAGING" 2>&1 | grep -q "40-mmp-environment: staging, project $STAGING_PROJECT, not indexable" \
    || fail "the start script did not finish its staging rewrite"
headers_of "$STAGING_PORT" / | grep -qiE '^x-robots-tag: *noindex, nofollow' || fail "staging does not send noindex"
[ "$(curl -sS "http://localhost:$STAGING_PORT/robots.txt" | tr -d '\r' | tr '\n' '|')" = "User-agent: *|Disallow: /|" ] \
    || fail "staging robots.txt is not deny-all"
if d exec "$STAGING" test -e /usr/share/nginx/html/sitemap.xml; then fail "staging still has sitemap.xml"; fi
if d exec "$STAGING" grep -q "$PROD_PROJECT" /etc/nginx/conf.d/default.conf; then
    fail "staging's nginx config still names production's project"
fi
d exec "$STAGING" grep -q "$STAGING_PROJECT" /etc/nginx/conf.d/default.conf \
    || fail "staging's nginx config does not name the staging project"
pass "staging: the non-root start script made all four rewrites"

echo "ALL PASSED: $IMAGE"
