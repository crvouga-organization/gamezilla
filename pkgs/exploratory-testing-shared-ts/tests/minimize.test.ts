import { expect, test } from 'bun:test';
import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { minimize } from '@pkgs/exploratory-testing-shared-ts/minimize';
import {
  keepingSteps,
  withoutOverlap,
} from '@pkgs/exploratory-testing-shared-ts/step-removal';
import { tallyTarget } from './shared-tally-target';

const TARGET = tallyTarget('forgets-receipts-on-restart');
const NOISY: Scenario = {
  target: TARGET.id,
  fidelity: 'in-process',
  seed: 5,
  input: null,
  network: null,
  steps: [
    { action: 'add', args: ['guest', 3] },
    { action: 'elapse', args: [40] },
    {
      action: 'together',
      args: [
        [
          { action: 'add', args: ['bob', 3] },
          { action: 'add', args: ['guest', 2] },
        ],
      ],
    },
    { action: 'elapse', args: [5] },
    { action: 'leave', args: ['ann'] },
    { action: 'restartServer', args: [] },
    { action: 'elapse', args: [900] },
    { action: 'add', args: ['bob', 2] },
  ],
  decisions: {
    schedule: { rest: 'first', picks: [] },
    network: {
      rest: 'reliable',
      picks: [{ link: 'server>bob', nth: 0, deliveries: [] }],
    },
  },
};

async function failingOutcome(): Promise<ScenarioOutcome> {
  const outcome = await replayScenario(TARGET, NOISY, null);
  expect(outcome.failure?.invariant).toBe('tally.counts-once');
  return outcome;
}

function reduce(outcome: ScenarioOutcome, maxReplays: number) {
  return minimize({
    target: TARGET,
    outcome,
    maxReplays,
    now: () => 0,
    deadlineMs: Number.POSITIVE_INFINITY,
    limits: null,
  });
}

test('one lost receipt and one restart are all that is left', async () => {
  const outcome = await failingOutcome();
  const smallest = await reduce(outcome, 500);
  const { scenario, failure } = smallest.outcome;
  expect(failure?.fingerprint).toBe(outcome.failure?.fingerprint ?? '');
  expect(smallest.exhausted).toBe(false);
  expect(scenario.steps).toEqual([
    { action: 'add', args: ['bob', 1] },
    { action: 'restartServer', args: [] },
  ]);
  expect(scenario.decisions?.network?.picks).toEqual([
    { link: 'server>bob', nth: 0, deliveries: [] },
  ]);
});

test('a spent budget is reported and still leaves a failing case', async () => {
  const outcome = await failingOutcome();
  const smallest = await reduce(outcome, 3);
  expect(smallest).toMatchObject({ replays: 3, exhausted: true });
  expect(smallest.outcome.failure?.fingerprint).toBe(
    outcome.failure?.fingerprint ?? ''
  );
});

test('a pinned loss follows its message when an earlier step goes', async () => {
  const outcome = await replayScenario(
    TARGET,
    {
      ...NOISY,
      steps: [
        { action: 'add', args: ['ann', 1] },
        { action: 'elapse', args: [40] },
        { action: 'add', args: ['bob', 1] },
        { action: 'restartServer', args: [] },
        { action: 'elapse', args: [900] },
      ],
      decisions: {
        network: {
          rest: 'reliable',
          picks: [{ link: 'server>bob', nth: 1, deliveries: [] }],
        },
      },
    },
    null
  );
  expect(outcome.failure?.invariant).toBe('tally.counts-once');
  const picksKeeping = (...kept: readonly number[]) =>
    keepingSteps(outcome, kept).map(
      ({ decisions }) => decisions?.network?.picks
    );
  const pick = { link: 'server>bob', nth: 1, deliveries: [] };
  expect(picksKeeping(2, 3, 4)).toEqual([[{ ...pick, nth: 0 }], [pick]]);
  expect(picksKeeping(0, 1, 2)).toEqual([[pick], [pick]]);
  expect(picksKeeping(0, 1, 3)).toEqual([[], [pick]]);
});

test('overlapping steps are also tried one after the other', () => {
  const [flat, ...rest] = withoutOverlap(NOISY);
  expect(flat?.steps.map(({ action }) => action)).toEqual([
    'add',
    'elapse',
    'add',
    'add',
    'elapse',
    'leave',
    'restartServer',
    'elapse',
    'add',
  ]);
  expect(rest).toHaveLength(1);
  expect(withoutOverlap(flat ?? NOISY)).toEqual([]);
});
