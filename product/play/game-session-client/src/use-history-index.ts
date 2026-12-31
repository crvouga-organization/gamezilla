import { openRemoteActor } from '@platform/actor-shared/actor';
import { useScreenActive } from '@platform/clock-client/display-refresh';
import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { createMemo, createSignal, untrack } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
import {
  INDEX_PAGE,
  indexContract,
  indexLine,
  type LineIndex,
  type MoveLine,
} from './history-index';

const LARGE_ARCHIVE = 12_000;
const PAGE_MOVES = 8_192;

function missing(
  rows: readonly GameHistoryRow[],
  cache: LineIndex,
  plainOnly: boolean
) {
  let count = 0;
  const lines: MoveLine[] = [];
  for (const row of rows) {
    const line = row.notation;
    if (!line?.length || cache.has(line) || (plainOnly && row.numbered))
      continue;
    count += line.length;
    lines.push(line);
  }
  return count >= LARGE_ARCHIVE ? lines : undefined;
}

function* pages(lines: readonly MoveLine[]) {
  let start = 0;
  let moves = 0;
  for (const [i, line] of lines.entries()) {
    if (
      i - start >= INDEX_PAGE ||
      (moves + line.length > PAGE_MOVES && i > start)
    ) {
      yield lines.slice(start, i);
      start = i;
      moves = 0;
    }
    moves += line.length;
  }
  if (start < lines.length) yield lines.slice(start);
}

type IndexJob = {
  lines: readonly MoveLine[];
  cache: LineIndex;
  timers: Timers;
  now: (() => number) | undefined;
  done: () => void;
};

export function prepareHistoryIndex({
  lines,
  cache,
  timers,
  now,
  done,
}: IndexJob) {
  const actor = openRemoteActor(indexContract);
  const controller = new AbortController();
  const { signal } = controller;
  let offset = 0;
  let timer: unknown;
  function local() {
    if (signal.aborted) return;
    const start = now?.() ?? 0;
    const limit = Math.min(lines.length, offset + 16);
    for (let i = offset; i < limit; i++) {
      const line = lines[offset++];
      if (line) cache.set(line, indexLine(line));
      if ((now?.() ?? 0) - start >= 1) break;
    }
    if (offset === lines.length) {
      timers.clearInterval(timer);
      done();
    }
  }
  function fallback() {
    if (signal.aborted) return;
    timer = timers.setInterval(local, 1);
    local();
  }
  async function build() {
    if (!actor) return fallback();
    try {
      for (const page of pages(lines)) {
        const result = await actor.ask(page, { signal });
        signal.throwIfAborted();
        if (result.length !== page.length)
          throw new Error('Missing history lines');
        result.forEach((entry, i) => {
          const line = page[i];
          if (line) cache.set(line, entry);
        });
        offset += page.length;
      }
    } finally {
      actor.stop();
    }
    done();
  }
  void build().catch(fallback);
  return () => {
    controller.abort();
    actor?.stop();
    timers.clearInterval(timer);
  };
}

export function useHistoryIndex(
  records: () => readonly GameHistoryRow[],
  mode: () => 'skip' | 'plain' | 'all'
) {
  const timers = untrack(useOptionalTimers);
  const now = untrack(useOptionalFramePort)?.monotonicNow;
  const active = useScreenActive();
  const cache: LineIndex = new WeakMap();
  const needed = createMemo(mode);
  const pending = createMemo(() => {
    if (!timers || !active() || needed() === 'skip') return undefined;
    return missing(records(), cache, needed() === 'plain');
  });
  const [finished, setFinished] = createSignal<readonly MoveLine[]>();
  createSteadyEffect(
    pending,
    (lines) => {
      setFinished(undefined);
      if (!lines || !timers) return undefined;
      return prepareHistoryIndex({
        lines,
        cache,
        timers,
        now,
        done: () => setFinished(lines),
      });
    },
    { equals: Object.is }
  );
  return {
    cache,
    ready: () => active() && (!pending() || finished() === pending()),
  };
}
