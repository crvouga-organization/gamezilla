# Optimistic CI/CD runbook

Read the [architecture](OPTIMISTIC_CI_CD.md) for the principles behind these procedures.

Merge completed work immediately. Both humans and agents use squash merges to main.
There are no PR checks, required approvals, required status checks or merge queues.
All execution runs on GitHub-hosted runners. Homelab serves inference only.

## Release

[Release](../.github/workflows/deploy.yml) starts on every push to main.
It builds and uploads once, applies the runtime schema and permission data, then switches traffic.
Builds for different commits can overlap. Production writes share a lock with rollback
and recovery. The release claim and version ordering prevent a late build from replacing
a newer version. A failed build or write affects that attempt only.

[Release Integrity](../.github/workflows/release-integrity.yml) checks the specific
artifact, SBOM, provenance and web bundle. [Production Smoke](../.github/workflows/production-smoke.yml)
observes the live deployment and starts recovery only for an unhealthy candidate that
still owns traffic. These observers start independently after Release completes.
Production can receive bad code before a result is available.

For manual recovery, dispatch Release on main with the rollback input and optionally
a prior Worker version ID. Provision Worker renames or new Durable Object migrations
separately before publishing a version that needs them.

## Adding a check

Give the check an executable command. Return a nonzero exit code and useful
diagnostics on failure. Add a workflow under [.github/workflows](../.github/workflows)
with its own trigger, hosted runner, timeout, permissions and concurrency group.
Keep a stable, descriptive job name. Shards should name their partition.
Only depend on a job when consuming its output. Never add a dependency to Release.
Use the same command locally and in Actions.

Schedule source checks against latest main. Only Release runs on every push.
Infra and mobile publication react to their own paths. Keep one active check and
the newest pending run. Cache successful deterministic tasks by input. Always
resample live or random inputs. Secret Scanning covers all intervening commits
since its last scheduled success, including deleted content. Deployment observers
identify the source run and revision in their run names.

## Failures and workers

[Failure Reconciliation](../.github/workflows/failure-reconciliation.yml) requests
a run every five minutes. Its last successful run is the checkpoint. It scans main
results with overlap, replays interrupted reports, and detects overdue cron runs
after 45 minutes of grace. It flags stalled runs, invalid YAML and missing deployment observers. Issue identity uses workflow path, execution scope and job.
The issue links to evidence and includes the failing revision. Only matching green
results can close it. Reports from the old aggregate reporter have no job fingerprint
and require individual review during migration.

[Agents](../.github/workflows/agents.yml) claims eligible issues on its own schedule.
[Repair](../.github/workflows/repair.yml) separates investigation from publication.
A failed inference endpoint cannot block deployment. After a GitHub outage, dispatch
Failure Reconciliation on main if the schedule has not resumed. No external service
monitors Actions while Actions itself is unavailable.

## Operations

Measure merge-to-live time from main commit timestamps and provider traffic records.
Use issue history to track detection, first claim, resolution and outstanding age.
Check Actions queue time when delivery slows. Bound test and agent concurrency to
leave hosted capacity available. GitHub account limits still apply.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.
The test uses mocked GitHub responses and checks replay after a rejected issue write.

## Agent repairs

[Agents](../.github/workflows/agents.yml) runs every five minutes on GitHub Actions. Start it manually on main to request another assignment pass. Only assignment is serialized. Each issue gets a separate [repair](../.github/workflows/repair.yml) with its own proposal and publication jobs.

### Configuration

- Set the repository variable `FACTORY_ENABLED=true` to assign work. Disabling it leaves release, monitoring and verification running. `AGENT_CONCURRENCY` defaults to two concurrent assignments and accepts 1 through 16.
- Configure `INFERENCE_ENDPOINT` as the complete HTTPS inference URL and `INFERENCE_MODEL` as the model name. `INFERENCE_PROTOCOL` supports `chat-completions` and `ollama`. Store `INFERENCE_TOKEN` in the `factory` environment. The endpoint receives prompts, selected repository text, issue details and command output. Keep secrets out of issues and source.
- Prefer a repository-scoped GitHub App with contents and pull requests write access. Configure `AGENT_APP_ID` and the `factory` environment secret `AGENT_APP_PRIVATE_KEY`. Existing installations without an App ID use `FACTORY_GITHUB_TOKEN` from that environment. The separate credential lets a merge trigger normal main push workflows.
- Restrict the environment to trusted main runs. Only the publish job uses publication credentials. It reads proposal JSON on a fresh runner and never executes proposed code. The proposal job runs model-requested commands in a network-disabled container without credentials.

### Issue lifecycle

The workers accept open `ci-failure` and `agent-ready` issues. Give the latter label only to work authorized for automatic merge. A bot comment and `claimed` label identify a one-hour lease. The next assignment pass recovers expired leases. Inference outages leave work eligible after lease expiration.

The publisher creates a branch and immediately squash-merges the exact proposed commit. It links the issue and records the merge SHA. Workers exit immediately. New failure evidence at or after that commit enables a retry. Failure reconciliation owns closure. For other work, the publisher removes `agent-ready` and leaves verification and closure to the relevant issue owner.

The managed `triage` label signals maintainer intervention after three unsuccessful attempts, missing verification for 48 hours, or inaccessible repairs. Review the failure and remove the label to resume eligible work. Failures in agent infrastructure go directly to maintainers to avoid recursive assignment. Workers cannot edit workflows, infrastructure, secrets or themselves. For a CI script fix, a maintainer listed in the comma-separated CI_REPAIR_MAINTAINERS variable can dispatch Agents on main with ci_issue set to one eligible issue number. This authorization expires with the run. See the [edit policy](../platform/build/workspace-cli-harness/scripts/factory/config.ts).
