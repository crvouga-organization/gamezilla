import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { chosen, drawsFrom } from '@product/game-scenarios-harness/draws';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import type { ArcadeLaw } from './arcade-invariants';
import { arcadeInvariant } from './arcade-invariants';
import type { ArcadeMatch } from './arcade-match';
import { BOT_LEVELS, botValue } from './bot-play';

type Decisions = {
  readonly count: (state: unknown) => number;
  readonly withinS: number;
};
type Future = FixedStepSimulation<unknown, unknown>;

const PLAYED_ON_S = 8;

function futureOf({ simulation, authority }: ArcadeMatch): Future {
  const { tick, state } = authority.snapshot();
  const future = new FixedStepSimulation(state, simulation.step, {
    ...simulation.timing,
    seed: 'a possible future',
  });
  future.restore({ tick, state, acknowledged: {} });
  return future;
}

function botsPlayOn({ simulation, sides }: ArcadeMatch, future: Future): void {
  const from = future.committedTick();
  const random = drawsFrom(from + 1);
  const level = chosen(BOT_LEVELS, from);
  const ticks = Math.floor(random() * PLAYED_ON_S * simulation.timing.tickRate);
  for (let sequence = 1; sequence <= ticks; sequence += 1) {
    const state = future.current();
    if (simulation.result(state) !== null) return;
    const tick = from + sequence;
    for (const playerId of sides) {
      const value = simulation.parseInput(
        botValue(simulation, { state, side: playerId, level, tick, random })
      );
      if (value !== null) future.enqueue({ playerId, sequence, tick, value });
    }
    future.advanceTicks(1);
  }
}

function isDecidedInTime(
  { simulation }: ArcadeMatch,
  future: Future,
  { count, withinS }: Decisions
): boolean {
  const before = count(future.current());
  for (let left = withinS * simulation.timing.tickRate; left > 0; left -= 1) {
    const now = future.current();
    if (simulation.result(now) !== null || count(now) !== before) return true;
    future.advanceTicks(1);
  }
  return false;
}

function playsOn(match: ArcadeMatch, decisions: Decisions): void {
  if (match.problems.length > 0 || match.outcome !== null) return;
  const future = futureOf(match);
  botsPlayOn(match, future);
  const letGo = future.current();
  if (isDecidedInTime(match, future, decisions)) return;
  throw new BrokenContract(
    `nothing is decided any more within ${String(decisions.withinS)} seconds`,
    match.simulation.codec.encode(letGo)
  );
}

export function playGoesOn(decisions: Decisions): ArcadeLaw {
  return {
    invariant: arcadeInvariant({
      id: 'arcade.play-goes-on',
      contract:
        'However a match is played on, once everybody lets go of the controls it comes to its next decision before long: a return, a point or the end of a round.',
      basis:
        'product/games/pong/pong-shared/tests/pong-caught-ball.test.ts and product/games/light-cycles/specs/light-cycles-rounds.feature',
      trust: 'proven',
      timing: 'step',
      domain: 'gameplay',
      guarantee: 'liveness',
      severity: 'critical',
      evidence: 'the moment after which nothing is decided any more',
      check: (match) => playsOn(match, decisions),
    }),
  };
}
