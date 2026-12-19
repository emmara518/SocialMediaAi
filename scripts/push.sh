#!/usr/bin/env bash
#
# Push feat/v1 to the user's repo. Nothing else.
#
#   GITHUB_TOKEN=... ./scripts/push.sh          # pushes and stops; Vercel's Git
#                                               # integration deploys on its own
#   ./scripts/push.sh --dry-run                 # shows exactly what would be sent
#
# Guards, in order:
#   - must be on feat/v1 (never main, never another branch)
#   - the remote must be exactly emmara518/SocialMediaAi
#   - a clean tree, and a bundle snapshot before the push
#   - the token is passed per-command, never written to .git/config
#
set -euo pipefail
cd "$(dirname "$0")/.."

BRANCH="feat/v1"
EXPECTED_REPO="github.com/emmara518/SocialMediaAi"
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

echo "== preflight"
[ "$(git rev-parse --abbrev-ref HEAD)" = "$BRANCH" ] || { echo "refusing: not on $BRANCH"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "refusing: working tree is dirty"; exit 1; }

if [ "$DRY_RUN" = "0" ]; then
  : "${GITHUB_TOKEN:?set GITHUB_TOKEN (repo scope) — or use --dry-run}"
  REMOTE="https://x-access-token:$GITHUB_TOKEN@github.com/emmara518/SocialMediaAi.git"
else
  REMOTE="https://github.com/emmara518/SocialMediaAi.git"
fi

case "$REMOTE" in
  *"$EXPECTED_REPO"*) : ;;
  *) echo "refusing: remote is not $EXPECTED_REPO"; exit 1 ;;
esac

SHA=$(git rev-parse --short HEAD)
git bundle create "/downloads/socialmediaai-push-$SHA.bundle" "$BRANCH" >/dev/null
echo "   snapshot: /downloads/socialmediaai-push-$SHA.bundle"
echo "   branch:   $BRANCH @ $SHA"
echo "   commits to send:"
git log --oneline "origin/main..$BRANCH" 2>/dev/null | sed 's/^/     /' || git log --oneline -10 | sed 's/^/     /'

if [ "$DRY_RUN" = "1" ]; then
  echo "   dry run: nothing pushed"
  exit 0
fi

echo "== push"
git push "$REMOTE" "$BRANCH" 2>&1 | tail -5
echo "   pushed. Vercel's Git integration picks it up from here; no Vercel token needed."
echo "   check the deployment: vercel.com -> socialmediaai -> Deployments"
