import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { canonicalUserPair } from './canonical-pair';
import { pairId } from './pair-id';

export class FriendshipRepository {
  constructor(private readonly tx: SqlTx) {}

  async findId(userA: string, userB: string): Promise<string | null> {
    const { userLow, userHigh } = canonicalUserPair(userA, userB);
    const rows = await this.tx.query(sql<{ readonly id: string }>`
      SELECT id
      FROM friends_friendships
      WHERE user_low = ${userLow}
        AND user_high = ${userHigh}
        AND deleted_at IS NULL
      LIMIT 1
    `);
    return rows[0]?.id ?? null;
  }

  async exists(userA: string, userB: string): Promise<boolean> {
    return (await this.findId(userA, userB)) !== null;
  }

  async insert(args: {
    readonly userA: string;
    readonly userB: string;
    readonly sourceRequestId: string;
    readonly now: string;
  }): Promise<void> {
    const { userLow, userHigh } = canonicalUserPair(args.userA, args.userB);
    await this.tx.run(sql<unknown>`
      INSERT INTO friends_friendships (id, user_low, user_high, created_at, source_request_id, deleted_at)
      VALUES (
        ${pairId(userLow, userHigh)},
        ${userLow},
        ${userHigh},
        ${args.now},
        ${args.sourceRequestId},
        ${null}
      )
      ON CONFLICT (user_low, user_high) DO UPDATE SET
        deleted_at = NULL,
        created_at = excluded.created_at,
        source_request_id = excluded.source_request_id
    `);
  }

  async softDeleteById(id: string, now: string): Promise<void> {
    await this.tx.run(sql<unknown>`
      UPDATE friends_friendships
      SET deleted_at = ${now}
      WHERE id = ${id}
        AND deleted_at IS NULL
    `);
  }

  async softDelete(userA: string, userB: string, now: string): Promise<void> {
    const { userLow, userHigh } = canonicalUserPair(userA, userB);
    await this.tx.run(sql<unknown>`
      UPDATE friends_friendships
      SET deleted_at = ${now}
      WHERE user_low = ${userLow}
        AND user_high = ${userHigh}
        AND deleted_at IS NULL
    `);
  }

  async delete(userA: string, userB: string, now: string): Promise<void> {
    const { userLow, userHigh } = canonicalUserPair(userA, userB);
    await this.tx.run(sql<unknown>`
      UPDATE friends_friendships
      SET deleted_at = ${now}, updated_at = ${now}
      WHERE user_low = ${userLow}
        AND user_high = ${userHigh}
        AND deleted_at IS NULL
    `);
  }
}
