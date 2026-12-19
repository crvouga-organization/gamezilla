import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { VerifiedSession } from '@pkgs/auth-root-shared-ts/verified-session';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { assertUuid } from '@pkgs/uuid-shared-ts/uuid';
import { AnonUserService } from './anon-user-service';
import type { AppAuthContext } from './auth-context';
import { buildAppAuthContext } from './auth-context';
import { assertDeviceId } from './device-id';
import { EnsureInternalAccountUseCase } from './ensure-internal-account-use-case';
import { sessionTelemetryPopulation } from './session-telemetry-population';

const ACCOUNT_CACHE_TTL_MS = 60_000;
const ACCOUNT_CACHE_MAX = 128;
type AccountCacheEntry = { readonly accountId: string; readonly exp: number };
type AccountCache = Map<string, AccountCacheEntry>;
const accountIdCaches = new WeakMap<SqlClient, AccountCache>();

function cacheFor(db: SqlClient): AccountCache {
  let cache = accountIdCaches.get(db);
  if (cache === undefined) {
    cache = new Map();
    accountIdCaches.set(db, cache);
  }
  return cache;
}

function accountCacheKey(deviceId: string, externalUserId: string): string {
  return `${deviceId}\0${externalUserId}`;
}

function readCachedAccountId(
  cache: AccountCache,
  key: string,
  now: () => number
): string | null {
  const hit = cache.get(key);
  if (hit === undefined) return null;
  if (hit.exp <= now()) {
    cache.delete(key);
    return null;
  }
  return hit.accountId;
}

function writeCachedAccountId(
  cache: AccountCache,
  key: string,
  accountId: string,
  now: () => number
): void {
  if (cache.size >= ACCOUNT_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, {
    accountId,
    exp: now() + ACCOUNT_CACHE_TTL_MS,
  });
}

type ExistingAccountRow = {
  readonly user_id: string;
  readonly user_deleted_at: string | null;
  readonly population_address: number | string | boolean;
};

type ResolvedAccount = {
  readonly accountId: string;
  readonly synthetic: boolean | undefined;
};

function addressIsPopulation(flag: ExistingAccountRow['population_address']) {
  return flag === true || flag === 1 || flag === '1' || flag === 't';
}

function joinedAccount(
  session: VerifiedSession,
  reportsPopulation: boolean
): ResolvedAccount | null | undefined {
  const linked = session.linkedAccount;
  if (linked === undefined || linked === null) return undefined;
  if (linked.deleted || linked.accountId.length === 0) return null;
  return {
    accountId: linked.accountId,
    synthetic:
      reportsPopulation && linked.populationAddress ? true : session.synthetic,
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

  private accountRows(
    session: VerifiedSession,
    reportsPopulation: boolean
  ): Promise<ExistingAccountRow[]> {
    if (
      !reportsPopulation ||
      session.synthetic === true ||
      session.email === null
    ) {
      return this.sql.query(sql<ExistingAccountRow>`
        SELECT ea.user_id, u.deleted_at AS user_deleted_at, 0 AS population_address
        FROM auth_external_accounts ea
        LEFT JOIN auth_users u ON u.id = ea.user_id
        WHERE ea.provider = ${this.authServer.provider}
          AND ea.external_id = ${session.externalUserId}
        ORDER BY ea.id ASC, u.id ASC
        LIMIT 1
      `);
    }
    return this.sql.query(sql<ExistingAccountRow>`
      SELECT ea.user_id, u.deleted_at AS user_deleted_at,
             CASE WHEN p.id IS NULL THEN 0 ELSE 1 END AS population_address
      FROM auth_external_accounts ea
      LEFT JOIN auth_users u ON u.id = ea.user_id
      LEFT JOIN population_users p ON p.email = ${session.email}
      WHERE ea.provider = ${this.authServer.provider}
        AND ea.external_id = ${session.externalUserId}
      ORDER BY ea.id ASC, u.id ASC
      LIMIT 1
    `);
  }

  private async lookupExistingAccount(
    session: VerifiedSession,
    reportsPopulation: boolean
  ): Promise<
    | { readonly kind: 'missing' }
    | { readonly kind: 'deleted' }
    | {
        readonly kind: 'live';
        readonly accountId: string;
        readonly populationAddress: boolean;
      }
  > {
    const rows = await this.accountRows(session, reportsPopulation);
    const row = rows[0];
    if (row === undefined) return { kind: 'missing' };
    if (row.user_deleted_at !== null || row.user_id.length === 0) {
      return { kind: 'deleted' };
    }
    return {
      kind: 'live',
      accountId: row.user_id,
      populationAddress: addressIsPopulation(row.population_address),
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

  private async cachedAccount(
    session: VerifiedSession,
    deviceId: string,
    reportsPopulation: boolean
  ): Promise<ResolvedAccount | null | undefined> {
    const cached = readCachedAccountId(
      cacheFor(this.sql),
      accountCacheKey(deviceId, session.externalUserId),
      this.time.clock.now
    );
    if (cached === null) return undefined;
    const [live, synthetic] = await Promise.all([
      this.isLiveUser(cached),
      reportsPopulation
        ? sessionTelemetryPopulation(this.sql, session)
        : session.synthetic,
    ]);
    return live ? { accountId: cached, synthetic } : null;
  }

  private remember(
    session: VerifiedSession,
    deviceId: string,
    accountId: string,
    synthetic: boolean | undefined
  ): ResolvedAccount {
    writeCachedAccountId(
      cacheFor(this.sql),
      accountCacheKey(deviceId, session.externalUserId),
      accountId,
      this.time.clock.now
    );
    return { accountId, synthetic };
  }

  private async provisionAccount(
    session: VerifiedSession,
    deviceId: string
  ): Promise<ResolvedAccount | null> {
    const [upgradeUserId, synthetic] = await Promise.all([
      new AnonUserService(this.sql, this.time).findUserIdByDeviceId(deviceId),
      sessionTelemetryPopulation(this.sql, session),
    ]);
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
    return this.remember(session, deviceId, accountId, synthetic);
  }

  private async resolveOrProvision(
    session: VerifiedSession,
    deviceId: string,
    reportsPopulation: boolean
  ): Promise<ResolvedAccount | null> {
    const joined = joinedAccount(session, reportsPopulation);
    if (joined !== undefined) return joined;

    if (session.linkedAccount === undefined) {
      const cached = await this.cachedAccount(
        session,
        deviceId,
        reportsPopulation
      );
      if (cached !== undefined) return cached;
    }

    const existing =
      session.linkedAccount === undefined
        ? await this.lookupExistingAccount(session, reportsPopulation)
        : { kind: 'missing' as const };
    if (existing.kind === 'deleted') return null;
    if (existing.kind === 'live') {
      return this.remember(
        session,
        deviceId,
        existing.accountId,
        existing.populationAddress ? true : session.synthetic
      );
    }
    return this.provisionAccount(session, deviceId);
  }

  async resolveAccountId(
    bearerToken: string,
    deviceId: string
  ): Promise<string | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    const trimmed = bearerToken.trim();
    if (trimmed.length === 0) return null;

    const session = await this.authServer.verifySessionToken(trimmed);
    if (session === null) return null;

    return this.resolveSessionAccountId(session, deviceId);
  }

  async resolveSessionAccountId(
    session: VerifiedSession,
    deviceId: string
  ): Promise<string | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    return (
      (await this.resolveOrProvision(session, deviceId, false))?.accountId ??
      null
    );
  }

  async buildAppAuthContext(
    bearerToken: string,
    deviceId: string,
    prefetch = false
  ): Promise<AppAuthContext | null> {
    assertUuid(deviceId, 'deviceId must be a valid UUID');
    const trimmed = bearerToken.trim();
    if (trimmed.length === 0) return null;

    const session = await this.authServer.verifySessionToken(
      trimmed,
      prefetch ? this.sql : undefined
    );
    if (session === null) return null;

    const resolved = await this.resolveOrProvision(session, deviceId, true);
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
