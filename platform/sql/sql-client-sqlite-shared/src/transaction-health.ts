const GOES_BACK = /^\s*ROLLBACK\s+TO\b/i;

export type TransactionHealth = {
  readonly hasFailed: () => boolean;
  readonly assertHealthy: () => void;
  readonly assertAccepts: (statement: string) => void;
  readonly assertMayCommit: () => void;
  readonly succeeded: (statement: string) => void;
  readonly failed: (error: unknown) => void;
};

export function createTransactionHealth(): TransactionHealth {
  let failure: { readonly error: unknown } | null = null;
  const assertHealthy = (): void => {
    if (failure !== null) throw failure.error;
  };
  return {
    hasFailed: () => failure !== null,
    assertHealthy,
    assertAccepts: (statement) => {
      if (!GOES_BACK.test(statement)) assertHealthy();
    },
    assertMayCommit: () => {
      if (failure === null) return;
      throw new Error(
        'SQLite transaction rolled back after a failed statement',
        { cause: failure.error }
      );
    },
    succeeded: (statement) => {
      if (GOES_BACK.test(statement)) failure = null;
    },
    failed: (error) => {
      failure ??= { error };
    },
  };
}
