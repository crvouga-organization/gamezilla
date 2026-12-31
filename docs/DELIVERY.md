# Optimistic CI/CD runbook

Read the [architecture](OPTIMISTIC_CI_CD.md) for the principles behind these procedures.

Merge completed work immediately. Both humans and agents use squash merges to main.
There are no PR checks, required approvals, required status checks or merge queues.
All execution runs on GitHub-hosted runners. Homelab serves inference only.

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

## Adding a check

Give the check an executable command. Return a nonzero exit code and useful
diagnostics on failure. Add a workflow under [.github/workflows](../.github/workflows)
with its own trigger, hosted runner, timeout, permissions and concurrency group.
Keep a stable, descriptive job name. Shards should name their partition.
Only depend on a job when consuming its output. Never add a dependency to Deploy Web.
Use the same command locally and in Actions.

Schedule source checks against latest main. Only Deploy Web runs on every push.
Infra and mobile publication react to their own paths. Keep one active check and
the newest pending run. Cache successful deterministic tasks by input. Always
resample live or random inputs. Secret Scanning covers all intervening commits
since its last scheduled success, including deleted content. Deployment observers
identify the source run and revision in their run names.

## Failures and workers

[Ops Failure Reconciliation](../.github/workflows/ops-failure-reconciliation.yml) requests
a run every five minutes. Its last successful run is the checkpoint. It scans main
results with overlap, replays interrupted reports, and detects overdue cron runs
after 45 minutes of grace. It flags stalled runs, invalid YAML and missing deployment observers. Issue identity uses workflow path, execution scope and job.
The issue links to evidence and includes the failing revision. Only matching green
results can close it. Renames preserve existing issue identities through history migration.

Reconciliation dispatches [Ops Agent Assignment](../.github/workflows/ops-agent-assignment.yml) once for new work.
[Repair Source](../.github/workflows/repair-source.yml) separates investigation from publication.
A failed inference endpoint cannot block deployment. After a GitHub outage, dispatch
Ops Failure Reconciliation on main if the schedule has not resumed. No external service
monitors Actions while Actions itself is unavailable.

## Operations

Measure merge-to-live time from main commit timestamps and provider traffic records.
Use issue history to track detection, first claim, resolution and outstanding age.
Check Actions queue time when delivery slows. Bound test and agent concurrency to
leave hosted capacity available. GitHub account limits still apply.

For local verification run `mise run ci-contracts` and `bun agent check`.
To exercise the reporting loop without writing to GitHub run
`bun test platform/build/workspace-cli-harness/scripts/failure-reconciliation.test.ts`.

## Agent repairs

The agent-ready label, manual dispatch and a five-minute fallback also wake Agents. Only assignment is serialized. Each issue gets a separate [repair](../.github/workflows/repair-source.yml) with its own proposal and publication jobs.

### Configuration

- Set the repository variable `FACTORY_ENABLED=true` to assign work. Disabling it leaves release, monitoring and verification running. `AGENT_CONCURRENCY` defaults to two concurrent assignments and accepts 1 through 16.
- Configure `INFERENCE_ENDPOINT` as the complete HTTPS inference URL and `INFERENCE_MODEL` as the model name. `INFERENCE_PROTOCOL` supports `chat-completions` and `ollama`. Store `INFERENCE_TOKEN` in the `factory` environment. The endpoint receives prompts, selected repository text, issue details and command output. Keep secrets out of issues and source.
- Prefer a repository-scoped GitHub App with contents and pull requests write access. Configure `AGENT_APP_ID` and the `factory` environment secret `AGENT_APP_PRIVATE_KEY`. Existing installations without an App ID use `FACTORY_GITHUB_TOKEN` from that environment. The separate credential lets a merge trigger normal main push workflows.
- Restrict the environment to trusted main runs. Only the publish job uses publication credentials. It reads proposal JSON on a fresh runner and never executes proposed code. The proposal job runs model-requested commands in a network-disabled container without credentials.

### Issue lifecycle

The workers accept open `ci-failure` and `agent-ready` issues. Give the latter label only to work authorized for automatic merge. A bot comment and `claimed` label identify a one-hour lease. The next assignment pass recovers expired leases. Inference outages leave work eligible after lease expiration.

The publisher creates a branch and immediately squash-merges the exact proposed commit. It links the issue and records the merge SHA. Workers exit immediately. New failure evidence at or after that commit enables a retry. Failure reconciliation owns closure. For other work, the publisher removes `agent-ready` and leaves verification and closure to the relevant issue owner.

The managed `triage` label signals maintainer intervention after three unsuccessful attempts, missing verification for 48 hours, or inaccessible repairs. Review the failure and remove the label to resume eligible work. Failures in agent infrastructure go directly to maintainers to avoid recursive assignment. Workers cannot edit workflows, infrastructure, secrets or themselves. For a CI script fix, a maintainer listed in the comma-separated CI_REPAIR_MAINTAINERS variable can dispatch Agents on main with ci_issue set to one eligible issue number. This authorization expires with the run. See the [edit policy](../platform/build/workspace-cli-harness/scripts/factory/config.ts).
