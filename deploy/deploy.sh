#!/usr/bin/env bash
# Brings a serving checkout up to date with origin/main, but only with commits whose GitHub checks passed.
# Run it from a systemd timer (see chess-tutor-deploy.service and .timer here) in a checkout used only to
# serve the app, never for editing. It needs git, curl and jq, and no GitHub credentials: the repository
# is public, so it fetches over HTTPS and reads the check results from the GitHub API without signing in.
#
#   deploy/deploy.sh [checkout]      defaults to the checkout this script is in
#
# Settings (environment):
#   CHESS_SERVICE        systemd user service to restart (default chess-tutor.service)
#   CHESS_HEALTH_URL     must answer after the restart (default http://127.0.0.1:3000/api/status)
#   CHESS_DEPLOY_BRANCH  branch to follow (default main)
#   CHESS_DEPLOY_REPO    owner/name on GitHub, if origin's URL does not say it
#
# A commit whose checks failed, or that did not start, is recorded in .git/deploy-skipped and not tried
# again; the next commit on main is. Delete that file to retry the same commit.
set -euo pipefail

healthy() {
  local attempt
  for attempt in $(seq 15); do
    curl -fs -o /dev/null --max-time 5 "$1" && return 0
    sleep 2
  done
  return 1
}

# Everything runs inside main, which bash reads in full before starting: the merge below may rewrite this file.
main() {
  cd "${1:-$(dirname "$(readlink -f "$0")")/..}"
  local service=${CHESS_SERVICE:-chess-tutor.service}
  local health=${CHESS_HEALTH_URL:-http://127.0.0.1:3000/api/status}
  local branch=${CHESS_DEPLOY_BRANCH:-main}
  local skipped=.git/deploy-skipped

  if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
    echo "Tracked files were changed in $(pwd); not deploying. This checkout is for serving only."
    exit 1
  fi
  git fetch --quiet origin "$branch"
  local current target
  current=$(git rev-parse HEAD)
  target=$(git rev-parse "origin/$branch")
  [[ $current == "$target" ]] && exit 0
  [[ $(cat "$skipped" 2>/dev/null) == "$target" ]] && exit 0
  # Running something newer than the branch (deployed by hand before a push): wait for the branch.
  git merge-base --is-ancestor "$target" "$current" && exit 0
  if ! git merge-base --is-ancestor "$current" "$target"; then
    echo "origin/$branch ($target) does not contain the running commit ($current); not deploying. Was it force-pushed?"
    echo "$target" > "$skipped"
    exit 1
  fi

  local repo state
  repo=${CHESS_DEPLOY_REPO:-$(git remote get-url origin | sed -E 's#^(git@github\.com:|https://github\.com/)##; s#\.git$##')}
  if ! state=$(curl -fsS --max-time 20 -H 'Accept: application/vnd.github+json' \
      "https://api.github.com/repos/$repo/commits/$target/check-runs?per_page=100" | jq -r '
        if .total_count == 0 or any(.check_runs[]; .status != "completed") then "pending"
        elif all(.check_runs[]; .conclusion == "success" or .conclusion == "neutral" or .conclusion == "skipped") then "passed"
        else "failed" end'); then
    echo "Could not read the GitHub checks for $target; trying again next time."
    exit 0
  fi
  case $state in
    pending) exit 0 ;;
    failed)
      echo "Checks failed on $target; not deploying it."
      echo "$target" > "$skipped"
      exit 0 ;;
  esac

  echo "Deploying $target (running $current)."
  local dependencies=
  git diff --quiet "$current" "$target" -- package.json package-lock.json || dependencies=1
  git merge --ff-only --quiet "$target"
  if [[ -n $dependencies ]]; then npm ci --omit=dev --no-audit --no-fund; fi
  systemctl --user restart "$service"
  if healthy "$health"; then
    echo "Deployed $target."
    return
  fi

  echo "The app did not answer at $health after deploying $target; going back to $current."
  echo "$target" > "$skipped"
  git reset --hard --quiet "$current"
  if [[ -n $dependencies ]]; then npm ci --omit=dev --no-audit --no-fund; fi
  systemctl --user restart "$service"
  healthy "$health" && echo "Back on $current." || echo "The app is not answering on $current either."
  exit 1
}

main "$@"; exit
