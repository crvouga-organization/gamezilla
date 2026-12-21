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
import { sessionTelemetryPopulation } from './session-telemetry-population';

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
    | { readonly kind: 'deleted'; readonly accountId: string | null }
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
      return {
        kind: 'deleted',
        accountId: row.user_id.length > 0 ? row.user_id : null,
      };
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
    reportsPopulation: boolean
  ): Promise<ResolvedAccount | undefined> {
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
    if (
      !reportsPopulation ||
      session.synthetic === true ||
      session.email === null
    ) {
      return { accountId: cached.accountId, synthetic: session.synthetic };
    }
    if (cached.populationAddress !== undefined) {
      return {
        accountId: cached.accountId,
        synthetic: cached.populationAddress ? true : session.synthetic,
      };
    }
    const synthetic = await sessionTelemetryPopulation(this.sql, session);
    const populationAddress = synthetic === true;
    bearerAccountCache.write(
      binding.cache,
      binding.key,
      {
        accountId: cached.accountId,
        externalUserId: session.externalUserId,
        populationAddress,
        readSeq: cached.seq,
      },
      this.time.clock.now
    );
    return { accountId: cached.accountId, synthetic };
  }

  private remember(args: {
    readonly session: VerifiedSession;
    readonly accountId: string;
    readonly synthetic: boolean | undefined;
    readonly populationAddress: boolean | undefined;
    readonly readSeq: number;
  }): ResolvedAccount {
    const { session, accountId, synthetic, populationAddress, readSeq } = args;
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
        populationAddress,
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
    return this.remember({
      session,
      accountId,
      synthetic,
      populationAddress:
        session.synthetic === true || session.email === null
          ? undefined
          : synthetic === true,
      readSeq,
    });
  }

  private async resolveExistingAccount(
    session: VerifiedSession,
    reportsPopulation: boolean,
    bypassCache: boolean
  ): Promise<ResolvedAccount | null | undefined> {
    if (!bypassCache) {
      const cached = await this.cachedAccount(session, reportsPopulation);
      if (cached !== undefined) return cached;
    }
    const readSeq = bearerAccountCache.currentSeq();
    const existing = await this.lookupExistingAccount(
      session,
      reportsPopulation
    );
    if (existing.kind === 'deleted') {
      if (existing.accountId !== null) {
        invalidateBearerAccountCache(existing.accountId, this.sql);
      } else {
        invalidateBearerExternalUserCache(session.externalUserId, this.sql);
      }
      return null;
    }
    if (existing.kind === 'missing') return undefined;
    const checksPopulation =
      reportsPopulation && session.synthetic !== true && session.email !== null;
    return this.remember({
      session,
      accountId: existing.accountId,
      synthetic: existing.populationAddress ? true : session.synthetic,
      populationAddress: checksPopulation
        ? existing.populationAddress
        : undefined,
      readSeq,
    });
  }

  private async resolveOrProvision(
    session: VerifiedSession,
    deviceId: string,
    reportsPopulation: boolean,
    options?: BearerResolveOptions
  ): Promise<ResolvedAccount | null> {
    const joined = joinedAccount(session, reportsPopulation);
    if (joined !== undefined) return joined;

    if (session.linkedAccount === undefined) {
      const existing = await this.resolveExistingAccount(
        session,
        reportsPopulation,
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
      (await this.resolveOrProvision(session, deviceId, false, options))
        ?.accountId ?? null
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

    const resolved = await this.resolveOrProvision(
      session,
      deviceId,
      true,
      options
    );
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
