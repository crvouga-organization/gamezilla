import { expect, test } from 'bun:test';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const games = [
  { id: 'chess', move: 'e2e4', alternative: 'd2d4' },
  { id: 'connect-four', move: '0', alternative: '2' },
  { id: 'quoridor', move: 'e2', alternative: 'd4v' },
];

async function openMenu(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('game-session-commands').tap();
  await ui.get('game-session-review-moves').expect.visible();
  await ui.get('game-session-takeback').expect.hidden();
  return ui;
}

async function expectNoRequest(s: OpenHarness, actor: string) {
  const ui = await openMenu(s, actor);
  await ui.get('game-session-request-undo').expect.hidden();
  await ui.get('game-session-resume').tap();
}

async function expectRequestClosed(s: OpenHarness) {
  await s.read(bringToFront, 'alice');
  const mover = await s.read(actorUi, 'alice');
  await mover.get('game-session-withdraw-undo').expect.hidden();
  await s.read(bringToFront, 'bob');
  const opponent = await s.read(actorUi, 'bob');
  await opponent.get('game-session-approve-undo').expect.hidden();
  await opponent.get('game-session-decline-undo').expect.hidden();
}

async function expectBoards(s: OpenHarness, game: GameSession) {
  for (const actor of ['alice', 'bob']) {
    const view = await s.read(gameSessionView, actor);
    expect(view.current).toMatchObject({
      id: game.id,
      status: 'active',
      fen: game.fen,
      moves: game.moves,
      turn: game.turn,
    });
    expect(view.displayFen).toBe(game.fen);
    expect(view.live).toBe(true);
    expect(view.gates['move']).toBe(view.mySide === game.turn);
  }
}

async function play(s: OpenHarness, actor: string, id: string, move: string) {
  expect((await s.read(gameSessionView, actor)).gates['move']).toBe(true);
  await s.apply(makeGameSessionMove, actor, id, move);
  const view = await s.read(gameSessionView, actor);
  expect(view.error).toBe('');
  return present(view.current, 'game after ' + move);
}

async function requestUndo(s: OpenHarness, id: string, move: string) {
  await s.apply(establishGameSession, id);
  const alice = await s.read(gameSessionView, 'alice');
  const bob = await s.read(gameSessionView, 'bob');
  expect(alice.myId).not.toBe(bob.myId);
  const before = present(alice.current, 'starting position');
  expect(before).toMatchObject({
    mode: 'vs-human',
    white: { kind: 'person', person: alice.myId },
    black: { kind: 'person', person: bob.myId },
    minutes: 0,
    increment: 0,
    turn: 'white',
    moves: [],
  });
  const after = await play(s, 'alice', id, move);
  expect(after.moves.map((m) => m.uci)).toEqual([move]);
  expect(after.fen).not.toBe(before.fen);
  expect(after.turn).toBe('black');
  await expectNoRequest(s, 'bob');
  const mover = await openMenu(s, 'alice');
  await mover.get('game-session-request-undo').tap();
  await mover.get('game-session-withdraw-undo').expect.visible();
  await mover.get('game-session-approve-undo').expect.hidden();
  await mover.get('game-session-decline-undo').expect.hidden();
  await expectBoards(s, after);
  const opponent = await s.read(actorUi, 'bob');
  await opponent.get('game-session-approve-undo').expect.visible();
  await opponent.get('game-session-decline-undo').expect.visible();
  await opponent.get('game-session-withdraw-undo').expect.hidden();
  return { before, after, mover, opponent };
}

test.each(games)(
  'in private $id the opponent can approve undo and let the mover choose again',
  async ({ id, move, alternative }) => {
    await using s = await openConformanceHarness();
    const { before, after, opponent } = await requestUndo(s, id, move);
    await opponent.get('game-session-approve-undo').tap();
    await expectRequestClosed(s);
    await expectBoards(s, before);
    const replayed = await play(s, 'alice', id, alternative);
    expect(replayed.id).toBe(before.id);
    expect(replayed.moves.map((m) => m.uci)).toEqual([alternative]);
    expect(replayed.fen).not.toBe(after.fen);
    expect(replayed.turn).toBe('black');
    await expectBoards(s, replayed);
  },
  120_000
);

test.each(games)(
  'declining undo in private $id keeps the move and prevents another request for it',
  async ({ id, move }) => {
    await using s = await openConformanceHarness();
    const { after, opponent } = await requestUndo(s, id, move);
    await opponent.get('game-session-decline-undo').tap();
    await expectRequestClosed(s);
    await expectBoards(s, after);
    await expectNoRequest(s, 'alice');
  },
  120_000
);

test('withdrawing a private Chess undo request leaves the opponent on move', async () => {
  await using s = await openConformanceHarness();
  const { after, mover } = await requestUndo(s, 'chess', 'e2e4');
  await s.read(bringToFront, 'alice');
  await mover.get('game-session-withdraw-undo').tap();
  await expectRequestClosed(s);
  await expectBoards(s, after);
}, 120_000);

test('playing a reply in private Chess cancels the pending undo request', async () => {
  await using s = await openConformanceHarness();
  await requestUndo(s, 'chess', 'e2e4');
  const reply = await play(s, 'bob', 'chess', 'e7e5');
  expect(reply.moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5']);
  expect(reply.turn).toBe('white');
  await expectRequestClosed(s);
  await expectBoards(s, reply);
  await expectNoRequest(s, 'alice');
  const bob = await openMenu(s, 'bob');
  await bob.get('game-session-request-undo').expect.visible();
}, 120_000);

test('timed private Chess has no undo request after a move', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'chess', {
    clock: { minutes: 3, increment: 2 },
  });
  const game = await play(s, 'alice', 'chess', 'e2e4');
  expect(game).toMatchObject({ minutes: 3, increment: 2, turn: 'black' });
  await expectNoRequest(s, 'alice');
  await expectNoRequest(s, 'bob');
}, 120_000);
