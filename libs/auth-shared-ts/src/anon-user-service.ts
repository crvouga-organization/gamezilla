import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  managedInsertColumns,
  managedUpdatedAtIso,
} from '@pkgs/sync-engine-shared-ts/managed-columns';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { assertUuid } from '@pkgs/uuid-shared-ts/uuid';
import { AccountDeviceMembership } from './account-device-membership';
import { assertDeviceId } from './device-id';

type DeviceUserRow = {
  readonly user_id: string | null;
};

type DeviceBindingRow = {
  readonly user_id: string | null;
  readonly deleted_at: string | null;
  readonly live_user_id: string | null;
  readonly is_anon: unknown;
};

type DeviceBinding = {
  readonly deviceExists: boolean;
  readonly boundUserId: string | null;
  readonly boundIsAnon: boolean | null;
};

type UserAnonRow = {
  readonly id: string;
  readonly is_anon: boolean | number | string | null;
  readonly synthetic_at: string | null;
};

type UserAnonState = {
  readonly exists: boolean;
  readonly isAnon: boolean;
  readonly synthetic: boolean;
};

function isAnonFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't';
}

export type EnsureAnonUserResult = {
  readonly userId: string;
  readonly isAnon: true;
  readonly leftAccountIds: readonly string[];
  readonly changed: boolean;
};

export async function isGuestUser(
  db: Pick<SqlTx, 'query'>,
  userId: string
): Promise<boolean | null> {
  const rows = await db.query(sql<{ readonly is_anon: unknown }>`
    SELECT is_anon FROM auth_users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1
  `);
  const row = rows[0];
  return row === undefined ? null : isAnonFlag(row.is_anon);
}

export class AnonUserService {
  constructor(
    private readonly tx: SqlTx,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    }
  ) {}

  async ensureForDevice(args: {
    readonly deviceId: string;
    readonly forceNew?: boolean;
    readonly userId?: string;
    readonly now?: () => number;
    readonly createId?: CreateId;
  }): Promise<EnsureAnonUserResult> {
    const { deviceId, forceNew = false } = args;
    const now = args.now ?? this.time.clock.now;
    const createId = args.createId ?? this.time.createId;
    assertDeviceId(deviceId);

    const [binding, proposedTaken] = await Promise.all([
      this.readDeviceBinding(deviceId),
      this.isUserIdTaken(args.userId),
    ]);
    const { boundUserId, boundIsAnon } = binding;

    if (!forceNew && boundUserId !== null && boundIsAnon === true) {
      assertUuid(boundUserId, 'userId must be UUID');
      return {
        userId: boundUserId,
        isAnon: true as const,
        leftAccountIds: [],
        changed: false,
      };
    }

    const userId =
      args.userId === undefined || proposedTaken ? createId() : args.userId;
    assertUuid(userId, 'userId must be UUID');
    const [, , leftAccountIds] = await Promise.all([
      this.insertAnonUser(userId, now, createId),
      this.writeDeviceUser({
        deviceId,
        userId,
        deviceExists: binding.deviceExists,
        now,
        createId,
      }),
      new AccountDeviceMembership(this.tx, { now, createId }).move({
        deviceId,
        fromAccountId: boundIsAnon === false ? boundUserId : null,
        toUserId: userId,
        toIsAccount: false,
      }),
    ]);
    return { userId, isAnon: true as const, leftAccountIds, changed: true };
  }

  private async isUserIdTaken(proposed: string | undefined): Promise<boolean> {
    if (proposed === undefined) return false;
    assertUuid(proposed, 'userId must be UUID');
    const rows = await this.tx.query(sql<{ id: string }>`
      SELECT id FROM auth_users WHERE id = ${proposed} LIMIT 1
    `);
    return rows.length > 0;
  }

  private async readDeviceBinding(deviceId: string): Promise<DeviceBinding> {
    const rows = await this.tx.query(sql<DeviceBindingRow>`
      SELECT d.user_id, d.deleted_at, u.id AS live_user_id, u.is_anon
      FROM auth_devices d
      LEFT JOIN auth_users u ON u.id = d.user_id AND u.deleted_at IS NULL
      WHERE d.id = ${deviceId}
      LIMIT 1
    `);
    const row = rows[0];
    const boundUserId =
      row === undefined || row.deleted_at !== null || !row.user_id
        ? null
        : row.user_id;
    return {
      deviceExists: row !== undefined,
      boundUserId,
      boundIsAnon:
        boundUserId === null || row?.live_user_id == null
          ? null
          : isAnonFlag(row.is_anon),
    };
  }

  findUserIdByDeviceId(deviceId: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      assertDeviceId(deviceId);
      resolve(this.readDeviceUserId(deviceId));
    });
  }

  async readUserAnonState(userId: string): Promise<UserAnonState> {
    assertUuid(userId, 'userId must be UUID');
    const row = await this.readUserRow(userId);
    if (row === null) return { exists: false, isAnon: false, synthetic: false };
    return {
      exists: true,
      isAnon: isAnonFlag(row.is_anon),
      synthetic: row.synthetic_at !== null,
    };
  }

  async findAnonStateByDeviceId(
    deviceId: string
  ): Promise<(UserAnonState & { readonly userId: string }) | null> {
    assertDeviceId(deviceId);
    const rows = await this.tx.query(sql<UserAnonRow>`
      SELECT u.id, u.is_anon, u.synthetic_at
      FROM auth_devices d
      INNER JOIN auth_users u ON u.id = d.user_id
      WHERE d.id = ${deviceId}
        AND d.deleted_at IS NULL
        AND u.deleted_at IS NULL
      LIMIT 1
    `);
    const row = rows[0];
    if (row === undefined) return null;
    return {
      userId: row.id,
      exists: true,
      isAnon: isAnonFlag(row.is_anon),
      synthetic: row.synthetic_at !== null,
    };
  }

  async markDeviceUserSynthetic(
    deviceId: string,
    now: () => number
  ): Promise<string | null> {
    assertDeviceId(deviceId);
    const userId = await this.readDeviceUserId(deviceId);
    if (userId === null) return null;
    const row = await this.readUserRow(userId);
    if (row === null || !isAnonFlag(row.is_anon)) return null;
    if (row.synthetic_at !== null) return userId;
    await this.markUserSynthetic(userId, now);
    return userId;
  }

  async markUserSynthetic(userId: string, now: () => number): Promise<void> {
    assertUuid(userId, 'userId must be UUID');
    const nowIso = managedUpdatedAtIso(now);
    await this.tx.run(sql<void>`
      UPDATE auth_users
      SET synthetic_at = ${nowIso}, updated_at = ${nowIso}
      WHERE id = ${userId} AND synthetic_at IS NULL AND deleted_at IS NULL
    `);
  }

  async clearUserAnonFlag(userId: string, now: () => number): Promise<void> {
    assertUuid(userId, 'userId must be UUID');
    const nowIso = managedUpdatedAtIso(now);
    await this.tx.run(sql<void>`
      UPDATE auth_users
      SET is_anon = false, updated_at = ${nowIso}
      WHERE id = ${userId}
    `);
  }

  private async readDeviceUserId(deviceId: string): Promise<string | null> {
    const rows = await this.tx.query(sql<DeviceUserRow>`
      SELECT user_id
      FROM auth_devices
      WHERE id = ${deviceId} AND deleted_at IS NULL
      LIMIT 1
    `);
    const userId = rows[0]?.user_id;
    return typeof userId === 'string' && userId.length > 0 ? userId : null;
  }

  private async readUserRow(userId: string): Promise<UserAnonRow | null> {
    const rows = await this.tx.query(sql<UserAnonRow>`
      SELECT id, is_anon, synthetic_at
      FROM auth_users
      WHERE id = ${userId} AND deleted_at IS NULL
      LIMIT 1
    `);
    return rows[0] ?? null;
  }

  private async insertAnonUser(
    userId: string,
    now: () => number,
    createId: CreateId
  ): Promise<void> {
    const managed = managedInsertColumns(createId, now, userId);
    await this.tx.run(sql<void>`
      INSERT INTO auth_users (id, created_at, updated_at, is_anon)
      VALUES (
        ${managed.id},
        ${managed.created_at},
        ${managed.updated_at},
        true
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }

  private async writeDeviceUser(args: {
    readonly deviceId: string;
    readonly userId: string;
    readonly deviceExists: boolean;
    readonly now: () => number;
    readonly createId: CreateId;
  }): Promise<void> {
    const { deviceId, userId, now, createId } = args;
    const nowIso = managedUpdatedAtIso(now);
    if (!args.deviceExists) {
      const managed = managedInsertColumns(createId, now, deviceId);
      await this.tx.run(sql<void>`
        INSERT INTO auth_devices (
          id, created_at, updated_at, user_id, first_seen_at, last_seen_at
        ) VALUES (
          ${managed.id}, ${managed.created_at}, ${managed.updated_at},
          ${userId}, ${managed.created_at}, ${managed.created_at}
        )
      `);
      return;
    }
    await this.tx.run(sql<void>`
      UPDATE auth_devices
      SET user_id = ${userId},
          deleted_at = NULL,
          last_seen_at = ${nowIso},
          updated_at = ${nowIso}
      WHERE id = ${deviceId}
    `);
  }
}
