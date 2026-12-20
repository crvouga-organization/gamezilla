import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { createSignal, onCleanup } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import {
  type Outcome,
  type RunMode,
  SPRINT_MS,
  type SprintAttempt,
  type SprintMode,
  type SprintPuzzle,
  type SprintResult,
  sprintMove,
  sprintSummary,
} from './puzzle-sprint';
import { usePuzzleFeedback } from './use-puzzle-feedback';

type Best = { owner: string; game: string; solved: number };
const scores = jsonKvCodec(
  asKeyword('puzzles.training/sprint-scores'),
  (value): value is Best[] =>
    Array.isArray(value) &&
    value.every(
      (row) =>
        !!row &&
        typeof row === 'object' &&
        'owner' in row &&
        'game' in row &&
        'solved' in row &&
        typeof row.solved === 'number' &&
        typeof row.owner === 'string' &&
        typeof row.game === 'string' &&
        Number.isSafeInteger(row.solved) &&
        row.solved >= 0
    )
);

const SCORE_KEYS = {
  timed: asKeyword('puzzles.training/sprint-v1'),
  survival: asKeyword('puzzles.training/survival-v1'),
};

async function readScores(kv: Kv, mode: SprintMode): Promise<Best[]> {
  const record = await kv.get(SCORE_KEYS[mode]);
  if (!record) return [];
  const decoded = scores.decode(record);
  if (!decoded) throw new Error('Invalid sprint scores');
  return decoded;
}

export function useSprintBest(owner: string, mode: SprintMode) {
  const { gameId } = usePuzzleGame();
  const kv = useKvOptional();
  const [best, setBest] = createSignal(0);
  const [unavailable, setUnavailable] = createSignal(!kv);
  const mine = (row: Best) => row.owner === owner && row.game === gameId;
  const score = (rows: Best[]) => rows.find(mine)?.solved ?? 0;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const update = (saved: number) => {
    if (disposed) return;
    setUnavailable(false);
    setBest((last) => Math.max(last, saved));
  };
  const failed = () => {
    if (!disposed) setUnavailable(true);
  };
  if (kv) void readScores(kv, mode).then(score).then(update, failed);
  function record(solved: number) {
    if (!kv || solved <= best()) return;
    void kv
      .tx(async (tx) => {
        const rows = await readScores(tx, mode);
        const previous = score(rows);
        if (solved <= previous) return previous;
        const next = [
          ...rows.filter((row) => !mine(row)),
          { owner, game: gameId, solved },
        ];
        await tx.put(SCORE_KEYS[mode], scores.encode(next));
        return solved;
      })
      .then(update, failed);
  }
  return { best, unavailable, record };
}

function useCountdown(onEnd: (elapsedMs: number) => void) {
  const clock = useClock();
  const timers = useTimers();
  const started = clock.now();
  const [remaining, setRemaining] = createSignal(SPRINT_MS);
  const elapsed = () => Math.max(0, clock.now() - started);
  let done = false;
  const close = () => {
    done = true;
    timers.clearInterval(tick);
    timers.clearTimeout(timeout);
  };
  const end = () => {
    if (done) return;
    close();
    onEnd(Math.min(elapsed(), SPRINT_MS));
  };
  const active = () => {
    if (!done && elapsed() >= SPRINT_MS) end();
    return !done;
  };
  const update = () => {
    if (!active()) return;
    const left = SPRINT_MS - elapsed();
    setRemaining(Math.ceil(left / 1000) * 1000);
  };
  const tick = timers.setInterval(update, 250);
  const timeout = timers.setTimeout(end, SPRINT_MS);
  onCleanup(close);
  return { remaining, end, active };
}

function useUntimed(onEnd: (elapsedMs: null) => void) {
  let done = false;
  onCleanup(() => {
    done = true;
  });
  const end = () => {
    if (done) return;
    done = true;
    onEnd(null);
  };
  return { active: () => !done, remaining: () => null, end };
}

type Progress = {
  solved: number;
  number: number;
  previous?: Outcome;
};

export function usePuzzleSprint(
  mode: RunMode,
  bank: readonly SprintPuzzle[],
  finish: (result: SprintResult) => void,
  recordStreak?: (solved: number) => void
) {
  const { game } = usePuzzleGame();
  const feedback = usePuzzleFeedback();
  const attempts: SprintAttempt[] = [];
  let shown = bank[0];
  const [current, setCurrent] = createSignal(shown);
  const initial: Progress = { solved: 0, number: 1 };
  const [progress, setProgress] = createSignal<Progress>(initial);
  const summarize = (elapsedMs: number | null) =>
    finish(sprintSummary(bank, attempts, elapsedMs));
  const { active, remaining, end } =
    mode === 'timed' ? useCountdown(summarize) : useUntimed(summarize);
  const canSkip = mode === 'timed' || mode === 'practice';
  const advance = (outcome: Outcome) => {
    if (!shown || current() !== shown) return;
    attempts.push({ outcome, puzzle: shown });
    if (!active()) return;
    if (!canSkip && outcome === 'wrong') return end();
    const solved = progress().solved + (outcome === 'solved' ? 1 : 0);
    if (mode === 'survival' && outcome === 'solved') recordStreak?.(solved);
    setProgress({ solved, number: attempts.length + 1, previous: outcome });
    shown = bank[attempts.length];
    if (shown) setCurrent(shown);
    else end();
  };
  const move = (puzzle: SprintPuzzle, action: string) => {
    if (!active() || shown !== puzzle) return;
    const outcome = sprintMove(game, puzzle, action);
    if (outcome === puzzle) return;
    if (typeof outcome === 'object') {
      shown = outcome;
      setCurrent(shown);
      feedback.onCorrectMove();
      return;
    }
    advance(outcome);
    if (outcome === 'solved') feedback.onSolved();
    if (outcome === 'wrong') feedback.onWrongMove();
  };
  return {
    remaining,
    current,
    move,
    end,
    mode,
    skip: () => {
      if (canSkip && active()) advance('skipped');
    },
    solved: () => progress().solved,
    previous: () => progress().previous,
    number: () => progress().number,
  };
}
