import type { Clock } from '@platform/clock-shared/types';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import querySql from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isUuid } from '@platform/uuid-shared/uuid';
import { AnonUserService } from './anon-user-service';
import type { AppAuth, AppAuthContext, AppClientContext } from './auth-context';
import { appAuth, buildAppAuthContext } from './auth-context';
import { BearerAuthResolver } from './bearer-resolve';

export const ANON_ID_HEADER = 'x-anon-id';

const UNAUTH_CLIENT_CONTEXT: AppClientContext = {};

async function buildAnonAppAuthContext(
  sql: SqlClient,
  deviceId: string,
  time: { readonly clock: Clock; readonly createId: CreateId }
): Promise<AppAuthContext | null> {
  if (!isUuid(deviceId)) return null;
  const state = await new AnonUserService(sql, time).findAnonStateByDeviceId(
    deviceId
  );
  if (state === null || !state.isAnon) return null;
  return buildAppAuthContext({
    ...(state.synthetic ? { synthetic: true } : {}),
    deviceId,
    accountId: state.userId,
    myId: state.userId,
    isAnon: state.isAnon,
  });
}

export class SessionAuth {
  constructor(
    private readonly authServer: AuthServerPort,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    },
    private readonly admit?: (db: SqlClient, auth: AppAuth) => Promise<void>
  ) {}

  async resolveAuthContext(
    sql: SqlClient,
    request: Request,
    prefetch = false
  ): Promise<Readonly<Record<string, unknown>>> {
    const header = request.headers.get('Authorization');
    const anonRaw = request.headers.get(ANON_ID_HEADER)?.trim() ?? '';

    if (header === null || !header.startsWith('Bearer ')) {
      return this.resolveAnonymousContext(sql, anonRaw);
    }

    const token = header.slice('Bearer '.length).trim();
    if (token.length === 0) {
      return UNAUTH_CLIENT_CONTEXT;
    }

    if (anonRaw.length === 0 || !isUuid(anonRaw)) {
      return UNAUTH_CLIENT_CONTEXT;
    }
    return this.resolveBearerContext(sql, request, {
      token,
      deviceId: anonRaw,
      prefetch,
    });
  }

  private async resolveAnonymousContext(
    sql: SqlClient,
    anonRaw: string
  ): Promise<Readonly<Record<string, unknown>>> {
    if (anonRaw.length === 0) return UNAUTH_CLIENT_CONTEXT;
    return (
      (await buildAnonAppAuthContext(sql, anonRaw, this.time)) ??
      UNAUTH_CLIENT_CONTEXT
    );
  }

  private async resolveBearerContext(
    sql: SqlClient,
    request: Request,
    session: {
      readonly token: string;
      readonly deviceId: string;
      readonly prefetch: boolean;
    }
  ): Promise<Readonly<Record<string, unknown>>> {
    const ctx = await new BearerAuthResolver(
      sql,
      this.authServer,
      this.time
    ).buildAppAuthContext(session.token, session.deviceId, session.prefetch, {
      bypassCache: isAuthoritativeAuthRequest(request),
    });
    if (ctx !== null) {
      const decoded = appAuth(ctx);
      if (decoded !== null) await this.admit?.(sql, decoded);
      return ctx;
    }
    if (isSaveRequest(request)) {
      return (await isAccountDeleted(sql, session.deviceId))
        ? { accountDeleted: true }
        : UNAUTH_CLIENT_CONTEXT;
    }
    return this.resolveAnonymousContext(sql, session.deviceId);
  }
}

function isAuthoritativeAuthRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return false;
  if (method !== 'POST') return true;
  const pathname = new URL(request.url).pathname;
  return (
    pathname.endsWith('/mutations') ||
    pathname.includes('/identity/') ||
    pathname.includes('/privacy/') ||
    pathname.includes('/auth/')
  );
}

function isSaveRequest(request: Request): boolean {
  return (
    request.method === 'POST' &&
    new URL(request.url).pathname.endsWith('/mutations')
  );
}

async function isAccountDeleted(
  sql: SqlClient,
  deviceId: string
): Promise<boolean> {
  const deleted = await sql.query(
    querySql<{
      id: string;
    }>`SELECT u.id FROM auth_account_devices d JOIN auth_users u ON u.id = d.user_id WHERE d.device_id = ${deviceId} AND u.deleted_at IS NOT NULL ORDER BY d.id ASC, u.id ASC LIMIT 1`
  );
  return deleted.length > 0;
}
