import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';

const REFUSED = /not accepting connections|the database system is starting up/;

export const CONNECTION_ATTEMPTS = 150;
export const CONNECTION_INTERVAL_MS = 100;

function refusedWhileRecovering(error: unknown): boolean {
  return error instanceof Error && REFUSED.test(error.message);
}

export async function awaitConnections<T>(
  attempt: () => T,
  pause: (ms: number) => Promise<void>,
  attempts = CONNECTION_ATTEMPTS
): Promise<T> {
  let lastRefusal: unknown;
  const connected = await boundedAttemptsAsync(attempts, async () => {
    try {
      return { value: attempt() };
    } catch (error) {
      if (!refusedWhileRecovering(error)) throw error;
      lastRefusal = error;
      await pause(CONNECTION_INTERVAL_MS);
      return undefined;
    }
  });
  if (connected === undefined) throw lastRefusal;
  return connected.value;
}
