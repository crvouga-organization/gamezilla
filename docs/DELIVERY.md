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
Turbo tasks on main. Run a scope locally with `mise run verify-source -- Contracts`.
Append `--list` to inspect its tasks and filters.

* `Swift` runs the SwiftPM suites and the native app's unit and UI tests on
  the pinned Apple toolchain. Run `mise run verify-source -- Swift` on a Mac.
  The job uploads per-file production line counts in `.cache/swift-coverage.json`.
  Bun coverage reports its own suites separately. On Linux, run
  `VERIFY_SWIFT_COVERAGE=1 bun run --cwd platform/std/clock-shared-swift test`
  to measure the portable clock package.
  [Verify Mobile Tests](../.github/workflows/verify-mobile-tests.yml) measures
  the Capacitor app's Swift sources during its offline and sign-in tests.
  The `ios-tests` artifact keeps each report beside its Xcode result bundle.
* `Integration` starts the local API and runs the POSIX suites.
* `Generated` includes repository policy, formatting, TFLint and OpenTofu
  stack validation with the backend disabled. [Infrastructure drift](../.github/workflows/verify-infrastructure-drift.yml)
  checks live state on its own schedule and queue.
* Unit tests replay version compatibility cases in their owning packages.
  [Behavioral tests](../.github/workflows/verify-behavioral-tests.yml) include
  the cross-version features. Reproduce the first partition with
  `SHARD=0 TOTAL=12 mise run verify-source -- Behavior`.

Run `bun run spec:ownership` on a local branch to check the commits since
`origin/main`. On main, the Specifications scope validates the resulting tree.

[Resume Verification](../.github/workflows/ops-resume-verification.yml) checks
the current main revision after ten minutes. It dispatches missing runs and
retries a skipped, cancelled or timed-out first attempt once. Dispatch it
manually on main to recover a missed sweep. Each sweep also starts up to
two overdue scheduled checks from an explicit list, oldest first. These
checks must accept a dispatch without inputs. For active workflows with no
runs, the first deadline is measured from workflow creation. A pending or
running check is left alone.
The availability clock restarts idle assignment, reporting and verification
sweeps after 15 minutes. Secret scanning and schema
evolution each cover intervening commits from their own last success.
Without a usable checkpoint, secrets scan the full history and schema checks
start just before the schema workflow was introduced.

Live probes and randomized discovery keep sampling even when source is unchanged.
Each [Verify Availability](../.github/workflows/verify-availability.yml) run
starts the next one after the five-minute `factory-clock` wait, because GitHub
drops scheduled runs. Dispatch it once if the chain ever breaks.

## Failure reporting

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml)
scans from its last successful run. Pending sweeps can coalesce. A missed
schedule gets 45 minutes of grace. Dispatch the workflow on main after an
outage if scheduling has stalled.

Claim the issue by assignment, reproduce, fix and merge. Leave closure to
matching verification. Keep [security findings](../SECURITY.md) private.

## Automated issue repair

[Ops Agent Assignment](../.github/workflows/ops-agent-assignment.yml) runs on
issue events, every five minutes and on manual dispatch from main. Set the
repository variable `FACTORY_ENABLED` to `false` to stop new claims.
`AGENT_CONCURRENCY` defaults to two workers. They claim unassigned
`bug`, `ci-failure` and `agent-ready` issues without open PRs. They also investigate unassigned exploratory findings
with a confirmed reproduction and an unconfirmed cause. P0 findings share
production priority. Self-tests are excluded. Only a passing replay on main
can verify a finding. Investigate
missed schedules separately. Assign an issue or add `needs-human` to
block publication. A bot comment records the one-hour `claimed` lease.
Three failed attempts add `triage`. Remove it after investigating to retry.
A completed repair or rejected proposal requests one more assignment after
releasing its lease. That replacement cannot dispatch more workers.
Busy inference releases claims without counting an attempt or requesting a
replacement. Reduce
`AGENT_CONCURRENCY` if capacity warnings persist.

[Source repair](../.github/workflows/ops-agent-assignment.yml) runs on GitHub-hosted
runners. Only model requests go to the homelab chat completions endpoint.
The `factory` environment holds `INFERENCE_TOKEN`. When `AGENT_APP_ID` is
configured, only the publish job uses `AGENT_APP_PRIVATE_KEY` to mint a
token for contents and pull requests. Otherwise it uses `FACTORY_GITHUB_TOKEN`.
The model defaults to `muse-glimmer` via `INFERENCE_MODEL`. There is no
external fallback. Commands run in a network-isolated container. The worker
checks formatting. For TypeScript changes it runs each affected package’s
typecheck and existing unit test script, then runs the submitted regression
files explicitly. Failed checks return
to the model for correction within its remaining budget. A separate
job validates the proposal and uses the publication token to open and
squash-merge a PR, allowing push workflows to run. Verification closes the
issue only when evidence covers the reported failure.

Read the Actions summary to distinguish an empty queue, full capacity,
a deferred or rejected proposal, and a merged PR awaiting verification.
A successful queue run alone does not establish a repair. The issue comment
records the merged commit. If verification is still missing after 48 hours,
the queue flags the issue for triage when it next evaluates it.

Workflow definitions, infrastructure and credentials remain outside
automated edits. Only a maintainer listed in `CI_REPAIR_MAINTAINERS` can
dispatch `ci_issue` to target the limited set of CI tooling files.

## Operations

Measure merge-to-live time from main commit timestamps and provider traffic records.
Use issue history to track detection, resolution and outstanding age.
Check Actions queue time when delivery slows. Bound test concurrency to
leave hosted capacity available. GitHub account limits still apply.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.
