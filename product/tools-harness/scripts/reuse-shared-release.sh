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
    ':(exclude)apps/product/scripts/discover.ts' \
    ':(exclude)apps/product/scripts/test-fuzz.ts' \
    ':(exclude)apps/product/scripts/test-file-command.test.ts' \
    ':(exclude)apps/product/turbo.json' \
    ':(exclude,glob)platform/ui-client/src/**' \
    ':(exclude,glob)platform/ui-client/tests/**' \
    ':(exclude,glob)product/*-client/tests/**' \
    ':(exclude,glob)product/runtime-harness/src/*-journey*.ts' \
    ':(exclude)product/tools-harness/scripts/verify-nightly-verdict.ts' \
    ':(exclude,glob)platform/*-client/src/**/*.css' \
    ':(exclude,glob)platform/*-harness/tests/storybook/**' \
    ':(exclude,glob)docs/**/*.md' ':(exclude,glob)specs/**/*.feature' \
    ':(exclude,glob)product/*-client/src/**' ':(exclude,glob)apps/product-client/src/**' \
    ':(exclude).github/workflows/verify-pr.yml' \
    ':(exclude)product/tools-harness/scripts/ci-stage.ts' \
    ':(exclude)product/tools-harness/scripts/reuse-shared-release.sh' \
    ':(exclude)product/tools-harness/scripts/verify-plan.ts' \
    ':(exclude,glob)product/tools-harness/scripts/verify-plan-*.ts' \
    ':(exclude,glob)product/tools-harness/scripts/verify-shard-*.ts' \
    ':(exclude)product/tools-harness/scripts/verify-single-runner.ts' \
    ':(exclude,glob)product/tools-harness/scripts/*.test.ts' \
    ':(exclude,glob)product/tools-harness/goal/known-bugs/*.json'
  echo "Reusing shared services and repository policy from Release $id at $sha."
  exit 0
done <<< "$history"
exit 1
