import { useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { useKv } from '@platform/kv-client/solid';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { type Accessor, createMemo, createSignal } from 'solid-js';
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

function indexProgress(rows: readonly Progress[], owner: string, game: string) {
  const practiced = new Map<string, string>();
  const retries = new Map<string, PracticeRetry>();
  const saved = new Map<string, PuzzleGameLogEntry>();
  for (const row of rows) {
    if (row.owner !== owner || row.game !== game) continue;
    if (row.practiced !== null) practiced.set(row.puzzle, row.practiced);
    if (row.retry) retries.set(row.puzzle, row.retry);
    if (row.saved) saved.set(row.puzzle, row.saved);
  }
  return { practiced, retries, saved };
}

function useProgressSnapshot(
  kv: ReturnType<typeof useKv>,
  owner: Accessor<string>,
  setFailedOwner: (owner: string) => void
) {
  const [snapshot, setSnapshot] = createSignal<{
    owner: string;
    rows: Progress[];
  }>();
  createSteadyEffect(owner, (current) => {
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
  return [snapshot, setSnapshot] as const;
}

export function usePracticeProgress(owner: Accessor<string>, gameId: string) {
  const clock = useClock();
  const kv = useKv();
  const [writing, setWriting] = createSignal(false);
  const [failedOwner, setFailedOwner] = createSignal('');
  const [snapshot, setSnapshot] = useProgressSnapshot(
    kv,
    owner,
    setFailedOwner
  );
  const index = createMemo(() => {
    const current = snapshot();
    const id = owner();
    return indexProgress(current?.owner === id ? current.rows : [], id, gameId);
  });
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
  return {
    ...usePracticeWrites(owner, update, clock.now),
    practiced: () => index().practiced,
    retries: () => index().retries,
    saved: () => index().saved,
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
