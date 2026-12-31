import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { ServerNeedSinkProvider } from '@product/app-env-client/server-need';
import { SpaceDoorbellProvider } from '@product/space-doorbell-client/space-doorbell-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { ActiveSpace } from './active-space';
import {
  useOptionalLocalSoloSpaces,
  usePromoteSoloSpace,
} from './local-solo-spaces';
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

function SpaceDetailWithSoloPromotion(props: {
  readonly spaceId: string;
}): JSX.Element {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const promote = usePromoteSoloSpace();
  const isLocal = createMemo(
    () => localSoloSpaces?.isLocal(props.spaceId) ?? false
  );
  const isActiveLocal = createMemo(
    () => localSoloSpaces?.isActiveLocal(props.spaceId) ?? false
  );
  createSteadyEffect(
    () => localSoloSpaces?.isSharing(props.spaceId) ?? false,
    (wasInterrupted) => {
      if (wasInterrupted)
        void promote(props.spaceId, 'share-again').catch(() => undefined);
    }
  );
  const visitorDemand = createMemo(() => {
    if (!isActiveLocal()) return undefined;
    const demand = createServerDemand();
    demand.onNeeded((reason) => {
      void promote(props.spaceId, reason).catch(() => undefined);
    });
    return demand;
  });
  return (
    <ServerNeedSinkProvider
      onNeed={(reason) => {
        if (untrack(() => localSoloSpaces?.isActiveLocal(props.spaceId))) {
          void promote(props.spaceId, reason).catch(() => undefined);
        }
      }}
    >
      <SpaceDoorbellProvider
        spaceId={props.spaceId}
        demand={visitorDemand()}
        includeIdleTimeout={!isLocal()}
      >
        <SpaceDetailBody spaceId={props.spaceId} />
      </SpaceDoorbellProvider>
    </ServerNeedSinkProvider>
  );
}

/** Route entry point — reads `id` from the route and dispatches to atoms. */
export function SpaceDetailScreen(): JSX.Element {
  const spaceId = useSpaceRouteId();

  return (
    <SpacesNavProvider>
      <SpaceManagementProvider spaceId={spaceId()}>
        <Show when={spaceId()} keyed>
          {(id) => (
            <SpaceRoomProvider spaceId={id}>
              <SpaceDetailWithSoloPromotion spaceId={id} />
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
