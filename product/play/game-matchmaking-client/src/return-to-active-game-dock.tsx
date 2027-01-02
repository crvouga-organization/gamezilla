import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { holdActivity } from '@product/app-env-client/activity-hold';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useSearchRecovery } from './use-search-admission';
import { useUnfinishedGame } from './use-unfinished-game';

const DeferredReturnToActiveGame = deferredComponent(
  () => import('./return-to-game-offer'),
  'ReturnToActiveGame',
  { fallback: () => null }
);

export function SearchRecovery(): JSX.Element {
  useSearchRecovery();
  return null;
}

export function ReturnToActiveGameDock(): JSX.Element {
  const { game } = useUnfinishedGame();
  const isLive = createMemo(() => {
    const unfinished = game();
    return (
      unfinished?.kind === 'custom' ||
      (unfinished?.kind === 'matched' && unfinished.live !== undefined)
    );
  });
  createSteadyEffect(isLive, (live) => (live ? holdActivity() : undefined));
  return (
    <Show when={game() !== null}>
      <DeferredReturnToActiveGame />
    </Show>
  );
}
