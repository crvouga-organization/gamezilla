import { expect, test } from 'bun:test';
import {
  establishGameSession,
  returnToGameSessions,
} from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function play(s: OpenHarness, actor: string, move: string) {
  const before = await s.read(gameSessionView, actor);
  expect(before.gates['move']).toBe(true);
  await s.apply(makeGameSessionMove, actor, 'chess', move);
  const after = await s.read(gameSessionView, actor);
  expect(after.error).toBe('');
  expect(after.settled).toBe(before.settled + 1);
  return present(after.current, 'game after ' + move);
}

async function reconnect(s: OpenHarness, actor: string, link: string) {
  const before = await s.read(gameSessionView, actor);
  await cutConnection({ s }, actor);
  expect((await s.read(gameSessionView, actor)).connected).toBe(false);
  await s.apply(restartApp, actor);
  await s.apply(restoreNetwork);
  await s.apply(returnToGameSessions, 'chess', actor, link);
  const resumed = await s.until((world) => gameSessionView(world, actor), {
    pred: (view) =>
      view.connected && view.live && view.current?.status === 'active',
  });
  expect(resumed.myId).toBe(before.myId);
  expect(resumed.mySide).toBe(before.mySide);
  expect(resumed.current).toEqual(before.current);
  expect(resumed.displayFen).toBe(before.displayFen);
  expect(resumed.history).toEqual([]);
  return s.read(actorUi, actor);
}

async function checkBoards(s: OpenHarness, expected: GameSession) {
  for (const actor of ['alice', 'bob']) {
    const view = await s.read(gameSessionView, actor);
    expect(view.current).toEqual(expected);
    expect(view.displayFen).toBe(expected.fen);
    expect(view.gates['move']).toBe(view.mySide === expected.turn);
    const ui = await s.read(actorUi, actor);
    await ui.get('game-session-approve-undo').expect.hidden();
    await ui.get('game-session-withdraw-undo').expect.hidden();
  }
}

test('an untimed Chess takeback survives restart for the approver and the replacement survives restart for the requester', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'chess');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  const first = await play(s, 'alice', 'e2e4');
  const reply = await play(s, 'bob', 'c7c5');
  const white = (await s.read(gameSessionView, 'alice')).myId;
  const black = (await s.read(gameSessionView, 'bob')).myId;
  expect(white).not.toBe(black);
  expect(reply).toMatchObject({
    mode: 'vs-human',
    minutes: 0,
    increment: 0,
    white: { kind: 'person', person: white },
    black: { kind: 'person', person: black },
  });
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-commands').tap();
  await bob.get('game-session-request-undo').tap();
  await bob.get('game-session-withdraw-undo').expect.visible();
  const pending = present(
    (await s.read(gameSessionView, 'alice')).current,
    'pending request'
  );
  expect(pending).toMatchObject({
    id: first.id,
    fen: reply.fen,
    moves: reply.moves,
    turn: 'white',
    undoApprovals: [black],
  });
  const alice = await reconnect(s, 'alice', link);
  await alice.get('game-session-approve-undo').tap();
  await alice.get('game-session-approve-undo').expect.hidden();
  const undone = present(
    (await s.read(gameSessionView, 'alice')).current,
    'approved takeback'
  );
  expect(undone).toMatchObject({
    id: first.id,
    fen: first.fen,
    moves: first.moves,
    turn: 'black',
    status: 'active',
    revision: pending.revision + 1,
  });
  expect(undone.undoApprovals).toBeUndefined();
  await checkBoards(s, undone);
  const changed = await play(s, 'bob', 'e7e5');
  expect(changed.moves.map((move) => move.uci)).toEqual(['e2e4', 'e7e5']);
  expect(changed.fen).not.toBe(reply.fen);
  expect(changed.turn).toBe('white');
  await reconnect(s, 'bob', link);
  await checkBoards(s, changed);
  const next = await play(s, 'alice', 'g1f3');
  expect(next.moves.map((move) => move.uci)).toEqual(['e2e4', 'e7e5', 'g1f3']);
}, 120_000);
