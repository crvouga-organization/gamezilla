import { useOptionalVisibilityPort } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  createMappedQuery,
  createQuery,
} from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import type { VisibleTurn } from '@product/app-module-client/device-notices-slot';
import { pushSetup } from '@product/notifications-push-shared/push-setup-query';
import type { Notification } from '@product/notifications-shared/notification';
import { markNotificationRead } from '@product/notifications-shared/notification-mutations';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { clientRowToInteraction } from '@product/notifications-shared/row-mapper';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { useNotificationsShell } from './notifications-provider-registry';

export function unreadTurnOnScreen(
  turn: VisibleTurn,
  items: readonly Notification[]
) {
  return items.find(
    (item) =>
      item.sourceId === turn.gameId &&
      item.payload['revision'] === turn.revision &&
      item.isUnread &&
      !item.pushMuted &&
      item.payload['reminder'] !== true
  );
}

export function ReadVisibleTurn(props: VisibleTurn): null {
  const active = useScreenActive();
  const visibility = useOptionalVisibilityPort();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? false);
  if (visibility)
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  const shell = useNotificationsShell();
  const client = useMutationClient();
  const sync = useSyncEngine();
  const turns = createMappedQuery(
    () => inboxListSql(shell.userId, 'turns'),
    clientRowToInteraction
  );
  const setup = createQuery(pushSetup, () => ({}));
  const notice = createMemo(
    () => {
      if (!active() || !visible() || !sync.status().online) return undefined;
      const devices = queryRegion(
        setup(),
        ({ serverKey, endpoint, otherDevices }) =>
          Boolean(serverKey && (endpoint || otherDevices))
      );
      if (devices.kind !== 'ready' || !devices.values) return undefined;
      return unreadTurnOnScreen(props, turns.rows());
    },
    {
      equals: (a, b) => a?.id === b?.id && a?.createdAt === b?.createdAt,
    }
  );
  createSteadyEffect(notice, (item) => {
    if (!item) return;
    void client
      .mutate(markNotificationRead, {
        notificationId: item.id,
        raisedAt: item.createdAt,
      })
      .catch(() => undefined);
  });
  return null;
}
