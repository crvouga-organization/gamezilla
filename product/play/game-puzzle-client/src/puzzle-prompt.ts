import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import type { CompanionPrompt } from '@product/game-companion-client/guidance';
import {
  easyRatedPuzzle,
  type PracticeEvent,
  type PracticeVoice,
  practicePrompt,
  practiceVoice,
} from '@product/game-companion-shared/practice-voice';
import type { HintStage } from '@product/game-puzzle-shared/hint-stage';
import { PuzzleResultAttr } from '@product/game-puzzle-shared/play-result';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import { lineActions } from '@product/game-puzzle-shared/step';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createSignal } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { useEffectivePuzzleRating } from './use-effective-puzzle-rating';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import type { PuzzleFeedPlayerChromeModel } from './use-puzzle-feed-player-state';

type PuzzleMoment = {
  readonly game: string;
  readonly id: string;
  readonly status: SolveStatus;
  readonly index: number;
  readonly start: number;
  readonly multipleMoves: boolean;
  readonly viewingHistory: boolean;
  readonly hint: HintStage;
  readonly idea: boolean;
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
      if (now.immediate || now.failed) return { kind: 'skipped' };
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
  if (now.idea && !before.idea) return { kind: 'hint', solution: false };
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

function needsExactSpeech(now: PuzzleMoment): boolean {
  if (now.idea || now.hint === 'solution') return true;
  return now.status === 'wrong' && now.topic !== undefined;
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
    ...(needsExactSpeech(now) ? { exactOnly: true } : {}),
    ...(voice.query.concept === 'puzzleHint' ? { answers: true } : {}),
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
  player: PuzzleFeedPlayerChromeModel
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
    idea: player.idea() !== null,
    topic: player.status() === 'wrong' ? player.companion()?.kind : undefined,
    usedHint: usedHint(),
    failed: outcome() === 'failed',
    immediate: config().autoAdvance === 'immediate',
    spectator: player.isSpectator(),
    easy: easy(),
  });
  let event = 0;
  let misses = 0;
  createSteadyEffect(moment, (now, before) => {
    if (now.id !== before?.id) misses = 0;
    if (now.status === 'wrong' && before?.status !== 'wrong') misses++;
    const next = buildPrompt(before, now, misses, () => ++event);
    if (next) setPrompt(next);
    else if (shouldClearPrompt(before, now)) setPrompt(undefined);
  });
  return prompt;
}
