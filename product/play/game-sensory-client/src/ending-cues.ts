import type { Timers } from '@platform/clock-shared/types';
import type { GameCue } from '@platform/turn-game-shared/game-cue';

const ENDING_GAPS: Readonly<Partial<Record<GameCue, number>>> = {
  land: 330,
  capture: 360,
  move: 300,
  'pawn-jump': 360,
  'wall-placed': 320,
  push: 280,
  point: 350,
  crash: 420,
};

export function endingGap(
  cue: GameCue,
  next: GameCue | undefined
): number | undefined {
  if (cue === 'lose' && next === 'rating-loss') return 1_400;
  return next && isResultCue(next) ? ENDING_GAPS[cue] : undefined;
}

function isResultCue(cue: GameCue): boolean {
  return (
    cue === 'win' ||
    cue === 'lose' ||
    cue === 'draw' ||
    cue === 'game-end' ||
    cue === 'puzzle-solved' ||
    cue === 'pack-completed'
  );
}

const FINAL_IMPACTS: readonly GameCue[] = [
  'land',
  'capture',
  'pawn-jump',
  'wall-placed',
  'crash',
  'point',
  'push',
  'move',
];

export function withFinalImpact(
  seen: ReadonlySet<GameCue>,
  top: readonly GameCue[],
  dramatic: readonly GameCue[],
  timers: Timers | undefined
): readonly GameCue[] {
  if (!timers || dramatic.length > 0 || !top.some(isResultCue)) return dramatic;
  const impact = FINAL_IMPACTS.find(
    (cue) => seen.has(cue) && !top.includes(cue)
  );
  return impact ? [impact] : dramatic;
}
