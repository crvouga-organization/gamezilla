import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type { JSX } from '@solidjs/web';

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
  notifyLocalMutation: () => undefined,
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
