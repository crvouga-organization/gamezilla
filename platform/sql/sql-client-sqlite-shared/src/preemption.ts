const TX_PREEMPTED = 'E_TX_PREEMPTED';
const MOST_PREEMPTIONS = 3;

export function txPreemptedError(): Error {
  const error = new Error('Transaction preempted by a foreground write');
  error.name = 'TxPreemptedError';
  return Object.assign(error, { code: TX_PREEMPTED });
}

export function isTxPreempted(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === TX_PREEMPTED
  );
}

export async function retryWhenPreempted<T>(
  run: (mayBePreempted: boolean) => Promise<T>,
  letGo: AbortSignal
): Promise<T> {
  for (let attempt = 0; attempt < MOST_PREEMPTIONS; attempt += 1) {
    try {
      return await run(true);
    } catch (error: unknown) {
      if (!isTxPreempted(error)) throw error;
      letGo.throwIfAborted();
    }
  }
  return run(false);
}
