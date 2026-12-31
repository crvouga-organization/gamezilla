import { assert } from '@platform/assert-shared/singleton';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { IdentityAnswerError, readIdentityAnswer } from './identity-answer';

const X_ANON_ID = 'x-anon-id';

export type RefreshAuthArgs = {
  apiUrl: string;
  bearerToken: string;
  deviceId: string;
  fetchFn: HttpFetch;
  deviceSnapshot: Record<string, string>;
};

export type RefreshAuthResult = {
  accountId: string;
};

export class RefreshAuthError extends IdentityAnswerError {
  override readonly name = 'RefreshAuthError';
}

export function isUnauthorizedRefreshError(err: unknown): boolean {
  return (
    err instanceof RefreshAuthError &&
    (err.status === 401 || err.status === 403)
  );
}

export async function refreshAuth(
  args: RefreshAuthArgs
): Promise<RefreshAuthResult> {
  const { apiUrl, bearerToken, deviceId, fetchFn, deviceSnapshot } = args;
  const base = apiUrl.replace(/\/$/, '');
  const res = await fetchFn(`${base}/api/identity/refresh`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      [X_ANON_ID]: deviceId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      device: deviceSnapshot,
    }),
  });
  const { fields, problem } = await readIdentityAnswer('auth/refresh', res);
  if (fields === null) throw new RefreshAuthError(res.status, problem);
  const accountId = fields['accountId'];
  assert.string(accountId, 'auth/refresh accountId');
  return { accountId };
}
