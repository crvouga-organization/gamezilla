import { expect, test } from 'bun:test';
import {
  MULTIPLAYER_NOTICE_NAMESPACE,
  MULTIPLAYER_RESULT_NOTICE,
} from '@libs/game-matchmaking-shared-ts/multiplayer-notices';
import { registerMultiplayerNoticeActions } from '@libs/game-session-server-ts/multiplayer-notices-consumer';
import { dispatchNotificationAction } from '@libs/notifications-server-ts/action-registry';
import { rowToNotification } from '@libs/notifications-shared-ts/row-mapper';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

const STAMP = '2026-12-09T00:00:00.000Z';

const untouchedDb: SqlClient = {
  connect: async () => undefined,
  disconnect: async () => undefined,
  query: async () => {
    throw new Error('a refused action reads nothing');
  },
  run: async () => {
    throw new Error('a refused action writes nothing');
  },
  prepare: () => {
    throw new Error('a refused action prepares nothing');
  },
  transaction: async () => {
    throw new Error('a refused action opens no transaction');
  },
};

test('refusing an unknown multiplayer notice action never repeats the caller-supplied action id', async () => {
  registerMultiplayerNoticeActions();
  const interaction = rowToNotification({
    id: 'n-res-2',
    user_id: 'alice',
    source_namespace: MULTIPLAYER_NOTICE_NAMESPACE,
    source_type: MULTIPLAYER_RESULT_NOTICE,
    source_id: 'game-1',
    category: 'informational',
    priority: 10,
    group_key: 'chess:multiplayer-results',
    title: 'Result',
    subtitle: null,
    body: null,
    icon_key: null,
    avatar_fallback_label: null,
    avatar_config: null,
    deep_link_path: null,
    deep_link_params: null,
    actions: JSON.stringify([]),
    payload: JSON.stringify({ gameId: 'game-1' }),
    expires_at: null,
    read_at: null,
    archived_at: null,
    dismissed_at: null,
    active: true,
    created_at: STAMP,
    updated_at: STAMP,
  });
  const refusal = await dispatchNotificationAction({
    db: untouchedDb,
    actorId: 'alice',
    deviceId: 'phone',
    interaction,
    actionId: 'zqalice-private-text',
    clock: { now: () => 2_000 },
    createId: () => 'id-3',
  }).catch((error: unknown) => error);
  expect(refusal).toMatchObject({ code: 'NOTIFICATIONS_UNKNOWN_ACTION' });
  expect(refusal instanceof Error ? refusal.message : '').not.toContain(
    'zqalice'
  );
});
