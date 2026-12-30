import { expect, test } from 'bun:test';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { preparedErrorToThrow } from '../src/prepare-game-command';

test('prepared room error is replayed while the game is still ongoing', () => {
  const error = new MutationError(
    'CHESS_NO_DRAW_OFFER',
    'No multiplayer draw offer is waiting.'
  );
  expect(preparedErrorToThrow({ outcome: 'ongoing' }, error)).toBe(error);
});

test('stale prepared room error is discarded once the game has ended', () => {
  const error = new MutationError(
    'CHESS_NO_DRAW_OFFER',
    'No multiplayer draw offer is waiting.'
  );
  expect(preparedErrorToThrow({ outcome: 'draw' }, error)).toBeNull();
  expect(preparedErrorToThrow({ outcome: 'white' }, error)).toBeNull();
  expect(preparedErrorToThrow({ outcome: 'aborted' }, error)).toBeNull();
});
