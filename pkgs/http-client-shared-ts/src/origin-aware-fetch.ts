import { classifyHttpFetchError } from './errors';
import { HttpAbortError } from './http-abort-error';
import { HttpNetworkError } from './http-network-error';
import type { OriginAvailability } from './origin-availability';
import { requestHref } from './origin-href';
import type { HttpFetch } from './types';

export function createOriginAwareFetch(args: {
  readonly fetch: HttpFetch;
  readonly availability: OriginAvailability;
}): HttpFetch {
  const inner = args.fetch;
  const availability = args.availability;
  return (input, init) =>
    new Promise((resolve) => {
      const href = requestHref(input);
      if (shouldBypassGate(availability, href)) {
        resolve(inner(input, init));
        return;
      }
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : null);
      if (signal?.aborted) throw new HttpAbortError();
      if (availability.isKnownUnreachable()) {
        throw new HttpNetworkError('The connection is currently unavailable.');
      }
      resolve(fetchAndNote(inner, availability, input, init));
    });
}

function shouldBypassGate(
  availability: OriginAvailability,
  href: string
): boolean {
  return (
    availability.isHealthProbeUrl(href) || !availability.matchesOrigin(href)
  );
}

async function fetchAndNote(
  inner: HttpFetch,
  availability: OriginAvailability,
  input: RequestInfo | URL,
  init: RequestInit | undefined
): Promise<Response> {
  try {
    const response = await inner(input, init);
    if (response.ok) availability.noteSuccess();
    return response;
  } catch (err) {
    const classified = classifyHttpFetchError(err);
    if (classified instanceof HttpNetworkError) {
      availability.noteNetworkFailure();
    }
    throw classified;
  }
}
