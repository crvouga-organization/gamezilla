# Optimistic CI/CD

**Release continuously. Verify independently. Report comprehensively. Repair anywhere.**

Use this document to decide how delivery, verification and repair should interact.
For commands, configuration and recovery procedures, see the [delivery runbook](DELIVERY.md).

> If verification, monitoring, reconciliation and repair all stopped working,
> could we still merge and release a completed change immediately?

If the answer is no, find the dependency and remove it. Apply this test to the
commands that build and deploy the software as well as the automation around them.

[Evolutionary Architecture](EVOLUTIONARY_ARCHITECTURE.md) makes compatibility
a runtime obligation. Existing clients must survive a switch in either
direction. Preserve old reads, writes and active games while checks run.

## Why we work this way

A change that fixes a broken game should reach players even while an unrelated
browser test is failing. Adding a thousand new game simulations should improve
our chances of finding bugs without adding a second to the release path.

We accept that a change can reach players before we know whether it works.
In return, we can increase delivery speed, verification coverage and repair
capacity independently. That choice makes fast detection, reversible changes
and reliable follow-up essential.

## Four independent responsibilities

| System | Responsibility | Where its work ends |
| --- | --- | --- |
| Delivery | Build, upload and deploy each change to the main branch. | Traffic switches, a newer version takes precedence, or the attempt fails. |
| Verification | Examine a specific input and record the result. | Evidence is available for inspection. |
| Reconciliation | Turn failures and missing evidence into durable issues. | Each issue reflects the latest applicable evidence. |
| Recovery | Restore service while the failing version still owns traffic. | Traffic has moved or recovery requires intervention. |

Only delivery runs routinely on every merge. Observers can follow individual
deployments without asking delivery to wait for them. A failed deployment is
itself actionable work. The next release proceeds independently.

Publish independent products separately. A slow voice refresh must never delay
a web fix. Prefer the newest ready build when several builds compete to publish.
A newer commit still building has no claim on traffic. Serialize conflicting writes
and let an active writer finish.

**GitHub Issues is the boundary for source repair.** CI reports failures and
updates the evidence. Anyone taking responsibility uses the ordinary GitHub
assignee field. They can work manually or use external automation. Reporting
and publication must work even when nobody is available.

Traffic recovery has a different purpose. It restores service by switching
versions. It never edits source, opens a pull request or decides a defect is fixed.

## Choose what a check observes

Before adding a check, identify its input and decide what a successful result
would prove. That determines which work can safely be combined or reused.

| Input | Coverage rule | Example |
| --- | --- | --- |
| Latest source | Examine the current main revision. Newer work can replace a pending sample. | Typechecking |
| Intervening history | Examine every relevant change since the last successfully covered revision. Preserve the starting point across failures. | A credential added and then deleted |
| Published artifact | Identify the exact output and build attempt. Two builds of one commit can differ. | Provenance |
| Live system | Observe the deployed system even when source is unchanged. Record the version when it matters. | A database slowdown |
| Continuous discovery | Explore new scenarios and retain enough information to replay discoveries. | A player disconnecting during a turn |

Choose each interval according to the cost of running the check and the harm
of discovering a failure late. Reuse successful deterministic work only when
its inputs still match. A skipped check supplies no new evidence. A timeout
or a missing observation deserves investigation even if the last result passed.

## From failure to verified repair

Suppose a multiplayer test discovers that reconnecting during a turn loses
the player's move. Several changes have merged since the last passing run.

1. The check records the revision, scenario, seed and failing assertion.
2. Reconciliation opens an issue with the evidence. A repeat updates the same
   issue. An independently actionable failure gets its own issue.
3. A contributor assigns themselves the issue, reproduces the failure and
   narrows the cause. They can use history when several revisions are plausible.
4. They merge a correction with a regression test, referencing the issue
   without a closing keyword. The change ships normally.
5. A later run that covers the failure and passes can close the issue.
   A passing test of initial connection proves nothing about reconnecting.

A result that arrives late must never overwrite newer evidence. Keep the issue
open when coverage is uncertain. Track missing evidence separately from a
known defect so a stalled check cannot make a defect appear resolved.

## Writing an actionable issue

Identify the failing workflow, job, revision and attempt. Link to the run and
explain how to reproduce the failure. Include relevant inputs such as a seed
or shard. Treat logs and external text as untrusted. Keep credentials and
private player data out of reports. Avoid copying entire logs.

Assignment is optional and has no effect on reporting. Preserve assignees
when updating an issue. A closed pull request, a rollback and a change
of ownership supply no verification evidence.

## Architectural invariants

- Merge completed work immediately. Keep required checks, review gates and
  merge queues out of the delivery path.
- Keep only work needed to produce and deploy the software on that path.
  Preserve authorization and the ordering of conflicting production writes.
  Allow independent builds to overlap.
- Give each check its own trigger and result. A check can consume an artifact
  it needs. It must never wait for an unrelated check or a global verdict.
- Keep issue reporting independent of how anyone chooses to resolve an issue.
- Recover asynchronously. Before changing traffic, confirm the unhealthy
  version still owns it. A delayed alert must never undo a newer deployment.

## Workflow names

Give every workflow one responsibility. Use one prefix, a space and a Title Case
subject. Name the file after that title in lowercase with hyphens and a `.yml`
suffix. A custom run title begins with the workflow name. Append revision and
event details after ` · `. Keep cadence and tooling out of the subject.

| Prefix | Responsibility | Example |
| --- | --- | --- |
| Deploy | Publish or apply changes | Deploy Web |
| Verify | Observe and record evidence | Verify Production Smoke |
| Repair | Restore service without modifying source | Repair Production |
| Ops | Coordinate work, report or administer | Ops Failure Reconciliation |

This includes reusable, scheduled and manual workflows. For example,
`verify-production-smoke.yml` records unhealthy versions. Repair Production
can restore traffic. Verify Recovery observes the result independently.

## How we judge success

Measure merge-to-live latency, time to detection, time to issue creation
and time to verified recovery separately. Watch verification
freshness, runner consumption, the age of open failures and the rate at which
new failures arrive compared with verified repairs.

Measure the effect on players too. Track availability, failed sessions, lost
moves and the duration of incidents. A rollback can restore service while a
player's lost history remains lost. Prefer backward-compatible changes and
plan recovery for persistent data before changing how it is written.

If failures accumulate, improve detection, reduce recurring causes or increase
repair capacity. Keep those decisions independent of the next release.
