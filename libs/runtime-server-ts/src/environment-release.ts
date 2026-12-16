export type PreparationPolicy = {
  readonly preparationFailureIsTold: boolean;
  readonly preparationFailureStillOpens: boolean;
};

type QueuePolicy = { readonly group: string; readonly cancel: boolean };
export type ReleasePolicy = {
  readonly proposal: QueuePolicy;
  readonly build: QueuePolicy;
  readonly promotion: QueuePolicy;
  readonly requiredChecks: readonly string[];
  readonly shipNeedsPassingCheck: boolean;
  readonly newerProposalReplacesCheck: boolean;
  readonly releaseCheckIsNotReplaced: boolean;
  readonly underwayIsNotCancelled: boolean;
  readonly noUndoOfStartedRelease: boolean;
};

export function preparationOutcome(policy: PreparationPolicy): 'told-and-open' {
  if (!policy.preparationFailureIsTold || !policy.preparationFailureStillOpens)
    throw new Error(
      'A failed preparation must tell the team and still open the environment'
    );
  return 'told-and-open';
}

export function releaseAfterCheck(
  policy: ReleasePolicy,
  check: 'passed' | 'failed'
): 'finished' | 'refused' {
  if (!policy.shipNeedsPassingCheck)
    throw new Error('A release must wait for a passing release check');
  return check === 'passed' ? 'finished' : 'refused';
}

export function checkReplacement(
  policy: ReleasePolicy,
  kind: 'proposal' | 'release'
): 'replaced' | 'kept' {
  if (!policy.newerProposalReplacesCheck)
    throw new Error(
      'A newer check of the same change must replace the one still running'
    );
  if (!policy.releaseCheckIsNotReplaced)
    throw new Error("One release must not replace another release's check");
  return kind === 'proposal' ? 'replaced' : 'kept';
}

export function startedReleaseAfterCancel(policy: ReleasePolicy): 'unfinished' {
  if (!policy.underwayIsNotCancelled || !policy.noUndoOfStartedRelease)
    throw new Error('A release that has started is not undone');
  return 'unfinished';
}

type Run = {
  group: string;
  status: 'running' | 'queued' | 'cancelled' | 'completed';
};

export class ReleaseRehearsal {
  readonly runs: Run[] = [];
  readonly staged = new Set<string>();
  readonly published = new Set<string>();
  constructor(readonly policy: ReleasePolicy) {}
  start(queue: QueuePolicy, change: number, revision: string): Run {
    const group = queue.group
      .replace('${{ github.event.pull_request.number }}', String(change))
      .replace('${{ github.sha }}', revision);
    if (!group || group.includes('${{'))
      throw new Error('Unsupported workflow group ' + group);
    const previous = this.runs.find(
      (r) => r.status === 'running' && r.group === group
    );
    if (previous && queue.cancel) previous.status = 'cancelled';
    const run: Run = {
      group,
      status: previous?.status === 'running' ? 'queued' : 'running',
    };
    this.runs.push(run);
    return run;
  }
  finish(run: Run) {
    if (run.status !== 'running')
      throw new Error('Cannot finish a ' + run.status + ' job');
    run.status = 'completed';
    const next = this.runs.find(
      (r) => r.status === 'queued' && r.group === run.group
    );
    if (next) next.status = 'running';
  }
  release(revision: string, results: ReadonlyMap<string, 'passed' | 'failed'>) {
    if (
      !this.policy.shipNeedsPassingCheck ||
      !this.policy.requiredChecks.length
    )
      throw new Error('Missing release gate');
    if (
      !this.policy.requiredChecks.every(
        (name) => results.get(name) === 'passed'
      )
    )
      return;
    const build = this.start(this.policy.build, 1, revision);
    this.staged.add(revision);
    this.finish(build);
    this.finish(this.start(this.policy.promotion, 1, revision));
    this.published.add(revision);
  }
  stop(run: Run, revision: string) {
    if (run.status !== 'running' || !this.staged.has(revision))
      throw new Error('No unfinished release');
    run.status = 'cancelled';
    if (!this.policy.noUndoOfStartedRelease) this.staged.delete(revision);
  }
}
