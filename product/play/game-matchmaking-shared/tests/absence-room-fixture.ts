import type { RoomServicePort } from '@platform/room-shared/room-service';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  MATCH_PRESENCE_KEY,
  type MatchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { countingRules } from './counting-rules';
import { emptyMatchRooms } from './empty-match-rooms';
import { MULTISEAT_RULES } from './multiseat-fixture';

export const TURN_SECONDS = 30;

export const GAMES = createTurnGames([
  {
    rules: MULTISEAT_RULES,
    capabilities: {
      'vs-bot': {
        bots: { difficulties: ['medium'], choose: () => 'step' },
      },
      matchmaking: {
        namespace: 'four-seat-reference/',
        notice: { side: String, ending: String },
        turnLimit: {
          seconds: TURN_SECONDS,
          winners: (_position, stayed) => stayed,
        },
      },
      history: { record: () => '' },
    },
  },
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);

export function roomsWith(presence: MatchPresence): RoomServicePort {
  return emptyMatchRooms(async (topic) =>
    topic === matchRoomTopic('pair') ? { [MATCH_PRESENCE_KEY]: presence } : {}
  );
}

export function trackTableAccess() {
  const calls: string[] = [];
  const rooms: RoomServicePort = {
    ...emptyMatchRooms(async (topic) => {
      if (topic === matchRoomTopic('table')) calls.push(topic);
      return {};
    }),
    send: async (topic) => {
      calls.push(topic);
      return { ok: true, state: {} };
    },
  };
  return { calls, rooms };
}
