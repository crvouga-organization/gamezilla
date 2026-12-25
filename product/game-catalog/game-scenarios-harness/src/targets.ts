import type {
  HarnessGame,
  TurnHarnessGame,
} from '@libs/game-session-harness-ts/harness-game';
import {
  isSimulationHarnessGame,
  isTurnHarnessGame,
} from '@libs/game-session-harness-ts/harness-game';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { CHESS_BOARD_TARGET } from '@pkgs/chess-board-root-harness-ts/chess-board';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { tableTarget } from './table-target';

function playsInTurns(game: HarnessGame): game is TurnHarnessGame {
  assert.ok(
    isTurnHarnessGame(game) || isSimulationHarnessGame(game),
    `${game.shared.id} is neither a turn game nor a real-time game, so no scenario target plays it`
  );
  return isTurnHarnessGame(game);
}

async function ready(game: TurnHarnessGame): Promise<TurnHarnessGame> {
  await game.shared.turnGame.rules.prepare?.();
  return game;
}

export const TURN_GAMES: readonly TurnHarnessGame[] = await Promise.all(
  HARNESS_GAMES.filter(playsInTurns).map(ready)
);

export const GAME_TARGETS: readonly ScenarioTarget[] = [
  ...TURN_GAMES.map((game) => tableTarget(game)),
  CHESS_BOARD_TARGET,
];
