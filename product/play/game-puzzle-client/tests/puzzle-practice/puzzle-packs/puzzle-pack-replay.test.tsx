import { afterEach, test } from 'bun:test';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { cleanup } from '@solidjs/testing-library';
import { verifyHistory, verifyReplay } from './puzzle-pack-replay-fixture';

afterEach(cleanup);

const game: PuzzlePacks = {
  rulesVersion: 1,
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};
test('history filters the current board independently of saved pack credit', () => {
  verifyHistory('counting', game, {
    definition: 'one',
    initial: 'start',
    solved: 'done',
  });
});
test('Play again routes once to the new attempt when its position is available', async () => {
  await verifyReplay('counting', game, 'start', 'done');
});
