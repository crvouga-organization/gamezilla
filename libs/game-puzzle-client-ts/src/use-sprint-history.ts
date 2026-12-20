import { PUZZLE_CANDIDATE_LIMIT } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { createSignal, onCleanup } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { SPRINT_MS, type SprintMode, type SprintResult } from './puzzle-sprint';
import { missedReferences, readMisses } from './sprint-misses';

const HISTORY_LIMIT = 10;
const keys = {
  timed: asKeyword('puzzles.training/sprint-history-v1'),
  survival: asKeyword('puzzles.training/survival-history-v1'),
};
const history = jsonKvCodec(
  asKeyword('puzzles.training/runs'),
  (rows): rows is unknown[] => Array.isArray(rows)
);

type Score = Pick<
  SprintResult,
  'solved' | 'wrong' | 'skipped' | 'elapsedMs'
> & {
  owner: string;
  game: string;
  at: number;
};

export type SprintRun = Score & { misses?: readonly string[] };
type StoredRun = Score & { misses?: unknown };

function restoreRun({ misses, ...score }: StoredRun): SprintRun {
  const refs = readMisses(misses, score.wrong + score.skipped);
  return refs.length ? { ...score, misses: refs } : score;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasScopeAndDate(row: Record<string, unknown>) {
  const { owner, game, at } = row;
  return (
    typeof owner === 'string' &&
    owner.length > 0 &&
    typeof game === 'string' &&
    game.length > 0 &&
    isCount(at) &&
    Number.isFinite(new Date(at).getTime())
  );
}

function validCounts(row: Record<string, unknown>) {
  const { solved, wrong, skipped } = row;
  if (!isCount(solved) || !isCount(wrong) || !isCount(skipped)) return false;
  const total = solved + wrong + skipped;
  return total > 0 && total <= PUZZLE_CANDIDATE_LIMIT;
}

function isRun(row: unknown, mode: SprintMode): row is StoredRun {
  if (!isRecord(row) || !hasScopeAndDate(row)) return false;
  if (!validCounts(row)) return false;
  const { wrong, skipped, elapsedMs } = row;
  return mode === 'timed'
    ? isCount(elapsedMs) && elapsedMs <= SPRINT_MS
    : elapsedMs === null && skipped === 0 && (wrong === 0 || wrong === 1);
}

function splitHistory(
  rows: unknown[],
  owner: string,
  game: string,
  mode: SprintMode
) {
  const recent: SprintRun[] = [];
  const preserved: unknown[] = [];
  let damaged = false;
  for (const row of rows) {
    if (!isRecord(row) || row['owner'] !== owner || row['game'] !== game) {
      preserved.push(row);
    } else if (!isRun(row, mode)) {
      damaged = true;
      preserved.push(row);
    } else if (recent.length < HISTORY_LIMIT) {
      recent.push(restoreRun(row));
    }
  }
  if (damaged && !recent.length) throw new Error('Unreadable puzzle scores');
  return { recent, preserved };
}

function useRecentRuns(available: boolean) {
  const [runs, setRuns] = createSignal<SprintRun[] | null | undefined>(
    available ? undefined : null
  );
  let revision = 0;
  onCleanup(() => {
    revision++;
  });

  function load(pending: Promise<SprintRun[]>) {
    const request = ++revision;
    void pending.then(
      (rows) => {
        if (request === revision) setRuns(rows);
      },
      () => {
        if (request === revision) setRuns(null);
      }
    );
  }
  return { runs, load };
}

export function useSprintHistory(owner: string, mode: SprintMode) {
  const { gameId: game } = usePuzzleGame();
  const clock = useClock();
  const kv = useKvOptional();
  const key = keys[mode];
  const { runs, load } = useRecentRuns(!!kv);
  async function read(store: Kv) {
    const data = await store.get(key);
    const rows = data ? history.decode(data) : [];
    if (!rows) throw new Error('Unreadable puzzle run history');
    return { data, ...splitHistory(rows, owner, game, mode) };
  }
  if (kv) load(read(kv).then(({ recent }) => recent));

  function record(result: SprintResult) {
    const finished =
      result.completed ||
      (mode === 'timed' ? result.expired : result.wrong > 0);
    if (!kv || !finished) return;
    const { solved, wrong, skipped, elapsedMs } = result;
    const run = {
      owner,
      game,
      at: clock.now(),
      solved,
      wrong,
      skipped,
      elapsedMs,
      ...(result.retry.length
        ? { misses: missedReferences(result.retry) }
        : {}),
    };
    if (!isRun(run, mode)) return;
    load(
      kv.tx(async (tx) => {
        const { data, recent, preserved } = await read(tx);
        const next = [run, ...recent].slice(0, HISTORY_LIMIT);
        await tx.put(key, {
          ...data,
          ...history.encode([...next, ...preserved]),
        });
        return next;
      })
    );
  }
  return { runs, record };
}
