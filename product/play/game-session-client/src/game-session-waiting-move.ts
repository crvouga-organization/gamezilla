import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import {
  type GameSession,
  gameSessionPersonSide,
} from '@product/game-session-shared/game-session-state';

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
