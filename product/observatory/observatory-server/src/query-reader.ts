import type { Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { SessionReader } from './live-session-reads';
import type {
  SyntheticPopulationPort,
  SyntheticPopulationPortFactory,
} from './ports';

export function readerOf(ctx: QueryCtx): SessionReader {
  function query<T extends Record<string, unknown>>(
    statement: Sql<T>
  ): Promise<T[]>;
  function query(statement: Sql<QueryRow>): Promise<QueryRow[]> {
    return ctx.db.query(statement);
  }
  return { query };
}

const readsMintNoIds: CreateId = () => {
  throw new Error('A read never mints ids.');
};

export function populationForRead(
  ctx: QueryCtx,
  population: SyntheticPopulationPortFactory
): SyntheticPopulationPort {
  return population({
    clock: { now: () => ctx.env.now().getTime() },
    createId: readsMintNoIds,
  });
}
