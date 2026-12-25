import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { MutantResult } from '../src/detection-report';
import type { Detection } from '../src/detection-request';
import { judgeMutant } from '../src/judge-mutant';
import type { Doubt } from '../src/replay-unedited';
import type { PlacedMutant, Players } from '../src/search-mutant';
import { searchMutant } from '../src/search-mutant';

type Failure = {
  readonly name: string;
  readonly at: number;
  readonly doubt: Doubt | null;
};

const ANYWAY: Doubt = { happensAnyway: true, why: 'it fails as recorded' };

const PLACED: PlacedMutant = {
  mutant: {
    id: 'purse/spends-nothing',
    kind: 'wrong rule',
    file: 'product/games/pong/pong-shared/src/pong-state.ts',
    find: 'money - price',
    replace: 'money',
    breaks: 'specs/purse.feature: spending takes money',
  },
  places: [
    { group: 'services', targets: ['services/purse'] },
    { group: 'spaces', targets: ['services/wallet'] },
  ],
};

function detectionOf({ name, at }: Failure, target: string): Detection {
  return {
    target,
    invariant: `purse.${name}`,
    failure: 'invariant',
    fingerprint: name,
    message: `${name} is broken`,
    strategy: 'random',
    steps: 2,
    scenarios: at,
    ms: at * 10,
    artifact: null,
  };
}

async function measured(failures: readonly Failure[]): Promise<{
  readonly result: MutantResult;
  readonly rounds: readonly string[];
}> {
  const rounds: string[] = [];
  const players: Players = {
    play: ({ request: { known, targets } }) => {
      const [target = 'nowhere'] = targets;
      const seen = failures.find(({ name }) => !known.includes(name));
      rounds.push(`${target} without ${known.join(' and ') || 'nothing'}`);
      return Promise.resolve({
        end: 'explored',
        explored: {
          finished: true,
          loaded: true,
          scenarios: 400,
          ms: 4_000,
          explored: { [target]: 400 },
          detection: seen === undefined ? null : detectionOf(seen, target),
          doubts: [],
        },
      });
    },
    doubtAbout: (_mutant, { fingerprint }) =>
      Promise.resolve(
        failures.find(({ name }) => name === fingerprint)?.doubt ?? null
      ),
  };
  const searched = await searchMutant(
    PLACED,
    {
      effort: { seed: 'detection', seconds: 1 },
      sha: 'a'.repeat(40),
      folder: 'nowhere',
    },
    { ...createHarnessClock(), stopRequested: () => false },
    players
  );
  return { result: judgeMutant(searched), rounds };
}

test('the search goes on past a failure that happens without the edit too', async () => {
  const { result, rounds } = await measured([
    { name: 'known', at: 3, doubt: ANYWAY },
    { name: 'planted', at: 40, doubt: null },
  ]);
  expect(result).toMatchObject({
    outcome: 'found',
    invariant: 'purse.planted',
    scenarios: 40,
    uneditedFailures: [{ target: 'services/purse', fingerprint: 'known' }],
  });
  expect(rounds).toEqual([
    'services/purse without nothing',
    'services/purse without known',
  ]);
});

test('a defect behind such a failure survived, and the failure is named', async () => {
  const { result, rounds } = await measured([
    { name: 'known', at: 3, doubt: ANYWAY },
  ]);
  expect(result).toMatchObject({
    outcome: 'survived',
    invariant: null,
    scenarios: 800,
    uneditedFailures: [{ fingerprint: 'known', message: 'known is broken' }],
  });
  expect(rounds).toEqual([
    'services/purse without nothing',
    'services/purse without known',
    'services/wallet without known',
  ]);
});

test('a failure that is neither proven nor known without the edit is never counted as found', async () => {
  const why = 'without the edit the recording fails-differently';
  const unclear = await measured([
    { name: 'unclear', at: 3, doubt: { happensAnyway: false, why } },
  ]);
  expect(unclear.result).toMatchObject({ outcome: 'unrelated', detail: why });
  expect(unclear.rounds).toHaveLength(1);
  const endless = await measured(
    Array.from({ length: 9 }, (_, index) => ({
      name: `known-${String(index)}`,
      at: 3,
      doubt: ANYWAY,
    }))
  );
  expect(endless.result.outcome).toBe('unrelated');
  expect(endless.rounds).toHaveLength(8);
});
