import type { KvImplPostgres } from '@platform/kv-postgres-shared/impl-postgres';
import { releaseKvKey } from './release-kv-keys';

export type ClaimOutcome = 'claimed' | 'superseded';

export type SequenceStore = Pick<KvImplPostgres, 'get' | 'put'>;

const SEQUENCE_KEY = releaseKvKey('release/data-sequence');
const SEQUENCE_FIELD = releaseKvKey('release/sequence');

export function parseSequence(raw: string | undefined): number {
  const decimal = raw?.trim() ?? '';
  const value = Number(decimal);
  if (!/^\d+$/.test(decimal) || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(
      `release sequence must be a positive integer, got '${raw ?? ''}'`
    );
  }
  return value;
}

export async function recordedSequence(store: SequenceStore): Promise<number> {
  const record = await store.get(SEQUENCE_KEY);
  if (record === null) return 0;
  const stored = record[SEQUENCE_FIELD];
  if (
    typeof stored !== 'number' ||
    !Number.isSafeInteger(stored) ||
    stored <= 0
  )
    throw new Error('invalid stored release sequence');
  return stored;
}

export async function claimDataRelease(
  store: SequenceStore,
  sequence: number
): Promise<ClaimOutcome> {
  if (!Number.isSafeInteger(sequence) || sequence <= 0)
    throw new Error('release sequence must be a positive integer');
  if ((await recordedSequence(store)) > sequence) return 'superseded';
  await store.put(SEQUENCE_KEY, { [SEQUENCE_FIELD]: sequence });
  return 'claimed';
}
