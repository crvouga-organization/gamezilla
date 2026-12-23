import { scenarioAction } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import {
  type PreparationPolicy,
  type ReleasePolicy,
  ReleaseRehearsal,
} from '@libs/runtime-server-ts/environment-release';

function requireFact(
  s: ProductHarness,
  fact: ProductHarness['probes']['releaseFact']
) {
  if (s.probes.releaseFact !== fact)
    throw new Error(
      'Expected initial release condition ' + (fact ?? 'undefined')
    );
}

const initial = {
  releaseState: 'none',
  checkState: 'idle',
  told: false,
  canOpen: false,
};
export const prepareDespiteFailure = scenarioAction({
  name: 'prepareDespiteFailure',
  act: (s, policy: PreparationPolicy) => {
    requireFact(s, 'setup-failure');
    s.probes.environmentRelease = {
      ...initial,
      told: policy.preparationFailureIsTold,
      canOpen: policy.preparationFailureStillOpens,
    };
  },
});
export const runCheckedRelease = scenarioAction({
  name: 'runCheckedRelease',
  act: (s, policy: ReleasePolicy) => {
    const result = releaseFact(s);
    if (result !== 'passed' && result !== 'failed')
      throw new Error('No completed check');
    const run = new ReleaseRehearsal(policy);
    const checks = new Map(
      policy.requiredChecks.map((name) => [name, result] as const)
    );
    run.release('edition-a', checks);
    const done = run.published.has('edition-a');
    if (!done && (run.runs.length || run.staged.size))
      throw new Error('The failed edition reached deployment');
    s.probes.environmentRelease = {
      ...initial,
      releaseState: done ? 'finished' : 'refused',
      checkState: result,
    };
  },
});
function releaseQueue(
  policy: ReleasePolicy,
  condition: ProductHarness['probes']['releaseFact']
) {
  switch (condition) {
    case 'proposal':
      return policy.proposal;
    case 'release-check':
      return policy.build;
    case 'started':
    case 'unfinished':
      return policy.promotion;
    default:
      throw new Error('Expected an active job');
  }
}

function compete(
  rehearsal: ReleaseRehearsal,
  condition: ProductHarness['probes']['releaseFact']
) {
  const queue = releaseQueue(rehearsal.policy, condition);
  const second = rehearsal.start(queue, 42, 'edition-b');
  if (condition === 'proposal') {
    const other = rehearsal.start(queue, 43, 'edition-c');
    if (second.status !== 'running' || other.status !== 'running')
      throw new Error('Independent checks interfered');
    rehearsal.finish(second);
  }
  if (condition === 'release-check' && second.status !== 'running')
    throw new Error('An independent release check was blocked');
}

export const overlapReleases = scenarioAction({
  name: 'overlapReleases',
  act: (s, policy: ReleasePolicy) => {
    const condition = releaseFact(s);
    const rehearsal = new ReleaseRehearsal(policy);
    const queue = releaseQueue(policy, condition);
    const first = rehearsal.start(queue, 42, 'edition-a');
    if (condition === 'started' || condition === 'unfinished')
      rehearsal.staged.add('edition-a');
    if (condition === 'started') {
      rehearsal.stop(first, 'edition-a');
      if (first.status !== 'cancelled')
        throw new Error('Release is still running');
    } else {
      compete(rehearsal, condition);
    }
    const preserved =
      rehearsal.staged.has('edition-a') &&
      (condition === 'started' || first.status === 'running');
    s.probes.environmentRelease = {
      ...initial,
      releaseState: preserved ? 'unfinished' : 'none',
      checkState: first.status,
    };
  },
});

export const noteReleaseFact = scenarioAction({
  name: 'noteReleaseFact',
  act: (s, fact: NonNullable<ProductHarness['probes']['releaseFact']>) => {
    s.probes.releaseFact = fact;
  },
});

const releaseFact = (s: ProductHarness) => {
  const fact = s.probes.releaseFact;
  if (fact === undefined) throw new Error('No release fact');
  return fact;
};

export const environmentView = (s: ProductHarness) =>
  s.probes.environmentRelease ?? initial;
