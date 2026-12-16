import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ActiveSpace } from './active-space';
import { useReopenLostHostSession } from './reopen-lost-host-session';
import { SpaceDetailInitialLoading } from './space-detail-initial-loading';
import { SpaceDetailPhases } from './space-detail-phases';
import { SpaceManagementProvider } from './space-management-context';
import { ReachableSpace } from './space-reachability';
import { SpaceRoomProvider } from './space-room-context';
import { useSpaceRouteId } from './space-routes';
import { SpacesNavProvider } from './spaces-nav-context';
import { useSpaceByLink } from './use-space-by-link';

const SpaceStoppedScreen = deferredComponent(
  () => import('./space-stopped-screen'),
  'SpaceStoppedScreen',
  { fallback: () => <SpaceDetailInitialLoading spaceId="" /> }
);

const SpaceJoinPrompt = deferredComponent(
  () => import('./space-join-prompt'),
  'SpaceJoinPrompt',
  { fallback: () => <SpaceDetailInitialLoading spaceId="" /> }
);

/** Route entry point — reads `id` from the route and dispatches to atoms. */
export function SpaceDetailScreen(): JSX.Element {
  const spaceId = useSpaceRouteId();

  return (
    <SpacesNavProvider>
      <SpaceManagementProvider spaceId={spaceId()}>
        <Show
          when={spaceId()}
          keyed
          fallback={<SpaceDetailInitialLoading spaceId="" />}
        >
          {(id) => (
            <SpaceRoomProvider spaceId={id}>
              <SpaceDetailBody spaceId={id} />
            </SpaceRoomProvider>
          )}
        </Show>
      </SpaceManagementProvider>
    </SpacesNavProvider>
  );
}

function SpaceDetailBody(props: { readonly spaceId: string }): JSX.Element {
  const linkAnswered = useSpaceByLink(() => props.spaceId);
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
          linkAnswered={linkAnswered()}
        />
      }
    />
  );
}
