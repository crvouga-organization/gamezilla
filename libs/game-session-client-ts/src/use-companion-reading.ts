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
  readonly id: string;
  readonly position: string;
  readonly moves: readonly RecordedMove[];
  readonly viewer: GameSide | null;
  readonly outcome: ReviewedOutcome | null;
};

export type CompanionReading = {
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
  onRead: () => void = () => undefined
): () => void {
  const handle = timers.setInterval(() => {
    if (!reviewer.think()) return;
    const verdict = reviewer.next();
    if (verdict !== null) {
      onVerdict(verdict);
      return;
    }
    timers.clearInterval(handle);
    onRead();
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

function sameGame(a: ReviewedGame | null, b: ReviewedGame | null): boolean {
  return a?.id === b?.id && a?.moves.length === b?.moves.length;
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
      game: presentation(reviewed.position),
      bots: games.capability(rules.id, 'vs-bot')?.bots,
      moves: reviewed.moves,
      viewer: reviewed.viewer,
      suggest: loaded.suggest,
    };
  });
}

export function useCompanionReading(
  game: Accessor<ReviewedGame | null>,
  startAfterMs: Accessor<number> = () => 0
): Accessor<CompanionReading | null> {
  const timers = useTimers();
  const presentation = useGamePresentation();
  const subject = createMemo(game, { equals: sameGame });
  const [verdicts, setVerdicts] = createSignal<readonly MoveVerdict[]>([]);
  const [companion, setCompanion] = createSignal<GameCompanion | null>(null);
  const wanted = createMemo(() => {
    const reviewed = subject();
    if (reviewed === null || reviewed.moves.length === 0) return null;
    const load = presentation(reviewed.position).companion;
    return load === undefined ? null : { reviewed, load };
  });
  const add = (verdict: MoveVerdict): void => {
    setVerdicts((known) => [...known, verdict]);
  };
  createEffect(wanted, (found) => {
    setVerdicts([]);
    setCompanion(null);
    if (found === null) return undefined;
    let stop = (): void => undefined;
    let left = false;
    const begin = (loaded: GameCompanion): void => {
      if (left) return;
      setCompanion(loaded);
      const read = () =>
        readInTurns(timers, loaded.review(found.reviewed), add);
      stop = readAfter(timers, untrack(startAfterMs), read);
    };
    found.load().then(begin, () => undefined);
    return () => {
      left = true;
      stop();
    };
  });
  const analysis = useLineSource(subject, companion);
  return createMemo(() => {
    const found = wanted();
    const loaded = companion();
    if (found === null || loaded === null) return null;
    const { id, moves, viewer, outcome } = found.reviewed;
    const read = verdicts();
    return {
      analysis: analysis(),
      total: moves.length,
      verdicts: read,
      summary:
        read.length < moves.length
          ? loaded.reading(id)
          : loaded.recap({ id, viewer, outcome, verdicts: read }),
    };
  });
}
