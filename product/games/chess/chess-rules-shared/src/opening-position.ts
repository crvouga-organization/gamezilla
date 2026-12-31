import { positionPartOf } from './fen';

export const OPENING_EDITION = '74be2f80c76f';
export const OPENING_BUCKETS = 256;
export const OPENING_MINIMUM = 20;
export const OPENING_PLIES = 12;

export function openingBucket(fen: string) {
  const key = positionPartOf(fen);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  }
  return (hash >>> 0) % OPENING_BUCKETS;
}
