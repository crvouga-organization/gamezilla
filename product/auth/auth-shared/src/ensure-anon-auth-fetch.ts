import { assert } from '@platform/assert-shared/singleton';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { IdentityAnswerError, readIdentityAnswer } from './identity-answer';

const X_ANON_ID = 'x-anon-id';

export type EnsureAnonAuthArgs = {
  readonly apiUrl: string;
  readonly deviceId: string;
  readonly fetchFn: HttpFetch;
  readonly forceNew?: boolean;
  readonly userId?: string;
};

export type EnsureAnonAuthResult = {
  readonly userId: string;
  readonly isAnon: true;
};

export async function ensureAnonAuth(
  args: EnsureAnonAuthArgs
): Promise<EnsureAnonAuthResult> {
  const {
    apiUrl,
    deviceId,
    fetchFn,
    forceNew = false,
    userId: proposedUserId,
  } = args;
  const base = apiUrl.replace(/\/$/, '');
  const res = await fetchFn(`${base}/api/identity/anon/ensure`, {
    method: 'POST',
    headers: {
      [X_ANON_ID]: deviceId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      forceNew,
      ...(proposedUserId !== undefined ? { userId: proposedUserId } : {}),
    }),
  });
  const { fields, problem } = await readIdentityAnswer('auth/anon/ensure', res);
  if (fields === null) throw new IdentityAnswerError(res.status, problem);
  const resolvedUserId = fields['userId'] ?? fields['accountId'];
  assert.string(resolvedUserId, 'auth/anon/ensure userId');
  return { userId: resolvedUserId, isAnon: true };
}
