import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export const DAILY_GAME_ROW = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  fen: 'stub:1',
  pgn: '',
  revision: 1,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  time_control: '1d',
  white_ms: 86_400_000,
  black_ms: 86_400_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: 1_000,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  draw_votes: null,
  rematch_votes: null,
  setup_ready: null,
};

export function unreadSqlClient(): SqlClient {
  const reject = (): Promise<never> => Promise.reject(new Error('reread'));
  return {
    connect: reject,
    disconnect: reject,
    query: reject,
    run: reject,
    transaction: reject,
    prepare: () => ({ query: reject, run: reject }),
  };
}

export function testRooms(sent: string[]): RoomServicePort {
  return {
    send: async (topic) => {
      sent.push(topic);
      return { ok: true, state: {} };
    },
    read: async () => ({}),
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}
