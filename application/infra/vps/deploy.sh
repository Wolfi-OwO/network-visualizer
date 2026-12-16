#!/usr/bin/env bash
set -euo pipefail

# One deploy at a time on this VPS. Two stacks pulling images at once collide in containerd
# ("rename ... ingest ... no such file or directory"), so a second deploy waits here, up to 20 minutes, instead of failing.
exec 7>/run/lock/vps-deploy.lock
flock -w 1200 7 || { echo "another deploy held the VPS lock for 20 minutes" >&2; exit 1; }

# Invoked as an SSH forced command (see authorized_keys) — the CI deploy key
# can only ever run this script, never an arbitrary command, even though the
# `deploy` account itself has passwordless sudo. The image tag is passed as
# the "ssh command" argument; sshd exposes it here as SSH_ORIGINAL_COMMAND
# instead of executing it, because the forced command overrides whatever the
# client asked to run.
TAG="${SSH_ORIGINAL_COMMAND:-}"
if [ -z "$TAG" ]; then
  echo "Usage: ssh -i <deploy key> deploy@host '<image-tag>'" >&2
  exit 1
fi
# Defense in depth: release.yml already validates the tag against
# ^v[0-9]+\.[0-9]+\.[0-9]+... before it ever reaches here, but this script
# is reachable by anything holding the CI key, so it re-checks rather than
# trusting the caller — this value goes straight into a sed expression below.
if ! [[ "$TAG" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "Refusing tag '$TAG' — unexpected characters." >&2
  exit 1
fi

cd /opt/netviz

# ── Blue-green: the old slot keeps serving 100% of traffic until the new
# one answers /readyz with 200 — see docker-compose.prod.yml's `x-netviz`
# comment for the full mechanism. `active_slot` is the one source of truth
# for which slot Caddy currently points at; it is written only after a
# successful cutover below, never speculatively, so a crash mid-deploy
# always leaves it naming whatever is actually still live.
ACTIVE_SLOT_FILE=active_slot
if [ ! -f "$ACTIVE_SLOT_FILE" ]; then
  echo "No ${ACTIVE_SLOT_FILE} — the one-time blue/green bootstrap (see docs/MIGRATION_CONTABO.md) must run by hand before this script can flip anything." >&2
  exit 1
fi
CURRENT=$(cat "$ACTIVE_SLOT_FILE")
case "$CURRENT" in
  blue) TARGET=green ;;
  green) TARGET=blue ;;
  *)
    echo "Corrupt ${ACTIVE_SLOT_FILE}: '${CURRENT}' (expected blue or green)." >&2
    exit 1
    ;;
esac

sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=${TAG}/" .env

echo "Active slot is ${CURRENT}. Starting ${TARGET} on tag ${TAG} alongside it (not replacing it)..."
docker compose -f docker-compose.prod.yml pull "netviz-${TARGET}"
docker compose -f docker-compose.prod.yml up -d "netviz-${TARGET}"

# ── Wait for /readyz, not the image's own /api/live HEALTHCHECK: readiness
# means "DB-connected, able to serve" (src/lib/health-checks.ts) — the
# thing that must gate a traffic switch. Liveness only means the process
# didn't crash, which says nothing about whether Mongoose has connected
# yet. Neither slot publishes a host port (Caddy is the only public
# process on this VPS), so the probe runs inside the container's own
# network namespace via `docker exec`, using the same Node 22 `fetch` the
# image's Dockerfile HEALTHCHECK already relies on — no curl/wget
# dependency to add to a slim image.
#
# A single 200 is not trusted on its own: measured directly during this
# rollout (portfolio-web's own deploy, 2026-09-05, ~21:56–21:58) a target
# container with a WRONG database password still answered /readyz with 200
# on one probe — mongoose's readyState briefly reports "connected" (1) the
# instant the underlying MongoDB driver's TCP/topology handshake succeeds,
# before the separate SCRAM auth step rejects it and readyState drops back
# to "disconnected". deploy.sh cut traffic over on that single flicker, the
# container then crash-looped on the real auth failure, and
# woofi-developments.at/www/status served 502 for about two minutes before
# this was caught and reverted by hand — the exact outage this whole
# mechanism exists to prevent. REQUIRED_CONSECUTIVE below requires three
# 200s in a row, 4s apart (at least 8s of continuous readiness) — long
# enough that a sub-second driver-internal flicker cannot pass, without
# meaningfully slowing down a deploy that is actually healthy.
REQUIRED_CONSECUTIVE=3
CID=$(docker compose -f docker-compose.prod.yml ps -q "netviz-${TARGET}")
READY=0
CONSECUTIVE=0
for i in $(seq 1 30); do
  if docker exec "$CID" node -e '
    fetch("http://127.0.0.1:8080/readyz")
      .then((r) => process.exit(r.ok ? 0 : 1))
      .catch(() => process.exit(1));
  ' >/dev/null 2>&1; then
    CONSECUTIVE=$((CONSECUTIVE + 1))
    echo "[$i/30] netviz-${TARGET} readyz ok (${CONSECUTIVE}/${REQUIRED_CONSECUTIVE} consecutive)"
    if [ "$CONSECUTIVE" -ge "$REQUIRED_CONSECUTIVE" ]; then
      READY=1
      break
    fi
  else
    CONSECUTIVE=0
    echo "[$i/30] netviz-${TARGET} not ready yet"
  fi
  sleep 4
done

if [ "$READY" -ne 1 ]; then
  echo "netviz-${TARGET} never answered /readyz on tag ${TAG} within 2 minutes — ${CURRENT} stays live and keeps 100% of traffic. Cleaning up ${TARGET}:" >&2
  docker compose -f docker-compose.prod.yml logs --tail 50 "netviz-${TARGET}" >&2
  docker compose -f docker-compose.prod.yml stop "netviz-${TARGET}"
  docker compose -f docker-compose.prod.yml rm -f "netviz-${TARGET}"
  echo "netviz-${TARGET} removed. ${CURRENT} was never touched. Deploy failed." >&2
  exit 1
fi

echo "netviz-${TARGET} is ready on tag ${TAG}. Flipping Caddy's upstream from ${CURRENT} to ${TARGET}..."
# The Caddyfile belongs to the portfolio stack — Caddy is the single shared
# edge for every app on this box (see portfolio-webpage/Caddyfile) — this
# stack doesn't own it, but it's the only thing that needs editing to move
# traffic. Editing the host-side file is safe even though the caddy
# container mounts it read-only: `:ro` only restricts writes from inside
# that container, not from the host that owns the bind mount.
CADDYFILE=/opt/portfolio/Caddyfile
if ! grep -qE "reverse_proxy netviz-(blue|green):8080" "$CADDYFILE"; then
  echo "Caddyfile has no netviz-blue/green upstream line to flip — aborting before touching anything." >&2
  docker compose -f docker-compose.prod.yml stop "netviz-${TARGET}"
  docker compose -f docker-compose.prod.yml rm -f "netviz-${TARGET}"
  exit 1
fi
# `>` (truncate-write into the existing inode), never `sed -i` (temp file +
# rename, i.e. a NEW inode): the Caddyfile is bind-mounted into the caddy
# container as a single file, and Linux binds that mount to the inode
# present at mount time, not the path. `sed -i` here orphans the running
# container's view of this file onto the old, now-unlinked inode forever —
# measured on this exact file during this rollout (see
# /opt/caddy-reload.sh's own comment for the full incident: silent 502s,
# `caddy reload` reporting success while reading the stale copy). The `>`
# form reuses the same inode, so both the container's own mount (for a
# future restart) and /opt/caddy-reload.sh (which never trusts that mount
# anyway — see that script) see this edit correctly.
NEW_CADDYFILE=$(sed -E -e "s/reverse_proxy netviz-(blue|green):8080/reverse_proxy netviz-${TARGET}:8080/" -e "s/^( +name )netviz-(blue|green)\$/\\1netviz-${TARGET}/" "$CADDYFILE")
printf '%s\n' "$NEW_CADDYFILE" > "$CADDYFILE"

if ! /opt/caddy-reload.sh; then
  echo "Caddy rejected the new config — reverting the upstream line, ${CURRENT} stays live." >&2
  REVERTED_CADDYFILE=$(sed -E -e "s/reverse_proxy netviz-(blue|green):8080/reverse_proxy netviz-${CURRENT}:8080/" -e "s/^( +name )netviz-(blue|green)\$/\\1netviz-${CURRENT}/" "$CADDYFILE")
  printf '%s\n' "$REVERTED_CADDYFILE" > "$CADDYFILE"
  docker compose -f docker-compose.prod.yml stop "netviz-${TARGET}"
  docker compose -f docker-compose.prod.yml rm -f "netviz-${TARGET}"
  exit 1
fi

echo "$TARGET" > "$ACTIVE_SLOT_FILE"
echo "Cutover done, ${TARGET} now serves all traffic. Removing old slot ${CURRENT}..."
docker compose -f docker-compose.prod.yml stop "netviz-${CURRENT}"
docker compose -f docker-compose.prod.yml rm -f "netviz-${CURRENT}"

echo "Deploy of tag ${TAG} complete. Active slot: ${TARGET}."
