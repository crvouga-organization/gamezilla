import { expect, test } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
} from '@product/game-session-harness/game-history-actions';
import {
  goBackInGame,
  offeredGameChoices,
  openGameChoice,
  showsGameScreen,
} from '@product/game-session-harness/game-navigation';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { COUNTING_RACE_GAME, COUNTING_RACE_RULES } from './counting-race-game';

const RACE_SYSTEM = gameSystem('counting-race', [COUNTING_RACE_GAME]);

test('a replay from space actions shows the same moves as saved race history', () => {
  const actions = ['advance', 'leap', 'hop'];
  const end = COUNTING_RACE_RULES.replay(actions, actions.length);
  const turns = COUNTING_RACE_RULES.moves(end, '', actions);
  expect(turns).toHaveLength(3);
  expect(turns).toEqual(COUNTING_RACE_RULES.moves(end, '1 3 6', []));
  expect(turns.at(-1)?.after).toBe(end);
});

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
    'puzzle-modes',
  ]);
  await s.apply(openGameChoice, 'alice', 'puzzle-modes');
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameChoice('puzzle-sprint')).expect.visible();
  await ui.get(Handles.gameChoice('puzzle-survival')).expect.visible();
  await ui.get(Handles.gameChoice('puzzle-daily')).expect.hidden();
}, 120_000);
