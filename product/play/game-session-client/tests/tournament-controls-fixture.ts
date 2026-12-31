import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import type { AnyRoomClient } from '@platform/room-client/room-clients-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type { Actions } from '@product/game-session-client/use-tournament-actions';
import {
  type GameSession,
  GameSessionsAttr,
} from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  type TournamentRequest,
  TournamentsAttr,
} from '@product/game-session-shared/space-tournament';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';

function unusedMember(): never {
  throw new Error('sync engine member is not used by this test');
}

export const syncEngine: SyncEngine = {
  db: {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(syncEngine.db),
    prepare: unusedMember,
  },
  watch: () => ({
    getSnapshot: () => [],
    getHydrated: () => true,
    subscribe: () => () => undefined,
  }),
  openQuery: unusedMember,
  connect: async () => undefined,
  disconnect: async () => undefined,
  clearLocalData: async () => undefined,
  waitForFirstSync: async () => undefined,
  refreshQueries: async () => undefined,
  subscribeQuery: unusedMember,
  subscribeQueries: unusedMember,
  status: {
    getSnapshot: () => INITIAL_SYNC_STATUS,
    subscribe: () => () => undefined,
  },
  mutationOutcome: unusedMember,
  mutationFeedback: unusedMember,
  listRejections: unusedMember,
  unheardRefusals: unusedMember,
  pendingMutationCount: unusedMember,
  wakeUploads: () => undefined,
  ensurePush: () => undefined,
  openOperation: unusedMember,
  blobs: { put: unusedMember },
  cancelUnacceptedMutation: unusedMember,
  registerMutationDrain: unusedMember,
};

export const raceRules: GameRules = {
  id: 'race',
  initial: () => 'race',
  recognizes: (fen) => fen === 'race',
  play: () => null,
  replay: () => 'race',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

export const racePresentation: GamePresentation<JSX.Element> = {
  id: 'race',
  name: () => 'Race',
  canFlip: false,
  Board: () => null,
  sideLabel: (side) => side,
  endingDescription: String,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: false,
    players: fixedPlayers(2),
    options: [],
    seats: standardSeats(),
    createBoard: boardOnly(() => null),
    turnStatus: () => null,
    result: () => ({ scoreLabel: null, standings: [] }),
  },
};

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => {}
  );
}

export type MountOptions = {
  share?: () => void;
  entries?: Tournament[];
  archive?: string;
  width?: number;
  host?: boolean;
  me?: string;
  fixture?: string | undefined;
  current?: GameSession | null;
};

export function tournamentRoom(options: MountOptions): AnyRoomClient {
  return {
    state: fixed({
      ...TournamentsAttr(options.entries ?? []),
      ...GameSessionsAttr({ current: options.current ?? null, history: [] }),
    }),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('Unexpected room command');
    },
  };
}

export function tournamentActions(
  options: MountOptions,
  sent: TournamentRequest[]
): Actions {
  const [pending] = createSignal(false);
  const [error] = createSignal('');
  return {
    host: () => options.host ?? true,
    previous: () => null,
    fixture: createMemo(() => options.fixture),
    canPair: () => false,
    share: () => options.share?.(),
    playing: createMemo(() => false),
    send: async (request) => {
      sent.push(request);
    },
    pending,
    error,
    synced: createMemo(() => true),
    disabled: () => false,
  };
}
