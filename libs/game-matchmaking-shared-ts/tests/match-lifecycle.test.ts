import { expect, test } from 'bun:test';
import {
  abortGame,
  resignGame,
} from '@libs/game-matchmaking-shared-ts/game-decisions';
import {
  matchActions,
  matchPhase,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { multiseatGame } from './multiseat-fixture';

test.each([2, 3, 4])(
  'setup, opening, play, pause and terminal transitions for %i seats',
  (seats) => {
    const game = multiseatGame({
      red_id: seats >= 3 ? 'carol' : null,
      blue_id: seats === 4 ? 'dave' : null,
    });
    expect(matchPhase({ ...game, setup_ready: '' })).toBe('setup');
    for (let revision = 0; revision <= seats; revision++) {
      const current = { ...game, revision };
      const started = revision === seats;
      expect(matchPhase(current)).toBe(started ? 'playing' : 'opening');
      expect(matchActions(current).leave).toBe(started ? 'resign' : 'abort');
      expect(matchActions({ ...current, paused_at_ms: 0 })).toEqual({
        leave: null,
        draw: false,
        deadline: null,
      });
      const ended = started ? resignGame(current, 'alice') : abortGame(current);
      expect(matchPhase(ended)).toBe('finished');
      expect(matchActions(ended)).toEqual({
        leave: null,
        draw: false,
        deadline: null,
      });
      expect(() => abortGame(ended)).toThrow();
      expect(() => resignGame(ended, 'bob')).toThrow();
    }
  }
);
test('room start, not simulation tick count, switches abort to resign', () => {
  expect(matchActions(multiseatGame({ revision: 100 }), false).leave).toBe(
    'abort'
  );
  expect(matchActions(multiseatGame(), true).leave).toBe('resign');
});

test('whoever resigned is not told that the game is over when the resignation arrives again', () => {
  const ended = resignGame(
    multiseatGame({ revision: 2, red_id: null, blue_id: null }),
    'alice'
  );
  expect(resignGame(ended, 'alice')).toBe(ended);
  expect(() => resignGame(ended, 'bob')).toThrow(
    'The multiplayer game is over'
  );
  expect(() => resignGame({ ...ended, reason: 'timeout' }, 'alice')).toThrow(
    'The multiplayer game is over'
  );
});
