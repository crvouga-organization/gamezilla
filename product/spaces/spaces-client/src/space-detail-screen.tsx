import { deferredComponent } from '@platform/async-client/deferred-component';
import { SpaceDoorbellProvider } from '@product/space-doorbell-client/space-doorbell-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ActiveSpace } from './active-space';
import { useReopenLostHostSession } from './reopen-lost-host-session';
import { SpaceDetailPhases } from './space-detail-phases';
import { SpaceManagementProvider } from './space-management-context';
import { ReachableSpace } from './space-reachability';
import { SpaceRoomProvider } from './space-room-context';
import { useSpaceRouteId } from './space-routes';
import { SpaceStoppedScreen } from './space-stopped-screen';
import { SpacesNavProvider } from './spaces-nav-context';
import { useSpaceByLink } from './use-space-by-link';

const SpaceJoinPrompt = deferredComponent(
  () => import('./space-join-prompt'),
  'SpaceJoinPrompt'
);

/** Route entry point — reads `id` from the route and dispatches to atoms. */
export function SpaceDetailScreen(): JSX.Element {
  const spaceId = useSpaceRouteId();

  return (
    <SpacesNavProvider>
      <SpaceManagementProvider spaceId={spaceId()}>
        <Show when={spaceId()} keyed>
          {(id) => (
            <SpaceRoomProvider spaceId={id}>
              <SpaceDoorbellProvider spaceId={id}>
                <SpaceDetailBody spaceId={id} />
              </SpaceDoorbellProvider>
            </SpaceRoomProvider>
          )}
        </Show>
      </SpaceManagementProvider>
    </SpacesNavProvider>
  );
}

function SpaceDetailBody(props: { readonly spaceId: string }): JSX.Element {
  const link = useSpaceByLink(() => props.spaceId);
  const presence = useReopenLostHostSession(() => props.spaceId);

  return (
    <SpaceDetailPhases
      presence={presence()}
      stage={(live) => (
        <ReachableSpace spaceId={props.spaceId}>
          <ActiveSpace spaceId={props.spaceId} live={live()} />
        </ReachableSpace>
      )}
      stopped={<SpaceStoppedScreen spaceId={props.spaceId} />}
      join={
        <SpaceJoinPrompt
          spaceId={props.spaceId}
          linkAnswered={link.answered()}
          askLinkAgain={link.askAgain}
        />
      }
    />
  );
}
