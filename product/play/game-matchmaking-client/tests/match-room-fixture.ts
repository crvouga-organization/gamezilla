import type { Message } from '@platform/message-shared/message';
import type {
  CommandReceipt,
  CommandResult,
  RoomStatus,
} from '@platform/room-client/room-client';
import type { RoomState } from '@platform/room-shared/types';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type {
  OptimisticCommandPort,
  OptimisticReadPort,
} from '@product/game-matchmaking-client/optimistic-commands';
import {
  applyOptimisticGame,
  createOptimisticMatchmaking,
} from '@product/game-matchmaking-client/optimistic-matchmaking';
import type { MatchRoomMovePort } from '@product/game-matchmaking-client/optimistic-search-requests';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { createRoot, createSignal } from 'solid-js';

export function makeGame(
  overrides: Partial<MultiplayerGame> = {}
): MultiplayerGame {
  return {
    id: 'game-1',
    white_id: 'alice',
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'turn:white:0',
    pgn: '',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    time_control: 'fixture/5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: 1_000,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    draw_votes: null,
    rematch_votes: null,
    rematch_of: null,
    white_rating: '1500?',
    black_rating: '1500?',
    red_rating: null,
    blue_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    red_rating_diff: null,
    blue_rating_diff: null,
    setup_ready: null,
    ...overrides,
  };
}

export const TURN_RULES: GameRules = {
  id: 'fixture',
  recognizes: (fen) => fen.startsWith('turn:'),
  initial: () => 'turn:white:0',
  replay: () => 'turn:white:0',
  legal: () => ['step', 'mate'],
  canWin: () => true,
  moves: () => [],
  play(_fen, action, pgn) {
    if (action === 'step')
      return {
        position: 'turn:black:1',
        history: `${pgn} step`.trim(),
        turn: 'black',
        label: 'step',
        winner: null,
        reason: null,
      };
    if (action === 'mate')
      return {
        position: 'turn:ended:1',
        history: `${pgn} mate`.trim(),
        turn: 'black',
        label: 'mate',
        winner: 'white',
        reason: 'checkmate',
      };
    return null;
  },
};

export function stubRoom(options: {
  readonly connected?: boolean;
  readonly synced?: boolean;
  readonly game: MatchRoomGame | null;
  readonly onCommand: (
    payload: Message,
    setGame: (next: MatchRoomGame) => void
  ) => CommandResult;
}): {
  readonly room: MatchRoomMovePort;
  readonly commands: Message[];
} {
  let state: RoomState =
    options.game === null ? {} : { [MATCH_GAME_KEY]: options.game };
  const commands: Message[] = [];
  const status: RoomStatus = {
    isConnected: options.connected ?? true,
    isSynced: options.synced ?? true,
    hasRoster: true,
    hasSyncedState: true,
    lastError: null,
    closed: false,
  };
  const room: MatchRoomMovePort = {
    status: { read: () => status },
    state: { read: () => state },
    command: (payload: Message): CommandReceipt => {
      commands.push(payload);
      const result = options.onCommand(payload, (next) => {
        state = { [MATCH_GAME_KEY]: next };
      });
      return { id: 'cmd-1', error: null, wait: async () => result };
    },
  };
  return { room, commands };
}

export function createHarness(options: {
  readonly game: MultiplayerGame;
  readonly room?: MatchRoomMovePort | null;
  readonly standalone?: boolean;
}) {
  const sent: { readonly name: string; readonly args: unknown }[] = [];
  return createRoot((dispose) => {
    const [rawGame] = createSignal<MultiplayerGame | null>(options.game);
    const optimistic = createOptimisticMatchmaking();
    let seq = 0;
    const reads: OptimisticReadPort = {
      myId: () => 'alice',
      rawGame,
      rawSearch: () => null,
    };
    const commands: OptimisticCommandPort = {
      send: async (mutation, args) => {
        sent.push({ name: mutation.name, args });
      },
      spaceId: () => (options.standalone ? undefined : 'space-1'),
      requestId: () => `req-${++seq}`,
      online: () => true,
      now: () => 5_000,
      refresh: async () => undefined,
      room: () => options.room ?? null,
      control: async () => ({
        ...(options.standalone ? {} : { spaceId: 'space-1' }),
        spaceControl: { clientId: 'alice-phone', token: 'tok-1' },
      }),
      optimistic,
    };
    const game = () => applyOptimisticGame(rawGame(), optimistic.game());
    return { reads, commands, sent, game, dispose };
  });
}
