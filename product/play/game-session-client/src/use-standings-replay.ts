import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createEffect, createSignal, untrack } from 'solid-js';
import { loadReplays, sessionSource } from './replay-actor';
import type { StandingsProps } from './weekly-route';

export function useStandingsReplay(props: StandingsProps) {
  const rules = useTurnGames();
  function request(game: GameSession) {
    return {
      game,
      view: props.view,
      rules: rules.forPosition(game.fen),
      source: sessionSource(game),
    };
  }
  const [selection, select] = createSignal<ReturnType<typeof request>>();
  createEffect(
    () => ({ selected: selection(), view: props.view }),
    ({ selected, view }) => {
      if (!selected || selected.view !== view) return;
      const { game, source } = selected;
      return loadReplays(selected.rules, [source], {
        done: ([moves]) => {
          if (!moves) return;
          untrack(() => {
            const record = props.model.spaceRecord({
              game,
              actions: source.actions,
              moves,
              turnTimes: undefined,
            });
            if (record) props.select(record);
          });
        },
        failed: () => select(undefined),
      });
    }
  );
  return (game: GameSession) => {
    if (game.status === 'completed' || game.status === 'cancelled')
      select(request(game));
  };
}
