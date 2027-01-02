import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import {
  type SpaceTabItem,
  SpaceTabStrip,
} from '@product/collab-ui-client/space-directory';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, mapArray } from 'solid-js';
import { useRequestLeaveSpace } from './leave-space-modal-provider';
import { closeSpaceDetail, openSpaceDetail } from './space-routes';
import { useRequestStopSpace } from './stop-space-modal-provider';
import { useOpenSpacePresence } from './use-open-space-presence';
import { useOpenSpaceSessionIds } from './use-open-space-session-ids';
import { useSpaceCan } from './use-space-can';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useStartSpace } from './use-start-space';

function useSpaceTabEntries(
  tabIds: Accessor<readonly string[]>,
  currentSpaceId: () => string
) {
  return mapArray(tabIds, (spaceId) => {
    const title = useSpaceDisplayTitle(() => spaceId);
    const presence = useOpenSpacePresence(() => spaceId);
    const canStop = useSpaceCan(() => spaceId, PERMISSION.spacesStop);
    const canLeave = useSpaceCan(() => spaceId, PERMISSION.spacesLeave);
    return {
      spaceId,
      get title() {
        return title() || spaceId;
      },
      get active() {
        return currentSpaceId() === spaceId;
      },
      get realtime() {
        return presence.live();
      },
      get controlState() {
        return presence.controlState();
      },
      get canClose() {
        return canStop() || canLeave();
      },
      get isHost() {
        return canStop();
      },
    };
  });
}

export function ConnectedSpaceTabStrip(props: {
  readonly currentSpaceId: string;
}): JSX.Element {
  const router = useOptionalRouter();
  const sessions = useOpenSpaceSessionIds();
  const requestStopSpace = useRequestStopSpace();
  const requestLeaveSpace = useRequestLeaveSpace();
  const startSpace = useStartSpace();

  const tabIds = createMemo(() => {
    const ids = sessions.spaceIds();
    return ids.includes(props.currentSpaceId)
      ? ids
      : [props.currentSpaceId, ...ids];
  });
  const tabs = useSpaceTabEntries(tabIds, () => props.currentSpaceId);
  const items = createMemo<readonly SpaceTabItem[]>(() =>
    tabs().map((tab) => ({
      spaceId: tab.spaceId,
      title: tab.title,
      active: tab.active,
      realtime: tab.realtime,
      controlState: tab.controlState,
      canClose: tab.canClose,
    }))
  );

  const onClose = (spaceId: string): void => {
    const entry = tabs().find((tab) => tab.spaceId === spaceId);
    const options =
      spaceId === props.currentSpaceId
        ? {
            onSuccess: () => {
              const remaining = tabIds().find((id) => id !== spaceId);
              if (router === undefined) return;
              if (remaining !== undefined) openSpaceDetail(router, remaining);
              else closeSpaceDetail(router);
            },
          }
        : undefined;
    if (entry?.isHost === true) requestStopSpace(spaceId, options);
    else requestLeaveSpace(spaceId, options);
  };

  return (
    <SpaceTabStrip
      tabs={items()}
      onSelect={(spaceId) => {
        if (spaceId !== props.currentSpaceId && router !== undefined) {
          openSpaceDetail(router, spaceId);
        }
      }}
      onClose={onClose}
      onNewTab={() => {
        void startSpace().then((result) => {
          if (result.kind === 'created' && router !== undefined) {
            openSpaceDetail(router, result.spaceId);
          }
        });
      }}
      onShowOverview={() => {
        if (router !== undefined) closeSpaceDetail(router);
      }}
    />
  );
}
