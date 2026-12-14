import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { ReturnToSpace } from './return-to-space';
import { resolveMiniplayerMode } from './space-miniplayer-layout';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useSpaceMiniplayerVisibleSpaceIds } from './use-space-miniplayer-visible-space-ids';

const ActiveSpaces = deferredComponent(
  () => import('./active-spaces'),
  'ActiveSpaces',
  { fallback: () => null }
);

export function SpaceMiniplayer(): JSX.Element {
  const { paintReady } = useSyncEngine();
  const visibleSpaceIds = useSpaceMiniplayerVisibleSpaceIds();
  const spaceIds = createMemo(() => (paintReady() ? visibleSpaceIds() : []));
  const requestStopSpace = useRequestStopSpace();
  const requestLeaveSpace = useRequestLeaveSpace();
  const mode = createMemo(() => resolveMiniplayerMode(spaceIds()));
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
