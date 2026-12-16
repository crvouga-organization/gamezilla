import { type Sql, unsafe } from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import type { SqlClient, SqlTx } from './interface';

export const SQL_BATCH_LIMIT = 32;

export async function runSqlStatements(
  tx: Pick<SqlTx, 'run' | 'runBatch'>,
  statements: readonly Sql<unknown>[]
): Promise<void> {
  if (statements.length > 1 && tx.runBatch !== undefined)
    return runSqlChunks(statements, SQL_BATCH_LIMIT, tx.runBatch.bind(tx));
  for (const statement of statements) {
    await tx.run(statement);
  }
}

export type SqlStatement = {
  readonly kind: 'query' | 'run';
  readonly text: string;
};

export type SqlStatementOutput =
  | {
      readonly kind: 'rows';
      readonly text: string;
      readonly rows: readonly Record<string, unknown>[];
    }
  | {
      readonly kind: 'changes';
      readonly text: string;
      readonly changes: number;
    };

export type ExecuteSqlStatements = (
  statements: readonly SqlStatement[]
) => Promise<readonly SqlStatementOutput[]>;

export function executeSqlStatements(
  client: SqlClient,
  statements: readonly SqlStatement[]
): Promise<readonly SqlStatementOutput[]> {
  return client.transaction(async (tx) => {
    const results: SqlStatementOutput[] = [];
    for (const statement of statements) {
      if (statement.kind === 'query')
        results.push({
          kind: 'rows',
          text: statement.text,
          rows: await tx.query<Record<string, unknown>>(unsafe(statement.text)),
        });
      else {
        const result = await tx.run(unsafe(statement.text));
        results.push({
          kind: 'changes',
          text: statement.text,
          changes: result.changes,
        });
      }
    }
    return results;
  });
}

export type OwnerLane = 'read' | 'transaction';

export type RunExclusive = <T>(
  fn: () => Promise<T>,
  lane?: OwnerLane
) => Promise<T>;

export const MAX_READ_OVERTAKES = 4;

const LEADING_SELECT_RE = /^\s*SELECT\b/i;
const LEADING_WITH_RE = /^\s*WITH\b/i;
const WRITE_KEYWORD_RE = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

export function isReadOnlySql(sqlText: string): boolean {
  if (LEADING_SELECT_RE.test(sqlText)) return true;
  return LEADING_WITH_RE.test(sqlText) && !WRITE_KEYWORD_RE.test(sqlText);
}

export function readLaneOfSql(sqlText: string): OwnerLane | undefined {
  return isReadOnlySql(sqlText) ? 'read' : undefined;
}

type QueueJob = {
  readonly lane: OwnerLane | undefined;
  overtaken: number;
  readonly run: () => Promise<void>;
};

function enqueueJob(waiting: QueueJob[], job: QueueJob): void {
  let at = waiting.length;
  if (job.lane === 'transaction') {
    for (const ahead of waiting.toReversed()) {
      if (ahead.lane !== 'read' || ahead.overtaken >= MAX_READ_OVERTAKES) break;
      ahead.overtaken += 1;
      at -= 1;
    }
  }
  waiting.splice(at, 0, job);
}

export function createOwnerQueue(): RunExclusive {
  const waiting: QueueJob[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const runHead = (): Promise<void> | undefined => waiting.shift()?.run();
  return <T>(fn: () => Promise<T>, lane?: OwnerLane): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      enqueueJob(waiting, {
        lane,
        overtaken: 0,
        run: () => Promise.resolve().then(fn).then(resolve, reject),
      });
      tail = tail.then(runHead);
    });
}
