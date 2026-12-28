import { decodeLightCyclesPosition } from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';

function createPositionDecoder() {
  let cachedPosition: string | undefined;
  let cachedState: LightCyclesState | null = null;
  return (position: string): LightCyclesState | null => {
    if (position === cachedPosition) return cachedState;
    const decoded = decodeLightCyclesPosition(position);
    cachedPosition = position;
    cachedState = decoded;
    return decoded;
  };
}

export const decodeLightCycles = createPositionDecoder();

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
