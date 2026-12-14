import type { MutationTraceIndex } from '@pkgs/observability-root-shared-ts/mutation-trace-index';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';

const MAX_TRACE_IDS = 16;

type TraceIdRow = { readonly trace_id: string };

type MutationTraceDb = {
  query(statement: Sql<TraceIdRow>): Promise<TraceIdRow[]>;
};

export class SqlMutationTraceIndex implements MutationTraceIndex {
  constructor(private readonly db: MutationTraceDb) {}

  async findTraceIds(mutationId: string): Promise<readonly string[]> {
    const rows = await this.db.query(sql<TraceIdRow>`
      SELECT MIN(id) AS id, trace_id
      FROM sync_engine_observability_events
      WHERE mutation_id = ${mutationId}
        AND trace_id IS NOT NULL
        AND deleted_at IS NULL
      GROUP BY trace_id
      ORDER BY trace_id ASC, id ASC
      LIMIT ${MAX_TRACE_IDS}
    `);
    return rows.map((row) => row.trace_id);
  }
}
