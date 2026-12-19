import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKv } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { nextRetry, type PracticeRetry } from './puzzle-practice-schedule';

type Progress = {
  owner: string;
  game: string;
  puzzle: string;
  saved: PuzzleGameLogEntry | null;
  practiced: string | null;
  retry?: PracticeRetry | null;
};

const KEY = asKeyword('puzzles.training/progress-v1');
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasRatings(value: Record<string, unknown>): boolean {
  const { rated, puzzleRating, ratingBefore, ratingAfter, delta } = value;
  return (
    typeof rated === 'boolean' &&
    Number.isFinite(puzzleRating) &&
    Number.isFinite(ratingBefore) &&
    Number.isFinite(ratingAfter) &&
    Number.isFinite(delta)
  );
}

function isSavedEntry(value: unknown): value is PuzzleGameLogEntry {
  if (!isRecord(value)) return false;
  const { puzzleId, at, outcome } = value;
  return (
    typeof puzzleId === 'string' &&
    typeof at === 'string' &&
    Number.isFinite(Date.parse(at)) &&
    (outcome === 'solved' || outcome === 'failed' || outcome === 'abandoned') &&
    hasRatings(value)
  );
}

function isRetryStep(step: unknown): boolean {
  return (
    typeof step === 'number' && Number.isInteger(step) && step >= 0 && step <= 2
  );
}

function isRetry(value: unknown, puzzle: string, at: unknown): boolean {
  if (value == null) return true;
  if (!isRecord(value)) return false;
  const { entry, step, due } = value;
  return (
    isSavedEntry(entry) &&
    entry.puzzleId === puzzle &&
    entry.at === at &&
    entry.outcome !== 'solved' &&
    isRetryStep(step) &&
    typeof due === 'number' &&
    Number.isFinite(new Date(due).getTime())
  );
}

function isBookmark(value: unknown, puzzle: string): boolean {
  return value === null || (isSavedEntry(value) && value.puzzleId === puzzle);
}

function isProgress(row: unknown): row is Progress {
  if (!isRecord(row)) return false;
  const { owner, game, puzzle, saved, practiced, retry } = row;
  return (
    typeof owner === 'string' &&
    typeof game === 'string' &&
    typeof puzzle === 'string' &&
    isBookmark(saved, puzzle) &&
    (practiced === null || typeof practiced === 'string') &&
    isRetry(retry, puzzle, practiced)
  );
}

const codec = jsonKvCodec(
  asKeyword('puzzles.training/entries'),
  (rows): rows is Progress[] => Array.isArray(rows) && rows.every(isProgress)
);

function useProgressByPuzzle(local: Accessor<readonly Progress[]>) {
  const practiced = createMemo(
    () =>
      new Map(
        local().flatMap((row) =>
          row.practiced === null ? [] : [[row.puzzle, row.practiced] as const]
        )
      )
  );
  const retries = createMemo(
    () =>
      new Map(
        local().flatMap((row) =>
          row.retry ? [[row.puzzle, row.retry] as const] : []
        )
      )
  );
  const saved = createMemo(
    () =>
      new Map(
        local().flatMap((row) =>
          row.saved ? [[row.puzzle, row.saved] as const] : []
        )
      )
  );
  return { practiced, retries, saved };
}

function usePuzzleRecords(owner: Accessor<string>, gameId: string) {
  const kv = useKv();
  const [snapshot, setSnapshot] = createSignal<{
    owner: string;
    rows: Progress[];
  }>();
  const [writing, setWriting] = createSignal(false);
  const [failedOwner, setFailedOwner] = createSignal('');
  const local = createMemo(() => {
    const current = snapshot();
    return current?.owner === owner()
      ? current.rows.filter(
          (row) => row.owner === current.owner && row.game === gameId
        )
      : [];
  });
  const { practiced, retries, saved } = useProgressByPuzzle(local);
  createEffect(owner, (current) => {
    if (!current) return;
    let pending = true;
    void kv
      .get(KEY)
      .then((record) => {
        if (pending && current === owner())
          setSnapshot({
            owner: current,
            rows: record ? (codec.decode(record) ?? []) : [],
          });
      })
      .catch(() => {
        if (pending) setFailedOwner(current);
      });
    return () => {
      pending = false;
    };
  });

  return {
    kv,
    snapshot,
    setSnapshot,
    writing,
    setWriting,
    failedOwner,
    setFailedOwner,
    retries,
    saved,
    practiced,
  };
}

export function usePracticeProgress(owner: Accessor<string>, gameId: string) {
  const {
    kv,
    snapshot,
    setSnapshot,
    writing,
    setWriting,
    failedOwner,
    setFailedOwner,
    retries,
    saved,
    practiced,
  } = usePuzzleRecords(owner, gameId);
  const clock = useClock();
  async function update(
    current: string,
    entry: PuzzleGameLogEntry,
    kind: 'save' | number
  ) {
    const rows = await updateRecords(kv, { gameId, current }, entry, kind);
    if (current === owner()) setSnapshot({ owner: current, rows });
  }
  const canSave = () =>
    !!owner() &&
    !writing() &&
    (snapshot()?.owner === owner() || failedOwner() === owner());
  const toggleSaved = async (entry: PuzzleGameLogEntry) => {
    if (!canSave()) return;
    const current = owner();
    setWriting(true);
    setFailedOwner('');
    try {
      await update(current, entry, 'save');
    } catch {
      setFailedOwner(current);
    } finally {
      setWriting(false);
    }
  };
  const practice = usePracticeWrites(owner, update, clock.now);
  return {
    practiced,
    ...practice,
    retries,
    saved,
    toggleSaved,
    canSave,
    saveFailed: () => !!failedOwner() && failedOwner() === owner(),
  };
}

function usePracticeWrites(
  owner: Accessor<string>,
  update: (
    current: string,
    entry: PuzzleGameLogEntry,
    now: number
  ) => Promise<void>,
  now: () => number
) {
  const [failure, setFailure] = createSignal<{
    owner: string;
    entry: PuzzleGameLogEntry;
    at: number;
  } | null>(null);
  const save = (current: string, entry: PuzzleGameLogEntry, at: number) => {
    setFailure(null);
    void update(current, entry, at).catch(() => {
      if (owner() === current) setFailure({ owner: current, entry, at });
    });
  };
  const forAttempt = (entry: PuzzleGameLogEntry | null) => {
    const current = owner();
    return () => {
      if (
        !current ||
        current !== owner() ||
        !entry ||
        entry.outcome === 'solved'
      )
        return;
      save(current, entry, now());
    };
  };
  return {
    forAttempt,
    practiceFailed: () => failure()?.owner === owner(),
    retryPractice: () => {
      const failed = failure();
      if (failed && failed.owner === owner())
        save(failed.owner, failed.entry, failed.at);
    },
  };
}

async function updateRecords(
  kv: ReturnType<typeof useKv>,
  { gameId, current }: { gameId: string; current: string },
  entry: PuzzleGameLogEntry,
  kind: 'save' | number
) {
  return kv.tx(async (tx) => {
    const record = await tx.get(KEY);
    const all = record ? codec.decode(record) : [];
    if (!all) throw new Error('Unreadable puzzle progress');
    const index = all.findIndex(
      (row) =>
        row.owner === current &&
        row.game === gameId &&
        row.puzzle === entry.puzzleId
    );
    const next: Progress = {
      ...(all[index] ?? {
        owner: current,
        game: gameId,
        puzzle: entry.puzzleId,
        saved: null,
        practiced: null,
      }),
    };
    if (kind === 'save') next.saved = next.saved ? null : { ...entry };
    else if (!next.practiced || next.practiced <= entry.at) {
      next.retry = nextRetry(entry, next, kind);
      next.practiced = entry.at;
    }
    const updated = all.filter((_, i) => i !== index);
    if (next.saved || next.practiced) updated.push(next);
    await tx.put(KEY, codec.encode(updated));
    return updated;
  });
}
