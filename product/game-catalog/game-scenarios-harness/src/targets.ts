import type {
  HarnessGame,
  TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import {
  isSimulationHarnessGame,
  isTurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { assert } from '@platform/assert-shared/singleton';
import { CHESS_BOARD_TARGET } from '@product/chess-board-harness/chess-board';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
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
