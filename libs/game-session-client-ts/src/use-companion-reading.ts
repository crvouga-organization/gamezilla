import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  CompanionWords,
  GameCompanion,
  GameReviewer,
  MoveVerdict,
  ReviewedOutcome,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type {
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import type { AnalysisSource } from './companion-analysis';

export type ReviewedGame = {
  readonly owner?: string;
  readonly privateHand?: string | null;
  readonly id: string;
  readonly position: string;
  readonly moves: readonly RecordedMove[];
  readonly viewer: GameSide | null;
  readonly outcome: ReviewedOutcome | null;
};

export type CompanionReading = {
  readonly retry?: () => void;
  readonly analysis?: AnalysisSource | undefined;
  readonly total: number;
  readonly verdicts: readonly MoveVerdict[];
  readonly summary: CompanionWords;
};

const READ_EVERY_MS = 1;

type Timers = ReturnType<typeof useTimers>;

export function readInTurns(
  timers: Timers,
  reviewer: GameReviewer,
  onVerdict: (verdict: MoveVerdict) => void,
  onRead: (complete: boolean) => void = () => undefined
): () => void {
  const handle = timers.setInterval(() => {
    let verdict: MoveVerdict | null;
    try {
      if (!reviewer.think()) return;
      verdict = reviewer.next();
    } catch {
      timers.clearInterval(handle);
      onRead(false);
      return;
    }
    if (verdict !== null) {
      onVerdict(verdict);
      return;
    }
    timers.clearInterval(handle);
    onRead(true);
  }, READ_EVERY_MS);
  return () => timers.clearInterval(handle);
}

export function readAfter(
  timers: Timers,
  delayMs: number,
  read: () => () => void
): () => void {
  let stop = (): void => undefined;
  const handle = timers.setTimeout(() => {
    stop = read();
  }, delayMs);
  return () => {
    timers.clearTimeout(handle);
    stop();
  };
}

function sameMove(a: RecordedMove, b: RecordedMove | undefined) {
  return (
    a === b ||
    (a.before === b?.before &&
      a.after === b.after &&
      a.action === b.action &&
      a.label === b.label)
  );
}

function sameMoves(a: readonly RecordedMove[], b: readonly RecordedMove[]) {
  return (
    a === b ||
    (a.length === b.length && a.every((move, i) => sameMove(move, b[i])))
  );
}

function sameGame(a: ReviewedGame | null, b: ReviewedGame | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.id === b.id &&
    a.owner === b.owner &&
    a.privateHand === b.privateHand &&
    a.viewer === b.viewer &&
    a.outcome === b.outcome &&
    a.position === b.position &&
    sameMoves(a.moves, b.moves)
  );
}

function useLineSource(
  subject: Accessor<ReviewedGame | null>,
  companion: Accessor<GameCompanion | null>
) {
  const presentation = useGamePresentation();
  const games = useTurnGames();
  return createMemo((): AnalysisSource | undefined => {
    const reviewed = subject();
    const loaded = companion();
    if (!reviewed || !loaded) return undefined;
    const rules = games.turnsForPosition(reviewed.position);
    if (!rules || rules.hands || rules.setup) return undefined;
    return {
      rules,
      notebook: reviewed.owner
        ? {
            owner: reviewed.owner,
            record: JSON.stringify([rules.id, reviewed.id]),
          }
        : undefined,
      game: presentation(reviewed.position),
      bots: games.capability(rules.id, 'vs-bot')?.bots,
      moves: reviewed.moves,
      viewer: reviewed.viewer,
      suggest: loaded.suggest,
    };
  });
}

function createReading(
  reviewed: ReviewedGame,
  load: () => Promise<GameCompanion>
) {
  const [companion, setCompanion] = createSignal<GameCompanion | null>(null);
  const [verdicts, setVerdicts] = createSignal<readonly MoveVerdict[]>([]);
  const [failed, fail] = createSignal(false);
  return {
    reviewed,
    load,
    companion,
    setCompanion,
    verdicts,
    setVerdicts,
    failed,
    fail,
  };
}

type Reading = ReturnType<typeof createReading>;

function runReview(timers: Timers, job: Reading, loaded: GameCompanion) {
  const total = job.reviewed.moves.length;
  const fail = () => job.fail(true);
  let count = 0;
  try {
    const reviewer = loaded.review(job.reviewed);
    const stop = readInTurns(
      timers,
      reviewer,
      (verdict) => {
        count++;
        if (verdict.ply !== count || count > total) {
          fail();
          stop();
          return;
        }
        job.setVerdicts((known) => [...known, verdict]);
      },
      (complete) => {
        if (!complete || count !== total) fail();
      }
    );
    return stop;
  } catch {
    fail();
    return () => undefined;
  }
}

function startReading(
  timers: Timers,
  job: Reading,
  startAfterMs: Accessor<number>
) {
  let stop = (): void => undefined;
  let left = false;
  const timeout = timers.setTimeout(() => {
    left = true;
    job.fail(true);
  }, 30_000);
  const begin = async () => {
    try {
      const loaded = await job.load();
      if (left) return;
      job.setCompanion(loaded);
      stop = readAfter(timers, untrack(startAfterMs), () =>
        runReview(timers, job, loaded)
      );
    } catch {
      if (!left) job.fail(true);
    } finally {
      timers.clearTimeout(timeout);
    }
  };
  void begin();
  return () => {
    left = true;
    timers.clearTimeout(timeout);
    stop();
  };
}

function failedReview(total: number, retry: () => void): CompanionReading {
  return { total, retry, verdicts: [], summary: { message: '', mood: 'calm' } };
}

export function useCompanionReading(
  game: Accessor<ReviewedGame | null>,
  startAfterMs: Accessor<number> = () => 0
): Accessor<CompanionReading | null> {
  const timers = useTimers();
  const presentation = useGamePresentation();
  const subject = createMemo(game, { equals: sameGame });
  const [attempt, restart] = createSignal(0);
  const wanted = createMemo(() => {
    attempt();
    const reviewed = subject();
    if (reviewed === null || reviewed.moves.length === 0) return null;
    const load = presentation(reviewed.position).companion;
    return load === undefined ? null : createReading(reviewed, load);
  });
  createEffect(wanted, (job) =>
    job ? startReading(timers, job, startAfterMs) : undefined
  );
  const analysis = useLineSource(subject, () => wanted()?.companion() ?? null);
  return createMemo(() => {
    const job = wanted();
    if (!job) return null;
    const { id, moves, viewer, outcome } = job.reviewed;
    const retry = () => {
      if (job === wanted()) restart((n) => n + 1);
    };
    if (job.failed()) return failedReview(moves.length, retry);
    const loaded = job.companion();
    if (!loaded) return null;
    const read = job.verdicts();
    try {
      return {
        analysis: analysis(),
        total: moves.length,
        verdicts: read,
        summary:
          read.length < moves.length
            ? loaded.reading(id)
            : loaded.recap({ id, viewer, outcome, verdicts: read }),
      };
    } catch {
      return failedReview(moves.length, retry);
    }
  });
}
