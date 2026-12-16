import { AccountDeviceMembership } from '@libs/auth-shared-ts/account-device-membership';
import { assertDeviceId } from '@libs/auth-shared-ts/device-id';
import {
  deviceAttribute,
  nextDeviceAttribute,
} from '@libs/auth-shared-ts/ensure-device-write';
import { ExternalAccountRepository } from '@libs/auth-shared-ts/external-account-repository';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { AuthUser } from '@pkgs/auth-root-shared-ts/auth-user';
import type { VerifiedSession } from '@pkgs/auth-root-shared-ts/verified-session';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { managedInsertColumns } from '@pkgs/sync-engine-shared-ts/managed-columns';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { assertUuid } from '@pkgs/uuid-shared-ts/uuid';
import { LinkedIdentityMirror } from './linked-identity-mirror';

type DeviceAttributes = Record<string, string | null>;

type DeviceWriteArgs = {
  deviceId: string;
  userId: string;
  attributes: DeviceAttributes;
  now: () => number;
  createId: CreateId;
};

export class AuthSnapshotRefresher {
  constructor(
    private readonly db: SqlClient,
    private readonly authServer: AuthServerPort
  ) {}

  async refresh(args: {
    bearerToken: string;
    accountId: string;
    deviceId: string;
    deviceAttributes: Record<string, string | null>;
    now: () => number;
    createId: CreateId;
  }): Promise<readonly string[]> {
    const {
      bearerToken,
      accountId,
      deviceId,
      deviceAttributes,
      now,
      createId,
    } = args;
    assertUuid(accountId, 'accountId must be UUID');
    assertDeviceId(deviceId);

    let session: VerifiedSession | null = null;
    try {
      session = await this.authServer.verifySessionToken(bearerToken);
    } catch {
      session = null;
    }
    let user: AuthUser | null = null;
    if (session !== null) {
      try {
        user = await this.authServer.getUser(session.externalUserId);
      } catch {
        user = null;
      }
    }

    return await this.db.transaction(async (tx) => {
      if (session !== null) {
        await upsertVerifiedIdentity(tx, this.authServer.provider, {
          accountId,
          session,
          user,
          now,
          createId,
        });
      }
      const fromAccountId = await accountHoldingDevice(tx, deviceId);
      await upsertDeviceRow(tx, {
        deviceId,
        userId: accountId,
        attributes: deviceAttributes,
        now,
        createId,
      });
      return await new AccountDeviceMembership(tx, { now, createId }).move({
        deviceId,
        fromAccountId,
        toUserId: accountId,
        toIsAccount: true,
      });
    });
  }
}

async function accountHoldingDevice(
  tx: SqlClient,
  deviceId: string
): Promise<string | null> {
  const rows = await tx.query(sql<{
    readonly user_id: string;
    readonly is_anon: unknown;
  }>`
    SELECT d.user_id, u.is_anon
    FROM auth_devices d
    JOIN auth_users u ON u.id = d.user_id
    WHERE d.id = ${deviceId}
    LIMIT 1
  `);
  const row = rows[0];
  if (row === undefined) return null;
  const anon =
    row.is_anon === true ||
    row.is_anon === 1 ||
    row.is_anon === '1' ||
    row.is_anon === 't';
  return anon ? null : row.user_id;
}

async function upsertVerifiedIdentity(
  tx: SqlClient,
  provider: string,
  args: {
    readonly accountId: string;
    readonly session: VerifiedSession;
    readonly user: AuthUser | null;
    readonly now: () => number;
    readonly createId: CreateId;
  }
): Promise<void> {
  const { accountId, session, user, now, createId } = args;
  const email = session.email ?? user?.email ?? undefined;
  const externalAccounts = new ExternalAccountRepository(tx);
  await externalAccounts.upsertExternalAccount({
    userId: accountId,
    provider,
    externalId: session.externalUserId,
    metadata: email === undefined ? {} : { email },
    now,
    createId,
  });
  if (user !== null) {
    await new LinkedIdentityMirror(tx, { now, createId }).mirror(
      accountId,
      user.identities
    );
  }
}

async function upsertDeviceRow(
  tx: SqlClient,
  args: DeviceWriteArgs
): Promise<void> {
  const { deviceId, userId, attributes, now } = args;
  const rows = await tx.query(sql<DeviceRow>`
    SELECT *
    FROM auth_devices
    WHERE id = ${deviceId}
    LIMIT 1
  `);
  const existing = rows[0];
  const nowIso = new Date(now()).toISOString();

  if (existing === undefined) {
    await insertDeviceRow(tx, args);
    return;
  }
  await updateDeviceRow(tx, {
    deviceId,
    userId,
    attributes,
    existing,
    nowIso,
  });
}

async function insertDeviceRow(
  tx: SqlClient,
  args: DeviceWriteArgs
): Promise<void> {
  const { deviceId, userId, attributes, now, createId } = args;
  const managed = managedInsertColumns(createId, now, deviceId);
  const seen = managed.created_at;
  await tx.run(sql<void>`
    INSERT INTO auth_devices (
      id, created_at, updated_at, user_id, first_seen_at, last_seen_at,
      platform, os_name, os_version, device_model_name, device_brand,
      device_name, app_version, app_build_number, user_agent
    ) VALUES (
      ${managed.id}, ${seen}, ${seen}, ${userId}, ${seen}, ${seen},
      ${deviceAttribute(attributes, 'platform')},
      ${deviceAttribute(attributes, 'os_name')},
      ${deviceAttribute(attributes, 'os_version')},
      ${deviceAttribute(attributes, 'device_model_name')},
      ${deviceAttribute(attributes, 'device_brand')},
      ${deviceAttribute(attributes, 'device_name')},
      ${deviceAttribute(attributes, 'app_version')},
      ${deviceAttribute(attributes, 'app_build_number')},
      ${deviceAttribute(attributes, 'user_agent')}
    )
  `);
}

async function updateDeviceRow(
  tx: SqlClient,
  args: {
    deviceId: string;
    userId: string;
    attributes: DeviceAttributes;
    existing: DeviceRow;
    nowIso: string;
  }
): Promise<void> {
  const { deviceId, userId, attributes, existing, nowIso } = args;
  const existingFirst = readNullableString(existing['first_seen_at']);
  const created = readNullableString(existing['created_at']);
  const firstSeen = existingFirst ?? created ?? nowIso;
  await tx.run(sql<void>`
    UPDATE auth_devices SET
      user_id = ${userId},
      last_seen_at = ${nowIso},
      updated_at = ${nowIso},
      first_seen_at = ${firstSeen},
      platform = ${nextDeviceAttribute(attributes, existing, 'platform')},
      os_name = ${nextDeviceAttribute(attributes, existing, 'os_name')},
      os_version = ${nextDeviceAttribute(attributes, existing, 'os_version')},
      device_model_name = ${nextDeviceAttribute(attributes, existing, 'device_model_name')},
      device_brand = ${nextDeviceAttribute(attributes, existing, 'device_brand')},
      device_name = ${nextDeviceAttribute(attributes, existing, 'device_name')},
      app_version = ${nextDeviceAttribute(attributes, existing, 'app_version')},
      app_build_number = ${nextDeviceAttribute(attributes, existing, 'app_build_number')},
      user_agent = ${nextDeviceAttribute(attributes, existing, 'user_agent')}
    WHERE id = ${deviceId}
  `);
}

type DeviceRow = Record<string, unknown>;

function readNullableString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}
