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
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { isUuid } from '@pkgs/uuid-shared-ts/uuid';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { authRowsByTopic, createAuthWriteCapture } from './auth-write-capture';
import { EnsureAnonUserUseCase } from './ensure-anon-user-use-case';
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

export type AuthDomainWriteNotifier = (
  userIds: readonly string[],
  tables: readonly string[],
  rowsByTopic?: ReadonlyMap<
    string,
    Readonly<Record<string, readonly QueryRow[]>>
  >
) => void | Promise<void>;

export class AuthApiRoutes {
  constructor(
    private readonly clock: Clock,
    private readonly createId: CreateId,
    private readonly onUserDomainWrite?: AuthDomainWriteNotifier
  ) {}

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
    rowsByTopic?: ReadonlyMap<
      string,
      Readonly<Record<string, readonly QueryRow[]>>
    >
  ): Promise<void> {
    await this.onUserDomainWrite?.(
      userIds,
      IDENTITY_CHANGED_TABLES,
      rowsByTopic
    );
  }

  private async ensureAnonUser(c: AuthRouteContext) {
    const sql = c.get('sqlClient');
    const deviceId = requireDeviceId(c.req.header(ANON_ID_HEADER));

    const rawBody: unknown = await c.req.json().catch(() => null);
    const body = readAnonEnsureBody(rawBody);

    const capture = createAuthWriteCapture(sql, deviceId, this.resolved);
    const result = await new EnsureAnonUserUseCase(
      capture.db,
      this.resolved
    ).execute({
      deviceId,
      forceNew: body.forceNew,
      ...(body.userId !== undefined ? { userId: body.userId } : {}),
    });

    const captures = capture.captures();
    if (captures.length > 0) {
      const userIds = [result.userId, ...result.leftAccountIds];
      const rowsByTopic = await authRowsByTopic({
        db: sql,
        captures,
        userIds,
        excludedUserIds: result.leftAccountIds,
      });
      await this.userDomainWritten(userIds, rowsByTopic);
    }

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

    const capture = createAuthWriteCapture(sql, deviceId, this.resolved);
    const accountId = await new BearerAuthResolver(
      capture.db,
      authServer,
      this.resolved
    ).resolveAccountId(bearerToken, deviceId);
    if (accountId === null) {
      throw new UnauthorizedError('Invalid or expired session');
    }

    const rawBody: unknown = await c.req.json().catch(() => null);
    const body = readRefreshBody(rawBody);

    const leftAccountIds = await new AuthSnapshotRefresher(
      capture.db,
      authServer
    ).refresh({
      bearerToken,
      accountId,
      deviceId,
      deviceAttributes: body.device,
      now: this.resolved.clock.now,
      createId: this.resolved.createId,
    });

    const captures = capture.captures();
    if (captures.length > 0) {
      const userIds = [accountId, ...leftAccountIds];
      const rowsByTopic = await authRowsByTopic({
        db: sql,
        captures,
        userIds,
        excludedUserIds: leftAccountIds,
      });
      await this.userDomainWritten(userIds, rowsByTopic);
    }

    return c.json({ accountId, userId: accountId, isAnon: false }, 200);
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
    const capture = createAuthWriteCapture(sql, deviceId, this.resolved);
    const userId = await new AnonUserService(
      capture.db,
      this.resolved
    ).markDeviceUserSynthetic(deviceId, this.resolved.clock.now);
    if (userId === null) return c.json({ error: 'device_not_bound' }, 409);
    const captures = capture.captures();
    if (captures.length > 0) {
      const rowsByTopic = await authRowsByTopic({
        db: sql,
        captures,
        userIds: [userId],
      });
      await this.userDomainWritten([userId], rowsByTopic);
    }
    return c.json({ userId }, 200);
  }
}
