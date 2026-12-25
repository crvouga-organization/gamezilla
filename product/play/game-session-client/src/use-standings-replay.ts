import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createEffect, createSignal } from 'solid-js';
import { loadReplays, sessionSource } from './replay-actor';
import type { StandingsProps } from './weekly-route';

export function useStandingsReplay(props: StandingsProps) {
  const rules = useTurnGames();
  const [selection, select] = createSignal<{
    game: GameSession;
    view: StandingsProps['view'];
  }>();
  createEffect(
    () => ({ selected: selection(), view: props.view }),
    ({ selected, view }) => {
      if (!selected || selected.view !== view) return;
      const { game } = selected;
      const source = sessionSource(game);
      return loadReplays(rules.forPosition(game.fen), [source], {
        done: ([moves]) => {
          if (!moves) return;
          const record = props.model.spaceRecord({
            game,
            actions: source.actions,
            moves,
            turnTimes: undefined,
          });
          if (record) props.select(record);
        },
        failed: () => select(undefined),
      });
    }
  );
  return (game: GameSession) => {
    if (game.status === 'completed' || game.status === 'cancelled')
      select({ game, view: props.view });
  };
}
