import { actorVisibleLiveSpacesPredicateSql } from '@product/spaces-shared/actor-visible-spaces-sql';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

export class MySpaceIdsLoader {
  constructor(private readonly db: SqlClient) {}

  async load(actorId: string): Promise<string[]> {
    const visible = actorVisibleLiveSpacesPredicateSql(actorId);
    const rows = await this.db.query(sql<{ readonly id: string }>`
      SELECT id
      FROM spaces
      WHERE ${visible}
    `);
    const ids = new Set<string>();
    for (const row of rows) {
      if (row.id.length > 0) ids.add(row.id);
    }
    return [...ids];
  }
}
