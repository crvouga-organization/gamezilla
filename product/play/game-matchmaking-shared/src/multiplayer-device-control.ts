import { assert } from '@platform/assert-shared/singleton';
import {
  type OwnerLockGuard,
  requireOwnerGuard,
} from '@platform/matchmaking-sql-shared/owner-lock';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  type MutationDb,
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
import type { PreparedSearchControl } from './prepared-search-control';
import {
  SeatControlChanged,
  type SeatControlChangedPayload,
  seatControlChangedSchema,
} from './simulation-execution';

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

type StandaloneDeviceControlRow = {
  readonly client_id: string | null;
  readonly token_hash: string | null;
  readonly epoch: number | null;
  readonly deleted_at: string | null;
};

function isStandaloneDeviceControlRow(
  value: unknown
): value is StandaloneDeviceControlRow | undefined {
  return (
    value === undefined ||
    (typeof value === 'object' &&
      value !== null &&
      'client_id' in value &&
      'token_hash' in value &&
      'epoch' in value &&
      'deleted_at' in value)
  );
}

async function queryStandaloneDeviceControl(
  tx: SqlTx,
  ownerId: string
): Promise<StandaloneDeviceControlRow | undefined> {
  const rows = await tx.query(sql<StandaloneDeviceControlRow>`
    SELECT chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.token_hash,
      chess_multiplayer_device_control.epoch,
      chess_multiplayer_device_control.deleted_at
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id = ${ownerId}`);
  return rows[0];
}

export function readStandaloneDeviceControl(
  tx: MutationDb,
  ownerId: string
): Promise<StandaloneDeviceControlRow | undefined> {
  return rememberRead(
    tx,
    `multiplayer-device-control:${ownerId}`,
    () => queryStandaloneDeviceControl(tx, ownerId),
    isStandaloneDeviceControlRow
  );
}

export async function verifyStandaloneDeviceControl(
  ctx: MutationCtx,
  control: z.infer<typeof multiplayerSpaceControl> | undefined,
  expected?: { readonly epoch: number; readonly lock: boolean }
): Promise<void> {
  if (ctx.env.serverNow === undefined) return;
  if (
    control === undefined ||
    !multiplayerSpaceControl.safeParse(control).success
  ) {
    refuseControl();
  }
  if (expected?.lock) {
    const guard = standaloneGuard(
      control,
      await hashControlToken(control.token),
      expected.epoch
    );
    return requireOwnerGuard(ctx.tx, ctx.env.actorId, guard);
  }
  const [tokenHash, row] = await Promise.all([
    hashControlToken(control.token),
    readStandaloneDeviceControl(ctx.tx, ctx.env.actorId),
  ]);
  if (
    !matchesActiveControl(row, control.clientId, tokenHash) ||
    (expected !== undefined && row?.epoch !== expected.epoch)
  ) {
    refuseControl();
  }
}

function standaloneGuard(
  control: z.infer<typeof multiplayerSpaceControl>,
  tokenHash: string,
  epoch: number
): OwnerLockGuard {
  return {
    select: (
      ownerId
    ) => sql`SELECT 1 AS ok FROM chess_multiplayer_device_control AS c
      WHERE c.owner_id = ${ownerId} AND c.client_id = ${control.clientId}
        AND c.token_hash = ${tokenHash} AND c.epoch = ${epoch} AND c.deleted_at IS NULL`,
    refuse: refuseControl,
  };
}

export type PreparedSearchDevice = {
  readonly confirm: () => Promise<void>;
} & (
  | { readonly guard: OwnerLockGuard; readonly claim?: never }
  | { readonly guard?: never; readonly claim: (iso: string) => Promise<void> }
);

export function preparedSearchDevice(
  ctx: MutationCtx,
  control: MultiplayerControlArgs['spaceControl'],
  epoch: number,
  { row, tokenHash }: PreparedSearchControl
): PreparedSearchDevice {
  if (
    control === undefined ||
    !multiplayerSpaceControl.safeParse(control).success ||
    tokenHash === null ||
    (row !== undefined && row.matches !== 1)
  )
    refuseControl();
  const ownerId = ctx.env.actorId;
  const guard = standaloneGuard(control, tokenHash, epoch);
  const confirm = () => requireOwnerGuard(ctx.tx, ownerId, guard);
  if (row !== undefined) return { guard, confirm };
  assert.equals(epoch, 1, 'a new standalone controller starts at epoch one');
  return {
    confirm,
    async claim(iso) {
      const inserted = await ctx.tx.run(sql`
        INSERT INTO chess_multiplayer_device_control
          (id, owner_id, client_id, token_hash, epoch, created_at, updated_at, deleted_at)
        VALUES (${ownerId}, ${ownerId}, ${control.clientId}, ${tokenHash}, ${epoch}, ${iso}, ${iso}, ${null})
        ON CONFLICT (id) DO NOTHING`);
      if (inserted.changes !== 1) refuseControl();
    },
  };
}

type SeatControlRow = {
  owner_id: string | null;
  client_id: string | null;
  token_hash: string | null;
  epoch: number | null;
};

function activeControls(ownerIds: readonly string[]) {
  return sql<SeatControlRow>`
    SELECT chess_multiplayer_device_control.owner_id,
      chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.token_hash,
      chess_multiplayer_device_control.epoch
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id IN (${join([...ownerIds])})
      AND chess_multiplayer_device_control.deleted_at IS NULL
      AND chess_multiplayer_device_control.client_id IS NOT NULL
      AND chess_multiplayer_device_control.token_hash IS NOT NULL
      AND chess_multiplayer_device_control.epoch > 0`;
}

async function querySeatControls(
  tx: SqlTx,
  ownerIds: readonly string[]
): Promise<SeatControlChangedPayload[]> {
  if (ownerIds.length === 0) return [];
  return seatControls(await tx.query(activeControls(ownerIds)));
}

export function readStandaloneSeatControls(
  tx: SqlTx,
  ownerIds: readonly string[],
  mode: 'fresh' | 'retry' = 'fresh'
): Promise<SeatControlChangedPayload[]> {
  if (mode === 'fresh') return querySeatControls(tx, ownerIds);
  return rememberRead(
    tx,
    `room-seat-controls:${JSON.stringify(ownerIds)}`,
    () => querySeatControls(tx, ownerIds),
    (value): value is SeatControlChangedPayload[] =>
      Array.isArray(value) &&
      value.every(
        (item: unknown) => seatControlChangedSchema.safeParse(item).success
      )
  );
}

export async function readOpeningSeatControls(
  tx: SqlTx,
  gameId: string,
  ownerIds: readonly string[]
): Promise<SeatControlChangedPayload[] | null> {
  assert.positive(ownerIds.length, 'a match has players');
  const rows = await tx.query(sql<SeatControlRow>`
    SELECT controls.owner_id, controls.client_id, controls.token_hash, controls.epoch
    FROM chess_multiplayer_games AS g
    LEFT JOIN (${activeControls(ownerIds)}) AS controls ON TRUE
    WHERE g.id = ${gameId} AND g.deleted_at IS NULL
      AND g.revision = 0 AND g.outcome = 'ongoing'`);
  return rows.length === 0 ? null : seatControls(rows);
}

function seatControls(
  rows: readonly SeatControlRow[]
): SeatControlChangedPayload[] {
  const controls: SeatControlChangedPayload[] = [];
  for (const row of rows) {
    if (
      row.owner_id === null ||
      row.client_id === null ||
      row.token_hash === null ||
      row.epoch === null ||
      row.epoch <= 0
    )
      continue;
    controls.push({
      ownerId: row.owner_id,
      clientId: row.client_id,
      tokenHash: row.token_hash,
      epoch: row.epoch,
    });
  }
  return controls;
}

async function hasActiveStandaloneDeviceControl(
  tx: SqlTx,
  ownerId: string
): Promise<boolean> {
  const rows = await tx.query(sql<{ readonly owner_id: string }>`
    SELECT chess_multiplayer_device_control.owner_id
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id = ${ownerId}
      AND chess_multiplayer_device_control.deleted_at IS NULL
      AND chess_multiplayer_device_control.token_hash IS NOT NULL
    LIMIT 1`);
  return rows.length > 0;
}

export async function requireMultiplayerDeviceControl(
  ctx: MutationCtx,
  args: MultiplayerControlArgs
): Promise<void> {
  if (ctx.env.serverNow === undefined) return;
  if (args.spaceId === undefined) {
    return verifyStandaloneDeviceControl(ctx, args.spaceControl);
  }
  if (ctx.env.rooms === undefined) return;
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
  if (ctx.env.serverNow === undefined) return;
  if (args.spaceId !== undefined) {
    if (ctx.env.rooms === undefined) return;
    const permissions = await readMutationPermissionSnapshot(ctx);
    if (!(await seeksForSpace(ctx, permissions, args.spaceId))) refuseControl();
    return requireMultiplayerDeviceControl(ctx, {
      ...args,
      spaceId: args.spaceId,
    });
  }
  if (args.spaceControl !== undefined) {
    return verifyStandaloneDeviceControl(ctx, args.spaceControl);
  }
  if (await hasActiveStandaloneDeviceControl(ctx.tx, ctx.env.actorId)) {
    refuseControl();
  }
  if (ctx.env.rooms === undefined) return;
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

function matchesActiveControl(
  row: StandaloneDeviceControlRow | undefined,
  clientId: string,
  tokenHash: string
): boolean {
  return (
    row !== undefined &&
    row.deleted_at === null &&
    row.client_id === clientId &&
    row.token_hash === tokenHash
  );
}

export async function claimStandaloneDeviceControl(
  ctx: MutationCtx,
  control: z.infer<typeof multiplayerSpaceControl>
): Promise<void> {
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined) return;
  if (!multiplayerSpaceControl.safeParse(control).success) refuseControl();
  const ownerId = ctx.env.actorId;
  const [tokenHash, existing] = await Promise.all([
    hashControlToken(control.token),
    readStandaloneDeviceControl(ctx.tx, ownerId),
  ]);
  if (existing?.deleted_at != null) refuseControl();
  if (matchesActiveControl(existing, control.clientId, tokenHash)) return;
  const iso = serverNow().toISOString();
  await ctx.tx.run(sql`
    INSERT INTO chess_multiplayer_device_control
      (id, owner_id, client_id, token_hash, epoch, created_at, updated_at, deleted_at)
    VALUES
      (${ownerId}, ${ownerId}, ${control.clientId}, ${tokenHash}, ${1}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET
      client_id = ${control.clientId},
      token_hash = ${tokenHash},
      epoch = chess_multiplayer_device_control.epoch + 1,
      updated_at = ${iso}
    WHERE chess_multiplayer_device_control.deleted_at IS NULL
      AND (chess_multiplayer_device_control.client_id IS NULL
        OR chess_multiplayer_device_control.client_id <> ${control.clientId}
        OR chess_multiplayer_device_control.token_hash IS NULL
        OR chess_multiplayer_device_control.token_hash <> ${tokenHash})`);
  const row = await queryStandaloneDeviceControl(ctx.tx, ownerId);
  if (!matchesActiveControl(row, control.clientId, tokenHash)) refuseControl();
}

async function announceSeatControlIfOngoing(
  ctx: MutationCtx,
  change: SeatControlChangedPayload
): Promise<void> {
  const ongoing = await ctx.tx.query(sql<{ readonly game_id: string }>`
    SELECT p.game_id
    FROM chess_multiplayer_players AS p
    JOIN chess_multiplayer_games AS g ON g.id = p.game_id
    WHERE p.owner_id = ${change.ownerId}
      AND p.deleted_at IS NULL
      AND g.deleted_at IS NULL
      AND g.outcome = 'ongoing'
    ORDER BY p.id
    LIMIT 1`);
  if (ongoing.length === 0) return;
  await new Outbox(ctx).send({
    id: `chess.seat-control:${JSON.stringify([change.ownerId, change.epoch])}`,
    message: SeatControlChanged(change),
  });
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
      const insertedRow = inserted[0];
      if (insertedRow !== undefined) {
        await announceSeatControlIfOngoing(ctx, {
          ownerId,
          clientId: args.clientId,
          tokenHash,
          epoch: insertedRow.epoch,
        });
        return;
      }
    }
    const tokenMatch =
      expectedTokenHash === null
        ? sql`chess_multiplayer_device_control.owner_id IS NOT NULL`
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
    const updatedRow = updated[0];
    if (updatedRow === undefined) refuseControl();
    await announceSeatControlIfOngoing(ctx, {
      ownerId,
      clientId: args.clientId,
      tokenHash,
      epoch: updatedRow.epoch,
    });
  },
});
