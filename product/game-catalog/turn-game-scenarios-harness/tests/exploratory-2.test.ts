import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { MATCHED_TARGETS, RULES_TARGETS } from '../src/targets';

exploratorySuite(
  RULES_TARGETS.filter((_, index) => index % 4 === 2),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 10 }
);
exploratorySuite(
  MATCHED_TARGETS.filter((_, index) => index % 4 === 0),
  { seed: 'pull-request', batches: 6, scenariosPerBatch: 10 }
);

test('a restored Word Tiles record keeps the pending play in its configured position', async () => {
  const target = present(
    RULES_TARGETS.find(({ id }) => id === 'games/word-tiles/rules'),
    'Word Tiles rules'
  );
  const result = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 9,
      input: { options: [4], start: 0 },
      network: null,
      decisions: null,
      steps: [
        { action: 'race', args: [1, 0] },
        { action: 'replayTruncated', args: [0] },
      ],
    },
    null
  );
  expect(result.timeline.at(-1)?.sites?.['replayTruncated']).toContainEqual(
    expect.objectContaining({
      fired: true,
      args: [0],
    })
  );
  expect(result.failure).toBeNull();
});
