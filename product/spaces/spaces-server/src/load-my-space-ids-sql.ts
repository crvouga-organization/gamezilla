import type { SqlClient } from '@platform/sql-client-shared/interface';
import { ownLiveSpaceIdsSql } from '@product/spaces-shared/actor-visible-spaces-sql';

export class MySpaceIdsLoader {
  constructor(private readonly db: SqlClient) {}

  async load(actorId: string): Promise<string[]> {
    const rows = await this.db.query(ownLiveSpaceIdsSql(actorId));
    return rows.map((row) => row.id).filter((id) => id.length > 0);
  }
}
