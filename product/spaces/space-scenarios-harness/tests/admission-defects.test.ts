import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { replayRegressionCase } from '@platform/regression-testing-harness/regression-replay';
import { spaceMembershipTarget } from '../src/space-membership-target';
import { PRODUCTION_PARTS } from '../src/space-world';

const CASE = 'late-departure-after-failed-rejoin-resigned-a-newer-game';

const corpus = readRegressionCorpus(join(import.meta.dir, '..', 'regressions'));
const regression = corpus.find(({ id }) => id === CASE);

test('a door that never tells the room which seat a member comes back to lets old news end a game', async () => {
  if (regression === undefined) throw new Error(`${CASE} is not in the corpus`);
  const doorSaysNothing = spaceMembershipTarget({
    ...PRODUCTION_PARTS,
    admitted: () => () => Promise.resolve(),
  });
  const { status } = await replayRegressionCase(
    regression,
    [doorSaysNothing],
    null
  );
  expect(status).toBe('returned');
});
