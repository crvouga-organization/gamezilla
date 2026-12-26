import { expect, test } from 'bun:test';
import { puzzlePackPlayContext } from '@product/game-puzzle-client/puzzle-pack-play-context';

// regression: puzzle-player-repeats-shell-way-on
test('a player is told where it is played and whether the screen offers a way on', () => {
  expect(
    puzzlePackPlayContext({ mode: 'playtest', pack_revision_id: null })
  ).toEqual({ kind: 'playtest', shellOffersWayOn: true });
  expect(
    puzzlePackPlayContext({
      mode: 'ordinary',
      pack_revision_id: 'pack-revision',
    })
  ).toEqual({ kind: 'pack', shellOffersWayOn: true });
  expect(
    puzzlePackPlayContext({ mode: 'ordinary', pack_revision_id: null })
  ).toEqual({ kind: 'standalone', shellOffersWayOn: false });
});
