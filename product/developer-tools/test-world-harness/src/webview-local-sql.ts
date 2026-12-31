import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { RunResult, SqlTx } from '@platform/sql-client-shared/interface';
import type {
  ExecuteSqlStatements,
  SqlStatementOutput,
} from '@platform/sql-client-shared/statements';
import type { Sql } from '@platform/sql-shared/sql';
import { waitUntil } from '@platform/ui-testing-shared/wait';
import type { TestLocalSql } from '@product/app-root-shared/test-local-sql';
import { TEST_LOCAL_SQL_GLOBAL } from '@product/app-root-shared/test-local-sql';

type Evaluate = { evaluate(script: string): Promise<unknown> };

async function call(
  view: Evaluate,
  method: keyof TestLocalSql,
  query: Sql<unknown>
): Promise<unknown> {
  const hook = `globalThis[${JSON.stringify(TEST_LOCAL_SQL_GLOBAL)}]`;
  const raw = await view.evaluate(
    `(${hook} ? ${hook}.${method}(${JSON.stringify(query.strings)}, ${JSON.stringify(query.values)}) : null)`
  );
  if (typeof raw !== 'string') {
    throw new Error(
      'webview local SQL: the page exposes no local database (is the web app built with VITE_TEST_HOOKS=1, and has it opened one yet?)'
    );
  }
  const parsed: unknown = JSON.parse(raw);
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRunResult(value: unknown): value is RunResult {
  return (
    isRecord(value) &&
    typeof value['changes'] === 'number' &&
    typeof value['lastInsertRowid'] === 'number'
  );
}

function isStatementOutput(value: unknown): value is SqlStatementOutput {
  if (!isRecord(value) || typeof value['text'] !== 'string') return false;
  if (value['kind'] === 'changes') return typeof value['changes'] === 'number';
  if (value['kind'] === 'rows') {
    const rows = value['rows'];
    return Array.isArray(rows) && rows.every(isRecord);
  }
  return false;
}

function isStatementOutputs(
  value: unknown
): value is readonly SqlStatementOutput[] {
  return Array.isArray(value) && value.every(isStatementOutput);
}

function isRowList<T extends Record<string, unknown>>(
  value: unknown
): value is T[] {
  return Array.isArray(value) && value.every(isRecord);
}

export function webviewLocalSql(view: Evaluate): SqlTx {
  return {
    query: async <T extends Record<string, unknown>>(query: Sql<T>) => {
      const rows = await call(view, 'query', query);
      if (!isRowList<T>(rows))
        throw new Error('webview local SQL returned an invalid query result');
      return rows;
    },
    run: async (query) => {
      const result = await call(view, 'run', query);
      if (!isRunResult(result))
        throw new Error('webview local SQL returned an invalid run result');
      return result;
    },
  };
}

export function webviewSqlStatements(view: Evaluate): ExecuteSqlStatements {
  return async (statements) => {
    const hook = `globalThis[${JSON.stringify(TEST_LOCAL_SQL_GLOBAL)}]`;
    await waitUntil(() => view.evaluate(`Boolean(${hook})`), {
      now: wallClock.now,
      timers: wallTimers,
      timeoutMs: 20_000,
      description: 'the device database',
    });
    const result = await view.evaluate(
      `${hook}.executeStatements(${JSON.stringify(statements)})`
    );
    if (typeof result !== 'string')
      throw new Error('Device SQL batch unavailable');
    const outputs: unknown = JSON.parse(result);
    if (!isStatementOutputs(outputs))
      throw new Error('Device SQL batch returned an invalid result');
    return outputs;
  };
}
