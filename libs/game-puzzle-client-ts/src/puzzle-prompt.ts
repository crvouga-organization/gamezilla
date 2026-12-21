import type { HintStage } from '@libs/game-puzzle-shared-ts/hint-stage';
import { PuzzleResultAttr } from '@libs/game-puzzle-shared-ts/play-result';
import type { SolveStatus } from '@libs/game-puzzle-shared-ts/solve-status';
import { lineActions } from '@libs/game-puzzle-shared-ts/step';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { CompanionPrompt } from '@pkgs/game-companion-client-ts/guidance';
import {
  easyRatedPuzzle,
  type PracticeEvent,
  type PracticeVoice,
  practicePrompt,
  practiceVoice,
  SETBACK,
} from '@pkgs/game-companion-shared-ts/practice-voice';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import { type Accessor, createEffect, createSignal } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { useEffectivePuzzleRating } from './use-effective-puzzle-rating';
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
  readonly easy: boolean;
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

function statusEvent(
  before: PuzzleMoment,
  now: PuzzleMoment
): PracticeEvent | undefined {
  switch (now.status) {
    case 'wrong':
      return { kind: 'wrong', topic: now.topic };
    case 'skipped':
      return { kind: 'skipped' };
    case 'revealed':
      return { kind: 'revealed' };
    case 'solved':
      if (before.status !== 'solving') return;
      if (now.immediate) return { kind: 'skipped' };
      return { kind: 'solved', multipleMoves: now.multipleMoves };
    default:
      return undefined;
  }
}

function reviewPhase(now: PuzzleMoment) {
  if (now.index === now.start) return 'start';
  return now.viewingHistory || now.status === 'solving' ? 'step' : 'end';
}

function progressVoice(
  before: PuzzleMoment,
  now: PuzzleMoment
): PracticeVoice | PracticeEvent | undefined {
  if (now.index !== before.index) {
    if (now.viewingHistory || before.viewingHistory)
      return {
        query: { concept: 'puzzleReviewed', phase: reviewPhase(now) },
      };
    if (now.status === 'solving' && now.index > before.index)
      return { kind: 'step', line: true };
  }
  if (now.hint !== before.hint && now.hint !== 'none')
    return { kind: 'hint', solution: now.hint === 'solution' };
  return undefined;
}

function puzzleEffort(now: PuzzleMoment, misses: number) {
  return {
    game: now.game,
    easy: now.easy,
    misses,
    hinted: now.usedHint || now.hint !== 'none',
  };
}

function changeVoice(before: PuzzleMoment, now: PuzzleMoment) {
  return before.status !== now.status
    ? statusEvent(before, now)
    : progressVoice(before, now);
}

export function puzzleVoice(
  before: PuzzleMoment | undefined,
  now: PuzzleMoment,
  misses = 0
): PracticeVoice | undefined {
  if (!playable(now)) return;
  const effort = puzzleEffort(now, misses);
  if (!before || before.id !== now.id || !playable(before)) {
    if (now.status === 'solving' && !now.viewingHistory)
      return practiceVoice({ kind: 'started' }, effort);
    return;
  }
  const found = changeVoice(before, now);
  if (!found) return;
  return 'kind' in found ? practiceVoice(found, effort) : found;
}

function retrying(before: PuzzleMoment, now: PuzzleMoment) {
  return before.status === 'wrong' && now.status === 'solving';
}

function needsExactSpeech(now: PuzzleMoment, voice: PracticeVoice): boolean {
  if (
    voice.query.concept === SETBACK.puzzle.struggle ||
    voice.query.concept === SETBACK.puzzle.stuck
  ) {
    return false;
  }
  if (now.hint === 'solution') return true;
  if (now.status !== 'wrong') return false;
  return now.topic === 'hanging piece' || now.topic === 'knight fork';
}

function buildPrompt(
  before: PuzzleMoment | undefined,
  now: PuzzleMoment,
  misses: number,
  eventId: () => number
): CompanionPrompt | undefined {
  const voice = puzzleVoice(before, now, misses);
  if (!voice) return undefined;
  return {
    scope: 'puzzle',
    key: `${now.id}:${eventId()}`,
    ...(needsExactSpeech(now, voice) ? { exactOnly: true } : {}),
    ...practicePrompt(voice),
  };
}

function shouldClearPrompt(
  before: PuzzleMoment | undefined,
  now: PuzzleMoment
): boolean {
  return (
    !playable(now) ||
    now.id !== before?.id ||
    (now.status !== before.status && !retrying(before, now))
  );
}

export function usePuzzlePrompt(
  player: PuzzlePlayerChromeModel
): Accessor<CompanionPrompt | undefined> {
  const { game, gameId } = usePuzzleGame();
  const { start, solverStep } = puzzleLineLayout(game.puzzles);
  const [config] = usePuzzleFeedConfig();
  const outcome = useSpaceRoomSelector(PuzzleResultAttr.outcome.from);
  const usedHint = useSpaceRoomSelector(PuzzleResultAttr.usedHint.from);
  const playerRating = useEffectivePuzzleRating();
  const [prompt, setPrompt] = createSignal<CompanionPrompt>();
  const easy = () => {
    assert.positiveInteger(
      solverStep,
      'puzzle solverStep must be a positive integer'
    );
    return easyRatedPuzzle({
      solverMoves: Math.ceil(
        Math.max(0, lineActions(player.movesStr()).length - start) / solverStep
      ),
      rating: player.rating(),
      playerRating: playerRating.rating(),
    });
  };
  const moment = (): PuzzleMoment => ({
    game: gameId,
    id: player.puzzleId(),
    status: player.status(),
    index: player.solveIdx(),
    start,
    multipleMoves: player.solveIdx() > start + solverStep,
    viewingHistory: !player.atFrontier(),
    hint: player.hintStage(),
    topic: player.status() === 'wrong' ? player.companion()?.kind : undefined,
    usedHint: usedHint(),
    failed: outcome() === 'failed',
    immediate: config().autoAdvance === 'immediate',
    spectator: player.isSpectator(),
    easy: easy(),
  });
  let event = 0;
  let misses = 0;
  createEffect(moment, (now, before) => {
    if (now.id !== before?.id) misses = 0;
    if (now.status === 'wrong' && before?.status !== 'wrong') misses++;
    const next = buildPrompt(before, now, misses, () => ++event);
    if (next) setPrompt(next);
    else if (shouldClearPrompt(before, now)) setPrompt(undefined);
  });
  return prompt;
}
