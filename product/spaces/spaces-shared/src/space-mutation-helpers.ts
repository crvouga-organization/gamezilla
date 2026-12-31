import { present } from '@platform/assert-shared/present';
import { settleAll } from '@platform/async-shared/settle-all';
import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import {
  resolveSpaceMemberId,
  spaceOpenSessionEntityId,
} from '@product/space-membership-shared/participation-ids';
import { isSpaceHostActor } from '@product/space-membership-shared/space-participation-policy';
import * as z from 'zod';
import { changeSpaceRoomMembership } from './space-withdrawal';

type SpaceHostRow = {
  readonly host_id: string | null;
  readonly host_member_id: string | null;
  readonly host_account_id: string | null;
  readonly stopped_at: string | null;
  readonly ended_at: string | null;
  readonly visibility: string | null;
  readonly deleted_at: string | null;
};

export const spaceIdArgs = z.object({ spaceId: z.string().min(1) });

function spaceActorId(env: MutationEnv): string {
  const id = env.accountId ?? env.actorId;
  if (id.length === 0) {
    throw new MutationError('SPACE_NOT_SIGNED_IN', 'Sign in to manage spaces.');
  }
  return id;
}

export function memberId(env: MutationEnv): string {
  return resolveSpaceMemberId(spaceActorId(env));
}

function isSpaceHostRows(value: unknown): value is SpaceHostRow[] {
  return Array.isArray(value);
}

function readSpaceHostRows(
  tx: MutationDb,
  spaceId: string
): Promise<SpaceHostRow[]> {
  return rememberRead(
    tx,
    `spaces:host:${spaceId}`,
    () =>
      tx.query(sql<SpaceHostRow>`
        SELECT host_id, host_member_id, host_account_id, stopped_at, ended_at, visibility, deleted_at
        FROM spaces WHERE id = ${spaceId} LIMIT 1
      `),
    isSpaceHostRows
  );
}

export async function getSpaceHost(
  tx: MutationDb,
  spaceId: string
): Promise<SpaceHostRow> {
  const rows = await readSpaceHostRows(tx, spaceId);
  const row = rows[0];
  if (row === undefined || row.host_id === null || row.host_id.length === 0) {
    throw new MutationError('SPACE_NOT_FOUND', 'Space not found.');
  }
  return row;
}

function hostMemberId(row: SpaceHostRow): string {
  return (
    row.host_member_id ??
    row.host_account_id ??
    present(row.host_id, 'row.host_id')
  );
}

export function isHost(env: MutationEnv, row: SpaceHostRow): boolean {
  return isSpaceHostActor({
    hostId: present(row.host_id, 'row.host_id'),
    hostMemberId: hostMemberId(row),
    hostAccountId: row.host_account_id,
    memberId: memberId(env),
    accountId: env.accountId,
    deviceId: env.deviceId,
  });
}

export async function writeOpenSession(
  tx: MutationDb,
  env: MutationEnv,
  args: {
    readonly spaceId: string;
    readonly joinAnnounced: boolean;
    readonly revision: number;
  }
): Promise<void> {
  const id = spaceOpenSessionEntityId(env.deviceId, args.spaceId);
  const now = env.now().toISOString();
  await tx.run(sql`
    INSERT INTO spaces_open_sessions (
      id, space_id, device_id, opened_at, join_announced, participation_revision, deleted_at
    )
    VALUES (
      ${id},
      ${args.spaceId},
      ${env.deviceId},
      ${now},
      ${args.joinAnnounced},
      ${args.revision},
      ${null}
    )
    ON CONFLICT (id) DO UPDATE SET
      deleted_at = NULL,
      opened_at = excluded.opened_at,
      join_announced = excluded.join_announced,
      participation_revision = excluded.participation_revision,
      space_id = excluded.space_id,
      device_id = excluded.device_id
  `);
}

export async function closeSession(
  tx: MutationDb,
  env: MutationEnv,
  spaceId: string
): Promise<void> {
  const id = spaceOpenSessionEntityId(env.deviceId, spaceId);
  const now = env.now().toISOString();
  await tx.run(sql`
    UPDATE spaces_open_sessions
    SET deleted_at = ${now}
    WHERE id = ${id}
      AND deleted_at IS NULL
  `);
}

export async function stopSpace(
  tx: MutationDb,
  env: MutationEnv,
  spaceId: string,
  options?: { readonly seal?: boolean }
): Promise<void> {
  const announced = changeSpaceRoomMembership(
    { tx, env },
    spaceId,
    'stopped',
    memberId(env)
  );
  const now = env.now().toISOString();
  const closeSessions =
    env.serverNow === undefined
      ? tx.run(sql`
          UPDATE spaces_open_sessions
          SET deleted_at = ${now}
          WHERE id = ${spaceOpenSessionEntityId(env.deviceId, spaceId)}
            AND deleted_at IS NULL
        `)
      : tx.run(sql`
          UPDATE spaces_open_sessions
          SET deleted_at = ${now}
          WHERE space_id = ${spaceId} AND deleted_at IS NULL
        `);
  const pending = settleAll([
    announced,
    tx.run(sql`
    UPDATE spaces
    SET stopped_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${now} END,
        ended_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${now} END,
        host_id = CASE WHEN ended_at IS NOT NULL THEN host_id ELSE ${env.deviceId} END,
        host_member_id = CASE WHEN ended_at IS NOT NULL THEN host_member_id ELSE ${memberId(env)} END,
        host_account_id = CASE WHEN ended_at IS NOT NULL THEN host_account_id ELSE ${env.accountId} END
    WHERE id = ${spaceId} AND stopped_at IS NULL
  `),
    closeSessions,
  ]);
  await (options?.seal === true ? finishWriteWave(tx, pending) : pending);
}
