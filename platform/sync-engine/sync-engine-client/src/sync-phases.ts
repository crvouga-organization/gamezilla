import { beginSyncMeasurement } from '@platform/observability-shared/metric-contract';

export async function readPhase<T>(
  phase: 'read-answer' | 'read-decode',
  run: () => Promise<T>,
  counts: (result: T) => boolean = () => true
): Promise<T> {
  const finish = beginSyncMeasurement(phase);
  try {
    const result = await run();
    if (counts(result)) finish(true);
    return result;
  } finally {
    finish.discard();
  }
}

export type DatabaseWait = {
  readonly started: () => void;
  readonly settled: () => void;
};

export const NO_DATABASE_WAIT: DatabaseWait = {
  started: () => undefined,
  settled: () => undefined,
};

export function personDatabaseWait(): DatabaseWait {
  const finish = beginSyncMeasurement('local-write-wait');
  return { started: () => finish(true), settled: () => finish.discard() };
}
