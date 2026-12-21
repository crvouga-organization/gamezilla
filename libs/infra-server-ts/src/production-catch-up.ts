import {
  COMMIT_SHA,
  type CommitRelation,
  isRollbackMessage,
  type LiveRelease,
  liveRelease,
  type RecordedDeployment,
} from './promotion.ts';
import { bool, type Guard, nonEmptyText, shape, text } from './wire-shape.ts';

export type MainHead = {
  readonly sha: string;
  readonly committedAt: string;
};

export type ReleaseRun = {
  readonly headSha: string;
  readonly status: string;
  readonly createdAt: string;
  readonly rollback: boolean;
};

const commit: Guard<string> = (value): value is string =>
  text(value) && COMMIT_SHA.test(value);

const timestamp: Guard<string> = (value): value is string =>
  text(value) && Number.isFinite(Date.parse(value));

export const isMainHead: Guard<MainHead> = shape({
  sha: commit,
  committedAt: timestamp,
});

export const isReleaseRun: Guard<ReleaseRun> = shape({
  headSha: commit,
  status: nonEmptyText,
  createdAt: timestamp,
  rollback: bool,
});

export type CatchUpObservation = {
  readonly deployments: readonly RecordedDeployment[];
  readonly head: MainHead;
  readonly relation: CommitRelation | undefined;
  readonly runs: readonly ReleaseRun[];
  readonly nowMs: number;
  readonly factoryPaused?: boolean;
};

export type CatchUpDecision =
  | { readonly kind: 'current'; readonly liveCommit: string }
  | { readonly kind: 'dispatch'; readonly liveCommit: string }
  | { readonly kind: 'hold'; readonly reason: string }
  | { readonly kind: 'refuse'; readonly reason: string };

export const RELEASE_START_GRACE_MS = 30 * 60_000;

const DEPLOYMENT_MESSAGE = 'workers/message';

function atOrAfter(at: string, since: string): boolean {
  return Date.parse(at) >= Date.parse(since);
}

export function rollbackSince(
  deployments: readonly RecordedDeployment[],
  since: string
): RecordedDeployment | undefined {
  return deployments.find(
    (deployment) =>
      isRollbackMessage(deployment.annotations?.[DEPLOYMENT_MESSAGE]) &&
      atOrAfter(deployment.created_on, since)
  );
}

function pauseHold(observation: CatchUpObservation): string | undefined {
  return observation.factoryPaused === true
    ? 'the factory-paused label is active on an open issue; automated catch-up releases are halted until it is removed'
    : undefined;
}

function deliberateRollback(
  observation: CatchUpObservation
): string | undefined {
  const { head } = observation;
  const deployment = rollbackSince(observation.deployments, head.committedAt);
  if (deployment !== undefined)
    return `production was rolled back at ${deployment.created_on} (${deployment.annotations?.[DEPLOYMENT_MESSAGE] ?? ''}), after main's head ${head.sha} landed at ${head.committedAt}; the next commit on main releases forward`;
  const run = observation.runs.find(
    (candidate) =>
      candidate.rollback && atOrAfter(candidate.createdAt, head.committedAt)
  );
  if (run !== undefined)
    return `a rollback was requested at ${run.createdAt}, after main's head ${head.sha} landed at ${head.committedAt}; the next commit on main releases forward`;
  return undefined;
}

function releaseUnderWay(observation: CatchUpObservation): string | undefined {
  const active = observation.runs.filter((run) => run.status !== 'completed');
  if (active.length > 0)
    return `${String(active.length)} Release run(s) are under way; the next tick reads production again`;
  const recent = observation.runs.find(
    (run) =>
      run.headSha === observation.head.sha &&
      observation.nowMs - Date.parse(run.createdAt) < RELEASE_START_GRACE_MS
  );
  if (recent !== undefined)
    return `a Release of ${observation.head.sha} started at ${recent.createdAt}; it gets ${String(RELEASE_START_GRACE_MS / 60_000)} minutes before another is requested`;
  return undefined;
}

function holdReason(observation: CatchUpObservation): string | undefined {
  return (
    pauseHold(observation) ??
    deliberateRollback(observation) ??
    releaseUnderWay(observation)
  );
}

function checkEvidence(
  observation: Omit<CatchUpObservation, 'relation'>
): CatchUpDecision | undefined {
  if (
    !Number.isFinite(observation.nowMs) ||
    !isMainHead(observation.head) ||
    !observation.runs.every(isReleaseRun)
  )
    return {
      kind: 'refuse',
      reason: 'invalid release clock, main commit or workflow run',
    };
  const latest = [...observation.deployments].sort(
    (a, b) => Date.parse(b.created_on) - Date.parse(a.created_on)
  )[0];
  if (latest && latest.versions.length !== 1) {
    if (observation.runs.some((run) => run.status !== 'completed'))
      return {
        kind: 'hold',
        reason: 'traffic is split during an active Release',
      };
    return {
      kind: 'refuse',
      reason: 'production has an unresolved traffic split',
    };
  }
  return undefined;
}

export function decideCatchUp(
  observation: CatchUpObservation
): CatchUpDecision {
  return (
    checkEvidence(observation) ??
    decideValidated(observation, liveRelease(observation.deployments))
  );
}

function decideValidated(
  observation: CatchUpObservation,
  live: LiveRelease
): CatchUpDecision {
  if (live.commit === undefined)
    return {
      kind: 'refuse',
      reason: `production version ${live.versionId ?? 'none'} records no commit, so it cannot be compared with main`,
    };
  if (live.commit === observation.head.sha)
    return { kind: 'current', liveCommit: live.commit };
  if (observation.relation === 'identical' || observation.relation === 'behind')
    return { kind: 'current', liveCommit: live.commit };
  if (observation.relation !== 'ahead')
    return {
      kind: 'refuse',
      reason: `could not order live commit ${live.commit} against main's head ${observation.head.sha} (${observation.relation ?? 'unknown'})`,
    };
  const held = holdReason(observation);
  if (held !== undefined) return { kind: 'hold', reason: held };
  const attempts = observation.runs.filter(
    (run) =>
      run.headSha === observation.head.sha &&
      !run.rollback &&
      run.status === 'completed'
  );
  if (attempts.length >= 3)
    return {
      kind: 'refuse',
      reason: `Release of ${observation.head.sha} did not converge after ${String(attempts.length)} attempts. Automatic catch-up is quarantined for this head.`,
    };
  return { kind: 'dispatch', liveCommit: live.commit };
}

export type CatchUpPorts = {
  readonly deployments: () => Promise<readonly RecordedDeployment[]>;
  readonly mainHead: () => Promise<MainHead>;
  readonly relation: (
    liveCommit: string,
    head: string
  ) => Promise<CommitRelation>;
  readonly releaseRuns: () => Promise<readonly ReleaseRun[]>;
  readonly dispatchRelease: () => Promise<void>;
  readonly factoryPaused?: () => Promise<boolean>;
  readonly nowMs: number;
};

export type CatchUpOutcome = {
  readonly head: MainHead;
  readonly decision: CatchUpDecision;
};

export async function reconcileProduction(
  ports: CatchUpPorts
): Promise<CatchUpOutcome> {
  const [deployments, head, runs, factoryPaused] = await Promise.all([
    ports.deployments(),
    ports.mainHead(),
    ports.releaseRuns(),
    ports.factoryPaused === undefined
      ? Promise.resolve(false)
      : ports.factoryPaused(),
  ]);
  const observation = {
    deployments,
    head,
    runs,
    nowMs: ports.nowMs,
    factoryPaused,
  };
  const blocked = checkEvidence(observation);
  if (blocked) return { head, decision: blocked };
  const live = liveRelease(deployments);
  const liveCommit = live.commit;
  const relation =
    liveCommit === undefined || liveCommit === head.sha
      ? undefined
      : await ports.relation(liveCommit, head.sha);
  const decision = decideValidated({ ...observation, relation }, live);
  if (decision.kind === 'dispatch') {
    const [target, paused] = await Promise.all([
      ports.mainHead(),
      ports.factoryPaused?.(),
    ]);
    if (paused || target.sha !== head.sha)
      return {
        head,
        decision: {
          kind: 'hold',
          reason: 'factory paused or main changed during catch-up',
        },
      };
    await ports.dispatchRelease();
  }
  return { head, decision };
}

export function catchUpSummary(outcome: CatchUpOutcome): string {
  const { decision, head } = outcome;
  switch (decision.kind) {
    case 'current':
      return `Production runs main's head ${head.sha}, or newer.`;
    case 'dispatch':
      return `Production runs ${decision.liveCommit}, behind main's head ${head.sha}, and no Release is under way; requested a Release of main.`;
    case 'hold':
      return `Production is behind main's head ${head.sha}; not releasing: ${decision.reason}.`;
    case 'refuse':
      return `Production catch-up could not decide: ${decision.reason}.`;
  }
}
