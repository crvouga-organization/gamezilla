import { useClock, useTimers } from '@platform/clock-client/solid';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { createSignal, onCleanup } from 'solid-js';
import {
  createPuzzleChallengeScore,
  type Outcome,
  PUZZLE_SPRINT_MS,
  type PuzzleChallengeEntry,
  type PuzzleChallengeMode,
  type PuzzleChallengeResult,
  puzzleChallengeMove,
  type RunMode,
} from './puzzle-challenge';
import { usePuzzleGame } from './puzzle-feed-game-context';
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
  sprint: asKeyword('puzzles.training/sprint-v1'),
  survival: asKeyword('puzzles.training/survival-v1'),
};

async function readScores(kv: Kv, mode: PuzzleChallengeMode): Promise<Best[]> {
  const record = await kv.get(SCORE_KEYS[mode]);
  if (!record) return [];
  const decoded = scores.decode(record);
  if (!decoded) throw new Error('Invalid puzzle challenge scores');
  return decoded;
}

export function usePuzzleChallengeBest(
  owner: string,
  mode: PuzzleChallengeMode
) {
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
  const [remaining, setRemaining] = createSignal(PUZZLE_SPRINT_MS);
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
    onEnd(Math.min(elapsed(), PUZZLE_SPRINT_MS));
  };
  const active = () => {
    if (!done && elapsed() >= PUZZLE_SPRINT_MS) end();
    return !done;
  };
  const update = () => {
    if (!active()) return;
    const left = PUZZLE_SPRINT_MS - elapsed();
    setRemaining(Math.ceil(left / 1000) * 1000);
  };
  const tick = timers.setInterval(update, 250);
  const timeout = timers.setTimeout(end, PUZZLE_SPRINT_MS);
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

export function usePuzzleChallenge(
  mode: RunMode,
  bank: readonly PuzzleChallengeEntry[],
  finish: (result: PuzzleChallengeResult) => void,
  recordStreak?: (solved: number) => void
) {
  const { game } = usePuzzleGame();
  const feedback = usePuzzleFeedback();
  const score = createPuzzleChallengeScore(bank);
  let shown = bank[0];
  const [current, setCurrent] = createSignal(shown);
  const [progress, setProgress] = createSignal<Progress>({
    solved: 0,
    number: 1,
  });
  const summarize = (elapsedMs: number | null) =>
    finish(score.summary(elapsedMs));
  const { active, remaining, end } =
    mode === 'sprint' ? useCountdown(summarize) : useUntimed(summarize);
  const canSkip = mode === 'sprint' || mode === 'practice';
  const advance = (outcome: Outcome) => {
    if (!shown || current() !== shown) return;
    const next = score.record(shown, outcome);
    if (!active()) return;
    if (!canSkip && outcome === 'wrong') return end();
    if (mode === 'survival' && outcome === 'solved')
      recordStreak?.(next.solved);
    setProgress(next);
    shown = bank[next.number - 1];
    if (shown) setCurrent(shown);
    else end();
  };
  const move = (puzzle: PuzzleChallengeEntry, action: string) => {
    if (!active() || shown !== puzzle) return;
    const outcome = puzzleChallengeMove(game, puzzle, action);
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
