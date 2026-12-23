#!/usr/bin/env bash
# Deploys a branch of this fork on the board server. Run it there:
#   ~/board/src/deploy-esprimo/deploy.sh [branch]      (default: ours)
# Builds first, then stops the board, backs it up, and starts the new build. If the new one
# isn't healthy, the old image and the backup go back.
set -euo pipefail

home=$HOME/board
src=$home/src
api=http://127.0.0.1:4100/api/board

compose() { docker compose --project-directory "$home" -f "$home/compose.yaml" "$@"; }

use_image() {
  sed -i '/^BOARD_IMAGE=/d' "$home/.env"
  echo "BOARD_IMAGE=$1" >> "$home/.env"
}

# The board answers as its owner, and serves its page.
healthy() {
  for _ in $(seq 30); do
    if timeout 10 docker exec board vb --url "$api" channels > /dev/null 2>&1 &&
      curl -fsS -m 5 -o /dev/null http://127.0.0.1:4100/; then return 0; fi
    sleep 1
  done
  return 1
}

main() {
  local branch=${1:-ours} old image backup stamp
  grep -q '^BOARD_TAILSCALE=' "$home/.env" || { echo "set BOARD_TAILSCALE in $home/.env"; exit 1; }

  if [ -z "${BOARD_UPDATED:-}" ]; then
    git -C "$src" fetch --quiet origin "$branch"
    git -C "$src" checkout --quiet --detach FETCH_HEAD
    BOARD_UPDATED=1 exec "$src/deploy-esprimo/deploy.sh" "$branch"
  fi

  old=$(docker inspect -f '{{.Config.Image}}' board)
  image=board-server:$(git -C "$src" rev-parse --short=10 HEAD)
  docker build -t "$image" -f "$src/deploy-esprimo/Dockerfile" "$src"

  stamp=$(date +%Y%m%d-%H%M%S)
  backup=$home/backups/$stamp.tgz
  mkdir -p "$home/backups"
  # From here to the end, a failure puts the old board back.
  trap 'rollback "$old" "$backup" "$stamp"' ERR
  docker stop board > /dev/null
  tar -C "$home" -czf "$backup.part" data config
  mv "$backup.part" "$backup"
  cp "$src/deploy-esprimo/compose.yaml" "$home/compose.yaml"
  use_image "$image"
  compose up -d
  healthy
  trap - ERR

  # The ten newest backups stay.
  find "$home/backups" -name '*.tgz' | sort | head -n -10 | xargs -r rm --
  echo "deployed $image (was $old), backup $backup"
}

rollback() {
  trap - ERR
  set +e
  echo "deploy failed, putting $1 back" >&2
  docker logs --tail 30 board >&2
  docker stop board > /dev/null
  if [ -f "$2" ]; then
    # What the failed build wrote is kept, not deleted.
    mkdir -p "$home/failed-$3"
    mv "$home/data" "$home/config" "$home/failed-$3/"
    tar -C "$home" -xzf "$2"
  fi
  cp "$src/deploy-esprimo/compose.yaml" "$home/compose.yaml"
  use_image "$1"
  compose up -d
  if healthy; then echo "$1 is running again" >&2; else echo "$1 is NOT healthy, look at: docker logs board" >&2; fi
  exit 1
}

main "$@"
