import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { deviceTransaction } from '@platform/kv-client/device-transaction';
import type { Kv } from '@platform/kv-shared/interface';
import { readVariations } from './analysis-notebook';
import {
  loadIndex,
  readDues,
  reviewBuckets,
  storeIndex,
} from './notebook-index';

type DueGame = { id: string; due: number; count: number };
type QueueOptions = {
  owner: string;
  gameId: string;
  ids: readonly string[];
  now: number;
  cancelled: () => boolean;
  timers: Pick<Timers, 'setTimeout'>;
};

type Dues = Map<string, readonly number[]>;
type Bucket = Parameters<typeof loadIndex>[1];
const SLICE = 48;

async function readOne(kv: Kv, options: QueueOptions, id: string) {
  const record = JSON.stringify([options.gameId, id]);
  const lines = await readVariations(kv, options.owner, record);
  const dates: number[] = [];
  for (const line of lines) {
    if (!line.practice) continue;
    for (const review of Object.values(line.practice)) dates.push(review.due);
  }
  return dates;
}

async function loadDates(
  kv: Kv,
  options: QueueOptions,
  ids: readonly string[],
  dates: Dues
) {
  const width = ids.length > 8 ? 8 : 1;
  assert.positiveInteger(width, 'load batches require at least one slot');
  const batches = Math.ceil(ids.length / width);
  for (let batch = 0; batch < batches; batch++) {
    if (options.cancelled()) return;
    const start = batch * width;
    await Promise.all(
      ids.slice(start, start + width).map(async (id) => {
        try {
          dates.set(id, await readOne(kv, options, id));
        } catch {
          dates.delete(id);
        }
      })
    );
  }
}

function groups(options: QueueOptions, ids: readonly string[]) {
  const bucketFor = reviewBuckets(options.owner, options.gameId);
  const pages = new Map<string, { bucket: Bucket; ids: string[] }>();
  for (const id of ids) {
    const bucket = bucketFor(id);
    const page = pages.get(bucket.key);
    if (page) page.ids.push(id);
    else pages.set(bucket.key, { bucket, ids: [id] });
  }
  return pages.values();
}

function passToBrowser(timers: QueueOptions['timers']) {
  return new Promise<void>((resolve) => timers.setTimeout(resolve, 0));
}

function lookup(
  index: Awaited<ReturnType<typeof loadIndex>>,
  ids: readonly string[],
  dates: Dues
) {
  const missing: string[] = [];
  for (const id of ids) {
    const found = readDues(index, id);
    if (found) dates.set(id, found);
    else missing.push(id);
  }
  return missing;
}

async function migrate(
  kv: Kv,
  options: QueueOptions,
  { bucket, ids }: { bucket: Bucket; ids: readonly string[] },
  dates: Dues
) {
  try {
    await deviceTransaction(kv, bucket.key, async (tx) => {
      if (options.cancelled()) return;
      const index = await loadIndex(tx, bucket);
      const missing = lookup(index, ids, dates);
      if (!missing.length) return;
      await loadDates(tx, options, missing, dates);
      if (options.cancelled()) return;
      for (const id of missing) {
        const due = dates.get(id);
        if (due) index.items['$' + id] = due;
      }
      await storeIndex(tx, bucket, index);
    });
  } catch {
    const pending = ids.filter((id) => !dates.has(id));
    await loadDates(kv, options, pending, dates);
  }
}

async function indexed(
  kv: Kv,
  options: QueueOptions,
  ids: readonly string[],
  dates: Dues
) {
  let processed = 0;
  for (const { bucket, ids: page } of groups(options, ids)) {
    if (options.cancelled()) return;
    const index = await loadIndex(kv, bucket).catch(() => undefined);
    const missing = index ? lookup(index, page, dates) : page;
    const count = Math.ceil(missing.length / SLICE);
    for (let batch = 0; batch < count; batch++) {
      const offset = batch * SLICE;
      const slice = missing.slice(offset, offset + SLICE);
      if (processed + slice.length > SLICE) {
        await passToBrowser(options.timers);
        processed = 0;
      }
      if (options.cancelled()) return;
      await migrate(kv, options, { bucket, ids: slice }, dates);
      processed += slice.length;
    }
  }
}

function summarize(ids: readonly string[], dates: Dues, now: number) {
  const games: DueGame[] = [];
  let next = Infinity;
  let failed = 0;
  for (const id of ids) {
    const values = dates.get(id);
    if (!values) {
      failed++;
      continue;
    }
    let due = Infinity;
    let count = 0;
    for (const date of values) {
      if (date <= now) {
        due = Math.min(due, date);
        count++;
      } else next = Math.min(next, date);
    }
    if (count) games.push({ id, due, count });
  }
  games.sort((a, b) => a.due - b.due);
  return { games, failed, next };
}

export async function readDueGames(kv: Kv, options: QueueOptions) {
  const { owner, gameId, ids, now, cancelled } = options;
  const dates: Dues = new Map();
  if (!owner.trim() || !gameId.trim() || cancelled())
    return summarize([], dates, now);
  const unique = [...new Set(ids)].filter((id) => id.trim());
  if (unique.length <= 32) await loadDates(kv, options, unique, dates);
  else await indexed(kv, options, unique, dates);
  return summarize(cancelled() ? [] : unique, dates, now);
}
