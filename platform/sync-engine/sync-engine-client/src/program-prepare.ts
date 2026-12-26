import { transactionProgramPreparers } from '@platform/sql-client-shared/statements';

export type ProgramPrepareInput =
  | { readonly kind: 'prepare'; readonly target: 'base' }
  | { readonly kind: 'prepare'; readonly target: 'held-topics' }
  | {
      readonly kind: 'prepare';
      readonly target: 'replay';
      readonly gamesLoaded: boolean;
    };

type Entry = Promise<void> | true;
const cacheByDb = new WeakMap<object, Map<string, Entry>>();

function cacheKey(module: string, input: ProgramPrepareInput): string {
  return input.target === 'replay'
    ? `${module}:r${input.gamesLoaded ? '1' : '0'}`
    : `${module}:${input.target}`;
}

export function preparedProgramEntry(
  db: object,
  module: string,
  input: ProgramPrepareInput
): Entry | undefined {
  return cacheByDb.get(db)?.get(cacheKey(module, input));
}

export function prepareSqliteProgram(
  db: object,
  module: string,
  input: ProgramPrepareInput
): Promise<void> | undefined {
  const prepare = transactionProgramPreparers.get(db);
  if (prepare === undefined) return undefined;
  let cache = cacheByDb.get(db);
  if (cache === undefined) {
    cache = new Map();
    cacheByDb.set(db, cache);
  }
  const key = cacheKey(module, input);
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
