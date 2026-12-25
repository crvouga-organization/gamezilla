import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function startLocalGame(
  s: OpenHarness,
  id: string,
  clock: 'none' | '3+2'
) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', id);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('friend-device').tap();
  await ui.get('friend-device-local').tap();
  await ui.get('friend-time').tap();
  await ui.get('friend-time-' + clock).tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();
  return ui;
}

test.each([
  { id: 'chess', opening: [], move: 'e2e4', alternative: 'd2d4' },
  { id: 'connect-four', opening: ['0'], move: '1', alternative: '2' },
  { id: 'quoridor', opening: ['e2'], move: 'd4h', alternative: 'd4v' },
  {
    id: 'quoridor-four',
    opening: ['e2', 'a4', 'd9'],
    move: 'd4h',
    alternative: 'd4v',
  },
  {
    id: 'quoridor-hill',
    opening: ['e2', 'a4', 'e8'],
    move: 'i4',
    alternative: 'h5',
  },
])(
  'untimed one-device $id restores the last turn on confirmation and accepts a different move',
  async ({ id, opening, move, alternative }) => {
    await using s = await openConformanceHarness();
    const ui = await startLocalGame(s, id, 'none');
    const view = () => s.read(gameSessionView, 'alice');
    const play = async (action: string) => {
      expect((await view()).gates['move']).toBe(true);
      await s.apply(makeGameSessionMove, 'alice', id, action);
      return present((await view()).current, 'game after ' + action);
    };
    for (const action of opening) await play(action);
    const before = present((await view()).current, 'position to restore');
    expect(before.minutes).toBe(0);
    expect(before.increment).toBe(0);
    expect(before.moves.map((played) => played.uci)).toEqual([...opening]);
    const after = await play(move);
    expect(after.moves.map((played) => played.uci)).toEqual([...opening, move]);
    expect(after.fen).not.toBe(before.fen);

    await ui.get('game-session-commands').tap();
    await ui.get('game-session-takeback').tap();
    const confirm = ui.get('game-session-takeback-confirm');
    await confirm.expect.visible();
    expect((await view()).current).toEqual(after);
    await confirm.tap();
    await confirm.expect.hidden();

    const restored = await view();
    expect(restored.current).toMatchObject({
      id: before.id,
      status: 'active',
      revision: after.revision + 1,
      fen: before.fen,
      turn: before.turn,
      moves: before.moves,
    });
    expect(restored.displayFen).toBe(before.fen);
    expect(restored.live).toBe(true);
    const continued = await play(alternative);
    expect(continued.id).toBe(before.id);
    expect(continued.turn).toBe(after.turn);
    expect(continued.fen).not.toBe(after.fen);
    expect(continued.moves.map((played) => played.uci)).toEqual([
      ...opening,
      alternative,
    ]);
  },
  120_000
);

async function expectNoTakeback(s: OpenHarness) {
  const before = present(
    (await s.read(gameSessionView, 'alice')).current,
    'active game'
  );
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-commands').tap();
  await ui.get('game-session-review-moves').expect.visible();
  await ui.get('game-session-takeback').expect.hidden();
  await ui.get('game-session-takeback-confirm').expect.hidden();
  await ui.get('game-session-resume').tap();
  await s.apply(attemptGameSession, 'alice', { operation: 'takeback' });
  const refused = await s.read(gameSessionView, 'alice');
  expect(refused.error).not.toBe('');
  expect(refused.current).toEqual(before);
}

test('timed one-device Chess has no takeback after a move', async () => {
  await using s = await openConformanceHarness();
  await startLocalGame(s, 'chess', '3+2');
  await s.apply(makeGameSessionMove, 'alice', 'chess', 'e2e4');
  expect((await s.read(gameSessionView, 'alice')).current).toMatchObject({
    status: 'active',
    minutes: 3,
    increment: 2,
    black: { kind: 'local' },
    turn: 'black',
  });
  await expectNoTakeback(s);
}, 120_000);

test('untimed Chess between different accounts has no takeback after a move', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'chess', { moves: ['e2e4', 'e7e5'] });
  const bob = await s.read(gameSessionView, 'bob');
  const alice = await s.read(gameSessionView, 'alice');
  expect(alice.myId).not.toBe(bob.myId);
  expect(alice.current).toMatchObject({
    status: 'active',
    minutes: 0,
    increment: 0,
    white: { kind: 'person', person: alice.myId },
    black: { kind: 'person', person: bob.myId },
    turn: 'white',
  });
  await expectNoTakeback(s);
}, 120_000);
