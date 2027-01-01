import { assert } from '@platform/assert-shared/singleton';

export const MAX_KNOWN_BUCKETS_PER_MONTH = 4;

export function accountScopeId(accountId: string): string {
  assert.ok(accountId.length > 0, 'account id must be non-empty');
  return `acct:${accountId}`;
}

export function knownBucketRowId(
  month: string,
  clientId: string,
  bucket: number
): string {
  assert.inRange(
    bucket,
    0,
    MAX_KNOWN_BUCKETS_PER_MONTH - 1,
    'known mutation bucket index out of range'
  );
  return bucket === 0
    ? `${month}:${clientId}`
    : `${month}:${clientId}#${bucket}`;
}
