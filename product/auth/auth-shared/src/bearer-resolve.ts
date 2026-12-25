import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { VerifiedSession } from '@pkgs/auth-root-shared-ts/verified-session';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { assertUuid } from '@pkgs/uuid-shared-ts/uuid';
import { bearerAccountCache } from './account-privacy';
import { AnonUserService } from './anon-user-service';
import type { AppAuthContext } from './auth-context';
import { buildAppAuthContext } from './auth-context';
import { assertDeviceId } from './device-id';
import { EnsureInternalAccountUseCase } from './ensure-internal-account-use-case';

export function clearBearerAccountCache(): void {
  bearerAccountCache.clear();
}

export function invalidateBearerAccountCache(
  accountId: string,
  db?: SqlClient
): void {
  bearerAccountCache.invalidateAccount(accountId, db);
}

export function invalidateBearerExternalUserCache(
  externalUserId: string,
  db?: SqlClient
): void {
  bearerAccountCache.invalidateExternalUser(externalUserId, db);
}

export type BearerResolveOptions = {
  readonly bypassCache?: boolean;
};

type ExistingAccountRow = {
  readonly user_id: string;
  readonly user_deleted_at: string | null;
};

type ResolvedAccount = {
  readonly accountId: string;
  readonly synthetic: boolean | undefined;
};

function joinedAccount(
  session: VerifiedSession
): ResolvedAccount | null | undefined {
  const linked = session.linkedAccount;
  if (linked === undefined || linked === null) return undefined;
  if (linked.deleted || linked.accountId.length === 0) return null;
  return {
    accountId: linked.accountId,
    synthetic: session.synthetic,
  };
}

export class BearerAuthResolver {
  constructor(
    private readonly sql: SqlClient,
    private readonly authServer: AuthServerPort,
    private readonly time: {
      readonly clock: Clock;
      readonly createId: CreateId;
    }
  ) {}

  private accountRows(session: VerifiedSession): Promise<ExistingAccountRow[]> {
    return this.sql.query(sql<ExistingAccountRow>`
      SELECT ea.user_id, u.deleted_at AS user_deleted_at
      FROM auth_external_accounts ea
      LEFT JOIN auth_users u ON u.id = ea.user_id
      WHERE ea.provider = ${this.authServer.provider}
        AND ea.external_id = ${session.externalUserId}
      ORDER BY ea.id ASC, u.id ASC
      LIMIT 1
    `);
  }

  private async lookupExistingAccount(session: VerifiedSession): Promise<
    | { readonly kind: 'missing' }
    | { readonly kind: 'deleted'; readonly accountId: string | null }
    | {
        readonly kind: 'live';
        readonly accountId: string;
      }
  > {
    const rows = await this.accountRows(session);
    const row = rows[0];
    if (row === undefined) return { kind: 'missing' };
    if (row.user_deleted_at !== null || row.user_id.length === 0) {
      return {
        kind: 'deleted',
        accountId: row.user_id.length > 0 ? row.user_id : null,
      };
    }
    return {
      kind: 'live',
      accountId: row.user_id,
    };
  }

  private async isLiveUser(userId: string): Promise<boolean> {
    const live = await this.sql.query(
      sql<
        Record<string, unknown>
      >`SELECT id FROM auth_users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1`
    );
    return live.length > 0;
  }

  private cachedAccount(session: VerifiedSession): ResolvedAccount | undefined {
    const binding = bearerAccountCache.bindingFor(
      this.sql,
      this.authServer.provider,
      session.externalUserId,
      session.email
    );
    const cached = bearerAccountCache.read(
      binding.cache,
      binding.key,
      this.time.clock.now
    );
    if (cached === null) return undefined;
    return { accountId: cached.accountId, synthetic: session.synthetic };
  }

  private remember(args: {
    readonly session: VerifiedSession;
    readonly accountId: string;
    readonly synthetic: boolean | undefined;
    readonly readSeq: number;
  }): ResolvedAccount {
    const { session, accountId, synthetic, readSeq } = args;
    const binding = bearerAccountCache.bindingFor(
      this.sql,
      this.authServer.provider,
      session.externalUserId,
      session.email
    );
    bearerAccountCache.write(
      binding.cache,
      binding.key,
      {
        accountId,
        externalUserId: session.externalUserId,
        readSeq,
      },
      this.time.clock.now
    );
    return { accountId, synthetic };
  }

  private async provisionAccount(
    session: VerifiedSession,
    deviceId: string
  ): Promise<ResolvedAccount | null> {
    const readSeq = bearerAccountCache.currentSeq();
    const upgradeUserId = await new AnonUserService(
      this.sql,
      this.time
    ).findUserIdByDeviceId(deviceId);
    const { synthetic } = session;
    const accountId = await new EnsureInternalAccountUseCase(
      this.sql,
      this.time,
      this.authServer
    ).execute({
      externalUserId: session.externalUserId,
      ...(synthetic === undefined ? {} : { synthetic }),
      upgradeUserId,
    });
    if (accountId === null || !(await this.isLiveUser(accountId))) return null;
    return this.remember({
      session,
      accountId,
      synthetic,
      readSeq,
    });
  }

  private async resolveExistingAccount(
    session: VerifiedSession,
    bypassCache: boolean
  ): Promise<ResolvedAccount | null | undefined> {
    if (!bypassCache) {
      const cached = this.cachedAccount(session);
      if (cached !== undefined) return cached;
    }
    const readSeq = bearerAccountCache.currentSeq();
    const existing = await this.lookupExistingAccount(session);
    if (existing.kind === 'deleted') {
      if (existing.accountId !== null) {
        invalidateBearerAccountCache(existing.accountId, this.sql);
      } else {
        invalidateBearerExternalUserCache(session.externalUserId, this.sql);
      }
      return null;
    }
    if (existing.kind === 'missing') return undefined;
    return this.remember({
      session,
      accountId: existing.accountId,
      synthetic: session.synthetic,
      readSeq,
    });
  }

  private async resolveOrProvision(
    session: VerifiedSession,
    deviceId: string,
    options?: BearerResolveOptions
  ): Promise<ResolvedAccount | null> {
    const joined = joinedAccount(session);
    if (joined !== undefined) return joined;

    if (session.linkedAccount === undefined) {
      const existing = await this.resolveExistingAccount(
        session,
        options?.bypassCache === true
      );
      if (existing !== undefined) return existing;
    }
    return this.provisionAccount(session, deviceId);
  }

  async resolveAccountId(
    bearerToken: string,
    deviceId: string,
    options?: BearerResolveOptions
  ): Promise<string | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    const trimmed = bearerToken.trim();
    if (trimmed.length === 0) return null;

    const session = await this.authServer.verifySessionToken(trimmed);
    if (session === null) return null;

    return this.resolveSessionAccountId(session, deviceId, options);
  }

  async resolveSessionAccountId(
    session: VerifiedSession,
    deviceId: string,
    options?: BearerResolveOptions
  ): Promise<string | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    return (
      (await this.resolveOrProvision(session, deviceId, options))?.accountId ??
      null
    );
  }

  async buildAppAuthContext(
    bearerToken: string,
    deviceId: string,
    prefetch = false,
    options?: BearerResolveOptions
  ): Promise<AppAuthContext | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    const trimmed = bearerToken.trim();
    if (trimmed.length === 0) return null;

    const session = await this.authServer.verifySessionToken(
      trimmed,
      prefetch ? this.sql : undefined
    );
    if (session === null) return null;

    const resolved = await this.resolveOrProvision(session, deviceId, options);
    if (resolved === null) return null;
    const { accountId, synthetic } = resolved;

    assertDeviceId(deviceId);
    return buildAppAuthContext({
      deviceId,
      accountId,
      myId: accountId,
      isAnon: false,
      ...(synthetic === undefined ? {} : { synthetic }),
      ...(session.authenticatedAt === null
        ? {}
        : { authenticatedAtMs: session.authenticatedAt.getTime() }),
    });
  }
}
