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

export const MONTHS_KNOWN = 13;

const MONTH_LENGTH = 'yyyy-mm'.length;

export function monthOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, MONTH_LENGTH);
}

export function monthsBefore(nowMs: number, months: number): string {
  const now = new Date(nowMs);
  return monthOf(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months));
}

export function knownMonthPrefixes(nowMs: number): readonly string[] {
  const looked = MONTHS_KNOWN + 1;
  assert.inRange(looked, 2, 24, 'only a few months are looked up');
  const prefixes: string[] = [];
  for (let months = 0; months < looked; months += 1) {
    const month = monthsBefore(nowMs, months);
    prefixes.push(`${month}:`);
  }
  return prefixes;
}

export function knownRowIds(
  clientId: string,
  nowMs: number
): readonly string[] {
  const ids: string[] = [];
  for (const prefix of knownMonthPrefixes(nowMs)) {
    const month = prefix.slice(0, MONTH_LENGTH);
    for (let bucket = 0; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
      ids.push(knownBucketRowId(month, clientId, bucket));
    }
  }
  return ids;
}

export function knownLookupRowIds(
  deviceId: string,
  accountId: string | null | undefined,
  nowMs: number
): readonly string[] {
  const deviceIds = knownRowIds(deviceId, nowMs);
  if (accountId === undefined || accountId === null) return deviceIds;
  return [...deviceIds, ...knownRowIds(accountScopeId(accountId), nowMs)];
}
