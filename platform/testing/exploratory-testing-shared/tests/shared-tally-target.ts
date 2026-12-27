import {
  directFaults,
  type ScenarioProbe,
  type SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import type { Defect, Tally } from './shared-tally';
import { announce, tallySystem } from './shared-tally';

const LOSSY = {
  latencyMeanMs: 4,
  latencyJitterMs: 4,
  dropProbability: 0.2,
  duplicateProbability: 0.2,
  reorderWindowMs: 6,
  partitionProbability: 0,
  healProbability: 0,
} as const;

const RECOVERY_MS = 2_000;

function claim(
  id: string,
  contract: string,
  timing: 'step' | 'settled',
  check: (probe: ScenarioProbe<Tally>) => void
): SystemInvariant<Tally> {
  return {
    id,
    contract,
    timing,
    check,
    domain: 'realtime',
    guarantee: timing === 'step' ? 'safety' : 'recovery',
    scope: 'one tally and every phone that shows it',
    severity: 'high',
    evidence: 'the log, the total and what each phone shows',
    basis: 'the fixture itself',
    needs: [],
    trust: 'provisional',
  };
}

const INVARIANTS: readonly SystemInvariant<Tally>[] = [
  {
    id: 'tally.never-goes-back',
    property: 'neverGoesBack',
    contract: 'A phone never swaps the total it shows for an older one.',
    timing: 'step',
    domain: 'realtime',
    guarantee: 'safety',
    scope: 'one phone across two moments',
    severity: 'medium',
    evidence: 'the total before and after',
    basis: 'the fixture itself',
    needs: [],
    trust: 'provisional',
  },
  claim(
    'tally.counts-once',
    'One tap counts once, however often it is delivered.',
    'step',
    ({ surface: { server } }) => {
      const ids = server.log.map(({ id }) => id);
      if (new Set(ids).size !== ids.length)
        throw new Error('a tap counted twice');
    }
  ),
  claim(
    'tally.keeps-acknowledged',
    'A tap somebody was told about is never lost.',
    'step',
    ({ surface: { server, phones } }) => {
      const kept = new Set(server.log.map(({ id }) => id));
      for (const { acknowledged } of phones.values())
        for (const id of acknowledged)
          if (!kept.has(id)) throw new Error('an acknowledged tap is gone');
    }
  ),
  claim(
    'tally.members-only',
    'Only members change the tally.',
    'step',
    ({ surface: { server } }) => {
      if (server.log.some(({ person }) => person === 'guest'))
        throw new Error('a guest changed the tally');
    }
  ),
  claim(
    'tally.adds-up',
    'The total is the sum of every tap.',
    'step',
    ({ surface: { server } }) => {
      const sum = server.log.reduce((total, { by }) => total + by, 0);
      if (server.total !== sum) throw new Error('the total does not add up');
    }
  ),
  claim(
    'tally.leaves-nothing-behind',
    'A phone that left holds no timers.',
    'step',
    ({ surface: { phones } }) => {
      for (const { here, retries } of phones.values())
        if (!here && retries.size > 0) throw new Error('a phone left a timer');
    }
  ),
  claim(
    'tally.agrees-in-the-end',
    'Once the network recovers, every tap counts and every phone agrees.',
    'settled',
    ({ surface: { server, phones } }) => {
      for (const { here, unsent, shown } of phones.values()) {
        if (!here) continue;
        if (unsent.size > 0) throw new Error('a tap never arrived');
        if (shown !== server.total)
          throw new Error('a phone shows an old total');
      }
    }
  ),
];

export function tallyTarget(defect: Defect | null): ScenarioTarget {
  return systemTarget<Tally>({
    id: `test/shared-tally@${defect ?? 'correct'}`,
    title: 'A tally several phones share',
    domain: 'realtime',
    sources: ['platform/testing/exploratory-testing-shared/tests'],
    mechanisms: ['model-based', 'fault-injection'],
    simulation: 'Nothing outside this fixture exists.',
    system: tallySystem(defect),
    overlapping: ['add'],
    accepts: ({ action, args: [, by] }) =>
      action !== 'add' || (typeof by === 'number' && by >= 1 && by <= 3),
    watchFaults: directFaults((tally: Tally) => ({
      restartServer: { choices: true, evidence: tally.server.log },
    })),
    faults: {
      restartServer: {
        fault: 'process-restart',
        boundary: 'server',
        level: 'ordinary',
        contract: 'A server can restart at any time.',
      },
    },
    invariants: INVARIANTS,
    networks: { ordinary: [LOSSY] },
    settle: async ({ run, surface }) => {
      surface.session.network.setFaults(RELIABLE_NETWORK);
      await run.advanceTime(RECOVERY_MS);
      announce(surface);
      await run.advanceTime(1);
    },
    elapse: { minMs: 1, maxMs: 1_000 },
    maxSteps: 12,
  });
}
