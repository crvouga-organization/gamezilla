import type { SqlClient } from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/transaction-program';
import type { MergeProgramInput } from '@platform/sync-engine-client/merge-program';

function isMergeInput(value: unknown): value is MergeProgramInput {
  return (
    typeof value === 'object' &&
    value !== null &&
    'identity' in value &&
    'clientId' in value &&
    'work' in value &&
    'nowIso' in value &&
    'gamesLoaded' in value
  );
}
export function programDb(
  raw: SqlClient,
  execute: (
    tx: SqlClient,
    input: MergeProgramInput
  ) => Promise<Record<string, unknown> | null>
): SqlClient {
  return {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    prepare: (q) => raw.prepare(q),
    query: (q) => raw.query(q),
    run: (q) => raw.run(q),
    transaction: (fn) =>
      raw.transaction(async (tx) => {
        transactionPrograms.set(tx, async (program) => {
          if (!isMergeInput(program.input))
            throw new Error('Missing merge input');
          return execute(tx, structuredClone(program.input));
        });
        return fn(tx);
      }),
  };
}
