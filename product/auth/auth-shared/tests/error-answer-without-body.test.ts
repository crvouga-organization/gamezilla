import { expect, test } from 'bun:test';
import { getCrashCount } from '@platform/assert-shared/crash';
import { ensureAnonAuth } from '@product/auth-shared/ensure-anon-auth-fetch';
import {
  isUnauthorizedRefreshError,
  refreshAuth,
} from '@product/auth-shared/refresh-auth-fetch';

const NO_DETAILS = ['', 'null', '[]', '"busy"', '503'];

function answering(status: number, body: string) {
  return async () => new Response(body, { status });
}

async function failureOf(request: Promise<unknown>): Promise<unknown> {
  try {
    await request;
  } catch (error) {
    return error;
  }
  throw new Error('The request succeeded');
}

// regression: empty-error-answer-crashes-the-app
test.each([429, 500, 502, 503])(
  'a guest whose server answers %i without details fails without crashing the app',
  async (status) => {
    const crashes = getCrashCount();
    for (const body of NO_DETAILS) {
      const failure = await failureOf(
        ensureAnonAuth({
          apiUrl: 'https://example.test',
          deviceId: 'device-1',
          fetchFn: answering(status, body),
        })
      );
      expect(String(failure)).toContain(`status ${status}`);
    }
    expect(getCrashCount()).toBe(crashes);
  }
);

function refreshed(status: number, body: string): Promise<unknown> {
  return failureOf(
    refreshAuth({
      apiUrl: 'https://example.test',
      bearerToken: 'token-1',
      deviceId: 'device-1',
      deviceSnapshot: {},
      fetchFn: answering(status, body),
    })
  );
}

test.each([429, 500, 502, 503])(
  'an answer of %i without details neither crashes the app nor signs the person out',
  async (status) => {
    const crashes = getCrashCount();
    for (const body of NO_DETAILS) {
      const failure = await refreshed(status, body);
      expect(failure).toMatchObject({ name: 'RefreshAuthError', status });
      expect(isUnauthorizedRefreshError(failure)).toBe(false);
    }
    expect(getCrashCount()).toBe(crashes);
  }
);

test('a refused session signs the person out, with and without details', async () => {
  for (const body of [...NO_DETAILS, '{"error":"revoked"}'])
    expect(isUnauthorizedRefreshError(await refreshed(401, body))).toBe(true);
});
