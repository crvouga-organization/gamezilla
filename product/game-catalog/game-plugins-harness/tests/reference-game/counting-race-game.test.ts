import { expect, test } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
} from '@product/game-session-harness/game-history-actions';
import {
  goBackInGame,
  offeredGameChoices,
  showsGameScreen,
} from '@product/game-session-harness/game-navigation';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { COUNTING_RACE_GAME } from './counting-race-game';

const RACE_SYSTEM = gameSystem('counting-race', [COUNTING_RACE_GAME]);

test('a game registered only through the public contracts is offered, played and counted by the shared platform', async () => {
  await using s = await openGameHarness(RACE_SYSTEM);
  await s.apply(establishGameSession, 'counting-race', {
    moves: COUNTING_RACE_GAME.fixtures.firstSideVictory.slice(0, -1),
  });
  await s.apply(makeGameSessionMove, 'alice', 'counting-race', 'advance');
  const finished = (await s.read(gameSessionView, 'alice')).current;
  expect(finished?.status).toBe('completed');
  expect(finished?.outcome).toBe('white wins by finish line');

  await s.apply(openGameHistory, 'alice');
  expect(await s.read(showsGameScreen, 'alice', 'history')).toBe(true);
  const history = await s.read(gameHistoryStatistics, 'alice');
  expect([history.wins, history.losses, history.draws]).toEqual([1, 0, 0]);

  await s.apply(goBackInGame, 'alice');
  expect(await s.read(showsGameScreen, 'alice', 'history')).toBe(false);
  expect(await s.read(offeredGameChoices, 'alice')).toEqual([
    'vs-human',
    'vs-bot',
    'history',
    'puzzle',
    'puzzle-sprint',
    'puzzle-survival',
  ]);
}, 120_000);
