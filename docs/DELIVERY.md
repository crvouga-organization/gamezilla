# Optimistic CI/CD runbook

Read the [architecture](OPTIMISTIC_CI_CD.md) for the principles behind these procedures.

Authorized writers push linear commits with
`git push --atomic origin HEAD:refs/heads/main`, rebasing when main advances.
Pull requests remain available for collaboration.

## Release

[Deploy Web](../.github/workflows/deploy-web.yml) builds every relevant main push
at once and uploads the Worker and hashed assets. One writer checks Git and the
provider, applies additive schema changes and switches traffic. It skips a build
main has passed unless production has stood still for two minutes.

[Delivery reconciliation](../.github/workflows/ops-delivery-reconciliation.yml)
compares main with deployed web and mobile versions, resumes missed updates and
repairs Worker schedules. A rollback keeps the failed version out of rotation.

### Open apps update themselves

Each web build publishes a static `/release.json` naming the client program, so
a server-only release restarts nobody.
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
| Back after a minute away, within ten seconds and before the first touch, where unseen | Yes |
| Any game, match, match search, dialog, focused field, full screen or sound | Not until untouched or hidden for thirty minutes |
| An empty field left focused for a minute, or in a hidden app | Does not count as busy |
| A match in another tab | No |
| Unsent words, unsaved changes or temporary storage | Never |
| The app has crashed | At once |
| The app is opened or reloaded | Opens on the downloaded release |

Scroll position and screen survive a restart, and old release files stay
available. [The worker](../product/app-shell/app-shell-vite-server/src/offline-worker.js)
opens the downloaded release itself. A page that cannot start waits for the next
release with [code that loads nothing else](../product/app-shell/app-root-client/src/release-rescue.ts).
A rollback reaches open pages after three readings. A release that does not
arrive is retried after a minute, doubling up to an hour.

Check a held restart in plain Chrome: Playwright's launch flags never show the
next page, which looks like a perfect restart on film.

### Promotion gets ready during the build

The promoting job starts with the build and
[waits for the handoff](../product/infrastructure/infra-server/src/release-wait.ts)
holding the production lock, so a rollback waits for the build in flight
(cancel Deploy Web to go sooner). It lets go when the build fails or is replaced.

### The build reuses what the last release left

Later releases of a day fetch only changed code. Bun and Node are pinned by
checksum and [a test](../platform/build/workspace-cli-harness/scripts/release-setup.test.ts)
keeps them equal to `mise.toml`. [The release setup](../.github/actions/release-setup/action.yml)
generates only what the builds read, reuses unchanged artwork, translations and
styles, and saves caches after the handoff. A lost cache is slower, never wrong.
Packages install while those files arrive, and translations are written beside
the build: [only the import that reads them waits](../platform/build/vite-exports-server/src/await-generated.ts).

Each native change starts a new line of phone updates. Apps installed before it
keep updating only while
[`previousLanes`](../apps/stack/scripts/publish-mobile-update.ts) lists their line.

Caching `node_modules` or the Bun download cache, filtered installs, partial
clones, source archives and more parallel uploads gained nothing.

[Verify Release Integrity](../.github/workflows/verify-release-integrity.yml) checks
artifact, SBOM, provenance and bundle. [Verify Production Smoke](../.github/workflows/verify-production-smoke.yml)
records unhealthy deployments; Repair Production acts only while the candidate
owns traffic, and only on an exact HTML digest match for broken opening controls.

[Verify Live Play](../.github/workflows/verify-live-play.yml) opens the live app
after each release on a phone and a desktop size, visits every place and starts
every game against a bot. The app reports its own crashes as issues. Anything
else that breaks gets one at once. It never blocks or undoes a release.

For manual recovery, dispatch Repair Rollback on main, optionally with a Worker
version ID. Provision Worker renames and Durable Object migrations first.

## Upgrade, rollback and redeployment

For a schema expansion, retain old columns, update the app snapshot and keep
each release in Git history. For an optional same-type copy declare
`caption: { type: 'text', onlineFrom: 'body' }` alongside `body`.
[Deploy Database Indexes](../.github/workflows/deploy-database-indexes.yml)
advances copies hourly. Inspect the changed count and remaining eligible rows.
A skipped lock can produce zero changes. Resume with the same workflow.
Reconcile edits from old writers before changing the authoritative field.
Never undo schema or restore an old database to roll back code.

During an incident, identify the live, candidate and prior versions and check
the failed one still owns traffic; a newer promotion invalidates automatic
recovery. Inspect provider history before another switch. Record versions and a
sanitized reproduction in the open issue. A web switch cannot recall an
installed mobile bundle. Redeploy a fix and let verification close the issue.

## Verification

[Verify Source](../.github/workflows/verify-source.yml) runs independent
Turbo tasks on main. Run a scope with `mise run verify-source -- Contracts` (`--list` shows its tasks).
Each scope saves what passed and [drops results its revision no longer asks for](../platform/build/workspace-cli-harness/scripts/prune-turbo-cache.ts),
so scopes do not push each other out of GitHub's 10 GB.
Slower scopes have their own workflows:
[Typecheck](../.github/workflows/verify-typecheck.yml),
[Lint](../.github/workflows/verify-lint.yml),
[Other unit tests](../.github/workflows/verify-unit-tests.yml) and
[Contracts](../.github/workflows/verify-contracts.yml).

* `Swift` runs SwiftPM and the native app's tests on a Mac and uploads line
  counts in `.cache/swift-coverage.json`.
  [Verify Mobile Tests](../.github/workflows/verify-mobile-tests.yml) measures
  the Capacitor app's Swift sources.
* `Integration` starts the local API and runs the POSIX suites.
* `Generated` covers repository policy, formatting, TFLint and offline OpenTofu
  validation. [Infrastructure drift](../.github/workflows/verify-infrastructure-drift.yml)
  checks live state.
* [Behavioral tests](../.github/workflows/verify-behavioral-tests.yml) include
  cross-version features: `SHARD=0 TOTAL=12 mise run verify-source -- Behavior`.

Run `bun run spec:ownership` to check a branch's commits since `origin/main`.

[Resume Verification](../.github/workflows/ops-resume-verification.yml) checks
main after ten minutes. It dispatches missing runs, retries a skipped, cancelled
or timed-out first attempt once and starts every scheduled workflow that is 20
minutes late and idle once per missed time. Each must do the same work when
dispatched without inputs. Each availability round restarts reporting and
verification sweeps idle for 15 minutes. Secret scanning and
schema evolution cover commits since their own last success.

[Verify Live Journeys](../.github/workflows/verify-live-journeys.yml) runs every
critical flow (sign-up, test-Stripe subscribing, multiplayer, matchmaking)
against production every 30 minutes and films it into one report.
[Diagnostics](../.github/workflows/verify-live-journey-diagnostics.yml) checks one.
Each [Verify Availability](../.github/workflows/verify-availability.yml) run
starts the next after the five-minute `factory-clock` wait: GitHub drops
scheduled runs.

## Failure reporting

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml)
scans from its last success and gives a missed schedule 45 minutes of grace.
A resumed run meets the schedule; failing jobs report their own issues;
overdue issues mean recovery failed. Dispatch after an outage.

[Ops Crash Reports](../.github/workflows/ops-crash-reports.yml) adds the failing
source lines to automatic crash reports and closes repeats. It reads the unserved
source maps web releases keep for 14 days; mobile builds keep none. Dispatch it
with an issue number to retry.

Claim the issue by assignment, reproduce, fix and merge. Leave closure to
matching verification. Keep [security findings](../SECURITY.md) private.

GitHub Actions never claims issues or publishes fixes.

## Operations

Measure merge-to-live from commit timestamps and provider traffic. Check Actions
queue time when delivery slows.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.
