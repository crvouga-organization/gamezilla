import { deferredModule } from '@platform/async-client/deferred-component';
import type { Kv } from '@platform/kv-shared/interface';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import sql from '@platform/sql-shared/sql';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  resolveSpaceMemberId,
  spaceOpenSessionEntityId,
  spaceUserEntityId,
} from '@product/spaces-shared/participation-ids';
import type { PromoteSoloSpaceDeps } from './local-solo-spaces';
import { createSpaceRoomStorage } from './space-room-storage';

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);
const RENAME_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/space-settings-mutations')
);

function decisionOf(meta: unknown): Decision | null {
  if (typeof meta !== 'object' || meta === null || !('decision' in meta)) {
    return null;
  }
  return isDecision(meta.decision) ? meta.decision : null;
}

export async function insertLocalSoloSpace(args: {
  readonly db: SyncEngine['db'];
  readonly spaceId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly now: string;
}): Promise<void> {
  const actorMemberId = resolveSpaceMemberId(args.accountId);
  await args.db.transaction(async (tx) => {
    await tx.run(sql`
      INSERT INTO spaces (
        id, host_id, host_member_id, host_account_id, visibility, discoverable,
        created_at, updated_at, stopped_at, ended_at, hosting_limit_reached
      )
      VALUES (
        ${args.spaceId}, ${args.deviceId}, ${actorMemberId}, ${args.accountId},
        ${'public'}, ${false}, ${args.now}, ${args.now}, ${null}, ${null}, ${false}
      )
      ON CONFLICT (id) DO NOTHING
    `);
    await tx.run(sql`
      INSERT INTO spaces_users (
        id, space_id, user_id, created_at, updated_at, created_by_account_id,
        joined, participation_revision, deleted_at
      )
      VALUES (
        ${spaceUserEntityId(args.spaceId, actorMemberId)}, ${args.spaceId},
        ${actorMemberId}, ${args.now}, ${args.now}, ${args.accountId},
        ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        joined = ${true},
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        created_by_account_id = excluded.created_by_account_id
    `);
    await tx.run(sql`
      INSERT INTO spaces_open_sessions (
        id, space_id, device_id, opened_at, join_announced,
        participation_revision, deleted_at
      )
      VALUES (
        ${spaceOpenSessionEntityId(args.deviceId, args.spaceId)}, ${args.spaceId},
        ${args.deviceId}, ${args.now}, ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        opened_at = excluded.opened_at,
        join_announced = ${true},
        participation_revision = ${0},
        space_id = excluded.space_id,
        device_id = excluded.device_id
    `);
  });
}

async function clearLocalSoloRoomKv(
  kv: Kv,
  spaceId: string,
  viewingId: string | undefined
): Promise<void> {
  const storage = await createSpaceRoomStorage(kv, spaceId, viewingId);
  await storage.resetCommitted();
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  await kv.zap(keys.queue);
  if (viewingId !== undefined) {
    const legacyKeys = keyValueRoomClientKeywords(spaceId);
    await kv.zap(legacyKeys.queue);
  }
}

export async function stopLocalSoloSpace(args: {
  readonly db: SyncEngine['db'];
  readonly kv: Kv | null;
  readonly spaceId: string;
  readonly localDevice: string;
  readonly viewingId: string | undefined;
  readonly now: string;
}): Promise<void> {
  await args.db.transaction(async (tx) => {
    await tx.run(sql`
      UPDATE spaces
      SET stopped_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${args.now} END,
          ended_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${args.now} END
      WHERE id = ${args.spaceId} AND stopped_at IS NULL
    `);
    if (args.localDevice.length > 0) {
      await tx.run(sql`
        UPDATE spaces_open_sessions
        SET deleted_at = ${args.now}
        WHERE space_id = ${args.spaceId}
          AND device_id = ${args.localDevice}
          AND deleted_at IS NULL
      `);
    }
  });
  if (args.kv !== null) {
    await clearLocalSoloRoomKv(args.kv, args.spaceId, args.viewingId);
  }
}

export async function promoteLocalSoloEntry(
  spaceId: string,
  title: string | null,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
  const { startSpaceMutation } = await START_SPACE_MUTATION.load();
  const result = await deps.mutationClient.mutate(startSpaceMutation, {
    spaceId,
  });
  if (!result.ok) {
    const decision = decisionOf(result.failures[0]?.meta);
    if (decision !== null && !decision.allowed) deps.onLimited?.(decision);
    throw new Error(result.failures[0]?.message);
  }
  deps.admissions?.recordStart(spaceId, result.mutationId);
  const savedTitle = title?.trim() ?? '';
  if (savedTitle.length > 0) {
    const { renameSpaceMutation } = await RENAME_SPACE_MUTATION.load();
    await deps.mutationClient
      .mutate(renameSpaceMutation, { spaceId, title: savedTitle })
      .catch(() => undefined);
  }
}
