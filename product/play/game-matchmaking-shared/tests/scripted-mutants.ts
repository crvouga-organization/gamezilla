import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const clock = {
  file: 'product/play/game-matchmaking-shared/src/multiplayer-clock.ts',
  test: 'tests/multiplayer-clock.property.test.ts',
  evidence: /\(fail\) all clocks enforce the opening and active turn deadlines/,
};
const rating = {
  file: 'product/play/game-matchmaking-shared/src/multiplayer-rating.ts',
  test: 'tests/multiplayer-rating.property.test.ts',
  evidence:
    /\(fail\) rating rounds agree with an independent fixed point solver/,
};
const skew = /\(fail\) delayed and paused observations never mint time/;
const result = {
  file: 'product/play/game-matchmaking-shared/src/match-winners.ts',
  test: 'tests/shared-match-win.test.ts',
  evidence: /\(fail\) a rated game some players tie for first/,
};
const mutants: readonly Mutant[] = [
  {
    ...clock,
    id: 'allow-move-at-deadline',
    find: 'nowMs < deadline',
    replace: 'nowMs <= deadline',
  },
  {
    ...clock,
    id: 'credit-negative-elapsed-time',
    evidence: skew,
    find: 'Math.max(0, at - (game.clock_at_ms ?? at))',
    replace: 'at - (game.clock_at_ms ?? at)',
  },
  {
    ...clock,
    id: 'rewind-next-turn',
    evidence: skew,
    find: 'const nextStart = Math.max(nowMs, game.clock_at_ms ?? nowMs)',
    replace: 'const nextStart = nowMs',
  },
  {
    ...clock,
    id: 'charge-during-pause',
    evidence: skew,
    find: 'game.paused_at_ms ?? nowMs',
    replace: 'nowMs',
  },
  {
    ...clock,
    id: 'refund-played-time-on-resume',
    evidence: /\(fail\) resuming an active clock preserves/,
    find: 'clockLeftMs(game, side, paused)',
    replace: 'multiplayerStoredClock(game, side)',
  },
  {
    ...clock,
    id: 'grant-double-increment',
    find: '+ incrementMs(game.time_control)',
    replace: '+ 2 * incrementMs(game.time_control)',
  },
  {
    ...clock,
    id: 'carry-over-daily-balance',
    find: 'withMultiplayerClock(current, side, full)',
    replace:
      'withMultiplayerClock(current, side, clockLeftMs(game, side, nowMs))',
  },
  {
    ...rating,
    id: 'reuse-player-deviation-for-opponent',
    find: 'opponentRd: opponent.ratingDeviation',
    replace: 'opponentRd: player.ratingDeviation',
  },
  {
    ...rating,
    id: 'rate-first-opponent-only',
    find: 'results.map(',
    replace: 'results.slice(0, 1).map(',
  },
  {
    ...rating,
    id: 'count-opponents-as-games',
    find: 'games: player.games + 1',
    replace: 'games: player.games + results.length',
  },
  {
    ...rating,
    id: 'freeze-volatility',
    find: 'next.volatility * VOLATILITY_SCALE',
    replace: 'player.volatilityMicros',
  },
  {
    ...result,
    id: 'record-shared-victory-as-draw',
    find: "winners: plain.join(',')",
    replace: 'winners: null',
  },
  {
    ...result,
    id: 'read-only-first-winner',
    find: 'named.includes(side)',
    replace: 'named[0] === side',
  },
  {
    id: 'rate-winners-as-beating-each-other',
    file: 'product/play/game-matchmaking-shared/src/rate-finished-game.ts',
    test: 'tests/rate-shared-victory.test.ts',
    evidence: /\(fail\) ratings after/,
    find: 'if (won === winners.includes(opponent))',
    replace: 'if (!won && !winners.includes(opponent))',
  },
  {
    id: 'credit-only-sole-winner',
    file: 'product/play/game-matchmaking-shared/src/profile-match-standings.ts',
    test: 'tests/profile-match-standings.test.ts',
    evidence: /\(fail\) the wins on a board are the times/,
    find: 'if (winners.includes(side))',
    replace: 'if (winners.length === 1 && winners.includes(side))',
  },
];
export const matchmakingCampaign = { entry: import.meta, mutants };
runMutations(matchmakingCampaign);

export const poolId = 'game-matchmaking-shared-ts';
