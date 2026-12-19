#!/usr/bin/env bash
#
# One-command deploy for SocialMediaAi (feat/v1).
#
#   VERCEL_TOKEN=... ./scripts/deploy.sh
#
# Needs: VERCEL_TOKEN in the environment, the project's env values in
# /downloads/sma-secrets/ (database-url.txt, session-secret.txt, admin-password.txt),
# and a clean git tree on feat/v1. Nothing secret is printed by this script.
#
# What it does, in order:
#   1. verifies the tree is clean and on feat/v1, snapshots a bundle
#   2. pushes feat/v1 to the user's repo (never main)
#   3. creates or reuses the Vercel project, sets env vars, deploys
#   4. waits for READY, then runs the live smoke tests
#
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="https://github.com/emmara518/SocialMediaAi.git"
BRANCH="feat/v1"
PROJECT="socialmediaai"
SECRETS="${SECRETS_DIR:-/downloads/sma-secrets}"

: "${VERCEL_TOKEN:?set VERCEL_TOKEN}"
[ -f "$SECRETS/database-url.txt" ] || { echo "missing $SECRETS/database-url.txt"; exit 1; }
[ -f "$SECRETS/session-secret.txt" ] || { echo "missing $SECRETS/session-secret.txt"; exit 1; }

GENERATED_PASSWORD=0
if [ ! -f "$SECRETS/admin-password.txt" ]; then
  python3 -c "import secrets;open('$SECRETS/admin-password.txt','w').write(secrets.token_urlsafe(24))"
  chmod 600 "$SECRETS/admin-password.txt"
  GENERATED_PASSWORD=1
  echo "   generated a new admin password (never printed)"
fi

echo "== 1/4 preflight"
[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH" ] || { echo "not on $BRANCH"; exit 1; }
if [ -n "$(git status --porcelain)" ]; then echo "working tree is dirty"; exit 1; fi
git bundle create "/downloads/socialmediaai-deploy-$(git rev-parse --short HEAD).bundle" "$BRANCH" >/dev/null
echo "   snapshot: /downloads/socialmediaai-deploy-$(git rev-parse --short HEAD).bundle"

echo "== 2/4 push $BRANCH (never main)"
git push "$REPO" "$BRANCH" 2>&1 | tail -3

echo "== 3/4 deploy to Vercel"
api() { curl -sS -H "Authorization: Bearer $VERCEL_TOKEN" -H 'Content-Type: application/json' "$@"; }

PROJECT_ID=$(api "https://api.vercel.com/v9/projects/$PROJECT" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))')
if [ -z "$PROJECT_ID" ]; then
  echo "   creating project $PROJECT"
  api -X POST "https://api.vercel.com/v10/projects" \
    -d "{\"name\":\"$PROJECT\",\"framework\":\"vite\",\"gitRepository\":{\"type\":\"github\",\"repo\":\"emmara518/SocialMediaAi\"}}" >/dev/null
fi

set_env() {
  api -X POST "https://api.vercel.com/v10/projects/$PROJECT/env?upsert=true" \
    -d "{\"key\":\"$1\",\"value\":\"$2\",\"type\":\"encrypted\",\"target\":[\"production\",\"preview\"]}" >/dev/null
  echo "   env $1 set"
}

set_env DATABASE_URL "$(cat "$SECRETS/database-url.txt")"
set_env SESSION_SECRET "$(cat "$SECRETS/session-secret.txt")"
set_env ADMIN_EMAIL "${ADMIN_EMAIL:-emmara518@gmail.com}"
set_env ADMIN_PASSWORD "$(cat "$SECRETS/admin-password.txt")"
set_env APP_URL "https://$PROJECT.vercel.app"
[ -n "${META_APP_ID:-}" ] && set_env META_APP_ID "$META_APP_ID"
[ -n "${META_APP_SECRET:-}" ] && set_env META_APP_SECRET "$META_APP_SECRET"
[ -n "${GEMINI_API_KEY:-}" ] && set_env GEMINI_API_KEY "$GEMINI_API_KEY"

DEPLOY=$(api -X POST "https://api.vercel.com/v13/deployments" \
  -d "{\"name\":\"$PROJECT\",\"project\":\"$PROJECT\",\"target\":\"production\",\"gitSource\":{\"type\":\"github\",\"repo\":\"emmara518/SocialMediaAi\",\"ref\":\"$BRANCH\"}}")
DEPLOY_ID=$(printf '%s' "$DEPLOY" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))')
URL="https://$PROJECT.vercel.app"
echo "   deployment $DEPLOY_ID -> $URL"

echo "== 4/4 wait for READY, then smoke test"
for _ in $(seq 1 40); do
  STATE=$(api "https://api.vercel.com/v13/deployments/$DEPLOY_ID" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("readyState",""))')
  [ "$STATE" = "READY" ] && break
  [ "$STATE" = "ERROR" ] && { echo "deployment ERROR"; exit 1; }
  sleep 5
done
[ "$STATE" = "READY" ] || { echo "deployment did not become READY (last: $STATE)"; exit 1; }

echo "   /api/me without a session: $(curl -s -o /dev/null -w '%{http_code}' "$URL/api/me")  (expect 401)"
echo "   /api/webhooks/meta unsigned: $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"object":"page","entry":[]}' "$URL/api/webhooks/meta")  (expect 403)"
echo "   / (panel): $(curl -s -o /dev/null -w '%{http_code}' "$URL/")  (expect 200)"
echo "   login: $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "{\"email\":\"${ADMIN_EMAIL:-emmara518@gmail.com}\",\"password\":\"$(cat "$SECRETS/admin-password.txt")\"}" "$URL/api/login")  (expect 200)"

if [ "$GENERATED_PASSWORD" = "1" ]; then
  echo "   syncing the new admin password into the database"
  NODE_TLS_REJECT_UNAUTHORIZED=0 DATABASE_URL="$(cat "$SECRETS/database-url.txt")" \
    ADMIN_EMAIL="${ADMIN_EMAIL:-emmara518@gmail.com}" \
    NEW_ADMIN_PASSWORD="$(cat "$SECRETS/admin-password.txt")" \
    npx tsx scripts/set-admin-password.ts
  echo "   update the vault entry with this file, then delete it:"
  echo "     tools vault update --kind login --name 'SocialMediaAi admin — luster panel' --password-path $SECRETS/admin-password.txt"
fi

echo
echo "deployed: $URL"
echo "full route-by-route check: node scripts/security-probe.mjs $URL ${ADMIN_EMAIL:-emmara518@gmail.com} \"\$(cat $SECRETS/admin-password.txt)\""
