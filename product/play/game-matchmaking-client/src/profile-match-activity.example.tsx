import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import {
  type MatchActivityState,
  ProfileMatchActivityView,
} from './profile-match-activity-view';

export const POPULATED_ACTIVITY = {
  stats: {
    kind: 'ready',
    notice: null,
    values: { finished: 12, won: 7, drawn: 2 },
  },
  history: {
    kind: 'ready',
    notice: null,
    values: [
      {
        game: 'Chess',
        gameId: games.chess,
        result: 'won',
        started: '2026-11-30T07:00:00Z',
      },
      {
        game: 'Connect Four',
        gameId: games.connectFour,
        result: 'draw',
        started: '2026-11-29T15:00:00Z',
      },
      {
        game: 'Battleship',
        gameId: games.battleship,
        result: 'lost',
        started: '2026-11-28T13:00:00Z',
      },
      {
        game: 'Chess',
        gameId: games.chess,
        result: 'lost',
        started: '2026-11-27T07:00:00Z',
      },
      {
        game: 'Connect Four',
        gameId: games.connectFour,
        result: 'won',
        started: '2026-11-26T13:00:00Z',
      },
    ],
  },
} satisfies MatchActivityState;

export const EMPTY_ACTIVITY: MatchActivityState = {
  stats: {
    kind: 'ready',
    notice: null,
    values: { finished: 0, won: 0, drawn: 0 },
  },
  history: { kind: 'ready', notice: null, values: [] },
};

const offline = {
  kind: 'offline',
  validatedAt: '2026-11-30T07:30:00Z',
} as const;
export const OFFLINE_ACTIVITY: MatchActivityState = {
  stats: { ...POPULATED_ACTIVITY.stats, notice: offline },
  history: { ...POPULATED_ACTIVITY.history, notice: offline },
};

export function EmptyMatchActivity(): JSX.Element {
  return (
    <ProfileMatchActivityView
      state={EMPTY_ACTIVITY}
      onRetry={() => Promise.resolve()}
    />
  );
}
