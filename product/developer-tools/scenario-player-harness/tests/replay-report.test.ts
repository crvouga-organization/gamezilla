import { expect, test } from 'bun:test';
import { scenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import { replayed } from '../src/replay-report';
import type { RequestedReplay } from '../src/replay-request';
import { readReplayed } from '../src/replay-request';
import { dice, LOADED_DICE } from './dice-target';

const TARGETS = [LOADED_DICE];
const UNLIMITED = () => null;

function rolled(
  shown: number | string,
  fingerprint: string | null = null
): RequestedReplay {
  return {
    key: 'roll',
    fidelity: null,
    replay: scenarioReplay(
      {
        target: 'test/dice',
        fidelity: 'in-process',
        seed: 0,
        input: shown,
        network: null,
        steps: [],
        decisions: null,
      },
      fingerprint
    ),
  };
}

test('a replay says whether the recorded failure is still there', async () => {
  const failing = await replayed(rolled(7), TARGETS, UNLIMITED);
  const fingerprint = failing.outcome?.failure?.fingerprint ?? 'none';
  expect(failing.verdict).toBe('fails-as-recorded');
  expect(failing.text).toContain(
    'fails-as-recorded: dice.in-range: the die shows 7'
  );
  expect(
    await replayed(rolled(8, fingerprint), TARGETS, UNLIMITED)
  ).toMatchObject({
    verdict: 'fails-as-recorded',
  });
  expect(
    await replayed(rolled(7, 'another'), TARGETS, UNLIMITED)
  ).toMatchObject({
    verdict: 'fails-differently',
  });
  expect(
    await replayed(rolled(6, fingerprint), TARGETS, UNLIMITED)
  ).toMatchObject({
    verdict: 'passes',
  });
  expect(readReplayed(JSON.parse(JSON.stringify([failing])))).toEqual([
    failing,
  ]);
});

test('a failure that only a process already in use shows is not a pass', async () => {
  let rolls = 0;
  const fairAtFirst = dice((shown) => {
    rolls += 1;
    return rolls > 1 && shown > 5;
  });
  expect(await replayed(rolled(6), [fairAtFirst], UNLIMITED)).toMatchObject({
    verdict: 'fails-as-recorded',
  });
  expect(rolls).toBe(2);
});

test.each<[string, RequestedReplay, string]>([
  ['an unknown target', rolled(7), 'no target is named test/dice'],
  [
    'another format',
    { ...rolled(7), replay: { schema: 'something-else' } },
    'unknown schema something-else',
  ],
])('%s is incompatible, never a pass', async (_what, request, detail) => {
  const result = await replayed(request, [], UNLIMITED);
  expect(result.verdict).toBe('incompatible');
  expect(result.detail).toContain(detail);
});

test('input this target no longer accepts is incompatible', async () => {
  expect(await replayed(rolled('seven'), TARGETS, UNLIMITED)).toMatchObject({
    verdict: 'incompatible',
  });
});

test('a fidelity the target does not have is unsupported', async () => {
  expect(
    await replayed({ ...rolled(7), fidelity: 'localhost' }, TARGETS, UNLIMITED)
  ).toMatchObject({ verdict: 'unsupported', outcome: null });
});

test('unavailable observations survive a round trip through the player', async () => {
  const unsupported = { 'dice.in-range': 'runtime lacks trace' };
  const result = await replayed(
    rolled(4),
    [
      {
        ...LOADED_DICE,
        play: async (...args) => ({
          ...(await LOADED_DICE.play(...args)),
          unsupported,
        }),
      },
    ],
    UNLIMITED
  );
  expect(result.verdict).toBe('unsupported');
  expect(
    readReplayed(JSON.parse(JSON.stringify([result])))[0]?.outcome?.unsupported
  ).toEqual(unsupported);
});
