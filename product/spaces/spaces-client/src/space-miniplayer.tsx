import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { usePathname } from '@platform/ui-semantic-client/semantic-navigation';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { useReportLiveSpaces } from './space-dock-reservation';
import { resolveMiniplayerMode } from './space-miniplayer-layout';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useSpaceMiniplayerReading } from './use-space-miniplayer-visible-space-ids';

const ReturnToSpace = deferredComponent(
  () => import('./return-to-space'),
  'ReturnToSpace',
  { fallback: () => null, optional: true }
);

const ActiveSpaces = deferredComponent(
  () => import('./active-spaces'),
  'ActiveSpaces',
  { fallback: () => null, optional: true }
);

export function SpaceMiniplayer(): JSX.Element {
  const pathname = usePathname();
  const { paintReady } = useSyncEngine();
  const dbReady = useLocalDbReady();
  const reading = useSpaceMiniplayerReading();
  const reportLiveSpaces = useReportLiveSpaces();
  const spaceIds = createMemo(() =>
    paintReady() && dbReady() ? reading.spaceIds() : []
  );
  createSteadyEffect(
    () =>
      paintReady() && dbReady() && reading.answered()
        ? spaceIds().length
        : undefined,
    (count) => {
      if (count !== undefined) reportLiveSpaces(count);
    }
  );
  const requestStopSpace = useRequestStopSpace();
  const requestLeaveSpace = useRequestLeaveSpace();
  const mode = createMemo(() =>
    resolveMiniplayerMode(spaceIds(), { pathname: pathname() })
  );
  const single = createMemo(() => {
    const current = mode();
    return current.mode === 'single' ? current.primarySpaceId : null;
  });

  return (
    <Show when={mode().mode !== 'hidden'}>
      <Show
        when={single()}
        keyed
        fallback={
          <ActiveSpaces
            spaceIds={spaceIds()}
            requestStopSpace={requestStopSpace}
            requestLeaveSpace={requestLeaveSpace}
          />
        }
      >
        {(spaceId) => <ReturnToSpace spaceId={spaceId} />}
      </Show>
    </Show>
  );
}
