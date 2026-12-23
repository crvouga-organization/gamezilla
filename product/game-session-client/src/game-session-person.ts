import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@platform/turn-game-client/turn-games-context';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import type { GameSessionFrameModel } from './use-game-session-screen';

export function useBotLevel(props: {
  readonly model: GameSessionFrameModel;
  readonly side: GameSessionSide;
}): () => BotDifficulty | undefined {
  const rules = useTurnGames();
  return () => {
    const game = props.model.current();
    if (game === null) return undefined;
    const levels =
      rules.capability(rules.forPosition(game.fen).id, 'vs-bot')?.bots
        .difficulties ?? [];
    return levels.length > 1 ? game.difficulty[props.side] : undefined;
  };
}
