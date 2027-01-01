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

test('only a pack attempt opens its own edition when its puzzle is unreadable', () => {
  const opened: unknown[] = [];
  const game = {
    section: 'play',
    open: (target: unknown) => opened.push(target),
  } as const;
  const attempt = { mode: 'ordinary', pack_revision_id: 'this-pack' } as const;
  const pack = puzzlePackPlayContext(attempt, game);
  expect(opened).toEqual([]);
  pack.onOpenPack?.();
  expect(opened).toEqual([
    { kind: 'edition', revisionId: 'this-pack', packRevisionId: null },
  ]);
  expect(
    puzzlePackPlayContext({ ...attempt, mode: 'playtest' }, game).onOpenPack
  ).toBeUndefined();
  expect(
    puzzlePackPlayContext({ ...attempt, pack_revision_id: null }, game)
      .onOpenPack
  ).toBeUndefined();
  expect(
    puzzlePackPlayContext(attempt, { ...game, section: 'daily' }).onOpenPack
  ).toBeUndefined();
  expect(puzzlePackPlayContext(attempt).onOpenPack).toBeUndefined();
});
