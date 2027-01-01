import { assert } from '@platform/assert-shared/singleton';
import { LIVE_HEARTBEAT_MS } from '@product/observatory-shared/live-reporting';
import { LIVE_SESSIONS_KEPT } from '@product/observatory-shared/live-session';
import {
  type ActionCounts,
  type ActionUsage,
  type MeasuredSide,
  usageOf,
} from './infra-cost-actions';
import {
  type AssumptionValues,
  MEASURED_PRODUCTION_WEEK,
  type ProductionUsage,
  scenarioValues,
} from './infra-cost-assumptions';
import {
  addUsage,
  type MonthlyBill,
  type MonthlyUsage,
  monthlyBill,
  NO_USAGE,
  OBJECT_MEMORY_GB,
  PLANETSCALE_TIER_IDS,
  PLANETSCALE_TIERS,
  type PlanetScaleTierId,
} from './infra-cost-model';

export const FORECAST_MAU_TIERS = [
  1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 4_000_000, 10_000_000,
  100_000_000, 1_000_000_000,
] as const;

export const FORECAST_PAGE_REPORTS_PER_MINUTE = 120;

const DAYS_PER_MONTH = 30;
const HOURS_PER_MONTH = DAYS_PER_MONTH * 24;
const SECONDS_PER_MONTH = HOURS_PER_MONTH * 3_600;
const MINUTES_PER_MONTH = SECONDS_PER_MONTH / 60;
const BYTES_PER_GB = 1_000_000_000;
const MONTHS_OF_PLAY = 12;
const MESSAGES_PER_BILLED_CALL = 20;
const MOVES_WHEN_MEASURED = 4;
// Wave 2C Release 2 (#4772): chess-match/mv (MatchMoveCompact) holds 80 entries
// at 6,430 B (< MAX_HELD_BYTES = 12,000), hitting MAX_UNSAVED_ENTRIES = 80.
const ONLINE_MOVES_PER_SAVED_ROW = 80;
// friendGame uses GameSessionProgressed, which holds 14 entries at 11,581 B
// and flushes on every 15th ply.
const FRIEND_MOVES_PER_SAVED_ROW = 15;
// #4952 keeps chess_multiplayer_games.pgn (135 B at 8 plies, 499 B at 70 plies;
// delta = 364 B / 62 extra plies = 5.871 B per extra move per seat).
const ONLINE_EXTRA_PGN_BYTES_PER_EXTRA_MOVE = 364 / 62;
// #4780 match_history binary payload grows from 11 B (8 plies) to 70 B (70 plies;
// delta = 59 B / 62 extra plies = 0.952 B per extra move per seat).
const EXTRA_ARCHIVE_PAYLOAD_BYTES_PER_EXTRA_MOVE = 59 / 62;
const PUZZLES_PER_VISIT = 5;
const PEOPLE_PER_HUB = 10_000;
const MOST_HUBS = 1_024;
const POSITION_QUESTIONS_PER_HOUR = 6;
const POSITION_READS_PER_HUB_SECOND = 1;
const TELEMETRY_AWAKE_MS_PER_CALL = 1_000;
const STATEMENTS_PER_OWN_REQUEST = 2;
const WIRE_BYTES_PER_STATEMENT = 100;
const HOUR_MS = 3_600_000;
const ONLINE_REPORTS_PER_OPEN = 2;
const ONLINE_REPORTS_PER_MATCH = 3;
export const STATEMENTS_PER_ONLINE_REPORT = 3;
const ASKS_WHILE_LIST_IS_FULL = 3;
const SESSIONS_KEPT_BEFORE = 2_000;
const KEPT_ROOM_PG_BYTES_PER_SHARED_SPACE = 1_763;

export type ForecastBasis = {
  readonly side: MeasuredSide;
  readonly production: ProductionUsage;
  readonly ownAsMeasured?: boolean;
  readonly monthsOfPlay: number;
};

export const FORECAST_NOW: ForecastBasis = {
  side: 'now',
  production: MEASURED_PRODUCTION_WEEK,
  monthsOfPlay: MONTHS_OF_PLAY,
};

type DatabaseNeed = {
  readonly tier: PlanetScaleTierId;
  readonly fits: boolean;
  readonly processors: number;
  readonly busiestStatementsPerSecond: number;
  readonly storedGb: number;
};

export type ForecastRow = {
  readonly mau: number;
  readonly bill: MonthlyBill;
  readonly database: DatabaseNeed;
  readonly requestsPerPerson: number;
  readonly threeNodesExtraUsd: number;
};

function soloCounts(values: AssumptionValues): ActionCounts {
  const puzzleVisits = values.puzzles / PUZZLES_PER_VISIT;
  const openAfterPuzzles = Math.min(values.opens, puzzleVisits);
  return {
    openAfterGame: Math.max(0, values.opens - openAfterPuzzles),
    openAfterPuzzles,
    openSpace: values.spaces,
    stopSpace: values.spaces,
    botGame: values.botGames,
    puzzleFeed: puzzleVisits,
    puzzle: values.puzzles,
  };
}

function allocateOpens(values: AssumptionValues) {
  const puzzleVisits = values.puzzles / PUZZLES_PER_VISIT;
  let remaining = values.opens;
  const take = (wanted: number): number => {
    const taken = Math.min(remaining, wanted);
    remaining -= taken;
    return taken;
  };
  const openAfterFriend = take(values.friendGames);
  const openAfterPlay = take(values.onlineMatches);
  const openAfterPuzzles = take(puzzleVisits);
  const openAfterGame = take(values.botGames);
  return {
    openAfterFriend,
    openAfterPlay,
    openAfterPuzzles,
    openAfterGame,
    openAgain: remaining,
  };
}

function knownCounts(values: AssumptionValues): ActionCounts {
  return {
    ...soloCounts(values),
    ...allocateOpens(values),
    signIn: values.signIns,
    onlineMatch: values.onlineMatches,
    joinFriend: values.friendGames / 2,
    friendGame: values.friendGames,
  };
}

function scale(usage: ActionUsage, by: number): ActionUsage {
  return {
    requests: usage.requests * by,
    statements: usage.statements * by,
    looks: usage.looks * by,
    sentBytes: usage.sentBytes * by,
    roomConnections: usage.roomConnections * by,
    roomCalls: usage.roomCalls * by,
    roomMessages: usage.roomMessages * by,
    notices: usage.notices * by,
    roomRows: usage.roomRows * by,
    keptForGoodBytes: usage.keptForGoodBytes * by,
    keptSevenDaysBytes: usage.keptSevenDaysBytes * by,
    keptThirtyDaysBytes: usage.keptThirtyDaysBytes * by,
    keptHundredDaysBytes: usage.keptHundredDaysBytes * by,
  };
}

function join(a: ActionUsage, b: ActionUsage): ActionUsage {
  return {
    requests: a.requests + b.requests,
    statements: a.statements + b.statements,
    looks: a.looks + b.looks,
    sentBytes: a.sentBytes + b.sentBytes,
    roomConnections: a.roomConnections + b.roomConnections,
    roomCalls: a.roomCalls + b.roomCalls,
    roomMessages: a.roomMessages + b.roomMessages,
    notices: a.notices + b.notices,
    roomRows: a.roomRows + b.roomRows,
    keptForGoodBytes: a.keptForGoodBytes + b.keptForGoodBytes,
    keptSevenDaysBytes: a.keptSevenDaysBytes + b.keptSevenDaysBytes,
    keptThirtyDaysBytes: a.keptThirtyDaysBytes + b.keptThirtyDaysBytes,
    keptHundredDaysBytes: a.keptHundredDaysBytes + b.keptHundredDaysBytes,
  };
}

export type Play = ActionUsage & { readonly known: number };

function play(mau: number, values: AssumptionValues, side: MeasuredSide): Play {
  const known = mau * (1 - values.serverFree);
  const extraMoves = Math.max(0, values.movesPerMatch - MOVES_WHEN_MEASURED);
  const onlineMoves = known * values.onlineMatches * extraMoves;
  const friendMoves = known * values.friendGames * extraMoves;
  const moves = onlineMoves + friendMoves;
  const played = scale(usageOf(knownCounts(values), side), known);
  const alone =
    side === 'before'
      ? scale(usageOf(soloCounts(values), side), mau - known)
      : scale(usageOf({}, side), 0);
  const visits = usageOf({ firstVisit: mau * values.firstVisits }, side);
  const all = join(join(played, alone), visits);
  return {
    ...all,
    known,
    roomMessages: all.roomMessages + moves,
    roomRows:
      all.roomRows +
      (side === 'before'
        ? moves
        : onlineMoves / ONLINE_MOVES_PER_SAVED_ROW +
          friendMoves / FRIEND_MOVES_PER_SAVED_ROW),
  };
}

function hubs(known: number, values: AssumptionValues): number {
  const atOnce =
    ((known * values.hours) / HOURS_PER_MONTH) * values.peakToAverage;
  return Math.min(MOST_HUBS, Math.max(1, Math.ceil(atOnce / PEOPLE_PER_HUB)));
}

function gigabyteSeconds(ms: number): number {
  return (ms / 1_000) * OBJECT_MEMORY_GB;
}

function awakeAtMost(ms: number, objects: number): number {
  return Math.min(ms, objects * SECONDS_PER_MONTH * 1_000);
}

function liveOpens(values: AssumptionValues, side: MeasuredSide): number {
  if (side === 'before') return values.opens;
  const { openAfterFriend, openAfterPlay } = allocateOpens(values);
  return openAfterFriend + openAfterPlay;
}

export function liveOpenShare(
  values: AssumptionValues,
  side: MeasuredSide
): number {
  assert.positive(values.opens, 'live open share requires positive opens');
  return liveOpens(values, side) / values.opens;
}

function extraMatchStoredBytes(
  known: number,
  values: AssumptionValues,
  side: MeasuredSide
): number {
  if (side !== 'now') return 0;
  const extraMoves = Math.max(0, values.movesPerMatch - MOVES_WHEN_MEASURED);
  return (
    known *
      values.onlineMatches *
      extraMoves *
      ONLINE_EXTRA_PGN_BYTES_PER_EXTRA_MOVE +
    known *
      (values.onlineMatches + values.friendGames) *
      extraMoves *
      EXTRA_ARCHIVE_PAYLOAD_BYTES_PER_EXTRA_MOVE
  );
}

function databaseGb(
  { known, ...kept }: Play,
  values: AssumptionValues,
  monthsOfPlay: number,
  side: MeasuredSide
): number {
  const keptRoomBytes =
    side === 'now'
      ? spaceFileCount(known, values, side) *
        monthsOfPlay *
        KEPT_ROOM_PG_BYTES_PER_SHARED_SPACE
      : 0;
  const valueBytes =
    known * values.accountsPerActive * values.accountBytes +
    (kept.keptForGoodBytes + extraMatchStoredBytes(known, values, side)) *
      monthsOfPlay +
    keptRoomBytes +
    (kept.keptSevenDaysBytes * 7) / DAYS_PER_MONTH +
    kept.keptThirtyDaysBytes +
    (kept.keptHundredDaysBytes * 100) / DAYS_PER_MONTH;
  return (valueBytes * values.diskPerValueByte) / BYTES_PER_GB;
}

function pageReports(mau: number, values: AssumptionValues): number {
  return Math.min(
    mau * values.opens * values.pageReportsPerOpen,
    FORECAST_PAGE_REPORTS_PER_MINUTE * MINUTES_PER_MONTH
  );
}

function onlineReports(
  known: number,
  values: AssumptionValues,
  side: MeasuredSide
): number {
  assert.positive(
    LIVE_HEARTBEAT_MS,
    'reports of who is online need an interval'
  );
  const kept = side === 'before' ? SESSIONS_KEPT_BEFORE : LIVE_SESSIONS_KEPT;
  const online = (known * values.hours) / HOURS_PER_MONTH;
  assert.positive(online, 'a forecast needs people online');
  const listed = known * Math.min(1, kept / online);
  const asks =
    side === 'before' ? values.opens + values.hours : ASKS_WHILE_LIST_IS_FULL;
  return (
    listed *
      (values.opens * ONLINE_REPORTS_PER_OPEN +
        values.hours * (HOUR_MS / LIVE_HEARTBEAT_MS) +
        (values.onlineMatches + values.friendGames) *
          ONLINE_REPORTS_PER_MATCH) +
    (known - listed) * asks
  );
}

function positionQuestions(played: Play, values: AssumptionValues): number {
  return (
    played.looks + played.known * values.hours * POSITION_QUESTIONS_PER_HOUR
  );
}

export type Load = {
  readonly usage: MonthlyUsage;
  readonly statements: number;
};

function spaceFileCount(
  known: number,
  values: AssumptionValues,
  side: MeasuredSide
): number {
  return side === 'now'
    ? known * Math.min(values.spaces, values.friendGames / 2)
    : known * values.spaces;
}

function billedObjectMetrics(args: {
  readonly played: ActionUsage;
  readonly values: AssumptionValues;
  readonly roomCalls: number;
  readonly hubCalls: number;
  readonly telemetryCalls: number;
  readonly questions: number;
  readonly shards: number;
}) {
  const {
    played,
    values,
    roomCalls,
    hubCalls,
    telemetryCalls,
    questions,
    shards,
  } = args;
  const objectRequests =
    roomCalls +
    hubCalls +
    telemetryCalls +
    (played.roomMessages + questions) / MESSAGES_PER_BILLED_CALL;
  const objectGbSeconds = gigabyteSeconds(
    roomCalls * values.objectMsPerCall +
      played.roomMessages * values.objectMsPerMessage +
      awakeAtMost(
        hubCalls * values.objectMsPerCall +
          questions * values.objectMsPerMessage,
        shards
      ) +
      awakeAtMost(telemetryCalls * TELEMETRY_AWAKE_MS_PER_CALL, 1)
  );
  return { objectRequests, objectGbSeconds };
}

function peopleLoadFromPlay(
  mau: number,
  played: Play,
  values: AssumptionValues,
  { side, monthsOfPlay }: ForecastBasis
): Load {
  const { known } = played;
  const shards = hubs(known, values);
  const questions = positionQuestions(played, values);
  const wsOpens = known * liveOpens(values, side);
  const connections = played.roomConnections + wsOpens;
  const presence = onlineReports(side === 'before' ? mau : known, values, side);
  const requests =
    played.requests + connections + presence + pageReports(mau, values);
  const telemetryCalls =
    requests * (side === 'before' ? 1 : values.telemetryCallsPerRequest);
  const roomCalls = played.roomConnections + played.roomCalls;
  const hubCalls = played.notices + wsOpens;
  const statements =
    played.statements +
    presence * STATEMENTS_PER_ONLINE_REPORT +
    Math.min(
      questions,
      shards * SECONDS_PER_MONTH * POSITION_READS_PER_HUB_SECOND
    );
  const spaceFiles = spaceFileCount(known, values, side);
  const { objectRequests, objectGbSeconds } = billedObjectMetrics({
    played,
    values,
    roomCalls,
    hubCalls,
    telemetryCalls,
    questions,
    shards,
  });
  return {
    statements,
    usage: {
      ...NO_USAGE,
      workerRequests: requests,
      workerCpuMs: requests * values.cpuMsPerRequest,
      objectRequests,
      objectGbSeconds,
      objectRowsWritten: played.roomRows,
      objectStoredGb:
        (known * values.accountsPerActive * values.roomBytesPerAccount) /
        BYTES_PER_GB,
      fileWrites: spaceFiles,
      filesStoredGb:
        (spaceFiles * monthsOfPlay * values.fileBytesPerSpace) / BYTES_PER_GB,
      logGb: (requests * values.logBytesPerRequest) / BYTES_PER_GB,
      databaseStoredGb: databaseGb(played, values, monthsOfPlay, side),
      databaseSentGb:
        (played.sentBytes + statements * WIRE_BYTES_PER_STATEMENT) /
        BYTES_PER_GB,
    },
  };
}

function peopleLoad(
  mau: number,
  values: AssumptionValues,
  world: ForecastBasis
): Load {
  return peopleLoadFromPlay(mau, play(mau, values, world.side), values, world);
}

function ownLoad(
  { side, production, ownAsMeasured = side === 'before' }: ForecastBasis,
  values: AssumptionValues
): Load {
  const { days } = production;
  assert.positive(days, 'measured production needs whole days');
  const traffic = ownAsMeasured ? 1 : values.ownTraffic;
  const files = ownAsMeasured ? 1 : values.ownFiles;
  const months = (DAYS_PER_MONTH / days) * traffic;
  const monthly = (total: number) => total * months;
  const workerRequests = monthly(production.workerRequests);
  return {
    statements: workerRequests * STATEMENTS_PER_OWN_REQUEST,
    usage: {
      ...NO_USAGE,
      workerRequests,
      workerCpuMs: monthly(production.workerCpuMs),
      objectRequests: monthly(production.objectRequests),
      objectGbSeconds: monthly(production.objectGbSeconds),
      objectRowsRead: monthly(production.objectRowsRead),
      objectRowsWritten: monthly(production.objectRowsWritten),
      objectStoredGb: production.objectStoredBytes / BYTES_PER_GB,
      fileWrites: monthly(production.r2ClassAOps),
      fileReads: monthly(production.r2ClassBOps),
      filesStoredGb: (production.r2StoredBytes / BYTES_PER_GB) * files,
    },
  };
}

function databaseNeed(
  statements: number,
  storedGb: number,
  values: AssumptionValues
): DatabaseNeed {
  assert.positive(values.statementsPerProcessor, 'a processor does some work');
  const busiestStatementsPerSecond =
    (statements / SECONDS_PER_MONTH) * values.peakToAverage;
  const processors =
    (busiestStatementsPerSecond * values.databaseReserve) /
    values.statementsPerProcessor;
  const tier = PLANETSCALE_TIER_IDS.find(
    (id) => processors <= PLANETSCALE_TIERS[id].processors
  );
  return {
    tier: tier ?? 'PS_2560',
    fits: tier !== undefined,
    processors,
    busiestStatementsPerSecond,
    storedGb,
  };
}

function rowFromLoads(
  mau: number,
  people: Load,
  own: Load,
  values: AssumptionValues
): ForecastRow {
  assert.positive(mau, 'a forecast needs people');
  const usage = addUsage(people.usage, own.usage);
  const database = databaseNeed(
    people.statements + own.statements,
    usage.databaseStoredGb,
    values
  );
  const bill = monthlyBill(usage, database.tier);
  const { monthlyFixedUsd, threeNodesUsd } = PLANETSCALE_TIERS[database.tier];
  const storage = bill.lines.find((line) => line.id === 'databaseStoredGb');
  return {
    mau,
    bill,
    database,
    requestsPerPerson: people.usage.workerRequests / mau,
    threeNodesExtraUsd:
      threeNodesUsd - monthlyFixedUsd + 2 * (storage?.usd ?? 0),
  };
}

export function forecastAt(
  mau: number,
  values: AssumptionValues = scenarioValues('expected'),
  world: ForecastBasis = FORECAST_NOW
): ForecastRow {
  assert.positive(mau, 'a forecast needs people');
  assert.positive(world.monthsOfPlay, 'a forecast needs months of play');
  const people = peopleLoad(mau, values, world);
  const own = ownLoad(world, values);
  return rowFromLoads(mau, people, own, values);
}

export function buildForecast(
  world: ForecastBasis = FORECAST_NOW
): readonly ForecastRow[] {
  const expected = scenarioValues('expected');
  return FORECAST_MAU_TIERS.map((mau) => forecastAt(mau, expected, world));
}

export const FORECAST_INTERNALS = {
  movesWhenMeasured: MOVES_WHEN_MEASURED,
  onlineMovesPerSavedRow: ONLINE_MOVES_PER_SAVED_ROW,
  friendMovesPerSavedRow: FRIEND_MOVES_PER_SAVED_ROW,
  peopleLoadFromPlay,
  ownLoad,
  rowFromLoads,
} as const;
