import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  computerPlays,
  standInSides,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { multiplayerView } from './multiplayer-reads';
import { present } from './present-value';

export function seatOf(game: MultiplayerGame, owner: string): MultiplayerSide {
  return present(multiplayerSideOf(game, owner), `the seat of ${owner}`);
}

export function computerHolds(game: MultiplayerGame, owner: string): boolean {
  return computerPlays(game, owner);
}

export function everyoneHoldsTheirSeat(game: MultiplayerGame): boolean {
  return standInSides(game).length === 0;
}

export function onlySeatLeft(game: MultiplayerGame): MultiplayerSide {
  const left = standInSides(game);
  if (left.length > 1) throw new Error(`several seats left: ${left.join()}`);
  return present(left[0], 'the seat a computer player holds');
}

export function ratingChanges(
  game: MultiplayerGame
): readonly { readonly side: MultiplayerSide; readonly change: number }[] {
  return multiplayerSides(game).map((side) => ({
    side,
    change: present(game[`${side}_rating_diff`], `the change of ${side}`),
  }));
}

export async function seeksOpponent(
  s: ProductHarness,
  person: string
): Promise<boolean> {
  return (await multiplayerView(s, person)).search?.standing === 'waiting';
}
