import {
  type PreparationPolicy,
  type ReleasePolicy,
  ReleaseRehearsal,
} from '@product/app-shell-server/environment-release';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

function requireFact(
  s: ProductHarness,
  fact: ProductHarness['probes']['releaseFact']
) {
  if (s.probes.releaseFact !== fact)
    throw new Error('Expected initial release condition ' + fact);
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
function releaseQueue(
  policy: ReleasePolicy,
  condition: ProductHarness['probes']['releaseFact']
) {
  switch (condition) {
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
  const second = rehearsal.start(queue, 'edition-b');
  if (condition !== 'release-check') return;
  const first = rehearsal.runs[0];
  const expected = first?.group === second.group ? 'queued' : 'running';
  if (second.status !== expected)
    throw new Error(`Expected the new release check to be ${expected}`);
}

export const overlapReleases = scenarioAction({
  name: 'overlapReleases',
  act: (s, policy: ReleasePolicy) => {
    const condition = releaseFact(s);
    const rehearsal = new ReleaseRehearsal(policy);
    const queue = releaseQueue(policy, condition);
    const first = rehearsal.start(queue, 'edition-a');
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
