import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import * as z from 'zod';
import { pushAddress } from './push-address';

export function withoutPushAddress(now: string): Sql {
  return sql`deleted_at = ${now}, updated_at = ${now}, endpoint = NULL,
    message_key = NULL, message_secret = NULL, server_key = NULL, quiet_zone = NULL`;
}

export async function forgetPushEndpoint(
  tx: Pick<MutationDb, 'run'>,
  endpoint: string,
  now: string
): Promise<void> {
  await tx.run(sql`
    UPDATE notifications_push_devices
       SET updated_at = ${now}, endpoint = NULL, message_key = NULL,
           message_secret = NULL, server_key = NULL
     WHERE endpoint = ${endpoint}`);
}

async function isTurnedOn(
  tx: Pick<MutationDb, 'query'>,
  env: Pick<MutationEnv, 'deviceId' | 'actorId'>
): Promise<boolean> {
  const rows = await tx.query(sql<{ id: string }>`
    SELECT id FROM notifications_push_devices
     WHERE device_id = ${env.deviceId} AND user_id = ${env.actorId}
       AND deleted_at IS NULL`);
  return rows.length > 0;
}

export const turnOnPush = defineMutation({
  name: 'turnOnPush',
  args: pushAddress.extend({ renewal: z.boolean() }),
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { renewal, ...address }) {
    if (renewal && !(await isTurnedOn(tx, env))) return;
    const now = env.now().toISOString();
    await tx.run(sql`
      UPDATE notifications_push_devices SET ${withoutPushAddress(now)}
       WHERE endpoint = ${address.endpoint} AND device_id <> ${env.deviceId}`);
    await tx.run(sql`
      INSERT INTO notifications_push_devices (
        user_id, device_id, endpoint, message_key, message_secret, server_key
      )
      VALUES (
        ${env.actorId}, ${env.deviceId}, ${address.endpoint},
        ${address.messageKey}, ${address.messageSecret}, ${address.serverKey}
      )
      ON CONFLICT (device_id) DO UPDATE SET
        updated_at = excluded.updated_at,
        deleted_at = NULL,
        quiet_zone = CASE WHEN notifications_push_devices.user_id = excluded.user_id
                          THEN notifications_push_devices.quiet_zone ELSE NULL END,
        user_id = excluded.user_id,
        endpoint = excluded.endpoint,
        message_key = excluded.message_key,
        message_secret = excluded.message_secret,
        server_key = excluded.server_key`);
  },
});

export const turnOffPush = defineMutation({
  name: 'turnOffPush',
  args: z.object({ everywhere: z.boolean().optional() }),
  async run({ tx, env }, { everywhere }) {
    if (everywhere) {
      await tx.run(sql`
        UPDATE notifications_push_devices SET ${withoutPushAddress(env.now().toISOString())}
         WHERE user_id = ${env.actorId} AND deleted_at IS NULL`);
      return;
    }
    await tx.run(sql`
      UPDATE notifications_push_devices SET ${withoutPushAddress(env.now().toISOString())}
       WHERE device_id = ${env.deviceId} AND user_id = ${env.actorId}`);
  },
});

export const setPushQuietHours = defineMutation({
  name: 'setPushQuietHours',
  args: z.object({ zone: z.string().min(1).max(96).nullable() }),
  pendingUx: 'pending',
  requiresOnline: true,
  async run({ tx, env }, { zone }) {
    await tx.run(sql`
      UPDATE notifications_push_devices
         SET quiet_zone = ${zone}, updated_at = ${env.now().toISOString()}
       WHERE device_id = ${env.deviceId} AND user_id = ${env.actorId}
         AND deleted_at IS NULL`);
  },
});

export const PUSH_MUTATIONS = [
  turnOnPush,
  turnOffPush,
  setPushQuietHours,
] as const;
