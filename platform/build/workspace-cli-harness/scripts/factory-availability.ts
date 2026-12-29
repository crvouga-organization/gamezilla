export class Unavailable extends Error {
  readonly deferred: boolean;
  constructor(message: string, deferred = false) {
    super(message);
    this.deferred = deferred;
  }
}

export async function retryChat(
  request: () => Promise<string>,
  wait: (delay: number) => Promise<void>
): Promise<string> {
  for (const delay of [5000, 20_000]) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof Unavailable) || error.deferred) throw error;
      await wait(delay);
    }
  }
  return request();
}
