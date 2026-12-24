import { playMultiplayerMove } from '@product/chess-root-harness/chess-multiplayer-board';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import {
  acceptedMoves,
  matchedGameOf,
  pairMatchedGame,
  rememberBoardBeforeMove,
  resignedBySecond,
} from '@product/game-matchmaking-harness/matched-game-world';
import { openMatchedGame } from '@product/game-matchmaking-harness/opponent-seeking';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { multiplayerPeople } from './multiplayer-people';

export function givenGame(
  w: HarnessWorld,
  white = 'alice',
  black = 'bob',
  timeControl = '5+0'
) {
  return pairMatchedGame(w, {
    people: multiplayerPeople,
    first: white,
    second: black,
    timeControl,
  });
}

export async function playOnOwnBoard(
  w: HarnessWorld,
  actor: string,
  uci: string
) {
  const game = await matchedGameOf(w, actor);
  rememberBoardBeforeMove(w, game);
  await w.s.apply(playMultiplayerMove, actor, {
    gameId: game.id,
    revision: game.revision,
    uci,
    requestId: `move-${game.id}-${actor}-${String(game.revision)}-${uci}`,
  });
}

export async function givenBegunGame(
  w: HarnessWorld,
  white = 'alice',
  black = 'bob',
  timeControl = '5+0'
) {
  await givenGame(w, white, black, timeControl);
  await acceptedMoves(w, ['e2e4', 'e7e5']);
}

export async function givenOverGame(
  w: HarnessWorld,
  white = 'alice',
  black = 'bob',
  timeControl = '5+0'
) {
  await givenBegunGame(w, white, black, timeControl);
  await watchOwnGame(w, [white, black]);
  return resignedBySecond(w);
}

export async function watchOwnGame(
  w: HarnessWorld,
  players: readonly string[]
) {
  for (const player of players)
    await w.s.apply(openMatchedGame, player, CHESS_GAME_ID);
}
