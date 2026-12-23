import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useHasSpaceRoomSession } from '@libs/spaces-client-ts/space-room-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { isTurnRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { createEffect, createMemo, createSignal } from 'solid-js';

export function useDailyRules(allowed: () => boolean) {
  const game = useContentGame();
  const games = useHasSpaceRoomSession() ? useTurnGames() : undefined;
  const prepare = createMemo(() => {
    if (!allowed()) return undefined;
    const rules = games?.games.find(
      (entry) => entry.rules.id === game.id
    )?.rules;
    return rules && isTurnRules(rules) ? rules.prepare : undefined;
  });
  const [attempt, retry] = createSignal(0);
  const [status, setStatus] = createSignal<'loading' | 'ready' | 'failed'>(
    'loading'
  );
  createEffect(
    () => [prepare(), attempt()] as const,
    ([load]) => {
      if (!load) return;
      let active = true;
      setStatus('loading');
      void load().then(
        () => {
          if (active) setStatus('ready');
        },
        () => {
          if (active) setStatus('failed');
        }
      );
      return () => {
        active = false;
      };
    }
  );
  return {
    status: () => (prepare() ? status() : 'ready'),
    retry: () => retry((n) => n + 1),
  };
}
