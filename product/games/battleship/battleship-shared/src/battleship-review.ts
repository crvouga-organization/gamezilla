import type { ShipId } from './battleship-board';
import type {
  BattleshipPosition,
  BattleshipSide,
  Shot,
} from './battleship-position';
import { keepsTurn } from './battleship-rounds';
import { otherSide, parseRound } from './shot-codec';

export function lastRound(battle: BattleshipPosition) {
  const action = battle.actions.at(-1);
  if (action === undefined) return null;
  const round = parseRound(action);
  if (!round) return null;
  return { ...round, shooter: battle.lastMover ?? otherSide(battle.turn) };
}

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
    hitRate: total > 0 ? Math.round((hits / total) * 100) : null,
  };
}

export type Launch = { side: BattleshipSide; shot: Shot; roundIndex: number };
export function shotTimeline(battle: BattleshipPosition): readonly Launch[] {
  let side: BattleshipSide = 'white';
  const timeline: Launch[] = [];
  for (const [roundIndex, action] of battle.actions.entries()) {
    const round = parseRound(action);
    if (!round) throw new Error('Invalid round in Battleship history');
    for (const shot of round.shots) timeline.push({ side, shot, roundIndex });
    if (
      !keepsTurn(battle.mode) ||
      round.shots.every((shot) => shot.outcome === 'miss')
    )
      side = otherSide(side);
  }
  return timeline;
}

export function shotStats(shots: readonly Shot[]) {
  const { total, hits, misses, hitRate, sunk: ships } = shotBreakdown(shots);
  const sunk = ships.length;
  const shotsPerSink = sunk > 0 ? Math.round((10 * total) / sunk) / 10 : null;
  return {
    hits,
    misses,
    accuracy: hitRate ?? 0,
    sunk,
    shots: total,
    shotsPerSink,
  };
}

export function shotsThrough(timeline: readonly Launch[], count: number) {
  const shots: Record<BattleshipSide, Shot[]> = { white: [], black: [] };
  for (const { side, shot } of timeline.slice(0, count)) shots[side].push(shot);
  return shots;
}
