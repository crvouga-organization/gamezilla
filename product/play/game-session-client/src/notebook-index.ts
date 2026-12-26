import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import type { Kv } from '@platform/kv-shared/interface';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { timestamp } from './notebook-schedule';

function hash(scope: string) {
  let bucket = 0xcbf29ce484222325n;
  for (const char of scope) {
    bucket = BigInt.asUintN(
      64,
      (bucket ^ BigInt(char.codePointAt(0) ?? 0)) * 0x100000001b3n
    );
  }
  return bucket.toString(16);
}

export function notebookKey(scope: string) {
  return asKeyword(`game.analysis/lines-${hash(scope)}`);
}

type Bucket = { key: Keyword; scope: string };

export function reviewBuckets(owner: string, gameId: string) {
  const scope = JSON.stringify([owner, gameId]);
  const prefix = hash(scope);
  const buckets: Bucket[] = [];
  return (id: string) => {
    let slot = 0;
    for (let i = 0; i < id.length; i++)
      slot = (slot * 31 + id.charCodeAt(i)) & 15;
    const cached = buckets[slot];
    if (cached) return cached;
    const bucket = {
      key: asKeyword(`game.analysis/due-${prefix}-${slot}`),
      scope,
    };
    buckets[slot] = bucket;
    return bucket;
  };
}

export function reviewBucketFor(owner: string, record: string) {
  try {
    const parsed: unknown = JSON.parse(record);
    if (!Array.isArray(parsed) || parsed.length !== 2) return;
    const [gameId, id] = parsed;
    if (typeof gameId !== 'string' || typeof id !== 'string') return;
    return { ...reviewBuckets(owner, gameId)(id), id };
  } catch {
    return undefined;
  }
}

type Index = { scope: string; items: Record<string, unknown> };
const codec = jsonKvCodec<Index>(
  asKeyword('game.analysis/due-index'),
  (value): value is Index =>
    !!value &&
    typeof value === 'object' &&
    'scope' in value &&
    typeof value.scope === 'string' &&
    'items' in value &&
    !!value.items &&
    typeof value.items === 'object' &&
    !Array.isArray(value.items)
);

export async function loadIndex(kv: Kv, bucket: Bucket) {
  const raw = await kv.get(bucket.key);
  const decoded = raw && codec.decode(raw);
  return decoded?.scope === bucket.scope
    ? decoded
    : { scope: bucket.scope, items: {} };
}

export function readDues(
  index: Index,
  id: string
): readonly number[] | undefined {
  const dues = index.items['$' + id];
  if (!Array.isArray(dues) || dues.length > 24 * GAME_SIDES.length) return;
  return dues.every(timestamp) ? dues : undefined;
}

export function storeIndex(tx: Kv, bucket: Bucket, index: Index) {
  return tx.put(bucket.key, codec.encode(index));
}

export async function invalidateReview(
  tx: Kv,
  bucket: Bucket & { id: string }
) {
  const index = await loadIndex(tx, bucket);
  const slot = '$' + bucket.id;
  if (!Object.hasOwn(index.items, slot)) return;
  delete index.items[slot];
  try {
    await storeIndex(tx, bucket, index);
  } catch {
    await tx.zap(bucket.key);
  }
}
