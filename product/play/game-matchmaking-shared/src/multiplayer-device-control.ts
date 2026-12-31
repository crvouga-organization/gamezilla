import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import * as z from 'zod';
import { multiplayerSpaceScope } from './multiplayer-space-access';

export const multiplayerSpaceControl = z.object({
  clientId: z.string().min(1),
  token: z.string().min(1),
});

export type MultiplayerControlArgs = {
  readonly spaceId?: string | undefined;
  readonly spaceControl?: z.infer<typeof multiplayerSpaceControl> | undefined;
};

function refuseControl(): never {
  throw new MutationError(
    'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
    'Use this device before changing the game.'
  );
}

export async function requireMultiplayerDeviceControl(
  ctx: MutationCtx,
  args: MultiplayerControlArgs & { readonly spaceId: string }
): Promise<void> {
  if (ctx.env.serverNow === undefined || ctx.env.rooms === undefined) return;
  const state = await ctx.env.rooms.read(`space:${args.spaceId}`);
  const control = SpaceDeviceControlAttr.controls.from(state)[ctx.env.actorId];
  if (control === undefined && args.spaceControl === undefined) return;
  if (
    control === undefined ||
    control.clientId !== args.spaceControl?.clientId ||
    control.token !== args.spaceControl?.token
  )
    refuseControl();
}

async function seeksForSpace(
  ctx: MutationCtx,
  permissions: MutationPermissionSnapshot,
  spaceId: string
): Promise<boolean> {
  return decideInMutationSnapshot(
    permissions,
    PERMISSION.matchmakingSeekForSpace,
    await multiplayerSpaceScope(ctx, spaceId)
  ).allowed;
}

async function spacesSeekingFor(ctx: MutationCtx): Promise<readonly string[]> {
  const permissions = await readMutationPermissionSnapshot(ctx);
  const spaces = await ctx.tx.query(sql<{ id: string }>`
    SELECT s.id FROM spaces s
    WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL
      AND (s.host_member_id = ${ctx.env.actorId}
        OR s.host_account_id = ${ctx.env.accountId ?? null}
        OR EXISTS (SELECT 1 FROM spaces_users su
          WHERE su.space_id = s.id AND su.user_id = ${ctx.env.actorId}
            AND su.joined = ${true} AND su.deleted_at IS NULL))`);
  const seeking = await Promise.all(
    spaces.map(async (space) =>
      (await seeksForSpace(ctx, permissions, space.id)) ? [space.id] : []
    )
  );
  return seeking.flat();
}

export async function requireOwnedMultiplayerDeviceControl(
  ctx: MutationCtx,
  args: MultiplayerControlArgs
): Promise<void> {
  if (ctx.env.serverNow === undefined || ctx.env.rooms === undefined) return;
  if (args.spaceId !== undefined) {
    const permissions = await readMutationPermissionSnapshot(ctx);
    if (!(await seeksForSpace(ctx, permissions, args.spaceId))) refuseControl();
    return requireMultiplayerDeviceControl(ctx, {
      ...args,
      spaceId: args.spaceId,
    });
  }
  if (args.spaceControl !== undefined) refuseControl();
  const spaces = await spacesSeekingFor(ctx);
  await Promise.all(
    spaces.map((spaceId) => requireMultiplayerDeviceControl(ctx, { spaceId }))
  );
}

const takeDeviceControlArgs = z.object({
  clientId: z.string().min(1),
  token: z.string().min(1),
  expectedToken: z.string().min(1).nullable().optional(),
});

function bytesToLowerHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hashControlToken(token: string): Promise<string> {
  assert.nonEmptyString(token, 'control token must be non-empty');
  const encoded = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  assert.equals(digest.byteLength, 32, 'SHA-256 digest must be 32 bytes');
  return bytesToLowerHex(new Uint8Array(digest, 0, digest.byteLength));
}

export async function claimOrVerifyStandaloneDeviceControl(
  ctx: MutationCtx,
  control: z.infer<typeof multiplayerSpaceControl>
): Promise<void> {
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined) return;
  if (!multiplayerSpaceControl.safeParse(control).success) refuseControl();
  const tokenHash = await hashControlToken(control.token);
  const iso = serverNow().toISOString();
  const ownerId = ctx.env.actorId;
  await ctx.tx.run(sql`
    INSERT INTO chess_multiplayer_device_control
      (id, owner_id, client_id, token_hash, epoch, created_at, updated_at, deleted_at)
    VALUES
      (${ownerId}, ${ownerId}, ${control.clientId}, ${tokenHash}, ${1}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO NOTHING`);
  const rows = await ctx.tx.query(sql<{
    client_id: string | null;
    token_hash: string | null;
    deleted_at: string | null;
  }>`
    SELECT chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.token_hash,
      chess_multiplayer_device_control.deleted_at
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id = ${ownerId}`);
  const row = rows[0];
  if (
    row === undefined ||
    row.deleted_at !== null ||
    row.client_id !== control.clientId ||
    row.token_hash !== tokenHash
  ) {
    refuseControl();
  }
}

export const takeMultiplayerDeviceControlMutation = defineMutation({
  name: 'takeMultiplayerDeviceControl',
  startedByApp: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: takeDeviceControlArgs,
  async run(ctx, args) {
    const permissions = await readMutationPermissionSnapshot(ctx);
    requireInMutationSnapshot(permissions, PERMISSION.matchmakingUse);
    const serverNow = ctx.env.serverNow;
    if (serverNow === undefined) return;
    const iso = serverNow().toISOString();
    const ownerId = ctx.env.actorId;
    const expectedToken = args.expectedToken ?? null;
    const tokenHash = await hashControlToken(args.token);
    const expectedTokenHash =
      expectedToken === null ? null : await hashControlToken(expectedToken);
    if (expectedTokenHash === null) {
      const inserted = await ctx.tx.query(sql<{ epoch: number }>`
        INSERT INTO chess_multiplayer_device_control
          (id, owner_id, client_id, token_hash, epoch, created_at, updated_at, deleted_at)
        VALUES
          (${ownerId}, ${ownerId}, ${args.clientId}, ${tokenHash}, ${1}, ${iso}, ${iso}, ${null})
        ON CONFLICT (id) DO NOTHING
        RETURNING chess_multiplayer_device_control.epoch`);
      if (inserted.length > 0) return;
    }
    const tokenMatch =
      expectedTokenHash === null
        ? sql`chess_multiplayer_device_control.token_hash IS NULL`
        : sql`chess_multiplayer_device_control.token_hash = ${expectedTokenHash}`;
    const updated = await ctx.tx.query(sql<{ epoch: number }>`
      UPDATE chess_multiplayer_device_control
      SET client_id = ${args.clientId},
        token_hash = ${tokenHash},
        epoch = chess_multiplayer_device_control.epoch + 1,
        updated_at = ${iso}
      WHERE chess_multiplayer_device_control.owner_id = ${ownerId}
        AND chess_multiplayer_device_control.deleted_at IS NULL
        AND ${tokenMatch}
      RETURNING chess_multiplayer_device_control.epoch`);
    if (updated.length === 0) refuseControl();
  },
});
