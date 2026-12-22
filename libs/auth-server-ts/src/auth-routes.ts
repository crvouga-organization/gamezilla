import {
  type AuthRevocationPublisher,
  publishAuthRevocation,
} from '@libs/auth-shared-ts/account-privacy';
import { AnonUserService } from '@libs/auth-shared-ts/anon-user-service';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { BearerAuthResolver } from '@libs/auth-shared-ts/bearer-resolve';
import { DEVICE_ATTRIBUTE_COLUMNS } from '@libs/auth-shared-ts/ensure-device-write';
import { ANON_ID_HEADER } from '@libs/auth-shared-ts/session-middleware';
import {
  SYNTHETIC_DEVICE_PATH,
  SYNTHETIC_MONITOR_TOKEN_HEADER,
} from '@libs/auth-shared-ts/synthetic-device';
import type { AuthContext } from '@libs/auth-shared-ts/types';
import { UnauthorizedError } from '@libs/auth-shared-ts/unauthorized-error';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { isUuid } from '@pkgs/uuid-shared-ts/uuid';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { EnsureAnonUserUseCase } from './ensure-anon-user-use-case';
import {
  type IdentityPushRowsReader,
  readAnonEnsurePushRows,
  readRefreshIdentityPushRows,
  readSyntheticDevicePushRows,
} from './identity-push-rows';
import { AuthSnapshotRefresher } from './refresh-auth-snapshot';

type AuthRouteContext = Context<ApiHonoEnv<AuthContext>>;

type RefreshBody = {
  device: Record<string, string | null>;
};

type AnonEnsureBody = {
  forceNew: boolean;
  userId?: string;
};

export const IDENTITY_CHANGED_TABLES: readonly string[] = [
  'auth_account_devices',
  'auth_devices',
  'auth_external_accounts',
  'auth_users',
  'profile_deletion_receipts',
];

const DEVICE_SNAPSHOT_COLUMNS = new Set<string>(DEVICE_ATTRIBUTE_COLUMNS);

function resolvedSessionSynthetic(session: {
  readonly synthetic?: boolean;
  readonly linkedAccount?: { readonly populationAddress?: boolean } | null;
}): boolean | undefined {
  const linked = session.linkedAccount;
  if (session.synthetic === true || linked?.populationAddress === true) {
    return true;
  }
  if (
    linked !== undefined &&
    linked !== null &&
    session.synthetic === false &&
    linked.populationAddress === false
  ) {
    return false;
  }
  return undefined;
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return raw !== null && typeof raw === 'object';
}

function readRecord(raw: unknown): Record<string, unknown> {
  return isRecord(raw) ? raw : {};
}

function parseDeviceAttributes(raw: unknown): Record<string, string | null> {
  if (raw === null || typeof raw !== 'object') return {};
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!DEVICE_SNAPSHOT_COLUMNS.has(key)) continue;
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length === 0) continue;
    out[key] = trimmed;
  }
  return out;
}

function readRefreshBody(raw: unknown): RefreshBody {
  const obj = readRecord(raw);
  return {
    device: parseDeviceAttributes(obj['device']),
  };
}

function readAnonEnsureBody(raw: unknown): AnonEnsureBody {
  const obj = readRecord(raw);
  const userId = obj['userId'];
  return {
    forceNew: obj['forceNew'] === true,
    ...(typeof userId === 'string' && isUuid(userId) ? { userId } : {}),
  };
}

function requireDeviceId(header: string | undefined): string {
  const deviceId = header?.trim() ?? '';
  if (deviceId.length === 0) {
    throw new UnauthorizedError('Missing x-anon-id for device binding');
  }
  return deviceId;
}

function requireBearerToken(header: string | null): string {
  if (header === null || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing bearer token');
  }
  const bearerToken = header.slice('Bearer '.length).trim();
  if (bearerToken.length === 0) {
    throw new UnauthorizedError('Missing bearer token');
  }
  return bearerToken;
}

export type ResolvedIdentityAuth = {
  readonly actorId: string;
  readonly accountId: string | null;
  readonly deviceId: string;
  readonly isAnon: boolean;
  readonly synthetic?: boolean;
  readonly authenticatedAtMs?: number;
};

export type AuthApiRoutesOptions = {
  readonly revocationPublisher?: AuthRevocationPublisher | null;
  readonly onAuthResolved?: (
    request: Request,
    auth: ResolvedIdentityAuth
  ) => void;
};

function isRevocationPublisher(
  value: AuthRevocationPublisher | AuthApiRoutesOptions | null | undefined
): value is AuthRevocationPublisher {
  return value !== null && value !== undefined && 'publish' in value;
}

export class AuthApiRoutes {
  private readonly revocationPublisher:
    | AuthRevocationPublisher
    | null
    | undefined;
  private readonly onAuthResolved:
    | ((request: Request, auth: ResolvedIdentityAuth) => void)
    | undefined;

  constructor(
    private readonly clock: Clock,
    private readonly createId: CreateId,
    private readonly onUserDomainWrite?: (
      userIds: readonly string[],
      tables: readonly string[],
      readRows?: IdentityPushRowsReader
    ) => void | Promise<void>,
    options?: AuthRevocationPublisher | null | AuthApiRoutesOptions
  ) {
    assert.defined(clock, 'AuthApiRoutes requires clock');
    assert.defined(createId, 'AuthApiRoutes requires createId');
    if (isRevocationPublisher(options)) {
      this.revocationPublisher = options;
    } else {
      this.revocationPublisher = options?.revocationPublisher;
      this.onAuthResolved = options?.onAuthResolved;
    }
  }

  build() {
    return new Hono<ApiHonoEnv<AuthContext>>()
      .post('/identity/anon/ensure', (c) => this.ensureAnonUser(c))
      .post('/identity/refresh', (c) => this.refreshIdentity(c))
      .post(SYNTHETIC_DEVICE_PATH, (c) => this.markSyntheticDevice(c));
  }

  private get resolved() {
    return { clock: this.clock, createId: this.createId };
  }

  private async userDomainWritten(
    userIds: readonly string[],
    readRows?: IdentityPushRowsReader
  ): Promise<void> {
    await this.onUserDomainWrite?.(userIds, IDENTITY_CHANGED_TABLES, readRows);
  }

  private async revokeLeftAccounts(
    sql: SqlClient,
    accountIds: readonly string[]
  ): Promise<void> {
    await Promise.all(
      accountIds.map((accountId) =>
        publishAuthRevocation({
          publisher: this.revocationPublisher,
          accountId,
          reason: 'signed_out',
          now: this.clock.now,
          db: sql,
        })
      )
    );
  }

  private async ensureAnonUser(c: AuthRouteContext) {
    const sql = c.get('sqlClient');
    const deviceId = requireDeviceId(c.req.header(ANON_ID_HEADER));

    const rawBody: unknown = await c.req.json().catch(() => null);
    const body = readAnonEnsureBody(rawBody);

    const result = await new EnsureAnonUserUseCase(sql, this.resolved).execute({
      deviceId,
      forceNew: body.forceNew,
      ...(body.userId !== undefined ? { userId: body.userId } : {}),
    });

    if (result.leftAccountIds.length > 0) {
      await this.revokeLeftAccounts(sql, result.leftAccountIds);
    }

    if (result.changed) {
      await this.userDomainWritten(
        [result.userId, ...result.leftAccountIds],
        result.leftAccountIds.length === 0
          ? () => readAnonEnsurePushRows(sql, result.userId, deviceId)
          : undefined
      );
    }

    this.onAuthResolved?.(c.req.raw, {
      actorId: result.userId,
      accountId: result.userId,
      deviceId,
      isAnon: true,
    });

    return c.json(
      { userId: result.userId, accountId: result.userId, isAnon: true },
      200
    );
  }

  private async refreshIdentity(c: AuthRouteContext) {
    const sql = c.get('sqlClient');
    const authServer = c.get('authServer');
    const bearerToken = requireBearerToken(
      c.req.header('Authorization') ?? null
    );
    const deviceId = requireDeviceId(c.req.header(ANON_ID_HEADER));

    const session = await authServer.verifySessionToken(bearerToken);
    if (session === null) {
      throw new UnauthorizedError('Invalid or expired session');
    }
    const [accountId, user] = await Promise.all([
      new BearerAuthResolver(
        sql,
        authServer,
        this.resolved
      ).resolveSessionAccountId(session, deviceId, { bypassCache: true }),
      authServer.getUser(session.externalUserId).catch(() => null),
    ]);
    if (accountId === null) {
      throw new UnauthorizedError('Invalid or expired session');
    }

    const rawBody: unknown = await c.req.json().catch(() => null);
    const body = readRefreshBody(rawBody);

    const leftAccountIds = await new AuthSnapshotRefresher(
      sql,
      authServer
    ).refresh({
      session,
      user,
      accountId,
      deviceId,
      deviceAttributes: body.device,
      now: this.resolved.clock.now,
      createId: this.resolved.createId,
    });

    if (leftAccountIds.length > 0) {
      await this.revokeLeftAccounts(sql, leftAccountIds);
    }

    await this.userDomainWritten(
      [accountId, ...leftAccountIds],
      leftAccountIds.length === 0
        ? () => readRefreshIdentityPushRows(sql, accountId, deviceId)
        : undefined
    );

    this.notifyRefreshedAuth(c.req.raw, { accountId, deviceId, session });
    return c.json({ accountId, userId: accountId, isAnon: false }, 200);
  }

  private notifyRefreshedAuth(
    request: Request,
    input: {
      readonly accountId: string;
      readonly deviceId: string;
      readonly session: {
        readonly authenticatedAt?: Date | null;
        readonly synthetic?: boolean;
        readonly linkedAccount?: {
          readonly populationAddress?: boolean;
        } | null;
      };
    }
  ): void {
    const synthetic = resolvedSessionSynthetic(input.session);
    const authenticatedAtMs = input.session.authenticatedAt?.getTime();
    this.onAuthResolved?.(request, {
      actorId: input.accountId,
      accountId: input.accountId,
      deviceId: input.deviceId,
      isAnon: false,
      ...(synthetic === undefined ? {} : { synthetic }),
      ...(authenticatedAtMs === undefined ? {} : { authenticatedAtMs }),
    });
  }

  private async markSyntheticDevice(c: AuthRouteContext) {
    const authServer = c.get('authServer');
    const recognize = authServer.isSyntheticMonitorCredential?.bind(authServer);
    if (recognize === undefined) return c.json({ error: 'not_found' }, 404);
    const presented =
      c.req.header(SYNTHETIC_MONITOR_TOKEN_HEADER)?.trim() ?? '';
    if (presented.length === 0 || !(await recognize(presented)))
      return c.json({ error: 'unauthorized' }, 401);
    const deviceId = requireDeviceId(c.req.header(ANON_ID_HEADER));
    const sql = c.get('sqlClient');
    const userId = await new AnonUserService(
      sql,
      this.resolved
    ).markDeviceUserSynthetic(deviceId, this.resolved.clock.now);
    if (userId === null) return c.json({ error: 'device_not_bound' }, 409);
    await this.userDomainWritten([userId], () =>
      readSyntheticDevicePushRows(sql, userId)
    );
    this.onAuthResolved?.(c.req.raw, {
      actorId: userId,
      accountId: userId,
      deviceId,
      isAnon: true,
      synthetic: true,
    });
    return c.json({ userId }, 200);
  }
}
