import { sleep } from '@platform/clock-shared/sleep';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpFetch } from '@platform/http-client-shared/types';

export interface FetchRetryOptions {
  readonly attempts?: number;
  readonly delayMs?: number;
  readonly shouldRetry?: (res: Response) => boolean;
  readonly fetch: HttpFetch;
  readonly timers: Timers;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_DELAY_MS = 2_000;
const defaultShouldRetry = (res: Response): boolean => res.status >= 500;

export async function fetchWithRetry(
  input: string | URL | Request,
  init: RequestInit | undefined,
  options: FetchRetryOptions
): Promise<Response> {
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new RangeError(
      `fetchWithRetry: attempts must be an integer >= 1, got ${String(attempts)}`
    );
  }
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const shouldRetry = options.shouldRetry ?? defaultShouldRetry;
  const fetchFn = options.fetch;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response: Response;
    try {
      response = await fetchFn(input, init);
    } catch (error) {
      if (attempt === attempts) throw error;
      await sleep(delayMs * attempt, options.timers);
      continue;
    }
    if (!retryResponse(response, shouldRetry, attempts - attempt))
      return response;
    await sleep(delayMs * attempt, options.timers);
  }
  throw new Error('fetchWithRetry: no attempt made');
}

function retryResponse(
  response: Response,
  shouldRetry: (res: Response) => boolean,
  remaining: number
): boolean {
  let keep = false;
  try {
    keep = !shouldRetry(response) || remaining === 0;
    return !keep;
  } finally {
    if (!keep) void response.body?.cancel().catch(() => undefined);
  }
}
