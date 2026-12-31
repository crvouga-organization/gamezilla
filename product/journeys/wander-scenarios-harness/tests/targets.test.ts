import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { anywhereTarget, WANDER_TARGETS } from '../src/targets';

const FILES_ARE_ON_THEIR_WAY = 1;

const A_FILE_GETS_LOST: Scenario = {
  target: 'journeys/anywhere',
  fidelity: 'in-process',
  seed: 1,
  input: { state: 1, game: 0, files: FILES_ARE_ON_THEIR_WAY },
  network: null,
  decisions: null,
  steps: [
    { action: 'openPage', args: ['alice', '/more/about'] },
    { action: 'filesGetLost', args: [] },
    { action: 'openPage', args: ['alice', '/more/statistics'] },
    { action: 'openPage', args: ['bob', '/profile/details'] },
  ],
};

test.each(WANDER_TARGETS.map((target) => [target.id, target] as const))(
  '%s is described completely',
  (_id, target) => {
    expect(catalogProblems(target)).toEqual([]);
  }
);

test('a file that gets lost on its way is fetched again, in every repetition alike', async () => {
  const first = await replayScenario(anywhereTarget(), A_FILE_GETS_LOST, null);
  expect(first.failure).toBeNull();
  const lost = first.timeline.flatMap(
    ({ sites }) => sites?.['filesGetLost']?.filter(({ fired }) => fired) ?? []
  );
  expect(lost.length).toBeGreaterThan(0);
  const again = await replayScenario(anywhereTarget(), A_FILE_GETS_LOST, null);
  expect(again.timeline).toEqual(first.timeline);
});
