import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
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
const finished = {
  file: 'product/play/game-matchmaking-shared/src/prepare-game-command.ts',
  test: 'tests/game-command-prepare.test.ts',
};
const absence = {
  file: 'product/play/game-matchmaking-shared/src/game-decisions.ts',
  test: 'tests/match-away-claim.test.ts',
};
const presence = {
  file: 'product/play/game-matchmaking-shared/src/match-presence.ts',
  test: 'tests/match-presence.test.ts',
};
const report = {
  file: 'product/play/game-matchmaking-shared/src/match-result-mutations.ts',
  test: 'tests/report-opponent.test.ts',
};
const thinking = {
  file: 'product/play/game-matchmaking-shared/src/rate-finished-game.ts',
  test: 'tests/match-thinking-times.test.ts',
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
  {
    id: 'note-an-unchanged-match-again',
    file: 'product/play/game-matchmaking-shared/src/match-room.ts',
    test: 'tests/match-room-protocol.test.ts',
    evidence: /\(fail\) a match adds nothing to its log when it is told what/,
    find: 'plainDeepEqual(current, published)',
    replace: 'current === published',
  },
  {
    id: 'name-people-of-an-unknown-match',
    file: 'product/play/game-matchmaking-shared/src/match-room.ts',
    test: 'tests/match-presence.test.ts',
    evidence: /\(fail\).*knows its people only once it knows its game/,
    find: 'knowsItsPeople: (state) => matchRoomGame(state) !== null,',
    replace: 'knowsItsPeople: (state) => matchRoomGame(state) !== undefined,',
  },
  {
    id: 'publish-an-offer-instead-of-the-end',
    file: 'product/play/game-matchmaking-shared/src/game-repository.ts',
    test: 'tests/offer-publishes-after-room-decline.test.ts',
    evidence:
      /\(fail\) a prepared offer publishes the offer and the rated result/,
    find: 'return ended ? [announce, game] : [announce];',
    replace: 'return [announce];',
  },
  {
    id: 'refuse-a-wish-that-came-true',
    file: 'product/play/game-matchmaking-shared/src/game-command.ts',
    test: 'tests/live-ended-command-replay.test.ts',
    evidence: /\(fail\) a repeated draw acceptance is taken as done/,
    find: 'if (hasComeTrue(args.kind, stored, ctx.env.actorId)) return stored;',
    replace: '',
  },
  {
    id: 'take-any-end-for-the-wished-one',
    file: 'product/play/game-matchmaking-shared/src/game-decisions.ts',
    test: 'tests/live-ended-command-replay.test.ts',
    evidence: /\(fail\).*but not abort, by a game that ended in another way/,
    find: 'game.outcome === asked.outcome && game.reason === asked.reason',
    replace: 'game.outcome === asked.outcome',
  },
  {
    ...finished,
    id: 'confirm-a-move-the-game-went-on-without',
    evidence: /\(fail\) a finished game refuses a move in whose place another/,
    find: "encodePgnDelta(decided.pgn, ended.pgn).pgnMode !== 'replace'",
    replace: 'true',
  },
  {
    ...finished,
    id: 'confirm-an-offer-after-the-end',
    evidence: /\(fail\) a finished game refuses the offer of a draw/,
    find: 'return decided.outcome === ended.outcome && decided.reason === ended.reason;',
    replace: 'return true;',
  },
  {
    ...finished,
    id: 'pass-on-the-refusal-of-a-room-without-the-end',
    evidence: /\(fail\) a finished game refuses the answer to an offer/,
    find: "if (input.stored.outcome !== 'ongoing') return undefined;",
    replace: '',
  },
  {
    ...absence,
    id: 'claim-before-the-wait-is-over',
    evidence: /\(fail\).*is refused until the opponent has been away/,
    find: 'if (claimAt === null || at.nowMs < claimAt)',
    replace: 'if (claimAt === null)',
  },
  {
    ...absence,
    id: 'claim-against-a-player-who-is-here',
    evidence: /\(fail\).*is never offered against a person who is there/,
    find: 'if (claimAt === null || at.nowMs < claimAt)',
    replace: 'if (claimAt !== null && at.nowMs < claimAt)',
  },
  {
    ...absence,
    id: 'win-by-claim-without-the-means-to-win',
    evidence: /\(fail\).*gives only a draw to a side the board/,
    find: 'if (side === null || !canWinByClaim(game, person, at.rules))',
    replace: 'if (side === null)',
  },
  {
    ...absence,
    file: presence.file,
    id: 'give-the-whole-wait-back-each-time',
    evidence: /\(fail\).*waits less for somebody who has used up/,
    find: 'MATCH_AWAY_MS.allowance - (connection?.waitedMs ?? 0)',
    replace: 'MATCH_AWAY_MS.allowance',
  },
  {
    ...presence,
    id: 'count-the-wait-while-nobody-waited',
    evidence: /\(fail\).*adds up how long the other player was kept waiting/,
    find: 'was.here || waiting?.here !== true',
    replace: 'was.here || waiting === undefined',
  },
  {
    ...presence,
    file: 'product/play/game-matchmaking-shared/src/match-room.ts',
    id: 'charge-a-pause-to-the-player-away',
    evidence: /\(fail\).*starts the wait over when a paused game goes on/,
    find: 'if (!wasPaused || published.paused_at_ms !== null) return [];',
    replace: 'if (wasPaused || !wasPaused) return [];',
  },
  {
    ...report,
    id: 'send-any-number-of-reports',
    evidence: /\(fail\) a person sends a limited number of reports a day/,
    find: 'if (recent.length >= REPORTS_PER_DAY)',
    replace: 'if (recent.length > REPORTS_PER_DAY)',
  },
  {
    ...report,
    id: 'report-a-match-without-a-result',
    evidence: /\(fail\).*(ongoing|aborted)/,
    find: 'if (!isFinished(game.outcome))',
    replace: 'if (false)',
  },
  {
    ...thinking,
    id: 'measure-casual-matches',
    evidence: /\(fail\) a casual match is neither read nor measured/,
    find: "stakesOf(game) === 'rated' &&",
    replace: '',
  },
];
export const campaign = {
  poolId: 'game-matchmaking-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
