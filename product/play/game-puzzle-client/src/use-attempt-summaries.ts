import { openRemoteActor } from '@platform/actor-shared/actor';
import { present } from '@platform/assert-shared/present';
import {
  useFrameWork,
  useScreenActive,
} from '@platform/clock-client/display-refresh';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { AttemptPosition } from '@product/game-puzzle-shared/attempt-types';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import {
  attemptSummary,
  SUMMARY_BYTES,
  SUMMARY_PAGE,
  SUMMARY_THRESHOLD,
  summarizeHistory,
} from './attempt-summary';

type Positions = readonly AttemptPosition[];
type Cache = WeakMap<AttemptPosition, AttemptPosition>;
type Work = ReturnType<typeof useFrameWork>;

function pendingRows(rows: Positions, cache: Cache) {
  return rows.filter(
    (row) => row.history?.length >= SUMMARY_THRESHOLD && !cache.has(row)
  );
}

function* pages(rows: Positions) {
  let page: AttemptPosition[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (
      page.length &&
      (page.length === SUMMARY_PAGE ||
        bytes + row.history.length > SUMMARY_BYTES)
    ) {
      yield page;
      page = [];
      bytes = 0;
    }
    page.push(row);
    bytes += row.history.length;
  }
  if (page.length) yield page;
}

function localSummary(
  row: AttemptPosition,
  work: NonNullable<Work>,
  signal: AbortSignal
) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      remove?.();
      reject(signal.reason);
    };
    const remove = work.submit({
      kind: 'refresh',
      checkpoints: 1,
      run() {
        signal.removeEventListener('abort', cancel);
        resolve(summarizeHistory(row.history));
      },
    });
    if (remove) signal.addEventListener('abort', cancel, { once: true });
  });
}

function summaryActor() {
  return openRemoteActor(attemptSummary);
}

async function remoteSummaries(
  actor: NonNullable<ReturnType<typeof summaryActor>>,
  rows: Positions,
  cache: Cache,
  signal: AbortSignal
) {
  for (const page of pages(rows)) {
    const result = await actor.ask(
      page.map((row) => row.history),
      { signal }
    );
    signal.throwIfAborted();
    if (result.length !== page.length)
      throw new Error('Invalid position summary count');
    for (const [i, row] of page.entries())
      cache.set(row, {
        ...row,
        history: present(result[i], 'position summary'),
      });
  }
}

async function summarize(
  job: { pending: Positions; actor: ReturnType<typeof summaryActor> },
  cache: Cache,
  work: Work,
  signal: AbortSignal
) {
  const { actor, pending: rows } = job;
  try {
    if (actor) {
      await remoteSummaries(actor, rows, cache, signal);
      return;
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    actor?.stop();
  }
  if (!work) return;
  for (const row of rows) {
    if (cache.has(row)) continue;
    const history = await localSummary(row, work, signal);
    cache.set(row, { ...row, history });
  }
}

export function useAttemptSummaries(
  source: Accessor<Positions>,
  library: Accessor<boolean>
) {
  const active = useScreenActive();
  const work = useFrameWork();
  const cache: Cache = new WeakMap();
  const request = createMemo(() => {
    if (!library()) return;
    const rows = source();
    const pending = pendingRows(rows, cache);
    if (!pending.length) return;
    if (!active()) return { rows, pending, actor: null, active: false };
    const actor = summaryActor();
    if (!actor && !work) return;
    if (actor) onCleanup(actor.stop);
    return { rows, pending, actor, active: true };
  });
  const [ready, setReady] = createSignal<Positions>();
  createSteadyEffect(
    request,
    (job) => {
      setReady(undefined);
      if (!job?.active) return;
      const controller = new AbortController();
      const { signal } = controller;
      const finish = () => {
        if (!signal.aborted) setReady(() => job.rows);
      };
      void summarize(job, cache, work, signal).then(finish, finish);
      return () => controller.abort();
    },
    { equals: Object.is }
  );
  const loading = createMemo(() => {
    const job = request();
    return job !== undefined && ready() !== job.rows;
  });
  const rows = createMemo(() => {
    if (!library()) return source();
    if (loading()) return [];
    return source().map((row) => cache.get(row) ?? row);
  });
  return { rows, loading };
}
