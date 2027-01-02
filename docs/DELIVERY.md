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
Every merge builds at once, without waiting for older builds. The writer skips a
build that main has passed, unless production has stood still for two minutes.

Mobile binaries, native updates and content have separate distribution targets.
[Delivery reconciliation](../.github/workflows/ops-delivery-reconciliation.yml)
compares main with deployed versions, resumes missed web or mobile updates
and repairs schedules for the live Worker. A rollback keeps the failed version
out of rotation. The run summary shows live and desired revisions.

### Open apps update themselves

Nobody refreshes to get a release. Each web build publishes `/release.json`, a
static file that costs no Worker request. It names the client program without
its commit, so a server-only release restarts nobody.
[Open web pages](../product/app-shell/app-root-client/src/wall-live-update.ts)
read it every ten seconds and download the changed files beside the running
ones. [Installed apps](../product/app-shell/app-root-client/src/wall-mobile-live-updates.ts)
read the same file, ask the native updater only when it names another commit
and come back to the screen people were on.

A restart takes about a second. Chrome, Edge and Safari
[keep the old screen up](../platform/ui/ui-shared/src/held-screen-page.ts)
until the new release shows at least 90% of its text and all its pictures, then
swap them, so nothing moves. The old screen stays five seconds at most. A tap on
it reaches the same place in the new release, and a tap, key or scroll ends the
wait once half the text is there. Firefox, installed apps and a second try at
the same release restart plainly and blank the screen for about half a second.
[The restart rule](../product/app-shell/app-root-client/src/live-update.ts) still
waits for a moment when nobody is busy:

| Situation | Restart |
| --- | --- |
| App hidden for five seconds on Spaces, Search, Notifications, Profile, More or a More page without a form | Yes |
| The same screens on show but untouched for one minute, or five where the restart can be seen | Yes |
| Back after a minute or more away, before the first touch and within ten seconds, where the restart cannot be seen | Yes |
| Any game, match, search for a match, open dialog, focused field, full screen or sound | No, until untouched or hidden for thirty minutes |
| An empty field left focused for a minute, or in a hidden app | Does not count as busy |
| A match in another tab | No |
| Unsent words, unsaved changes or temporary storage | Never |
| The app has crashed | At once |
| The app is opened or reloaded | Opens on the downloaded release |

Scroll position and screen survive a restart. Files of the release before stay
available, so a tab left open keeps working.
[The worker](../product/app-shell/app-shell-vite-server/src/offline-worker.js)
opens the downloaded release itself, because browsers can take minutes to hand
over to a new worker. A page that cannot start watches for the next release with
[code that loads nothing else](../product/app-shell/app-root-client/src/release-rescue.ts).
A rollback reaches open web pages after three readings of the older release.
A page restarts only once the published page really is another release. A
release that does not arrive is retried after one minute, then at doubling
intervals up to an hour.

Check a held restart in plain Chrome. Under the flags Playwright launches with,
the browser never shows the next page's first frame and gives up after four
seconds, which looks like a perfect restart on film.

### Promotion gets ready during the build

The promoting job starts with the build, installs its tools and
[waits for the handoff](../product/infrastructure/infra-server/src/release-wait.ts).
It holds the production lock while it waits, so a rollback can wait for the
build in flight, usually under a minute. It lets go at once when the build fails
or a newer commit replaces it. To roll back sooner, cancel the running Deploy
Web.

### The build reuses what the last release left

The first release of a day fetches all the code and saves it. Later ones fetch
only what changed since. Bun and Node download at the same time, pinned by
version and checksum in the workflow, and
[a test](../platform/build/workspace-cli-harness/scripts/release-setup.test.ts)
fails when they differ from `mise.toml`.
[The release setup](../.github/actions/release-setup/action.yml) then generates
only what the web and phone builds read. It keeps unchanged artwork, translated
files and styles from earlier releases, and saves caches after the handoff so
nobody waits for them. A lost cache makes one release slower, never wrong.

Tried without gain: caching `node_modules` or the Bun download cache (restoring
takes longer than installing), filtered installs, partial clones, source
archives and more parallel uploads to Cloudflare.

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
The slower scopes each have a workflow, and so a queue, of their own:
[Typecheck](../.github/workflows/verify-typecheck.yml),
[Lint](../.github/workflows/verify-lint.yml),
[Other unit tests](../.github/workflows/verify-unit-tests.yml) and
[Contracts](../.github/workflows/verify-contracts.yml). Results of the quick
checks never wait for them.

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
Each availability round starts reporting and verification sweeps if they have
never run or if the last run finished and started at least 15 minutes ago.
Secret scanning and schema
evolution each cover intervening commits from their own last success.
Without a usable checkpoint, secrets scan the full history and schema checks
start just before the schema workflow was introduced.

Live probes and randomized discovery keep sampling even when source is unchanged.
[Verify Live Journeys](../.github/workflows/verify-live-journeys.yml) exercises
every live critical flow (including sign-ups, synthetic test-Stripe
subscribing, multiplayer, and matchmaking) and service check against production
every 30 minutes, records videos of the journeys into a single consolidated
report published to the workflow summary (`$GITHUB_STEP_SUMMARY`) and artifact,
and is automatically resumed by
[Resume Verification](../.github/workflows/ops-resume-verification.yml)
when GitHub drops schedules. Use
[Verify Live Journey Diagnostics](../.github/workflows/verify-live-journey-diagnostics.yml)
to investigate one live feature or capture step screenshots manually.
Each [Verify Availability](../.github/workflows/verify-availability.yml) run
starts the next one after the five-minute `factory-clock` wait, because GitHub
drops scheduled runs. Dispatch it once if the chain ever breaks.

## Failure reporting

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml)
scans from its last successful run. Pending sweeps can coalesce. A missed
schedule gets 45 minutes of grace. Dispatch the workflow on main after an
outage if scheduling has stalled.

[Ops Crash Reports](../.github/workflows/ops-crash-reports.yml) adds the failing
source lines to each automatic crash report and closes repeats as duplicates.
It reads the source maps each web release keeps for 14 days. They are never
served. Mobile builds keep none. Dispatch it with an issue number to retry.

Claim the issue by assignment, reproduce, fix and merge. Leave closure to
matching verification. Keep [security findings](../SECURITY.md) private.

GitHub Actions reports failures and verifies fixes. It does not claim issues,
send them to homelab inference, or publish agent-generated fixes.

## Operations

Measure merge-to-live time from main commit timestamps and provider traffic records.
Use issue history to track detection, resolution and outstanding age.
Check Actions queue time when delivery slows. Bound test concurrency to
leave hosted capacity available. GitHub account limits still apply.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.
