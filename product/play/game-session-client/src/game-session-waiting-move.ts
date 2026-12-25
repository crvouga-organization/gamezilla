import type { GameSessionChoice } from '@libs/game-session-shared-ts/game-session-choice';
import {
  type GameSession,
  gameSessionPersonSide,
} from '@libs/game-session-shared-ts/game-session-state';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

export function gameSessionChoiceWaits(
  game: GameSession | null,
  choice: Pick<GameSessionChoice, 'operation'>,
  rules: TurnGames,
  actor: string
): boolean {
  return (
    choice.operation === 'move' &&
    game !== null &&
    game.status === 'active' &&
    gameSessionPersonSide(game, actor) !== null &&
    (rules.forPosition(game.fen).setup !== undefined ||
      rules.turnsForPosition(game.fen)?.hands !== undefined) &&
    game.sides.some((side) => game[side].kind === 'bot')
  );
}
