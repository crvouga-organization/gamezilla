import { Unavailable } from './unavailable';

const CHAT_DELAYS = [5000, 20_000, 60_000, 120_000, 180_000];

export async function retry<T>(
  request: () => Promise<T>,
  wait: (delay: number) => Promise<void>,
  delays: readonly number[] = CHAT_DELAYS
): Promise<T> {
  for (const delay of delays) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      await wait(delay);
    }
  }
  return request();
}
