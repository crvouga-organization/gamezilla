import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { join, raw } from '@platform/sql-shared/sql';

export type DispatchableTxItem = {
  readonly kind: 'read' | 'write';
  readonly query: Sql<Record<string, unknown>>;
  readonly hasReturning?: boolean;
  readonly skipAllNullRows?: boolean;
  readonly stripTopLevelNulls?: boolean;
  readonly parseCell: (
    cell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly reject: (error: unknown) => void;
  readonly runDirect: (db: SqlTx) => Promise<void>;
};

export type TxChunkScheduleLimits = {
  readonly timestampColumns: ReadonlySet<string>;
  readonly inTransaction: boolean;
};

function cteForItem(item: DispatchableTxItem, index: number): Sql<unknown> {
  if (item.kind === 'read') {
    return sql`${raw(`_b${String(index)}`)} AS MATERIALIZED (${item.query})`;
  }
  return item.hasReturning === true
    ? sql`${raw(`_w${String(index)}`)} AS (${item.query})`
    : sql`${raw(`_w${String(index)}`)} AS (${item.query} RETURNING 1 AS _c)`;
}

function strippedRowsExpr(cte: string, alias: string): string {
  return `(SELECT jsonb_agg(COALESCE((SELECT jsonb_object_agg(k, v) FROM jsonb_each(to_jsonb(_r)) AS _e(k, v) WHERE v <> 'null'::jsonb), '{}'::jsonb)) FROM ${cte} AS _r) AS ${alias}`;
}

function columnarOrJsonbRowsExpr(cte: string, alias: string): string {
  return `CASE WHEN (SELECT count(*) FROM ${cte}) <= 1 THEN (SELECT jsonb_agg(_r) FROM ${cte} AS _r) ELSE json_build_object('k', (SELECT json_agg(key) FROM json_object_keys((SELECT row_to_json(_t) FROM ${cte} AS _t LIMIT 1)) AS key), 'r', (SELECT json_agg((SELECT json_agg(value) FROM json_each(row_to_json(_r)))) FROM ${cte} AS _r)) END AS ${alias}`;
}

function projectionForItem(
  item: DispatchableTxItem,
  index: number
): Sql<unknown> {
  const alias = `_r${String(index)}`;
  if (item.kind === 'read') {
    const cte = `_b${String(index)}`;
    return raw(
      item.stripTopLevelNulls === true
        ? strippedRowsExpr(cte, alias)
        : columnarOrJsonbRowsExpr(cte, alias)
    );
  }
  const cte = `_w${String(index)}`;
  if (item.hasReturning !== true) {
    return raw(`(SELECT count(*) FROM ${cte}) AS _c${String(index)}`);
  }
  if (item.skipAllNullRows === true) {
    return raw(
      `(SELECT jsonb_agg(_r) FROM ${cte} AS _r WHERE _r IS NOT NULL) AS ${alias}`
    );
  }
  return raw(
    item.stripTopLevelNulls === true
      ? strippedRowsExpr(cte, alias)
      : columnarOrJsonbRowsExpr(cte, alias)
  );
}

function cellKey(item: DispatchableTxItem, index: number): string {
  if (item.kind === 'read' || item.hasReturning === true) {
    return `_r${String(index)}`;
  }
  return `_c${String(index)}`;
}

function buildCombinedTxSql(
  chunk: readonly DispatchableTxItem[]
): Sql<Record<string, unknown>> {
  const ctes = join(
    chunk.map((item, index) => cteForItem(item, index)),
    ', '
  );
  const projections = join(
    chunk.map((item, index) => projectionForItem(item, index)),
    ', '
  );
  return sql<Record<string, unknown>>`WITH ${ctes} SELECT ${projections}`;
}

function settleCombinedTxChunk(
  chunk: readonly DispatchableTxItem[],
  container: Record<string, unknown>,
  timestampColumns: ReadonlySet<string>
): (() => void)[] | null {
  const settlers: (() => void)[] = [];
  try {
    for (let index = 0; index < chunk.length; index += 1) {
      const item = chunk[index];
      if (item === undefined) continue;
      settlers.push(
        item.parseCell(container[cellKey(item, index)], timestampColumns)
      );
    }
  } catch {
    return null;
  }
  return settlers;
}

function rejectTxChunk(
  chunk: readonly DispatchableTxItem[],
  error: unknown
): void {
  for (const item of chunk) item.reject(error);
}

function dispatchTxChunk(
  db: SqlTx,
  chunk: readonly DispatchableTxItem[],
  timestampColumns: ReadonlySet<string>
): Promise<void> {
  if (chunk.length === 1) {
    const single = chunk[0];
    return single === undefined ? Promise.resolve() : single.runDirect(db);
  }
  return db.query(buildCombinedTxSql(chunk)).then(
    (rows) => {
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedTxChunk(chunk, container, timestampColumns);
      if (settlers !== null) {
        for (const settle of settlers) settle();
        return;
      }
      const error = new Error(
        'coalesced transaction batch returned malformed rows'
      );
      rejectTxChunk(chunk, error);
      throw error;
    },
    (error: unknown) => {
      rejectTxChunk(chunk, error);
      throw error;
    }
  );
}

type WaveFailure = {
  failed: boolean;
  error?: unknown;
};

type SchedulerState = {
  chain: Promise<void> | null;
  unsentChunks: number;
  pendingCommit: (() => void) | null;
};

function trackSchedulerChain(state: SchedulerState, tail: Promise<void>): void {
  state.chain = tail;
  void tail.finally(() => {
    if (state.chain === tail) state.chain = null;
  });
}

function firePendingCommit(state: SchedulerState, aborted: boolean): void {
  if (state.unsentChunks > 0 || state.pendingCommit === null) return;
  const commit = state.pendingCommit;
  state.pendingCommit = null;
  if (!aborted) commit();
}

function runChainedChunk(args: {
  readonly db: SqlTx;
  readonly limits: TxChunkScheduleLimits;
  readonly state: SchedulerState;
  readonly waveFailure: WaveFailure;
  readonly chunk: readonly DispatchableTxItem[];
}): Promise<void> | undefined {
  const { db, limits, state, waveFailure, chunk } = args;
  state.unsentChunks -= 1;
  if (limits.inTransaction && waveFailure.failed) {
    rejectTxChunk(chunk, waveFailure.error);
    firePendingCommit(state, true);
    return undefined;
  }
  const dispatched = dispatchTxChunk(db, chunk, limits.timestampColumns).catch(
    (error: unknown) => {
      waveFailure.failed = true;
      waveFailure.error = error;
    }
  );
  firePendingCommit(state, false);
  return dispatched;
}

function enqueueChainedChunks(
  db: SqlTx,
  limits: TxChunkScheduleLimits,
  state: SchedulerState,
  chunks: readonly (readonly DispatchableTxItem[])[]
): void {
  const waveFailure: WaveFailure = { failed: false };
  const startIndex = state.chain === null ? 1 : 0;
  let tail: Promise<void> =
    state.chain ??
    (chunks[0] === undefined
      ? Promise.resolve()
      : dispatchTxChunk(db, chunks[0], limits.timestampColumns).catch(
          (error: unknown) => {
            waveFailure.failed = true;
            waveFailure.error = error;
          }
        ));
  state.unsentChunks += chunks.length - startIndex;
  for (let index = startIndex; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    if (chunk === undefined) continue;
    tail = tail.then(() =>
      runChainedChunk({ db, limits, state, waveFailure, chunk })
    );
  }
  trackSchedulerChain(state, tail);
}

export function createTxChunkScheduler(
  db: SqlTx,
  limits: TxChunkScheduleLimits
) {
  const state: SchedulerState = {
    chain: null,
    unsentChunks: 0,
    pendingCommit: null,
  };

  return {
    dispatch(chunks: readonly (readonly DispatchableTxItem[])[]): void {
      if (state.chain === null && chunks.length === 1) {
        const single = chunks[0];
        if (single !== undefined) {
          void dispatchTxChunk(db, single, limits.timestampColumns).catch(
            () => undefined
          );
        }
        return;
      }
      enqueueChainedChunks(db, limits, state, chunks);
    },
    afterChain<T>(work: () => Promise<T>): Promise<T> {
      if (state.chain === null) return work();
      const next = state.chain.then(work);
      trackSchedulerChain(
        state,
        next.then(
          () => undefined,
          () => undefined
        )
      );
      return next;
    },
    scheduleCommit(commit: () => void): void {
      if (state.unsentChunks === 0) {
        commit();
        return;
      }
      state.pendingCommit = commit;
    },
  };
}
