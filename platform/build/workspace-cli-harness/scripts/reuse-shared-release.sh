#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF" == refs/heads/main && "$GITHUB_RUN_ATTEMPT" == 1 ]]

api="repos/$GITHUB_REPOSITORY/actions"
fresh=$(date -u -d '1 hour ago' +%FT%TZ)
since=$(date -u -d '70 minutes ago' +%FT%TZ)
runs=$(gh api -X GET "$api/workflows/deploy.yml/runs" -f branch=main -f "created=>=$since" -F per_page=100)
history=$(jq -er --argjson current "$GITHUB_RUN_ID" '
  select(.total_count == (.workflow_runs | length)) |
  [.workflow_runs[] | select(.id != $current and .display_title != "Release · rehearsal")] |
  sort_by(.updated_at) | reverse | .[:6][] |
  [.id,.head_sha,.status,.run_attempt,.created_at,.conclusion] | @tsv' <<< "$runs")
while read -r id sha status attempt created conclusion; do
  [[ "$status" == completed && "$attempt" == 1 && "$created" > "$fresh" ]]
  jobs=$(gh api "$api/runs/$id/attempts/1/jobs?per_page=100")
  if [[ "$conclusion" == cancelled ]] && jq -e '.total_count == 0 and .jobs == []' <<< "$jobs" >/dev/null; then
    continue
  fi
  results=$(jq -er '
    select(.total_count == (.jobs | length)) |
    [.jobs[] | select(.name == "Enforce repository policy" or .name == "Release shared services")] |
    select((map(.name) | unique | length) == 2 and length == 2) |
    map(.conclusion) | join(" ")' <<< "$jobs")
  [[ "$results" != 'skipped skipped' ]] || continue
  [[ "$results" == 'success success' ]]
  git merge-base --is-ancestor "$sha" HEAD
  git diff --quiet --no-renames "$sha" HEAD -- . \
    ':(exclude)README.md' \
    ':(exclude).github/workflows/verify-nightly.yml' \
    ':(exclude)apps/stack/scripts/discover.ts' \
    ':(exclude)apps/stack/scripts/test-fuzz.ts' \
    ':(exclude)apps/stack/scripts/test-file-command.test.ts' \
    ':(exclude)apps/stack/turbo.json' \
    ':(exclude,glob)platform/ui/ui-client/src/**' \
    ':(exclude,glob)platform/ui/ui-client/tests/**' \
    ':(exclude,glob)product/app-shell/app-*-client/tests/**' \
    ':(exclude,glob)product/'{auth,billing,friends,game-catalog,moderation,notifications,observatory,permissions,profile,puzzles,search}'/*-client/tests/**' \
    ':(exclude,glob)product/play/'{game-matchmaking,game-menu,game-puzzle,game-session,how-to-play,quick-play}'-client/tests/**' \
    ':(exclude,glob)product/spaces/spaces-client/tests/**' \
    ':(exclude,glob)product/games/*/*[!d]-client/tests/**' \
    ':(exclude,glob)product/app-shell/app-shell-harness/src/*-journey*.ts' \
    ':(exclude)platform/build/workspace-cli-harness/scripts/verify-nightly-verdict.ts' \
    ':(exclude,glob)platform/*/*-client/src/**/*.css' \
    ':(exclude,glob)product/*/*-client/src/**/*.css' \
    ':(exclude,glob)product/games/*/*-client/src/**/*.css' \
    ':(exclude,glob)platform/*/*-harness/tests/storybook/**' \
    ':(exclude,glob)product/*/*-harness/tests/storybook/**' \
    ':(exclude,glob)product/games/*/*-harness/tests/storybook/**' \
    ':(exclude,glob)docs/**/*.md' ':(exclude,glob)product/*/specs/**/*.feature' ':(exclude,glob)product/games/*/specs/**/*.feature' ':(exclude,glob)platform/*/specs/**/*.feature' \
    ':(exclude,glob)product/app-shell/app-*-client/src/**' \
    ':(exclude,glob)product/'{auth,billing,friends,game-catalog,moderation,notifications,observatory,permissions,profile,puzzles,search}'/*-client/src/**' \
    ':(exclude,glob)product/play/'{game-matchmaking,game-menu,game-puzzle,game-session,how-to-play,quick-play}'-client/src/**' \
    ':(exclude,glob)product/spaces/spaces-client/src/**' \
    ':(exclude,glob)product/games/*/*[!d]-client/src/**' ':(exclude,glob)apps/client/src/**' \
    ':(exclude).github/workflows/verify-pr.yml' \
    ':(exclude)platform/build/workspace-cli-harness/scripts/ci-stage.ts' \
    ':(exclude)platform/build/workspace-cli-harness/scripts/reuse-shared-release.sh' \
    ':(exclude)platform/build/workspace-cli-harness/scripts/verify-plan.ts' \
    ':(exclude,glob)platform/build/workspace-cli-harness/scripts/verify-plan-*.ts' \
    ':(exclude,glob)platform/build/workspace-cli-harness/scripts/verify-shard-*.ts' \
    ':(exclude,glob)platform/build/workspace-cli-harness/scripts/*.test.ts' \
    ':(exclude,glob)product/developer-tools/release-gate-harness/goal/known-bugs/*.json'
  echo "Reusing shared services and repository policy from Release $id at $sha."
  exit 0
done <<< "$history"
exit 1
