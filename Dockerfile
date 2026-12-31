# Step 1: Build the app
# Node 22, the same major as every CI job and root `engines` (audit F11,
# 2026-12-31): Node 20 reached end of life on 2026-04-30.
FROM node:22-alpine as build
WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
# Install from the LOCKFILE, not a fresh resolve.
#
# `npm ci` is exactly what CI runs (.github/workflows/ci.yml, build-and-test),
# so the image is built from the tree CI validated. `npm install` re-resolves
# every range and can produce a tree nothing has ever tested — a green CI run
# then says nothing about whether this image will build. Repo convention
# besides: CLAUDE.md §3 says "`ci`, not `install`" for the same reason on
# `functions/`.
#
# `--legacy-peer-deps` is kept deliberately: it preserved the previous
# behaviour, and dropping it is a separate change with its own risk.
RUN npm ci --legacy-peer-deps

# Copy the rest of the code
COPY . .

# Firebase web config, passed as build args (baked into the client bundle by Vite).
# VITE_API_KEY (a Gemini key) removed — its only client reader was dead code and a
# Gemini key must never ship in the public bundle; server-side AI uses Secret Manager.
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_APP_ID

# Sentry (client error tracking).
#
# WITHOUT THESE, src/sentry.ts IS DEAD CODE IN EVERY PRODUCTION IMAGE. Vite
# inlines `import.meta.env.VITE_*` at BUILD time from the build environment, and
# a variable set in Coolify but never declared as a build ARG never reaches
# `npx vite build` below — so `loadSentry()` sees an empty DSN, returns null, and
# initSentry()/captureSentryException() no-op forever. The error-tracking audit
# scored this 2/6 for exactly that reason.
#
# BOTH are declared on purpose. src/sentry.ts documents
# VITE_SENTRY_REPLAY_SAMPLE_RATE as "a one-flag flip once masking is verified —
# no code change needed"; with the DSN wired and the rate not, replay would be
# pinned at the prod default of 0 with no way to turn it on, which is the same
# dead-config failure one layer down.
#
# Both are OPTIONAL: unset means empty, and an empty DSN ships the app with
# client error tracking off rather than failing the build. Neither is a secret —
# a Sentry DSN is a public ingest endpoint and is meant to sit in the bundle.
ARG VITE_SENTRY_DSN
ARG VITE_SENTRY_REPLAY_SAMPLE_RATE

ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
ENV VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET
ENV VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID
ENV VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
ENV VITE_SENTRY_REPLAY_SAMPLE_RATE=$VITE_SENTRY_REPLAY_SAMPLE_RATE

# Build in THREE steps rather than one `npm run build:static`, so a failure
# names itself.
#
# On 2026-08-05 this step died 21 seconds in with ZERO output, and the deploy
# log could only report that `npm run build:static` had failed. That script is
# three separate processes — `tsc -b`, `vite build`, then the prerender — and
# nothing in the log could say which one died. Separate RUN layers cost
# nothing (they run sequentially either way) and the failing layer is now
# identifiable from its number alone.
#
# ⚠️ This does NOT reduce peak memory, and must not be mistaken for a fix if
# that failure was an OOM. `tsc` and `vite` already ran as separate processes
# inside the one script, so per-process peak is unchanged. This makes such a
# failure DIAGNOSABLE, not survivable.
#
# ⚠️ These three MUST stay equivalent to package.json's `build:static`.
# `tests/dockerfile-build-parity.test.ts` fails if they drift.
RUN npx tsc -b
RUN npx vite build
# prerenders per-route HTML for SEO/social crawlers
RUN npm run prerender

# Step 2: Serve with Nginx
FROM nginx:alpine
# Copy the built files from the previous step
COPY --from=build /app/dist /usr/share/nginx/html
# Copy our custom nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Per-environment settings applied at container start (PLAN-AUTO-DEPLOY
# Phase 1a). The stock image's entrypoint runs it before nginx starts. With no
# MMP_* variables set (production) it changes nothing; see the script header.
COPY scripts/docker/40-mmp-environment.sh /docker-entrypoint.d/40-mmp-environment.sh
# The project the bundle above was built for, so the start script can refuse a
# bundle built for one project running as another (qodo #1 on #796). ARGs do
# not cross stages, so it is declared again here; Coolify passes the same value.
ARG VITE_FIREBASE_PROJECT_ID
RUN printf '%s\n' "$VITE_FIREBASE_PROJECT_ID" > /etc/nginx/mmp-build-project

# Fix permissions
RUN chmod -R 755 /usr/share/nginx/html && chmod 755 /docker-entrypoint.d/40-mmp-environment.sh

# Run as the image's own unprivileged `nginx` user (uid 101), not root
# (Aikido scan 2026-12-08, ACP #79). Before this, the entrypoint and the nginx
# master process ran as root; only the workers dropped to `nginx`.
#
# What a non-root nginx needs to start, and nothing more:
#   - the pid file somewhere it can write (the stock config says /run);
#   - no `user` directive (it only works for root, and warns otherwise);
#   - its cache directory.
# The two `grep`s fail the build if a future base image words those lines
# another way, instead of shipping an image that cannot start.
#
# A PRODUCTION IMAGE GETS NO OTHER WRITE ACCESS (codex r1). The site files, the
# nginx config and /etc/nginx/mmp-env stay root's, as they were when only the
# workers ran as `nginx`: the user that answers requests can read them and
# cannot change them. The master is that same user now, so a writable config
# would be one a worker could rewrite and then make the master reload.
#
# A STAGING IMAGE is the exception, decided HERE, at build time, by the project
# the bundle is built for. On a staging container
# scripts/docker/40-mmp-environment.sh rewrites conf.d/default.conf, writes
# mmp-env/noindex.conf and replaces robots.txt / sitemap.xml, and it refuses to
# run as staging unless the image was built for that same non-production
# project. So an image built for any project but production's hands those
# three places to `nginx` (`sed -i` writes a temp file beside its target, so
# the directories too). An unset project is treated as production, as the
# start script treats it. /etc/nginx/mmp-env is made here in both cases: the
# script's `mkdir -p` could not make it inside root's /etc/nginx.
#
# The project is read from the SAME record, with the SAME clean-up
# (`tr -d ' \t\r\n'`), as the start script reads it (codex r2). Reading the raw
# build argument here would let "gridiron-gamble-uzuqo " (a trailing space in
# the Coolify field) count as staging at build and as production at start.
#
# PORT 80 IS KEPT. A non-root process may bind it inside a container because
# Docker (20.10 and later) sets net.ipv4.ip_unprivileged_port_start=0 there.
# Coolify's port setting does not change. On a runtime without that default
# nginx stops at start with "bind() to 0.0.0.0:80 failed (13: Permission
# denied)"; `tests/docker/www-image.sh` proves the bind on the image itself.
RUN sed -i -e '/^user[[:space:]]/d' -e 's#^pid[[:space:]].*#pid /tmp/nginx.pid;#' /etc/nginx/nginx.conf \
    && grep -q '^pid /tmp/nginx.pid;$' /etc/nginx/nginx.conf \
    && ! grep -q '^user[[:space:]]' /etc/nginx/nginx.conf \
    && mkdir -p /etc/nginx/mmp-env \
    && chown -R nginx:nginx /var/cache/nginx \
    && built="$(tr -d ' \t\r\n' < /etc/nginx/mmp-build-project)" \
    && if [ -n "$built" ] && [ "$built" != "gridiron-gamble-uzuqo" ]; then \
        chown -R nginx:nginx /etc/nginx/conf.d /etc/nginx/mmp-env /usr/share/nginx/html; \
    fi
USER nginx

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]