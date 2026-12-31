import { present } from '@platform/assert-shared/present';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { managedInsertColumns } from '@platform/sync-engine-shared/managed-columns';
import type { CreateId } from '@platform/uuid-shared/create-id';

import { bearerAccountCache } from './account-privacy';
import { toJsonRecord } from './linked-account-providers';

type UserIdRow = { readonly user_id: string };

export type ExternalAccountWriteArgs = {
  readonly userId: string;
  readonly provider: string;
  readonly externalId: string;
  readonly metadata?: Record<string, unknown>;
  readonly now: () => number;
  readonly createId: CreateId;
};

function parseMetadata(value: unknown): Record<string, unknown> {
  return toJsonRecord(value) ?? {};
}

export class ExternalAccountRepository {
  constructor(private readonly db: SqlTx) {}

  async findUserIdByProviderExternalId(
    provider: string,
    externalId: string
  ): Promise<string | null> {
    const rows = await this.db.query(sql<UserIdRow>`
      SELECT user_id
      FROM auth_external_accounts
      WHERE provider = ${provider}
        AND external_id = ${externalId}
      LIMIT 1
    `);
    const userId = rows[0]?.user_id;
    return typeof userId === 'string' && userId.length > 0 ? userId : null;
  }

  async readExternalAccountId(
    userId: string,
    provider: string
  ): Promise<string | null> {
    const rows = await this.db.query(sql<{ external_id: string | null }>`
      SELECT external_id
      FROM auth_external_accounts
      WHERE user_id = ${userId}
        AND provider = ${provider}
      LIMIT 1
    `);
    const externalId = rows[0]?.external_id;
    return typeof externalId === 'string' && externalId.length > 0
      ? externalId
      : null;
  }

  async listExternalAccountsByPrefix(
    userId: string,
    prefix: string
  ): Promise<{ readonly provider: string; readonly externalId: string }[]> {
    const rows = await this.db.query(sql<{
      provider: string;
      external_id: string | null;
    }>`
      SELECT provider, external_id
      FROM auth_external_accounts
      WHERE user_id = ${userId}
      ORDER BY provider ASC
    `);
    return rows.flatMap(({ provider, external_id }) =>
      provider.startsWith(prefix) &&
      typeof external_id === 'string' &&
      external_id.length > 0
        ? [{ provider, externalId: external_id }]
        : []
    );
  }

  async readAccountEmail(userId: string): Promise<string | null> {
    const rows = await this.db.query(sql<{ metadata: unknown }>`
      SELECT metadata
      FROM auth_external_accounts
      WHERE user_id = ${userId}
        AND deleted_at IS NULL
      ORDER BY created_at ASC
    `);
    for (const row of rows) {
      const email = parseMetadata(row.metadata)['email'];
      if (typeof email === 'string' && email.trim().length > 0) {
        return email.trim();
      }
    }
    return null;
  }

  async insertUser(args: {
    readonly userId: string;
    readonly now: () => number;
    readonly createId: CreateId;
    readonly createdAt?: string;
    readonly isAnon?: boolean;
  }): Promise<void> {
    const isAnon = args.isAnon ?? false;
    const managed = managedInsertColumns(args.createId, args.now, args.userId);
    const created = args.createdAt ?? managed.created_at;
    await this.db.run(sql<void>`
      INSERT INTO auth_users (id, created_at, updated_at, is_anon)
      VALUES (
        ${managed.id},
        ${created},
        ${managed.updated_at},
        ${isAnon}
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }

  async upsertExternalAccount(args: ExternalAccountWriteArgs): Promise<void> {
    const id = `${args.provider}:${args.externalId}`;
    const managed = managedInsertColumns(args.createId, args.now, id);
    const metadataJson = JSON.stringify(args.metadata ?? {});
    await this.db.run(sql<void>`
      INSERT INTO auth_external_accounts (
        id,
        created_at,
        updated_at,
        user_id,
        provider,
        external_id,
        metadata
      )
      VALUES (
        ${managed.id},
        ${managed.created_at},
        ${managed.updated_at},
        ${args.userId},
        ${args.provider},
        ${args.externalId},
        ${metadataJson}
      )
      ON CONFLICT (provider, external_id) DO UPDATE SET
        metadata = excluded.metadata,
        updated_at = excluded.updated_at
      WHERE auth_external_accounts.user_id = excluded.user_id
        AND auth_external_accounts.deleted_at IS NULL
    `);
  }

  async insertExternalAccountOrGet(
    args: ExternalAccountWriteArgs
  ): Promise<string> {
    const id = `${args.provider}:${args.externalId}`;
    const managed = managedInsertColumns(args.createId, args.now, id);
    const metadataJson = JSON.stringify(args.metadata ?? {});
    await this.db.run(sql<void>`
      INSERT INTO auth_external_accounts (
        id,
        created_at,
        updated_at,
        user_id,
        provider,
        external_id,
        metadata
      )
      VALUES (
        ${managed.id},
        ${managed.created_at},
        ${managed.updated_at},
        ${args.userId},
        ${args.provider},
        ${args.externalId},
        ${metadataJson}
      )
      ON CONFLICT (provider, external_id) DO NOTHING
    `);
    const ownerId = await this.findUserIdByProviderExternalId(
      args.provider,
      args.externalId
    );
    if (ownerId === null) {
      throw new Error(
        `auth_external_accounts row missing after insert (${args.provider}/${args.externalId})`
      );
    }
    return ownerId;
  }

  async claimExternalAccount(
    args: ExternalAccountWriteArgs
  ): Promise<{ readonly ownerId: string; readonly claimed: boolean }> {
    const id = `${args.provider}:${args.externalId}`;
    const managed = managedInsertColumns(args.createId, args.now, id);
    const metadataJson = JSON.stringify(args.metadata ?? {});
    const inserted = await this.db.query(sql<UserIdRow>`
      INSERT INTO auth_external_accounts (
        id,
        created_at,
        updated_at,
        user_id,
        provider,
        external_id,
        metadata
      )
      VALUES (
        ${managed.id},
        ${managed.created_at},
        ${managed.updated_at},
        ${args.userId},
        ${args.provider},
        ${args.externalId},
        ${metadataJson}
      )
      ON CONFLICT (provider, external_id) DO NOTHING
      RETURNING user_id
    `);
    if (inserted.length > 0) return { ownerId: args.userId, claimed: true };
    const found = await this.findUserIdByProviderExternalId(
      args.provider,
      args.externalId
    );
    const ownerId = present(
      found,
      'auth_external_accounts row after a conflicting insert'
    );
    return { ownerId, claimed: false };
  }

  async insertExternalAccountIfAbsent(
    args: ExternalAccountWriteArgs
  ): Promise<void> {
    const id = `${args.provider}:${args.externalId}`;
    const managed = managedInsertColumns(args.createId, args.now, id);
    const metadataJson = JSON.stringify(args.metadata ?? {});
    await this.db.run(sql<void>`
      INSERT INTO auth_external_accounts (
        id,
        created_at,
        updated_at,
        user_id,
        provider,
        external_id,
        metadata
      )
      SELECT
        ${managed.id},
        ${managed.created_at},
        ${managed.updated_at},
        ${args.userId},
        ${args.provider},
        ${args.externalId},
        ${metadataJson}
      WHERE NOT EXISTS (
        SELECT 1
        FROM auth_external_accounts
        WHERE user_id = ${args.userId}
          AND provider = ${args.provider}
      )
      ON CONFLICT (provider, external_id) DO NOTHING
    `);
  }

  async findUserIdByPrimaryAuthExternalId(
    primaryAuthProvider: string,
    externalUserId: string
  ): Promise<string | null> {
    return this.findUserIdByProviderExternalId(
      primaryAuthProvider,
      externalUserId
    );
  }

  async replaceExternalAccountId(args: {
    readonly userId: string;
    readonly provider: string;
    readonly externalId: string;
    readonly now: () => number;
  }): Promise<void> {
    const nowIso = new Date(args.now()).toISOString();
    await this.db.run(sql<void>`
      UPDATE auth_external_accounts
      SET external_id = ${args.externalId},
          updated_at = ${nowIso}
      WHERE user_id = ${args.userId}
        AND provider = ${args.provider}
        AND deleted_at IS NULL
    `);
    bearerAccountCache.invalidateAccount(args.userId);
  }
}
