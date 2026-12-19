import type { ShipId } from './battleship-board';
import type { Shot } from './battleship-position';

export function shotBreakdown(shots: readonly Shot[]) {
  const sunk: ShipId[] = [];
  let misses = 0;
  for (const shot of shots) {
    if (shot.outcome === 'miss') misses++;
    if (shot.outcome === 'sunk' && shot.ship) sunk.push(shot.ship);
  }
  const total = shots.length;
  const hits = total - misses;
  return {
    total,
    hits,
    misses,
    sunk,
    hitRate: total ? Math.round((hits / total) * 100) : null,
  };
}
