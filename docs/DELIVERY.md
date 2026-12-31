# Optimistic CI/CD runbook

Read the [architecture](OPTIMISTIC_CI_CD.md) for the principles behind these procedures.

Merge completed work immediately. Squash merge into main.
There are no PR checks, required approvals, required status checks or merge queues.
All CI execution runs on GitHub-hosted runners.

## Release

[Deploy Web](../.github/workflows/deploy-web.yml) starts on every push to main.
Builds overlap. Under the shared production lock, yield to a newer ready build,
apply schema and permissions, then switch traffic. The release claim guards against
late writes. A failure affects that attempt alone.

Deploy Mobile OTA, Deploy Voice Recordings and Deploy Public Answers update their own storage.
Publish files first, then replace the descriptor or index. Dispatch on main to refresh.
The Worker serves the same public URLs. Asset retention runs after release.

[Verify Release Integrity](../.github/workflows/verify-release-integrity.yml) checks the specific
artifact, SBOM, provenance and web bundle. [Verify Production Smoke](../.github/workflows/verify-production-smoke.yml)
records unhealthy deployments. Repair Production acts only while the candidate
owns traffic. Verify Recovery checks the result. Broken opening controls trigger recovery only on an exact HTML
digest match. A rollback leaves source repair to the issue owner.

For manual recovery, dispatch Repair Rollback on main with an optional
prior Worker version ID. Provision Worker renames or new Durable Object migrations
separately before publishing a version that needs them.

## Upgrade, rollback and redeployment

Use [Evolutionary Architecture](EVOLUTIONARY_ARCHITECTURE.md) for the support
matrix. Plan each release to work alone. Ship tolerant readers to every
eligible rollback target before enabling writers. New command names need
support on every receiving API. Keep the old executor until its work drains.
A previously deployed binary cannot learn a new command during rollback.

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

## Adding a check

Give the check an executable command. Return a nonzero exit code and useful
diagnostics on failure. Add a workflow under [.github/workflows](../.github/workflows)
with its own trigger, hosted runner, timeout, permissions and concurrency group.
Keep a stable, descriptive job name. Shards should name their partition.
Only depend on a job when consuming its output. Never add a dependency to Deploy Web.
Use the same command locally and in Actions.

Schedule source checks against latest main. Only Deploy Web runs on every push.
Deploy Infrastructure and mobile publishers react to their own paths. Keep one active check and
the newest pending run. Cache successful deterministic tasks by input. Always
resample live or random inputs. Verify Secret Scanning covers all intervening commits
since its last scheduled success, including deleted content. Deployment observers
identify the source run and revision in their run names.

## Failure reporting

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml) requests
a run every five minutes. Its last successful run is the checkpoint. It scans main
results with overlap, replays interrupted reports, and detects overdue cron runs
after 45 minutes of grace. It flags stalled runs, invalid YAML and missing deployment observers. Issue identity uses workflow path, execution scope and job.
The issue links to evidence and includes the failing revision. Only matching green
results can close it. Renames preserve existing issue identities through history migration.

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
