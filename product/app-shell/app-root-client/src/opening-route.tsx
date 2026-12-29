import { DeferredFallback } from '@platform/async-client/deferred-component';
import { ScreenQueryOpening } from '@platform/sync-engine-snapshots-client/screen-query-opening';
import {
  OpeningStage,
  useBrowserOpening,
} from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createComponent } from 'solid-js';

const settledOpeningPaths = new Set([
  '/',
  '/search',
  '/notifications',
  '/more',
  '/more/sound',
  '/more/server-status',
  '/more/sync',
  '/more/troubleshooting',
  '/profile',
  '/profile/edit',
  '/profile/friends',
  '/profile/details',
  '/profile/account',
  '/more/billing',
  '/more/usage',
  '/profile/privacy',
  '/profile/privacy/export/:accountId',
  '/space/:id',
]);

export function waitsForOpening(path: string): boolean {
  return settledOpeningPaths.has(path);
}

export function OpeningRoute(props: {
  readonly path: string;
  readonly screen: Component;
}): JSX.Element {
  const opening = useBrowserOpening();
  const timers = opening?.queryTimers() ?? null;
  const render = () => createComponent(props.screen, {});
  if (opening === null || timers === null) return render();
  if (!waitsForOpening(props.path))
    return <OpeningStage>{render()}</OpeningStage>;
  return (
    <ScreenQueryOpening value={opening.queryTimers}>
      <DeferredFallback value={null}>{render()}</DeferredFallback>
    </ScreenQueryOpening>
  );
}
