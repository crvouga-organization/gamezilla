import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  type ProgramPrepareInput,
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import type {
  MergeProgramInput,
  MergeTablesPrepareInput,
} from '@platform/sync-engine-client/merge-preparation';

type PrepareInput = ProgramPrepareInput | MergeTablesPrepareInput;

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

function isPrepareInput(value: unknown): value is PrepareInput {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'prepare' &&
    'target' in value
  );
}

export function programDb(
  raw: SqlClient,
  execute: (
    tx: SqlClient,
    input: MergeProgramInput
  ) => Promise<Record<string, unknown> | null>,
  prepare?: (input: PrepareInput) => Promise<void>
): SqlClient {
  const client: SqlClient = {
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
  if (prepare !== undefined) {
    transactionProgramPreparers.set(client, async (program) => {
      if (!isPrepareInput(program.input))
        throw new Error('Missing prepare input');
      await prepare(structuredClone(program.input));
    });
  }
  return client;
}
