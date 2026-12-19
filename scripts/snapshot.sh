#!/usr/bin/env bash
# Snapshot the branch outside the repo, so work survives a lost checkout.
# Usage: scripts/snapshot.sh
set -euo pipefail
cd "$(dirname "$0")/.."
SHA=$(git rev-parse --short HEAD)
OUT=${SNAPSHOT_DIR:-/downloads}
git bundle create "$OUT/socialmediaai-feat-v1-$SHA.bundle" feat/v1 >/dev/null
{
  echo "SocialMediaAi — feat/v1 state at $(date -Is)"
  echo "HEAD: $(git rev-parse HEAD)"
  echo
  git log --oneline -15
  echo
  git status --short || true
} > "$OUT/socialmediaai-state-$SHA.txt"
echo "$(date -Is) $SHA" >> "$OUT/socialmediaai-snapshots.log"
echo "snapshot: $OUT/socialmediaai-feat-v1-$SHA.bundle"
