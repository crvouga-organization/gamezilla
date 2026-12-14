import type { HintStage } from '@libs/game-puzzle-shared-ts/hint-stage';
import { PuzzleResultAttr } from '@libs/game-puzzle-shared-ts/play-result';
import type { SolveStatus } from '@libs/game-puzzle-shared-ts/solve-status';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import type { CoachPrompt } from '@pkgs/game-coach-client-ts/guidance';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import { type Accessor, createEffect, createSignal } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import type { PuzzlePlayerChromeModel } from './use-puzzle-player-state';

type PuzzleMoment = {
  readonly game: string;
  readonly id: string;
  readonly status: SolveStatus;
  readonly index: number;
  readonly start: number;
  readonly multipleMoves: boolean;
  readonly viewingHistory: boolean;
  readonly hint: HintStage;
  readonly topic: string | undefined;
  readonly usedHint: boolean;
  readonly failed: boolean;
  readonly immediate: boolean;
  readonly spectator: boolean;
};

function playable(moment: PuzzleMoment) {
  return (
    !moment.spectator &&
    moment.id !== '' &&
    moment.status !== 'loading' &&
    moment.status !== 'idle' &&
    moment.status !== 'invalid'
  );
}

function statusQuery(
  before: PuzzleMoment,
  now: PuzzleMoment
): CoachPrompt['query'] | undefined {
  switch (now.status) {
    case 'wrong':
      return { concept: 'puzzleWrong', topic: now.topic };
    case 'skipped':
      return { concept: 'puzzleSkipped' };
    case 'revealed':
      return { concept: 'puzzleRevealed' };
    case 'solving':
      return { concept: 'puzzleRetry' };
    case 'solved':
      if (before.status !== 'solving') return;
      if (now.immediate) return { concept: 'observing' };
      return {
        concept: 'puzzleSolved',
        retried: now.failed,
        usedHint: now.usedHint,
        multipleMoves: now.multipleMoves,
      };
    default:
      return undefined;
  }
}

function reviewPhase(now: PuzzleMoment) {
  if (now.index === now.start) return 'start';
  return now.viewingHistory || now.status === 'solving' ? 'step' : 'end';
}

function progressQuery(
  before: PuzzleMoment,
  now: PuzzleMoment
): CoachPrompt['query'] | undefined {
  if (now.index !== before.index) {
    if (now.viewingHistory || before.viewingHistory)
      return { concept: 'puzzleReviewed', phase: reviewPhase(now) };
    if (now.status === 'solving' && now.index > before.index)
      return { concept: 'puzzleProgress' };
  }
  if (now.hint !== before.hint && now.hint !== 'none')
    return { concept: 'puzzleHint', solution: now.hint === 'solution' };
  return undefined;
}

export function puzzleQuery(
  before: PuzzleMoment | undefined,
  now: PuzzleMoment
): CoachPrompt['query'] | undefined {
  if (!playable(now)) return;
  if (!before || before.id !== now.id || !playable(before)) {
    if (now.status === 'solving' && !now.viewingHistory)
      return { concept: 'puzzleStarted', game: now.game };
    return;
  }
  return before.status !== now.status
    ? statusQuery(before, now)
    : progressQuery(before, now);
}

export function usePuzzlePrompt(
  player: PuzzlePlayerChromeModel
): Accessor<CoachPrompt | undefined> {
  const { game, gameId } = usePuzzleGame();
  const { start, solverStep } = puzzleLineLayout(game.puzzles);
  const [config] = usePuzzleFeedConfig();
  const outcome = useSpaceRoomSelector(PuzzleResultAttr.outcome.from);
  const usedHint = useSpaceRoomSelector(PuzzleResultAttr.usedHint.from);
  const [prompt, setPrompt] = createSignal<CoachPrompt>();
  const moment = (): PuzzleMoment => ({
    game: gameId,
    id: player.puzzleId(),
    status: player.status(),
    index: player.solveIdx(),
    start,
    multipleMoves: player.solveIdx() > start + solverStep,
    viewingHistory: !player.atFrontier(),
    hint: player.hintStage(),
    topic: player.status() === 'wrong' ? player.coach()?.kind : undefined,
    usedHint: usedHint(),
    failed: outcome() === 'failed',
    immediate: config().autoAdvance === 'immediate',
    spectator: player.isSpectator(),
  });
  let event = 0;
  createEffect(moment, (now, before) => {
    const query = puzzleQuery(before, now);
    if (query) {
      setPrompt({
        scope: 'puzzle',
        key: `${now.id}:${++event}`,
        query,
        idle:
          now.status === 'solving' && !now.viewingHistory
            ? { concept: 'puzzleIdle', game: gameId }
            : undefined,
      });
    } else if (
      !playable(now) ||
      now.id !== before?.id ||
      now.status !== before.status
    ) {
      setPrompt(undefined);
    }
  });
  return prompt;
}
