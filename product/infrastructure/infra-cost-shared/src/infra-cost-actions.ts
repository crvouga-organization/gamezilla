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
    now: [13, 61, 2, 18_466, 0, 0, 0, 4, 0, 3345, 665, 645, 0],
  },
  openAfterPlay: {
    name: 'Opening the app after a match',
    before: [12, 75, 0, 367_794, 2, 1, 7, 0, 0, 0, 0, 0, 0],
    now: [2, 4, 14, 5292, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  openAfterGame: {
    name: 'Opening the app after a game against the computer',
    before: [9, 50, 0, 205_149, 1, 2, 8, 0, 0, 233, 0, 249, 0],
    now: NOTHING,
  },
  openAfterPuzzles: {
    name: 'Opening the app after puzzles',
    before: [9, 49, 0, 227_138, 1, 1, 8, 0, 0, 234, 0, 249, 0],
    now: [0, 0, 8, 477, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  openAfterFriend: {
    name: 'Opening the app after a game with a friend',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: [2, 9, 10, 4945, 1, 1, 6, 0, 1, 0, 0, 0, 0],
  },
  openAgain: {
    name: 'Reopening a solo space',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: NOTHING,
  },
  openSharedAgain: {
    name: 'Reopening a shared space',
    before: [10, 70, 0, 315_614, 2, 3, 5, 0, 0, 237, 0, 253, 0],
    now: [2, 8, 8, 4685, 1, 1, 6, 0, 1, 0, 0, 0, 0],
  },
  openUnchanged: {
    name: 'Opening the app when nothing changed',
    before: [5, 9, 0, 21_983, 0, 0, 0, 0, 0, 304, 0, 0, 0],
    now: [2, 6, 0, 1026, 0, 0, 0, 0, 0, 253, 0, 0, 0],
  },
  openSpace: {
    name: 'Opening a space',
    before: [7, 35, 0, 167_918, 1, 2, 6, 4, 0, 1523, 0, 1537, 0],
    now: NOTHING,
  },
  stopSpace: {
    name: 'Stopping a space',
    before: [5, 21, 0, 53_117, 0, 2, 1, 4, 0, 306, 0, 1432, 0],
    now: NOTHING,
  },
  botGame: {
    name: 'A game against the computer',
    before: [14, 55, 0, 136_903, 0, 3, 8, 4, 0, 1438, 0, 746, 0],
    now: NOTHING,
  },
  puzzleFeed: {
    name: 'Opening the puzzles',
    before: [19, 50, 0, 148_460, 0, 0, 4, 4, 0, 1335, 0, 1147, 0],
    now: [2, 5, 8, 3955, 0, 0, 0, 1, 0, 331, 281, 214, 0],
  },
  puzzle: {
    name: 'A solved puzzle',
    before: [21, 72, 0, 221_354, 0, 0, 6, 10, 0, 2824, 0, 2145, 0],
    now: [0.2, 1.4, 0.8, 1411, 0, 0, 0, 0.8, 0, 386, 104, 106, 0],
  },
  onlineMatch: {
    name: 'An online match, per person',
    before: [11, 68, 0, 312_284, 1, 6.5, 6, 6, 0, 2157.5, 0, 4499.5, 0],
    now: [2, 23, 1, 10_520.5, 1, 1, 6, 2.5, 1.5, 197.5, 947, 428, 0],
  },
  joinFriend: {
    name: 'Joining a friend',
    before: [11, 59, 0, 257_098, 3, 2, 7, 2, 0, 1175, 0, 1777, 0],
    now: [10, 29, 2, 16_192, 2, 2, 8, 2, 2, 787, 366, 214, 0],
  },
  friendGame: {
    name: 'A game with a friend, per person',
    before: [22.5, 103, 0, 362_890.5, 2, 5, 15.5, 6.5, 0, 2849, 0, 759, 0],
    now: [5.5, 23.5, 10.5, 10_450, 2, 3, 14.5, 2, 1, 470, 200, 214, 0],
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
