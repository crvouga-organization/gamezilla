import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { readGameSessionSeconds } from '@product/game-session-harness/game-session-clocks';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function openSharedChess(
  s: Awaited<ReturnType<typeof openConformanceHarness>>
) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', 'chess');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('friend-device').tap();
  await ui.get('friend-device-local').tap();
  await ui.get('friend-time').tap();
  await ui.get('friend-time-3+2').tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();

  const view = () => s.read(gameSessionView, 'alice');
  const playOnBoard = async (move: string) => {
    await s.until((world) => gameSessionView(world, 'alice'), {
      pred: (probe) => probe.gates['move'] === true,
    });
    await s.apply(makeGameSessionMove, 'alice', 'chess', move);
  };
  return { ui, view, playOnBoard };
}

test('one-device Chess lets Black resign and start the timed rematch as White in one press', async () => {
  await using s = await openConformanceHarness();
  const { ui, view, playOnBoard } = await openSharedChess(s);
  const first = await view();
  const game = present(first.current, 'one-device game');
  expect(game.white).toEqual({ kind: 'person', person: first.myId });
  expect(game.black).toEqual({ kind: 'local', person: '' });
  expect(await s.read(readGameSessionSeconds, 'alice', 'black')).toBe(180);
  await playOnBoard('e2e4');
  await playOnBoard('c7c5');
  await playOnBoard('g1f3');
  const before = present((await view()).current, 'Black to move');
  expect(before.turn).toBe('black');
  expect(before.increment).toBe(2);
  expect(before.moves.map((move) => move.uci)).toEqual([
    'e2e4',
    'c7c5',
    'g1f3',
  ]);

  await ui.get('game-session-resign-now').tap();
  expect(await ui.snapshotHtml()).toContain('Resign as Black?');
  await ui.get('game-session-resign-confirm').tap();
  await ui.get('game-session-resign-done').tap();
  await ui.get('game-session-result-headline').expect.text('White won');
  const finished = present((await view()).current, 'resigned game');
  expect(finished).toMatchObject({
    id: game.id,
    status: 'completed',
    outcome: 'white wins by resignation',
  });
  await ui
    .get('game-session-outcome')
    .expect.text('White wins by resignation.', { exact: false });
  await ui.get('game-session-rematch').tap();
  await ui.get('game-session-board').expect.visible();

  const next = await view();
  const rematch = present(next.current, 'rematch');
  expect(next.history).toEqual([finished]);
  expect(rematch.id).not.toBe(game.id);
  expect(rematch).toMatchObject({
    status: 'active',
    white: game.black,
    black: game.white,
    minutes: 3,
    increment: 2,
    turn: 'white',
    moves: [],
    fen: game.fen,
    remaining: { white: 180_000, black: 180_000 },
  });
  await playOnBoard('d2d4');
  await playOnBoard('d7d5');
  const opening = present((await view()).current, 'rematch opening');
  expect(opening.id).toBe(rematch.id);
  expect(opening.moves.map((move) => move.uci)).toEqual(['d2d4', 'd7d5']);
  expect(opening.turn).toBe('white');
}, 120_000);
