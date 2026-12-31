import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { AuthUser } from '@platform/sign-in-shared/auth-user';
import type { VerifiedSession } from '@platform/sign-in-shared/verified-session';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  numberedTransaction,
  type RaisedNumbers,
} from '@platform/sync-engine-server/numbered-transaction';
import { managedInsertColumns } from '@platform/sync-engine-shared/managed-columns';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { assertUuid } from '@platform/uuid-shared/uuid';
import { AccountDeviceMembership } from '@product/auth-shared/account-device-membership';
import { assertDeviceId } from '@product/auth-shared/device-id';
import {
  DEVICE_ATTRIBUTE_COLUMNS,
  deviceAttribute,
  nextDeviceAttribute,
} from '@product/auth-shared/ensure-device-write';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { identityChanges } from './identity-changes';
import { LinkedIdentityMirror } from './linked-identity-mirror';

type DeviceAttributes = Record<string, string | null>;

type DeviceWriteArgs = {
  deviceId: string;
  userId: string;
  attributes: DeviceAttributes;
  now: () => number;
  createId: CreateId;
};

export type RefreshedIdentity = {
  readonly leftAccountIds: readonly string[];
  readonly numbers: RaisedNumbers;
};

export class AuthSnapshotRefresher {
  constructor(
    private readonly db: SqlClient,
    private readonly authServer: AuthServerPort
  ) {}

  async refresh(args: {
    session: VerifiedSession;
    user: AuthUser | null;
    accountId: string;
    deviceId: string;
    deviceAttributes: Record<string, string | null>;
    now: () => number;
    createId: CreateId;
  }): Promise<RefreshedIdentity> {
    const { session, user, accountId, deviceId, now, createId } = args;
    assertUuid(accountId, 'accountId must be UUID');
    assertDeviceId(deviceId);

    const { result: leftAccountIds, numbers } = await numberedTransaction(
      this.db,
      async (tx) => {
        const [, left] = await Promise.all([
          upsertVerifiedIdentity(tx, this.authServer.provider, {
            accountId,
            session,
            user,
            now,
            createId,
          }),
          bindDevice(tx, {
            deviceId,
            userId: accountId,
            attributes: args.deviceAttributes,
            now,
            createId,
          }),
        ]);
        return left;
      },
      {
        now,
        changed: (left) => identityChanges([accountId, ...left]),
        mode: 'serializable-pipelined-begin',
      }
    );
    return { leftAccountIds, numbers };
  }
}

const DEVICE_LAST_SEEN_REFRESH_MS = 5 * 60_000;

async function bindDevice(
  tx: SqlClient,
  args: DeviceWriteArgs
): Promise<readonly string[]> {
  const { deviceId, userId, now, createId } = args;
  const { fromAccountId, existing } = await readDeviceWithHolder(tx, deviceId);
  const nowMs = now();
  const [, leftAccountIds] = await Promise.all([
    existing === undefined
      ? insertDeviceRow(tx, args)
      : updateDeviceRow(tx, {
          deviceId,
          userId,
          attributes: args.attributes,
          existing,
          nowMs,
          nowIso: new Date(nowMs).toISOString(),
        }),
    new AccountDeviceMembership(tx, { now, createId }).move({
      deviceId,
      fromAccountId,
      toUserId: userId,
      toIsAccount: true,
    }),
  ]);
  return leftAccountIds;
}

function isTruthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't';
}

async function readDeviceWithHolder(
  tx: SqlClient,
  deviceId: string
): Promise<{
  readonly fromAccountId: string | null;
  readonly existing: DeviceRow | undefined;
}> {
  const rows = await tx.query(sql<DeviceRow>`
    SELECT d.*, u.is_anon AS holder_is_anon
    FROM auth_devices d
    LEFT JOIN auth_users u ON u.id = d.user_id
    WHERE d.id = ${deviceId}
    LIMIT 1
  `);
  const row = rows[0];
  if (row === undefined) {
    return { fromAccountId: null, existing: undefined };
  }
  const holderIsAnon = row['holder_is_anon'];
  const fromAccountId =
    holderIsAnon === null ||
    holderIsAnon === undefined ||
    isTruthyFlag(holderIsAnon)
      ? null
      : readNullableString(row['user_id']);
  return { fromAccountId, existing: row };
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
  await Promise.all([
    new ExternalAccountRepository(tx).upsertExternalAccount({
      userId: accountId,
      provider,
      externalId: session.externalUserId,
      metadata: email === undefined ? {} : { email },
      now,
      createId,
    }),
    user === null
      ? undefined
      : new LinkedIdentityMirror(tx, { now, createId }).mirror(
          accountId,
          user.identities
        ),
  ]);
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

function deviceRowUnchangedAndFresh(args: {
  readonly userId: string;
  readonly attributes: DeviceAttributes;
  readonly existing: DeviceRow;
  readonly firstSeen: string;
  readonly nowMs: number;
}): boolean {
  const { userId, attributes, existing, firstSeen, nowMs } = args;
  if (readNullableString(existing['user_id']) !== userId) return false;
  if (readNullableString(existing['first_seen_at']) !== firstSeen) return false;
  const lastSeenRaw = readNullableString(existing['last_seen_at']);
  if (lastSeenRaw === null) return false;
  const lastSeenMs = Date.parse(lastSeenRaw);
  if (
    !Number.isFinite(lastSeenMs) ||
    nowMs < lastSeenMs ||
    nowMs - lastSeenMs >= DEVICE_LAST_SEEN_REFRESH_MS
  ) {
    return false;
  }
  for (const column of DEVICE_ATTRIBUTE_COLUMNS) {
    const stored = existing[column];
    const current = typeof stored === 'string' ? stored : null;
    if (nextDeviceAttribute(attributes, existing, column) !== current) {
      return false;
    }
  }
  return true;
}

async function updateDeviceRow(
  tx: SqlClient,
  args: {
    deviceId: string;
    userId: string;
    attributes: DeviceAttributes;
    existing: DeviceRow;
    nowMs: number;
    nowIso: string;
  }
): Promise<void> {
  const { deviceId, userId, attributes, existing, nowMs, nowIso } = args;
  const existingFirst = readNullableString(existing['first_seen_at']);
  const created = readNullableString(existing['created_at']);
  const firstSeen = existingFirst ?? created ?? nowIso;
  if (
    deviceRowUnchangedAndFresh({
      userId,
      attributes,
      existing,
      firstSeen,
      nowMs,
    })
  ) {
    return;
  }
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
