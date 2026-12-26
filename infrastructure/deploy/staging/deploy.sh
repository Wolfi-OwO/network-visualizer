#!/usr/bin/env bash
# Forced command for the NetViz staging key (installed as /opt/netviz-staging/deploy.sh):
#   command="/opt/netviz-staging/deploy.sh",restrict ssh-ed25519 AAAA...
# Contract: the ssh command is the image tag, a release (vX.Y.Z) or a main build (main-<7 hex characters>). It pulls that image,
# restarts the persistent staging stack on it, waits for /readyz and smoke-tests the app. Exit 0 = fit to look at and to release.
# Nothing here touches the production stack.
set -euo pipefail
cd /opt/netviz-staging
exec 7>/run/lock/vps-deploy.lock
flock -w 1200 7 || { echo "another deploy held the VPS lock for 20 minutes" >&2; exit 1; }
CMD="${SSH_ORIGINAL_COMMAND:-${*:-}}"

# `stop` frees the RAM once production runs the release; `start` brings the same build back. Data volumes stay.
case "$CMD" in
    stop|start)
        ids=$(docker ps -a -q --filter "label=com.docker.compose.project=netviz-staging")
        [ -n "$ids" ] && docker "$CMD" $ids >/dev/null
        echo "STAGING ${CMD^^} OK"
        exit 0 ;;
esac
TAG="${CMD#deploy }"
[[ "$TAG" =~ ^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$ || "$TAG" =~ ^main-[0-9a-f]{7}$ ]] \
    || { echo "refusing: '${CMD}' is not a release tag or main-<sha>" >&2; exit 64; }

export STAGING_TAG="$TAG"
set -a; . ./.env; set +a
P=(docker compose -p netviz-staging -f docker-compose.yml)
for attempt in 1 2 3 4 5; do "${P[@]}" pull app && break; echo "pull failed (${attempt}/5)" >&2; sleep $((attempt * 8)); done
"${P[@]}" up -d --force-recreate app mongo

probe() { "${P[@]}" exec -T app node -e "$1"; }
ok=0
for _ in $(seq 1 60); do
    if probe "fetch('http://127.0.0.1:8080/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then ok=$((ok + 1)); [ "$ok" -ge 3 ] && break; else ok=0; fi
    sleep 2
done
[ "$ok" -ge 3 ] || { echo "staging: ${TAG} never became ready" >&2; "${P[@]}" logs --tail 60 app >&2; exit 1; }

probe "
const bad=[], get=async p=>{const r=await fetch('http://127.0.0.1:8080'+p);return {r,t:await r.text()}};
(async()=>{
  let x=await get('/'); if(x.r.status!==200||!x.t.includes('id=\"root\"')) bad.push('/ is not the app shell');
  x=await get('/api/live'); if(x.r.status!==200) bad.push('/api/live is not 200');
  if(bad.length){console.error('SMOKE FAILED\n'+bad.join('\n'));process.exit(1)}
  console.log('smoke ok');
})().catch(e=>{console.error(e);process.exit(1)});
"
echo "STAGING OK ${TAG}"
