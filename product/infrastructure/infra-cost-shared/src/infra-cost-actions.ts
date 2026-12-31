export type ActionUsage = {
  readonly requests: number;
  readonly statements: number;
  readonly looks: number;
  readonly sentBytes: number;
  readonly roomConnections: number;
  readonly roomCalls: number;
  readonly roomMessages: number;
  readonly notices: number;
  readonly roomRows: number;
  readonly keptForGoodBytes: number;
  readonly keptSevenDaysBytes: number;
  readonly keptThirtyDaysBytes: number;
  readonly keptHundredDaysBytes: number;
};

type Reading = readonly [
  requests: number,
  statements: number,
  looks: number,
  sentBytes: number,
  roomConnections: number,
  roomCalls: number,
  roomMessages: number,
  notices: number,
  roomRows: number,
  keptForGoodBytes: number,
  keptSevenDaysBytes: number,
  keptThirtyDaysBytes: number,
  keptHundredDaysBytes: number,
];

export type MeasuredSide = 'before' | 'now';

type MeasuredAction = {
  readonly name: string;
} & Readonly<Record<MeasuredSide, Reading>>;

const NOTHING: Reading = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export const MEASURED_ACTIONS = {
  firstVisit: {
    name: 'A first visit without an account',
    before: [594, 80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    now: NOTHING,
  },
  signIn: {
    name: 'Signing in',
    before: [20, 80, 0, 114_687, 0, 0, 0, 9, 0, 3345, 0, 1232, 0],
    now: [14, 64, 4, 22_027, 0, 0, 0, 4, 0, 3345, 1039, 645, 0],
  },
  openAfterPlay: {
    name: 'Opening the app after a match',
    before: [12, 75, 0, 367_794, 2, 1, 7, 0, 0, 0, 0, 0, 0],
    now: [3, 13, 16, 17_237, 1, 1, 1, 0, 0, 0, 0, 0, 0],
  },
  openAfterGame: {
    name: 'Opening the app after a game against the computer',
    before: [9, 50, 0, 205_149, 1, 2, 8, 0, 0, 233, 0, 249, 0],
    now: [0, 0, 8, 477, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  openAfterPuzzles: {
    name: 'Opening the app after puzzles',
    before: [9, 49, 0, 227_138, 1, 1, 8, 0, 0, 234, 0, 249, 0],
    now: [0, 0, 8, 477, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  openAfterFriend: {
    name: 'Opening the app after a game with a friend',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: [1, 11, 12, 7724, 2, 2, 5, 0, 4, 0, 0, 0, 0],
  },
  openAgain: {
    name: 'Opening the app again after playing alone',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: [0, 0, 8, 477, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  openSharedAgain: {
    name: 'Opening the app again after a shared game',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: [1, 12, 10, 6106, 2, 2, 6, 0, 5, 0, 0, 0, 0],
  },
  openUnchanged: {
    name: 'Opening the app when nothing changed',
    before: [5, 9, 0, 21_983, 0, 0, 0, 0, 0, 304, 0, 0, 0],
    now: [2, 6, 1, 1241, 0, 0, 0, 0, 0, 253, 0, 0, 0],
  },
  openSpace: {
    name: 'Opening a space',
    before: [7, 35, 0, 167_918, 1, 2, 6, 4, 0, 1523, 0, 1537, 0],
    now: [0, 0, 2, 96, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  stopSpace: {
    name: 'Stopping a space',
    before: [5, 21, 0, 53_117, 0, 2, 1, 4, 0, 306, 0, 1432, 0],
    now: [0, 0, 1, 94, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  botGame: {
    name: 'A game against the computer',
    before: [14, 55, 0, 136_903, 0, 3, 8, 4, 0, 1438, 0, 746, 0],
    now: [2, 3, 8, 3397, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  puzzleFeed: {
    name: 'Opening the puzzles',
    before: [19, 50, 0, 148_460, 0, 0, 4, 4, 0, 1335, 0, 1147, 0],
    now: [3, 16, 7, 6090, 0, 0, 0, 1, 0, 506, 996, 430, 193],
  },
  puzzle: {
    name: 'A solved puzzle',
    before: [21, 72, 0, 221_354, 0, 0, 6, 10, 0, 2824, 0, 2145, 0],
    now: [1, 19, 6, 5470, 0, 0, 0, 1, 0, 552, 1086, 645, 193],
  },
  onlineMatch: {
    name: 'An online match, per person',
    before: [11, 68, 0, 312_284, 1, 6.5, 6, 6, 0, 2157.5, 0, 4499.5, 0],
    now: [4.5, 38.5, 2, 40_507, 1, 6.5, 7.5, 6, 5, 728.5, 3927, 430, 0],
  },
  joinFriend: {
    name: 'Joining a friend',
    before: [11, 59, 0, 257_098, 3, 2, 7, 2, 0, 1175, 0, 1777, 0],
    now: [10, 31, 1, 21_268, 3, 2, 10, 2, 5, 760, 1308, 215, 0],
  },
  friendGame: {
    name: 'A game with a friend, per person',
    before: [22.5, 103, 0, 362_890.5, 2, 5, 15.5, 6.5, 0, 2849, 0, 759, 0],
    now: [7.5, 26, 12, 14_434, 2, 2.5, 14, 2, 10, 2060, 298.5, 322.5, 0],
  },
} as const satisfies Readonly<Record<string, MeasuredAction>>;

export type ActionId = keyof typeof MEASURED_ACTIONS;
export type ActionCounts = Readonly<Partial<Record<ActionId, number>>>;

function isActionId(id: string): id is ActionId {
  return Object.hasOwn(MEASURED_ACTIONS, id);
}

export const ACTION_IDS: readonly ActionId[] =
  Object.keys(MEASURED_ACTIONS).filter(isActionId);

export function actionUsage(id: ActionId, side: MeasuredSide): ActionUsage {
  const reading: Reading = MEASURED_ACTIONS[id][side];
  return {
    requests: reading[0],
    statements: reading[1],
    looks: reading[2],
    sentBytes: reading[3],
    roomConnections: reading[4],
    roomCalls: reading[5],
    roomMessages: reading[6],
    notices: reading[7],
    roomRows: reading[8],
    keptForGoodBytes: reading[9],
    keptSevenDaysBytes: reading[10],
    keptThirtyDaysBytes: reading[11],
    keptHundredDaysBytes: reading[12],
  };
}

export function usageOf(counts: ActionCounts, side: MeasuredSide): ActionUsage {
  const total = {
    requests: 0,
    statements: 0,
    looks: 0,
    sentBytes: 0,
    roomConnections: 0,
    roomCalls: 0,
    roomMessages: 0,
    notices: 0,
    roomRows: 0,
    keptForGoodBytes: 0,
    keptSevenDaysBytes: 0,
    keptThirtyDaysBytes: 0,
    keptHundredDaysBytes: 0,
  };
  for (const id of ACTION_IDS) {
    const times = counts[id] ?? 0;
    const each = actionUsage(id, side);
    total.requests += times * each.requests;
    total.statements += times * each.statements;
    total.looks += times * each.looks;
    total.sentBytes += times * each.sentBytes;
    total.roomConnections += times * each.roomConnections;
    total.roomCalls += times * each.roomCalls;
    total.roomMessages += times * each.roomMessages;
    total.notices += times * each.notices;
    total.roomRows += times * each.roomRows;
    total.keptForGoodBytes += times * each.keptForGoodBytes;
    total.keptSevenDaysBytes += times * each.keptSevenDaysBytes;
    total.keptThirtyDaysBytes += times * each.keptThirtyDaysBytes;
    total.keptHundredDaysBytes += times * each.keptHundredDaysBytes;
  }
  return total;
}
