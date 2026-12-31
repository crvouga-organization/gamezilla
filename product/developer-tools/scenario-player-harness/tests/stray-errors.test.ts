import { expect, test } from 'bun:test';
import { NOTHING_FAILS_UNSEEN } from '@platform/deterministic-scenario-shared/unseen-failures';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { scenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { playReplays } from '../src/play-replays';
import type { RequestedReplay } from '../src/replay-request';
import { withScratchFolder } from '../src/scratch-folder';

const STRAYS: ScenarioGroup = {
  name: 'strays',
  home: 'product/developer-tools/scenario-player-harness/tests/stray-group',
  targets: 'STRAY_TARGETS',
  preloads: scenarioGroup('games').preloads,
};

function performing(...actions: readonly string[]): RequestedReplay {
  return {
    key: actions.join(' '),
    fidelity: null,
    replay: {
      target: 'test/strays',
      fidelity: 'in-process',
      seed: 1,
      input: null,
      network: null,
      steps: actions.map((action) => ({ action, args: [] })),
      decisions: null,
    },
  };
}

test('a player survives errors that nothing handles and blames the scenario they came from', async () => {
  const results = await withScratchFolder((folder) =>
    playReplays(
      [
        performing('forgetAnError'),
        performing('handleAnError'),
        performing('throwInACallback'),
        performing('handleAnError', 'handleAnError'),
        performing('clickThatThrows'),
        performing('handleAnError', 'clickThatThrows', 'handleAnError'),
      ],
      folder,
      () => STRAYS
    )
  );
  expect(
    results.map(({ key, outcome }) => [
      key,
      outcome?.failure?.invariant ?? null,
      outcome?.failure?.message ?? null,
    ])
  ).toEqual([
    ['forgetAnError', NOTHING_FAILS_UNSEEN.id, 'nobody waits for this'],
    ['handleAnError', null, null],
    ['throwInACallback', NOTHING_FAILS_UNSEEN.id, 'the callback gave up'],
    ['handleAnError handleAnError', null, null],
    ['clickThatThrows', NOTHING_FAILS_UNSEEN.id, 'the click handler gave up'],
    [
      'handleAnError clickThatThrows handleAnError',
      NOTHING_FAILS_UNSEEN.id,
      'the click handler gave up',
    ],
  ]);
  expect(results.at(-1)?.outcome?.failure).toMatchObject({
    kind: 'crash',
    phase: 'steps',
    step: 1,
    action: 'clickThatThrows',
  });
}, 60_000);
