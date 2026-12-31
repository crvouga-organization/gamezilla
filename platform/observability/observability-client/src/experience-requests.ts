import { isHttpAbortError } from '@platform/http-client-shared/errors';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { recordExperience } from '@platform/observability-shared/experience-metrics';
import { requestOutcome } from './experience-rules';

const API_PATH = '/api/';
const TELEMETRY_PATH = '/api/observability/';

function requestUrl(input: RequestInfo | URL, base: string): URL | null {
  try {
    if (input instanceof URL) return input;
    return new URL(typeof input === 'string' ? input : input.url, base);
  } catch {
    return null;
  }
}

function aborted(input: RequestInfo | URL, init: RequestInit | undefined) {
  if (init?.signal !== undefined) return init.signal?.aborted === true;
  return typeof Request !== 'undefined' && input instanceof Request
    ? input.signal.aborted
    : false;
}

export function measureApiRequests(
  inner: HttpFetch,
  args: { readonly apiOrigin: string; readonly online: () => boolean }
): HttpFetch {
  return async (input, init) => {
    const url = requestUrl(input, args.apiOrigin);
    const measured =
      url !== null &&
      url.origin === args.apiOrigin &&
      url.pathname.startsWith(API_PATH) &&
      !url.pathname.startsWith(TELEMETRY_PATH);
    if (!measured) return inner(input, init);
    try {
      const response = await inner(input, init);
      recordExperience(
        'device-request',
        requestOutcome({ kind: 'response', status: response.status })
      );
      return response;
    } catch (error) {
      const outcome = requestOutcome({
        kind: 'failed',
        aborted: isHttpAbortError(error) || aborted(input, init),
        online: args.online(),
      });
      if (outcome !== null) recordExperience('device-request', outcome);
      throw error;
    }
  };
}
