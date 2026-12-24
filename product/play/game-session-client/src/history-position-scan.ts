import { useTimers } from '@platform/clock-client/solid';
import { createEffect, createMemo, createSignal } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';

type Scan = { key: string; rows: readonly GameHistoryRow[] };
export type Visits = Map<GameHistoryRow, number[]>;
const perBatch = 128;

function scanPositions(scan: Scan) {
  const hits: Visits = new Map();
  let game = 0;
  let ply = 0;
  function inspect(row: GameHistoryRow) {
    if (row.positionKey?.(ply) === scan.key) {
      const visits = hits.get(row) ?? [];
      visits.push(ply);
      hits.set(row, visits);
    }
    ply++;
    if (ply > (row.notation?.length ?? 0)) {
      game++;
      ply = 0;
    }
  }
  return () => {
    for (let i = 0; i < perBatch; i++) {
      const row = scan.rows[game];
      if (!row) break;
      inspect(row);
    }
    return game === scan.rows.length ? hits : null;
  };
}

export function usePositionScan(
  key: () => string | undefined,
  candidates: () => readonly GameHistoryRow[]
) {
  const timers = useTimers();
  const active = createMemo(key);
  const request = createMemo(() => {
    const target = active();
    return target ? { key: target, rows: candidates() } : null;
  });
  const [complete, setComplete] = createSignal<{
    scan: Scan;
    hits: Visits;
  } | null>(null);
  createEffect(request, (scan) => {
    if (!scan) {
      setComplete(null);
      return;
    }
    const next = scanPositions(scan);
    const first = next();
    if (first) {
      setComplete({ scan, hits: first });
      return;
    }
    const timer = timers.setInterval(() => {
      const hits = next();
      if (!hits) return;
      timers.clearInterval(timer);
      setComplete({ scan, hits });
    }, 1);
    return () => timers.clearInterval(timer);
  });
  return () => {
    const scan = request();
    if (!scan) return undefined;
    const result = complete();
    return result?.scan === scan ? result.hits : null;
  };
}
