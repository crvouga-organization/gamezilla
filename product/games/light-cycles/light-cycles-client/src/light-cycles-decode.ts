import { decodeLightCyclesPosition } from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';

export function decodeLightCycles(position: string): LightCyclesState | null {
  return decodeLightCyclesPosition(position);
}

const ARENA_DETAILS = [
  'riders',
  'crashes',
  'tails',
  'trails',
  'round',
  'powers',
  'speed',
  'scores',
  'roundWinner',
  'result',
  'phase',
  'width',
  'height',
  'arena',
  'circuit',
  'gates',
  'torus',
  'storm',
  'trailLimit',
  'overtime',
  'targetScore',
  'maxRounds',
] as const;

export function sameArena(a: LightCyclesState, b: LightCyclesState): boolean {
  for (const key of ARENA_DETAILS) if (a[key] !== b[key]) return false;
  return !a.powers || a.phaseTick === b.phaseTick;
}
