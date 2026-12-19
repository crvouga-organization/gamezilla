import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { makeGameSessionMove } from '@libs/game-session-harness-ts/game-session-moves';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function play(s: OpenHarness, actor: string, move: string) {
  await s.until((world) => gameSessionView(world, actor), {
    pred: (view) => view.gates['move'] === true,
  });
  await s.apply(makeGameSessionMove, actor, 'chess', move);
  const game = present(
    (await s.read(gameSessionView, actor)).current,
    'game after ' + move
  );
  expect(game.moves.at(-1)?.uci).toBe(move);
  return game;
}

async function finishChess(s: OpenHarness) {
  await s.apply(establishGameSession, 'chess');
  const first = await play(s, 'alice', 'f2f3');
  const removed = await play(s, 'bob', 'c7c5');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-commands').tap();
  await bob.get('game-session-request-undo').tap();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-session-approve-undo').tap();
  await alice.get('game-session-approve-undo').expect.hidden();
  const second = await play(s, 'bob', 'e7e5');
  const third = await play(s, 'alice', 'g2g4');
  const mate = await play(s, 'bob', 'd8h4');
  expect(mate).toMatchObject({
    id: first.id,
    minutes: 0,
    increment: 0,
    rewound: true,
    status: 'completed',
    outcome: 'black wins by checkmate',
  });
  expect(mate.moves.map((move) => move.uci)).toEqual([
    'f2f3',
    'e7e5',
    'g2g4',
    'd8h4',
  ]);
  return {
    removed: removed.fen,
    positions: [first.fen, second.fen, third.fen, mate.fen],
  };
}

test('both players see the takeback in Chess history and replay only the moves leading to checkmate', async () => {
  await using s = await openConformanceHarness();
  const { removed, positions } = await finishChess(s);
  for (const actor of ['alice', 'bob']) {
    await s.read(bringToFront, actor);
    await s.apply(openGameHistory, actor);
    const ui = await s.read(actorUi, actor);
    const record = ui.get('game-history-record');
    await record.expect.text('Takeback used', { exact: false });
    const search = ui.get('game-history-search');
    await search.input('1. f3 c5');
    await record.expect.hidden();
    await search.clear();
    await search.input('1. f3 e5');
    await record.expect.text('Move 2', { exact: false });
    await search.clear();
    await s.apply(openGameHistoryRecord, actor);
    const summary = ui.get('game-history-review-move');
    await summary.expect.text('Move 4 of 4', { exact: false });
    if (await ui.get('companion-review-report').isVisible())
      await ui.key('escape');
    await ui.get('game-history-review-first').tap();
    for (const [index, position] of positions.entries()) {
      await ui.get('game-history-review-forward').tap();
      await summary.expect.text(`Move ${index + 1} of 4`, { exact: false });
      const shown = await s.read(gameHistoryReviewPosition, actor);
      expect(shown).toBe(position);
      expect(shown).not.toBe(removed);
      if (index === 1) await summary.expect.text('e5', { exact: false });
    }
  }
}, 120_000);
