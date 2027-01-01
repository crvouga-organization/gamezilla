import { expect, test } from 'bun:test';
import { actionUsage } from '../src/infra-cost-actions';
import {
  knownCounts,
  receiptCount,
  replayMaintenance,
} from '../src/infra-cost-activity';
import {
  ASSUMPTION_IDS,
  assumptionValues,
  COST_ASSUMPTIONS,
  MEASURED_PRODUCTION_WEEK,
  scenarioValues,
} from '../src/infra-cost-assumptions';
import {
  buildForecast,
  FORECAST_MAU_TIERS,
  FORECAST_NOW,
  forecastAt,
  liveOpenShare,
} from '../src/infra-cost-forecast';
import {
  costSensitivity,
  drawAssumption,
  projectCost,
  projectCosts,
  projectFromProduction,
  readAssumptions,
  TARGET_USD_PER_MILLION_MATCHES,
} from '../src/infra-cost-projection';
import { extraRatedWritesUsd } from './rated-write-budget';

const MILLION = 1_000_000;

test('every range is ordered, repeatable, and holds the plan inside it', () => {
  const ranges = projectCosts();
  expect(ranges.map((range) => range.mau)).toEqual([...FORECAST_MAU_TIERS]);
  expect(projectCosts()).toEqual(ranges);
  for (const range of ranges) {
    expect(range.bestUsd).toBeLessThanOrEqual(range.likelyLowUsd);
    expect(range.likelyLowUsd).toBeLessThanOrEqual(range.middleUsd);
    expect(range.middleUsd).toBeLessThanOrEqual(range.likelyHighUsd);
    expect(range.likelyHighUsd).toBeLessThanOrEqual(range.worstUsd);
    expect(range.likeliest.bill.totalUsd).toBeGreaterThanOrEqual(
      range.likelyLowUsd
    );
    expect(range.likeliest.bill.totalUsd).toBeLessThanOrEqual(
      range.likelyHighUsd
    );
  }
});

test('up to a hundred people the likely bill is the flat plans, and a thousand stays near ten dollars', () => {
  for (const mau of [1, 10, 100]) {
    const { likelyHighUsd, middleUsd } = projectCost(mau);
    expect(middleUsd).toBeLessThan(10.05);
    expect(likelyHighUsd).toBeLessThan(10.25);
  }
  const thousand = projectCost(1_000);
  expect(thousand.middleUsd).toBeLessThan(10.35);
  expect(thousand.likelyHighUsd).toBeLessThan(10.75);
});

test('the lines of the bill add up to its total', () => {
  for (const scenario of ['low', 'expected', 'high'] as const) {
    const { bill } = forecastAt(MILLION, scenarioValues(scenario));
    const sum = bill.lines.reduce((all, line) => all + line.usd, 0);
    expect(sum).toBeCloseTo(bill.totalUsd, 6);
    expect(bill.plansUsd + bill.meteredUsd).toBeCloseTo(bill.totalUsd, 6);
  }
});

test('nobody new on the earlier version costs what production cost in the measured week', () => {
  const { bill } = forecastAt(1, scenarioValues('expected'), {
    ...FORECAST_NOW,
    side: 'before',
  });
  expect(bill.plansUsd).toBe(10);
  expect(bill.meteredUsd).toBeGreaterThan(0.3);
  expect(bill.meteredUsd).toBeLessThan(0.45);
});

test('every size costs a fraction of what the earlier version would have cost', () => {
  const before = buildForecast({ ...FORECAST_NOW, side: 'before' });
  for (const [index, now] of buildForecast().entries()) {
    const earlier = before[index]?.bill.totalUsd ?? 0;
    expect(now.bill.totalUsd).toBeLessThan(earlier);
    if (now.mau >= MILLION)
      expect(now.bill.totalUsd - extraRatedWritesUsd(now.mau)).toBeLessThan(
        earlier / 3.8
      );
  }
});

test('one database machine carries ten million Lichess-like people, and says when it no longer does', () => {
  for (const { database, mau } of buildForecast())
    expect(database.fits).toBe(mau <= 10_000_000);
});

test('years of play make the bill grow, and never faster than the years', () => {
  const after = (monthsOfPlay: number) =>
    forecastAt(MILLION, scenarioValues('expected'), {
      ...FORECAST_NOW,
      monthsOfPlay,
    }).bill.totalUsd;
  expect(after(60)).toBeGreaterThan(after(12));
  expect(after(60)).toBeLessThan(after(12) * 2);
});

const LONGER_VISITS_REPORT_LESS_OFTEN = new Set(['hours']);

test('every assumption names its source and its high end never costs less', () => {
  for (const id of ASSUMPTION_IDS) {
    const { low, expected, high, source } = COST_ASSUMPTIONS[id];
    expect(source.length).toBeGreaterThan(10);
    expect(Math.min(low, high)).toBeLessThanOrEqual(expected);
    expect(Math.max(low, high)).toBeGreaterThanOrEqual(expected);
  }
  for (const mau of FORECAST_MAU_TIERS)
    for (const line of costSensitivity(mau))
      expect(line.swingUsd).toBeGreaterThanOrEqual(
        LONGER_VISITS_REPORT_LESS_OFTEN.has(line.id) ? -15 : 0
      );
});

test('a draw stays in its range and meets both ends, whichever way it runs', () => {
  for (const id of ['cpuMsPerRequest', 'statementsPerProcessor'] as const) {
    const assumption = COST_ASSUMPTIONS[id];
    expect(drawAssumption(assumption, 0)).toBeCloseTo(assumption.low, 9);
    expect(drawAssumption(assumption, 1)).toBeCloseTo(assumption.high, 9);
  }
});

test('half as much and twice as much are drawn equally often', () => {
  const even = { ...COST_ASSUMPTIONS.opens, low: 15, expected: 30, high: 60 };
  expect(drawAssumption(even, 0.5)).toBeCloseTo(30, 9);
  expect(drawAssumption(even, 0.2) * drawAssumption(even, 0.8)).toBeCloseTo(
    900,
    6
  );
});

test('the measured week agrees with what the plan says about it', () => {
  const readings = readAssumptions(MEASURED_PRODUCTION_WEEK);
  expect(readings.map((reading) => reading.id)).toEqual([
    'cpuMsPerRequest',
    'ownTraffic',
    'ownFiles',
  ]);
  for (const reading of readings) expect(reading.withinRange).toBe(true);
  expect(readings[0]?.measured).toBeCloseTo(18.7, 1);
});

test('a week with slower requests moves the projection and is called out', () => {
  const slower = {
    ...MEASURED_PRODUCTION_WEEK,
    workerCpuMs: MEASURED_PRODUCTION_WEEK.workerCpuMs * 3,
  };
  const outside = readAssumptions(slower).filter((r) => !r.withinRange);
  expect(outside.map((reading) => reading.id)).toEqual(['cpuMsPerRequest']);
  const millionIn = (week: typeof slower) =>
    projectFromProduction(week).find((range) => range.mau === MILLION)
      ?.middleUsd ?? 0;
  expect(millionIn(slower)).toBeGreaterThan(
    millionIn(MEASURED_PRODUCTION_WEEK)
  );
});

test('our own traffic growing again is called out', () => {
  const busier = {
    ...MEASURED_PRODUCTION_WEEK,
    workerRequests: MEASURED_PRODUCTION_WEEK.workerRequests * 1.1,
    workerCpuMs: MEASURED_PRODUCTION_WEEK.workerCpuMs * 1.1,
  };
  const outside = readAssumptions(busier).filter((r) => !r.withinRange);
  expect(outside.map((reading) => reading.id)).toEqual(['ownTraffic']);
});

test('a week without traffic gives no readings instead of made-up ones', () => {
  const silent = { ...MEASURED_PRODUCTION_WEEK, workerRequests: 0 };
  expect(readAssumptions(silent)).toEqual([]);
});

test('more online matches than app opens do not count extra app opens', () => {
  const base = {
    ...scenarioValues('expected'),
    serverFree: 0.001,
    opens: 14,
    botGames: 0.001,
    friendGames: 0.001,
    puzzles: 0.001,
    spaces: 0.001,
    signIns: 0.001,
    firstVisits: 0.001,
  };
  const at14 = forecastAt(100, { ...base, onlineMatches: 14 });
  const at48 = forecastAt(100, { ...base, onlineMatches: 48 });
  const extraMatches = 48 - 14;
  const extraReqsPerKnown =
    (at48.requestsPerPerson - at14.requestsPerPerson) / (1 - base.serverFree);
  const requestsPerExtraMatch =
    actionUsage('onlineMatch', 'now').requests + 1 + 3;
  expect(extraReqsPerKnown).toBeCloseTo(
    extraMatches * requestsPerExtraMatch,
    1
  );
});

test('serverFree allows zero guests and rejects negative or full-guest shares', () => {
  const pick = (serverFree: number) =>
    assumptionValues((assumption, id) =>
      id === 'serverFree' ? serverFree : assumption.expected
    );
  expect(pick(0).serverFree).toBe(0);
  expect(() => pick(-0.01)).toThrow('non-negative');
  expect(() => pick(1)).toThrow('below 1');
});

test('total allocated app opens stay capped at opens when activities exceed opens', () => {
  const base = {
    ...scenarioValues('expected'),
    serverFree: 0,
    opens: 14,
    onlineMatches: 48,
    friendGames: 2,
    botGames: 10,
    puzzles: 20,
    spaces: 0.001,
    signIns: 0.001,
    firstVisits: 0.001,
  };
  const extraBotGameRequests = 20 * actionUsage('botGame', 'now').requests;
  const withMoreBotGames = forecastAt(100, { ...base, botGames: 30 });
  const deltaPerPerson =
    withMoreBotGames.requestsPerPerson -
    forecastAt(100, base).requestsPerPerson;
  expect(deltaPerPerson).toBeCloseTo(extraBotGameRequests, 1);
  const extraPuzzleAndFeedRequests =
    80 * actionUsage('puzzle', 'now').requests +
    16 * actionUsage('puzzleFeed', 'now').requests;
  const withMorePuzzles = forecastAt(100, { ...base, puzzles: 100 });
  const puzzleDelta =
    withMorePuzzles.requestsPerPerson - forecastAt(100, base).requestsPerPerson;
  expect(puzzleDelta).toBeCloseTo(extraPuzzleAndFeedRequests, 1);
});

test('every forecast range reports public $/million matches against the $5.60 target', () => {
  expect(TARGET_USD_PER_MILLION_MATCHES).toBe(5.6);
  const ranges = projectCosts();
  for (const range of ranges) {
    const { matchCost } = range;
    expect(matchCost.targetUsd).toBe(5.6);
    expect(matchCost.matches).toBeGreaterThan(0);
    expect(matchCost.publicUsd).toBeGreaterThan(0);
    expect(matchCost.bestUsdPerMillion).toBeLessThanOrEqual(
      matchCost.likelyLowUsdPerMillion
    );
    expect(matchCost.likelyLowUsdPerMillion).toBeLessThanOrEqual(
      matchCost.middleUsdPerMillion
    );
    expect(matchCost.middleUsdPerMillion).toBeLessThanOrEqual(
      matchCost.likelyHighUsdPerMillion
    );
    expect(matchCost.likelyHighUsdPerMillion).toBeLessThanOrEqual(
      matchCost.worstUsdPerMillion
    );
    expect(matchCost.ratioToTarget).toBeCloseTo(
      matchCost.expectedUsdPerMillion / 5.6,
      9
    );
  }
  const lichess = ranges.find((range) => range.mau === 4_000_000);
  expect(lichess?.matchCost.matches).toBe(100_000_000);
  expect(lichess?.matchCost.publicUsd).toBeCloseTo(9949.67, 2);
  expect(extraRatedWritesUsd(4_000_000)).toBeCloseTo(6549.6, 2);
  expect(lichess?.matchCost.expectedUsdPerMillion).toBeCloseTo(99.4967, 4);
  expect(lichess?.matchCost.expectedUsdPerMillion).toBeGreaterThanOrEqual(
    lichess?.matchCost.likelyLowUsdPerMillion ?? Infinity
  );
  expect(lichess?.matchCost.expectedUsdPerMillion).toBeLessThanOrEqual(
    lichess?.matchCost.likelyHighUsdPerMillion ?? 0
  );
});

test('Item T opens /api/pubsub only for live-socket opens and skips solo opens', () => {
  const expected = scenarioValues('expected');
  expect(liveOpenShare(expected, 'before')).toBe(1);
  expect(liveOpenShare(expected, 'now')).toBe(1);
  const soloHeavy = {
    ...expected,
    opens: 14,
    friendGames: 0.001,
    onlineMatches: 2,
    botGames: 10,
    puzzles: 20,
  };
  expect(liveOpenShare(soloHeavy, 'before')).toBe(1);
  expect(liveOpenShare(soloHeavy, 'now')).toBeCloseTo(2.001 / 14, 9);
  const allSolo = {
    ...expected,
    opens: 14,
    friendGames: 0.001,
    onlineMatches: 0.001,
  };
  const base = forecastAt(100, { ...allSolo, opens: 14 });
  const doubleOpens = forecastAt(100, { ...allSolo, opens: 28 });
  const extraOpenReqs = doubleOpens.requestsPerPerson - base.requestsPerPerson;
  expect(extraOpenReqs).toBeCloseTo(14 * (2 + expected.pageReportsPerOpen), 1);
});

test('now database storage counts compressed spaces_kept_rooms rows for stopped shared spaces', () => {
  const expected = scenarioValues('expected');
  const noSharedSpaces = forecastAt(1_000_000, {
    ...expected,
    spaces: 0.001,
    friendGames: 0.002,
  });
  const withSharedSpaces = forecastAt(1_000_000, {
    ...expected,
    spaces: 1,
    friendGames: 2,
  });
  const dbOf = (row: typeof noSharedSpaces) =>
    row.bill.lines.find((line) => line.id === 'databaseStoredGb')?.used ?? 0;
  expect(dbOf(withSharedSpaces) - dbOf(noSharedSpaces)).toBeGreaterThan(53);
});

test('online publication and both replay scopes are charged at the measured workload', () => {
  const match = actionUsage('onlineMatch', 'now');
  expect(match.roomRows * 2).toBe(11);
  expect(match.roomCalls * 2).toBe(3);
  expect(match.keptForGoodBytes * 2).toBe(326 + 192 + 195);

  const values = scenarioValues('expected');
  const counts = knownCounts(values);
  const receipts = receiptCount(counts, 'now');
  const year = replayMaintenance(receipts, 12);
  expect(year.receipts * 4_000_000).toBeCloseTo(669_200_000);
  expect(year.storedBytes).toBeCloseTo(167.3 * ((36 * 7) / 30 + 24 * 12));
  expect(year.sentBytes).toBeCloseTo(167.3 * (212 + 44 + 49));
  expect(replayMaintenance(receipts, 15)).toEqual(
    replayMaintenance(receipts, 14)
  );
  expect(receiptCount(counts, 'before')).toBe(0);
  expect(receiptCount({ puzzleFeed: 2, joinFriend: 1 }, 'now')).toBe(5);
  expect(receiptCount({}, 'now')).toBe(0);
});

test('one more ply per rated seat requires one more durable write per seat', () => {
  const values = {
    ...scenarioValues('expected'),
    serverFree: 0,
    friendGames: 0,
  };
  const writes = (movesPerMatch: number) =>
    forecastAt(4_000_000, { ...values, movesPerMatch }).bill.lines.find(
      (line) => line.id === 'objectRowsWritten'
    )?.used ?? 0;
  expect(writes(35) - writes(34)).toBeCloseTo(192_000_000);
});
