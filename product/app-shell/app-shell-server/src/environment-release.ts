export type PreparationPolicy = {
  readonly preparationFailureIsTold: boolean;
  readonly preparationFailureStillOpens: boolean;
};

type QueuePolicy = { readonly group: string; readonly cancel: boolean };
export type ReleasePolicy = {
  readonly build: QueuePolicy;
  readonly promotion: QueuePolicy;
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

export function concurrentReleaseCheck(policy: ReleasePolicy): 'kept' {
  if (!policy.releaseCheckIsNotReplaced)
    throw new Error("One release must not replace another release's check");
  return 'kept';
}

type Run = {
  group: string;
  status: 'running' | 'queued' | 'cancelled';
};

export class ReleaseRehearsal {
  readonly runs: Run[] = [];
  readonly staged = new Set<string>();
  constructor(readonly policy: ReleasePolicy) {}
  start(queue: QueuePolicy, revision: string): Run {
    const group = queue.group.replace('${{ github.sha }}', revision);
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
  stop(run: Run, revision: string) {
    if (run.status !== 'running' || !this.staged.has(revision))
      throw new Error('No unfinished release');
    run.status = 'cancelled';
    if (!this.policy.noUndoOfStartedRelease) this.staged.delete(revision);
  }
}
