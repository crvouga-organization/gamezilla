import { createSteadyEffect } from '@platform/clock-client/steady';
import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal } from 'solid-js';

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
  createSteadyEffect(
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
