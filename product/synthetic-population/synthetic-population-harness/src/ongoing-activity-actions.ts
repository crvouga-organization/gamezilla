import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { carryOnSyntheticUsers } from './live-synthetic-users';
import { playSyntheticCurrentGame } from './play-current-game';
import { syntheticBoardOf } from './synthetic-user-reads';

const AFTER_GAME_MS = 30_000;

export const continueSyntheticActivity = scenarioAction({
  name: 'continueSyntheticActivity',
  act: async (s) => {
    const board = await syntheticBoardOf(s, 'Cedar');
    if (board.gameId === null || board.outcome === 'ongoing') {
      await playSyntheticCurrentGame(s, () => undefined);
      return;
    }
    await carryOnSyntheticUsers(s, {
      maxMs: AFTER_GAME_MS,
      only: (member) => member.actor === 'cedar',
    });
  },
});

export const syntheticUsersCarryOn = scenarioAction({
  name: 'syntheticUsersCarryOn',
  act: async (s, ms: number) => {
    await carryOnSyntheticUsers(s, { maxMs: ms });
  },
});
