import { deferredComponent } from '@platform/async-client/deferred-component';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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
  return (
    <Show when={game() !== null}>
      <DeferredReturnToActiveGame />
    </Show>
  );
}
