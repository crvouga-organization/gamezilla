import { expect, expectTypeOf, test } from 'bun:test';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { MISERE_TALLY_GAME } from './misere-tally-game';

test('a board is given the position, never a viewer; rules decide with no actor', () => {
  expectTypeOf<GameBoardProps>().not.toHaveProperty('viewer');
  expectTypeOf<[string, 'black']>().not.toExtend<
    Parameters<GameRules['legal']>
  >();
});

const SYSTEM = gameSystem('misere-tally-private', [MISERE_TALLY_GAME]);

test('both sides and a watcher are shown the one position', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(establishGameSession, 'misere-tally', {
    watchers: ['carol'],
    moves: ['two'],
  });
  const positions: (string | undefined)[] = [];
  for (const person of ['alice', 'bob', 'carol'])
    positions.push((await s.read(readGameSessionScreen, person))?.position);
  expect(positions).toEqual([
    'misere-tally:2b',
    'misere-tally:2b',
    'misere-tally:2b',
  ]);
}, 120_000);
