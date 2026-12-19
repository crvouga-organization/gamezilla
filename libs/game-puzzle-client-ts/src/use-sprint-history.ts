import { PUZZLE_CANDIDATE_LIMIT } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { createSignal, onCleanup } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { SPRINT_MS, type SprintMode, type SprintResult } from './puzzle-sprint';

const HISTORY_LIMIT = 10;
const keys = {
  timed: asKeyword('puzzles.training/sprint-history-v1'),
  survival: asKeyword('puzzles.training/survival-history-v1'),
};

export type SprintRun = Pick<
  SprintResult,
  'solved' | 'wrong' | 'skipped' | 'elapsedMs'
> & {
  owner: string;
  game: string;
  at: number;
};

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

function isRun(row: unknown, mode: SprintMode): row is SprintRun {
  if (!isRecord(row) || !hasScopeAndDate(row)) return false;
  if (!validCounts(row)) return false;
  const { wrong, skipped, elapsedMs } = row;
  return mode === 'timed'
    ? isCount(elapsedMs) && elapsedMs <= SPRINT_MS
    : elapsedMs === null && skipped === 0 && (wrong === 0 || wrong === 1);
}

function useRecentRuns(available: boolean, mine: (row: SprintRun) => boolean) {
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
        if (request === revision)
          setRuns(rows.filter(mine).slice(0, HISTORY_LIMIT));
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
  const codec = jsonKvCodec(
    asKeyword('puzzles.training/runs'),
    (rows): rows is SprintRun[] =>
      Array.isArray(rows) && rows.every((row) => isRun(row, mode))
  );
  const mine = (row: SprintRun) => row.owner === owner && row.game === game;
  const { runs, load } = useRecentRuns(!!kv, mine);
  async function read(store: Kv) {
    const data = await store.get(key);
    if (!data) return [];
    const rows = codec.decode(data);
    if (!rows) throw new Error('Unreadable puzzle run history');
    return rows;
  }
  if (kv) load(read(kv));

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
    };
    if (!isRun(run, mode)) return;
    load(
      kv.tx(async (tx) => {
        const rows = await read(tx);
        const recent = rows.filter(mine).slice(0, HISTORY_LIMIT - 1);
        const next = [run, ...recent, ...rows.filter((row) => !mine(row))];
        await tx.put(key, codec.encode(next));
        return next;
      })
    );
  }
  return { runs, record };
}
