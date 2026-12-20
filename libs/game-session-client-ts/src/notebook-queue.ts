import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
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
  for (const id of new Set(ids)) {
    if (cancelled()) break;
    if (!id.trim()) continue;
    let entries: SavedVariation[];
    try {
      entries = await readVariations(kv, owner, JSON.stringify([gameId, id]));
    } catch {
      if (cancelled()) break;
      failed++;
      continue;
    }
    if (cancelled()) break;
    const { due, count, next: upcoming } = summarize(entries, now);
    if (count) games.push({ id, due, count });
    next = Math.min(next, upcoming);
  }
  games.sort((a, b) => a.due - b.due);
  return { games, failed, next };
}
