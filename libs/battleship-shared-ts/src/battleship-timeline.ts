import {
  type BattleshipPosition,
  type BattleshipSide,
  otherSide,
  parseRound,
  type Shot,
} from './battleship-position';
import { keepsTurn } from './battleship-rounds';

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
  const hits = shots.filter((shot) => shot.outcome !== 'miss').length;
  const misses = shots.length - hits;
  const accuracy = shots.length ? Math.round((100 * hits) / shots.length) : 0;
  const sunk = shots.filter((shot) => shot.ship).length;
  const shotsPerSink = sunk
    ? Math.round((10 * shots.length) / sunk) / 10
    : null;
  return { hits, misses, accuracy, sunk, shots: shots.length, shotsPerSink };
}

export function shotsThrough(timeline: readonly Launch[], count: number) {
  const shots: Record<BattleshipSide, Shot[]> = { white: [], black: [] };
  for (const { side, shot } of timeline.slice(0, count)) shots[side].push(shot);
  return shots;
}
