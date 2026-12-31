# Optimistic CI/CD runbook

Read the [architecture](OPTIMISTIC_CI_CD.md) for the principles behind these procedures.

Authorized writers can push a linear commit directly with
`git push --atomic origin HEAD:refs/heads/main`. If main advances, fetch it,
rebase the local branch and resolve conflicts before pushing again. Separate
worktrees keep concurrent changes isolated. Pull requests remain available
for collaboration. GitHub Actions runs on hosted runners.

## Release

[Deploy Web](../.github/workflows/deploy-web.yml) builds the application once
for a relevant main push. It uploads the Worker and retains hashed public
assets. One writer applies additive schema changes and switches traffic.
The writer checks Git and the provider before changing production.

Mobile binaries, native updates and content have separate distribution targets.
[Delivery reconciliation](../.github/workflows/ops-delivery-reconciliation.yml)
compares main with deployed versions, resumes missed web or mobile updates
and repairs schedules for the live Worker. A rollback keeps the failed version
out of rotation. The run summary shows live and desired revisions.

[Verify Release Integrity](../.github/workflows/verify-release-integrity.yml) checks the specific
artifact, SBOM, provenance and web bundle. [Verify Production Smoke](../.github/workflows/verify-production-smoke.yml)
records unhealthy deployments. Repair Production acts only while the candidate
owns traffic. Verify Recovery checks the result. Broken opening controls trigger recovery only on an exact HTML
digest match. A rollback leaves source repair to the issue owner.

For manual recovery, dispatch Repair Rollback on main with an optional
prior Worker version ID. Provision Worker renames or new Durable Object migrations
separately before publishing a version that needs them.

## Upgrade, rollback and redeployment

For a schema expansion, retain old columns, update the app snapshot and keep
each release in Git history. For an optional same-type copy declare
`caption: { type: 'text', onlineFrom: 'body' }` alongside `body`.
[Deploy Database Indexes](../.github/workflows/deploy-database-indexes.yml)
advances copies hourly. Inspect the changed count and remaining eligible rows.
A skipped lock can produce zero changes. Resume with the same workflow.
Reconcile edits from old writers before changing the authoritative field.
Never undo schema or restore an old database to roll back code.

During an incident, identify the live deployment, candidate and prior full
version. Check the failed revision still owns traffic. A newer promotion
invalidates automatic recovery. For a lost response inspect provider history
before dispatching another switch. Keep the original issue open. Record
the affected versions, last durable revision and sanitized reproduction.
Check existing sessions, game history, pending operations, old assets and
native updates independently. Repair a broken publisher in its own workflow.
A web switch cannot recall an installed mobile bundle. Redeploy a corrected
commit and let matching verification close the issue.

## Verification

[Verify Source](../.github/workflows/verify-source.yml) runs independent
Turbo tasks on main. Run a scope locally with `mise run verify-source -- 'Contracts'`.
[Resume Verification](../.github/workflows/ops-resume-verification.yml) recovers
missed source runs. Secret scanning covers intervening commits. Live probes
and randomized discovery keep sampling even when source is unchanged.

## Failure reporting

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml) requests
a run every five minutes. Its last successful run is the checkpoint. It scans main
results with overlap, replays interrupted reports, and detects overdue cron runs
after 45 minutes of grace. It flags stalled runs, invalid YAML and missing deployment observers. Issue identity uses workflow path, execution scope and job.
The issue links to evidence and includes the failing revision. Only matching green
results can close it. Repeated failures are silent unless they add evidence.
The reporter reads recently closed issues within the replay window to avoid
duplicates after interrupted writes. A recurrence creates a fresh issue.

GitHub Issues is the handoff. Assign yourself the issue and work manually or
with your own automation. CI never dispatches a source fix. Check the failing job,
revision and reproduction instructions. Reference the issue in the correction
without a closing keyword. Merge as usual and leave closure to matching
verification. Assignees can change without affecting reporting or release.

Keep suspected vulnerabilities private under the [security policy](../SECURITY.md).

The reporter needs read access to the source and run evidence, plus permission to
update issues. It has no role in choosing who fixes a failure. After a GitHub
outage, dispatch Ops Failure Reconciliation on main if scheduling has stalled.

## Operations

Measure merge-to-live time from main commit timestamps and provider traffic records.
Use issue history to track detection, resolution and outstanding age.
Check Actions queue time when delivery slows. Bound test concurrency to
leave hosted capacity available. GitHub account limits still apply.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.
