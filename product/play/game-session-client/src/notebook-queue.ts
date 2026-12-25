import type { Kv } from '@platform/kv-shared/interface';
import { readVariations, type SavedVariation } from './analysis-notebook';

type DueGame = { id: string; due: number; count: number };
type QueueOptions = {
  owner: string;
  gameId: string;
  ids: readonly string[];
  now: number;
  cancelled: () => boolean;
};

function summarize(entries: readonly SavedVariation[], now: number) {
  let due = Infinity;
  let count = 0;
  let next = Infinity;
  for (const { practice } of entries) {
    if (!practice) continue;
    for (const review of Object.values(practice)) {
      if (review.due <= now) {
        due = Math.min(due, review.due);
        count++;
      } else next = Math.min(next, review.due);
    }
  }
  return { due, count, next };
}

export async function readDueGames(
  kv: Kv,
  { owner, gameId, ids, now, cancelled }: QueueOptions
) {
  const games: DueGame[] = [];
  let failed = 0;
  let next = Infinity;
  if (!owner.trim() || !gameId.trim()) return { games, failed, next };
  const unique = [...new Set(ids)].filter((id) => id.trim());
  // Bound pending device reads and consume results in archive order so ties
  // never depend on storage latency. Keep small queues sequential.
  const width = unique.length > 8 ? 8 : 1;
  async function load(id: string) {
    try {
      const entries = await readVariations(
        kv,
        owner,
        JSON.stringify([gameId, id])
      );
      return cancelled() ? undefined : { id, ...summarize(entries, now) };
    } catch {
      return undefined;
    }
  }
  for (let start = 0; start < unique.length; start += width) {
    const pending = [];
    for (const id of unique.slice(start, start + width)) {
      if (cancelled()) break;
      pending.push(load(id));
    }
    const results = await Promise.all(pending);
    if (cancelled()) break;
    for (const result of results) {
      if (!result) {
        failed++;
        continue;
      }
      const { id, due, count } = result;
      if (count) games.push({ id, due, count });
      next = Math.min(next, result.next);
    }
  }
  games.sort((a, b) => a.due - b.due);
  return { games, failed, next };
}
