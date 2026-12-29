const DELAYS = [5000, 20_000, 60_000, 120_000, 180_000];

export class Unavailable extends Error {}

export async function retryChat(
  request: () => Promise<string>,
  wait: (delay: number) => Promise<void>
): Promise<string> {
  for (const delay of DELAYS) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      await wait(delay);
    }
  }
  return request();
}
