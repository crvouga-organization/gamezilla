import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { returnToGameSessions } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { attemptGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function localChess(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(openGameSessions, 'alice', 'chess');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('friend-device').tap();
  await ui.get('friend-device-local').tap();
  await ui.get('friend-time').tap();
  await ui.get('friend-time-none').tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();
  const view = () => s.read(gameSessionView, 'alice');
  const play = async (move: string) => {
    const before = await view();
    expect(before.gates['move']).toBe(true);
    await s.apply(makeGameSessionMove, 'alice', 'chess', move);
    const after = await view();
    expect(after.error).toBe('');
    expect(after.settled).toBe(before.settled + 1);
    return present(after.current, 'game after ' + move);
  };
  const takeBack = async () => {
    const currentUi = await s.read(actorUi, 'alice');
    await currentUi.get('game-session-commands').tap();
    await currentUi.get('game-session-takeback').tap();
    await currentUi.get('game-session-takeback-confirm').tap();
    return present((await view()).current, 'game after taking back a move');
  };
  return { link, play, takeBack, view };
}

test('an offline takeback survives restart and permits replaying the identical local Chess move', async () => {
  await using s = await openConformanceHarness();
  const { link, play, takeBack, view } = await localChess(s);
  const first = await play('e2e4');
  const reply = await play('c7c5');
  await cutConnection({ s }, 'alice');
  expect((await view()).connected).toBe(false);
  const undone = await takeBack();
  expect(undone).toMatchObject({
    id: first.id,
    moves: first.moves,
    fen: first.fen,
    turn: 'black',
    status: 'active',
  });
  expect(undone.revision).toBeGreaterThan(reply.revision);
  await s.apply(restartApp, 'alice');
  await s.apply(restoreNetwork);
  await s.apply(returnToGameSessions, 'chess', 'alice', link);
  const restored = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (probe) => probe.connected && probe.gates['move'] === true,
  });
  expect(restored.current).toEqual(undone);
  expect(restored.displayFen).toBe(first.fen);
  expect(restored.history).toEqual([]);
  const replayed = await play('c7c5');
  expect(replayed).toMatchObject({
    id: reply.id,
    moves: reply.moves,
    fen: reply.fen,
    turn: 'white',
  });
  expect(replayed.revision).toBeGreaterThan(undone.revision);
  const next = await play('g1f3');
  expect(next.moves.map((m) => m.uci)).toEqual(['e2e4', 'c7c5', 'g1f3']);
}, 120_000);

test('stale local moves and takebacks cannot change a newer board even at the same ply', async () => {
  await using s = await openConformanceHarness();
  const { play, takeBack, view } = await localChess(s);
  const first = await play('e2e4');
  const reply = await play('c7c5');
  await s.apply(attemptGameSessionChoice, 'alice', {
    operation: 'takeback',
    gameId: first.id,
    revision: first.revision,
  });
  expect((await view()).receipt.reason).toBe('choices changed');
  expect((await view()).current).toEqual(reply);
  const undone = await takeBack();
  await s.apply(attemptGameSessionChoice, 'alice', {
    operation: 'move',
    gameId: first.id,
    revision: first.revision,
    ply: first.moves.length,
    uci: 'c7c5',
  });
  expect((await view()).receipt.reason).toBe('choices changed');
  expect((await view()).current).toEqual(undone);
  const changed = await play('e7e5');
  expect(changed.moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5']);
  await s.apply(attemptGameSessionChoice, 'alice', {
    operation: 'takeback',
    gameId: reply.id,
    revision: reply.revision,
  });
  expect((await view()).receipt.reason).toBe('choices changed');
  expect((await view()).current).toEqual(changed);
  expect((await view()).displayFen).toBe(changed.fen);
}, 120_000);
