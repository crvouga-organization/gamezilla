import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

export class MemberOfSpaceIdsLoader {
  constructor(private readonly tx: SqlTx) {}

  async load(memberId: string): Promise<string[]> {
    const rows = await this.tx.query(sql<{ readonly space_id: string }>`
      SELECT space_id
      FROM spaces_users
      WHERE user_id = ${memberId}
    `);
    const ids = new Set<string>();
    for (const row of rows) {
      if (row.space_id.length > 0) ids.add(row.space_id);
    }
    return [...ids];
  }
}
