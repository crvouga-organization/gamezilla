import { invalidateBearerAccountCache } from '@libs/auth-shared-ts/bearer-resolve';
import type { AuthIdentity } from '@pkgs/auth-root-shared-ts/auth-identity';
import { OAUTH_PROVIDER_IDS } from '@pkgs/auth-root-shared-ts/sign-in-method';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import {
  managedInsertColumns,
  managedUpdatedAtIso,
} from '@pkgs/sync-engine-shared-ts/managed-columns';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

type MirrorRow = {
  readonly id: string;
  readonly user_id: string;
  readonly provider: string;
  readonly external_id: string;
  readonly deleted_at: string | null;
};

function identityMetadata(identity: AuthIdentity): Record<string, unknown> {
  return {
    email: identity.email,
    emailVerified: identity.emailVerified,
    isPrivateEmail: identity.isPrivateEmail,
    emailForwarding: identity.emailForwarding,
    name: identity.name,
    linkedAt: identity.linkedAt,
    lastSignInAt: identity.lastSignInAt,
  };
}

export class LinkedIdentityMirror {
  constructor(
    private readonly tx: SqlTx,
    private readonly time: {
      readonly now: () => number;
      readonly createId: CreateId;
    }
  ) {}

  async mirror(
    userId: string,
    identities: readonly AuthIdentity[]
  ): Promise<void> {
    const providers = [...OAUTH_PROVIDER_IDS];
    const present = providers.flatMap((provider) => {
      const identity = identities.find((row) => row.provider === provider);
      return identity === undefined ? [] : [identity];
    });
    const [mineRows, elsewhereRows] = await Promise.all([
      this.rowsForUser(userId, providers),
      present.length === 0
        ? Promise.resolve<readonly MirrorRow[]>([])
        : this.rowsForIdentities(present),
    ]);
    const mineByProvider = new Map(mineRows.map((row) => [row.provider, row]));
    const elsewhereByKey = new Map(
      elsewhereRows.map((row) => [`${row.provider}\0${row.external_id}`, row])
    );
    await Promise.all(
      providers.map((provider) => {
        const identity = identities.find((row) => row.provider === provider);
        const mine = mineByProvider.get(provider) ?? null;
        return identity === undefined
          ? this.tombstone(mine)
          : this.upsert(
              userId,
              identity,
              mine,
              elsewhereByKey.get(
                `${identity.provider}\0${identity.providerUserId}`
              ) ?? null
            );
      })
    );
  }

  private rowsForUser(
    userId: string,
    providers: readonly string[]
  ): Promise<readonly MirrorRow[]> {
    return new Promise<readonly MirrorRow[]>((resolve) => {
      resolve(
        this.tx.query(sql<MirrorRow>`
      SELECT id, user_id, provider, external_id, deleted_at
      FROM auth_external_accounts
      WHERE user_id = ${userId}
        AND provider IN (${join(providers)})
    `)
      );
    });
  }

  private rowsForIdentities(
    identities: readonly AuthIdentity[]
  ): Promise<readonly MirrorRow[]> {
    return new Promise<readonly MirrorRow[]>((resolve) => {
      const predicates = identities.map(
        (identity) =>
          sql`(provider = ${identity.provider} AND external_id = ${identity.providerUserId})`
      );
      resolve(
        this.tx.query(sql<MirrorRow>`
      SELECT id, user_id, provider, external_id, deleted_at
      FROM auth_external_accounts
      WHERE ${join(predicates, ' OR ')}
    `)
      );
    });
  }

  private async write(
    id: string,
    userId: string,
    identity: AuthIdentity
  ): Promise<void> {
    const nowIso = managedUpdatedAtIso(this.time.now);
    await this.tx.run(sql<undefined>`
      UPDATE auth_external_accounts
      SET user_id = ${userId},
          external_id = ${identity.providerUserId},
          metadata = ${JSON.stringify(identityMetadata(identity))},
          deleted_at = ${null},
          updated_at = ${nowIso}
      WHERE id = ${id}
    `);
  }

  private async retire(row: MirrorRow, identity: AuthIdentity): Promise<void> {
    const nowIso = managedUpdatedAtIso(this.time.now);
    const retired = `${identity.providerUserId}:retired:${this.time.createId()}`;
    await this.tx.run(sql<undefined>`
      UPDATE auth_external_accounts
      SET external_id = ${retired},
          deleted_at = COALESCE(deleted_at, ${nowIso}),
          updated_at = ${nowIso}
      WHERE id = ${row.id}
    `);
    invalidateBearerAccountCache(row.user_id);
  }

  private async upsert(
    userId: string,
    identity: AuthIdentity,
    mine: MirrorRow | null,
    elsewhere: MirrorRow | null
  ): Promise<void> {
    if (mine !== null) {
      if (elsewhere !== null && elsewhere.id !== mine.id) {
        await this.retire(elsewhere, identity);
      }
      await this.write(mine.id, userId, identity);
      return;
    }
    if (elsewhere !== null) {
      await this.write(elsewhere.id, userId, identity);
      return;
    }
    const managed = managedInsertColumns(this.time.createId, this.time.now);
    await this.tx.run(sql<undefined>`
      INSERT INTO auth_external_accounts (
        id, created_at, updated_at, user_id, provider, external_id, metadata
      )
      VALUES (
        ${managed.id}, ${managed.created_at}, ${managed.updated_at}, ${userId},
        ${identity.provider}, ${identity.providerUserId},
        ${JSON.stringify(identityMetadata(identity))}
      )
    `);
  }

  private async tombstone(mine: MirrorRow | null): Promise<void> {
    if (mine?.deleted_at !== null) return;
    const nowIso = managedUpdatedAtIso(this.time.now);
    await this.tx.run(sql<undefined>`
      UPDATE auth_external_accounts
      SET deleted_at = ${nowIso}, updated_at = ${nowIso}
      WHERE id = ${mine.id}
    `);
    invalidateBearerAccountCache(mine.user_id);
  }
}
