import { assertSqlIdentifier } from '@platform/sql-shared/assert-sql-identifier';
import { raw, type Sql, unsafe } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type {
  ProgramPreparer,
  ProgramRunner,
  SqlClient,
  SqlTx,
} from './interface';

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

export async function runWithSqlSavepoint(args: {
  readonly tx: SqlTx;
  readonly name: string;
  readonly run: () => Promise<void>;
  readonly onRollback: (error: unknown) => Promise<void>;
  readonly shouldRethrow?: (error: unknown) => boolean;
}): Promise<boolean> {
  assertSqlIdentifier(args.name, 'savepoint');
  await args.tx.run(raw(`SAVEPOINT ${args.name}`));
  try {
    await args.run();
    await args.tx.run(raw(`RELEASE SAVEPOINT ${args.name}`));
    return true;
  } catch (error) {
    if (args.shouldRethrow?.(error)) throw error;
    await args.tx.run(raw(`ROLLBACK TO SAVEPOINT ${args.name}`));
    await args.tx.run(raw(`RELEASE SAVEPOINT ${args.name}`));
    await args.onRollback(error);
    return false;
  }
}

export const transactionPrograms = new WeakMap<SqlClient, ProgramRunner>();
export const transactionProgramPreparers = new WeakMap<
  object,
  ProgramPreparer
>();

export type ProgramPrepareInput =
  | { readonly kind: 'prepare'; readonly target: 'base' }
  | { readonly kind: 'prepare'; readonly target: 'held-topics' }
  | {
      readonly kind: 'prepare';
      readonly target: 'replay';
      readonly gamesLoaded: boolean;
    };

type PreparedEntry = Promise<void> | true;
const preparedProgramCaches = new WeakMap<object, Map<string, PreparedEntry>>();

function programPrepareKey(module: string, input: ProgramPrepareInput): string {
  return input.target === 'replay'
    ? `${module}:r${input.gamesLoaded ? '1' : '0'}`
    : `${module}:${input.target}`;
}

export function preparedProgramEntry(
  db: object,
  module: string,
  input: ProgramPrepareInput
): PreparedEntry | undefined {
  return preparedProgramCaches.get(db)?.get(programPrepareKey(module, input));
}

export function prepareSqliteProgram(
  db: object,
  module: string,
  input: ProgramPrepareInput
): Promise<void> | undefined {
  const prepare = transactionProgramPreparers.get(db);
  if (prepare === undefined) return undefined;
  let cache = preparedProgramCaches.get(db);
  if (cache === undefined) {
    cache = new Map();
    preparedProgramCaches.set(db, cache);
  }
  const key = programPrepareKey(module, input);
  const existing = cache.get(key);
  if (existing !== undefined) return existing === true ? undefined : existing;
  const pending = prepare({ module, input }).then(
    () => {
      cache.set(key, true);
    },
    () => {
      if (cache.get(key) === pending) cache.delete(key);
    }
  );
  cache.set(key, pending);
  return pending;
}
