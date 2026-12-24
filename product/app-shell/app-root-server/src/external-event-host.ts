import type { ExternalEventHandlerDeclaration } from '@product/app-module-shared/server';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { processExternalEvents } from '@platform/sync-engine-server/external-events';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type ExternalEventHost = {
  readonly drain: (db: SqlClient) => Promise<number>;
};

export function createExternalEventHost(deps: {
  readonly declarations: readonly ExternalEventHandlerDeclaration[];
  readonly now: () => number;
  readonly createId: CreateId;
}): ExternalEventHost {
  return {
    async drain(db) {
      const pending = await db.query(sql<{ source: string }>`
        SELECT DISTINCT source FROM sync_engine_external_events
        WHERE status = ${'received'} AND deleted_at IS NULL
      `);
      let processed = 0;
      for (const { source } of pending) {
        const declaration = deps.declarations.find((candidate) =>
          source.startsWith(candidate.prefix)
        );
        if (declaration === undefined) continue;
        const result = await processExternalEvents(
          { db, now: deps.now, createId: deps.createId },
          source,
          declaration.handler({
            sql: db,
            now: deps.now,
            createId: deps.createId,
          })
        );
        processed += result.processed;
      }
      return processed;
    },
  };
}
