# Optimistic CI/CD

A developer integrates a change into main. Production converges on that
revision while verification runs independently. GitHub Issues is the repair
backlog. See the [runbook](DELIVERY.md) for commands and recovery.

## Four independent responsibilities

* **Publish.** Build the application once. Retain immutable public assets.
* **Converge.** Compare main with production, skip superseded work and
  serialize conflicting writes. Mobile stores and content have their own
  distribution paths.
* **Discover.** Run source checks on change, sample live behavior, and
  record failures and missing evidence in GitHub Issues.
* **Recover.** Restore a compatible version while the failed deployment
  still owns traffic. Preserve existing sessions and persisted formats.

Delivery can proceed during a verification, reporting or repair outage.
A change can reach players before anyone knows whether it works.

**GitHub Issues is the boundary for source repair.** CI reports failures and
updates the evidence. People claim work through the GitHub assignee field. The optional
Actions repair workflow leases unassigned issues and yields to assignees. Reporting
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

Repeated failures share one open issue. After verified recovery, a recurrence
gets a new issue. A human or agent claims the issue by
assignment and publishes a correction through main. Only successful evidence
covering the original failure closes it. A rollback restores service while
the defect stays open. Private findings follow the [security policy](../SECURITY.md).
