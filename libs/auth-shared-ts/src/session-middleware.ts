import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import querySql from '@pkgs/sql-root-shared-ts/sql';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { isUuid } from '@pkgs/uuid-shared-ts/uuid';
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

  resolveAuthContext(
    sql: SqlClient,
    request: Request,
    prefetch = false
  ): Promise<Readonly<Record<string, unknown>>> {
    return new Promise<Readonly<Record<string, unknown>>>((resolve) => {
      const header = request.headers.get('Authorization');
      const anonRaw = request.headers.get(ANON_ID_HEADER)?.trim() ?? '';

      if (header === null || !header.startsWith('Bearer ')) {
        resolve(this.resolveAnonymousContext(sql, anonRaw));
        return;
      }

      const token = header.slice('Bearer '.length).trim();
      if (token.length === 0) {
        resolve(UNAUTH_CLIENT_CONTEXT);
        return;
      }

      if (anonRaw.length === 0 || !isUuid(anonRaw)) {
        resolve(UNAUTH_CLIENT_CONTEXT);
        return;
      }
      resolve(
        this.resolveBearerContext(sql, request, {
          token,
          deviceId: anonRaw,
          prefetch,
        })
      );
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
    if (await isAccountDeletedRequest(sql, request, session.deviceId)) {
      return { accountDeleted: true };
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

async function isAccountDeletedRequest(
  sql: SqlClient,
  request: Request,
  deviceId: string
): Promise<boolean> {
  if (
    request.method !== 'POST' ||
    !new URL(request.url).pathname.endsWith('/mutations')
  ) {
    return false;
  }
  if (!isUuid(deviceId)) return false;
  const deleted = await sql.query(
    querySql<{
      id: string;
    }>`SELECT u.id FROM auth_account_devices d JOIN auth_users u ON u.id = d.user_id WHERE d.device_id = ${deviceId} AND u.deleted_at IS NOT NULL ORDER BY d.id ASC, u.id ASC LIMIT 1`
  );
  return deleted.length > 0;
}
