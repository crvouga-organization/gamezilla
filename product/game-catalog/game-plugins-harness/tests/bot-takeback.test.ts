import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { startSpace } from '@product/spaces-harness/space-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function startBots(s: OpenHarness, id: string) {
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', id, 'vs-bot');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-start').tap();
  if (id === 'battleship') {
    await ui.get('game-session-setup').expect.visible();
    await ui.get('game-session-setup-random').tap();
    await ui.get('game-session-setup-choose').tap();
  }
  await ui.get('game-session-board').expect.visible();
  const view = await s.read(gameSessionView, 'alice');
  const game = present(view.current, 'bot game');
  expect(game).toMatchObject({
    mode: 'vs-bot',
    minutes: 0,
    increment: 0,
    white: { kind: 'person', person: view.myId },
    turn: 'white',
    moves: [],
  });
  for (const side of game.sides.slice(1)) expect(game[side].kind).toBe('bot');
  return game;
}

async function playRound(s: OpenHarness, id: string, action: string) {
  const view = await s.read(gameSessionView, 'alice');
  const before = present(view.current, 'player decision');
  expect(view.gates['move']).toBe(true);
  await s.apply(makeGameSessionMove, 'alice', id, action);
  const replied = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (probe) =>
      probe.current?.turn === before.turn &&
      probe.current.moves.length > before.moves.length &&
      probe.gates['move'] === true,
  });
  const game = present(replied.current, 'bot replies');
  expect(replied.error).toBe('');
  expect(replied.displayFen).toBe(game.fen);
  expect(game.id).toBe(before.id);
  expect(game.moves).toHaveLength(before.moves.length + before.sides.length);
  expect(game.moves.slice(0, before.moves.length)).toEqual(before.moves);
  expect(game.moves[before.moves.length]?.uci.split(':')[0]).toBe(action);
  return game;
}

async function undoRound(
  s: OpenHarness,
  before: GameSession,
  after: GameSession
) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-commands').tap();
  await ui.get('game-session-request-undo').expect.hidden();
  await ui
    .get('game-session-takeback')
    .expect.text('Undo my last move', { exact: false });
  await ui.get('game-session-takeback').tap();
  const confirm = ui.get('game-session-takeback-confirm');
  await confirm.expect.visible();
  await confirm.expect.text('Undo my last move', { exact: false });
  expect((await s.read(gameSessionView, 'alice')).current).toEqual(after);
  await confirm.tap();
  await confirm.expect.hidden();
  const restored = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.gates['move'] === true,
    maxMs: 5000,
  });
  expect(restored.current).toMatchObject({
    status: 'active',
    id: before.id,
    rewound: true,
    revision: after.revision + 1,
    turn: before.turn,
    fen: before.fen,
    moves: before.moves,
  });
  expect(restored.displayFen).toBe(before.fen);
  expect(restored.live).toBe(true);
  expect(restored.gates['move']).toBe(true);
}

test.each([
  { id: 'chess', opening: 'e2e4', move: 'g1f3', alternative: 'b1c3', seats: 2 },
  { id: 'connect-four', opening: '3', move: '2', alternative: '4', seats: 2 },
  { id: 'quoridor', move: 'd4h', alternative: 'e2', seats: 2 },
  { id: 'quoridor-hill', move: 'e2', alternative: 'd4v', seats: 4 },
])(
  'undo in untimed $id removes all bot replies since the last player decision',
  async ({ id, opening, move, alternative, seats }) => {
    await using s = await openConformanceHarness();
    const start = await startBots(s, id);
    expect(start.sides).toHaveLength(seats);
    const before = opening ? await playRound(s, id, opening) : start;
    const after = await playRound(s, id, move);
    await undoRound(s, before, after);
    const replacement = await playRound(s, id, alternative);
    expect(replacement.fen).not.toBe(after.fen);
    expect(replacement.moves).toHaveLength(after.moves.length);
    expect(replacement.moves.slice(0, before.moves.length)).toEqual(
      before.moves
    );
  },
  120_000
);

test('playing Black against a Chess bot keeps the opening bot move on undo', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'chess', {
    first: 'bot',
    second: 'alice',
  });
  const decision = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) =>
      view.current?.turn === 'black' && view.gates['move'] === true,
  });
  const first = present(decision.current, 'bot opening');
  expect(first.white.kind).toBe('bot');
  expect(first.moves).toHaveLength(1);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-commands').tap();
  await ui.get('game-session-review-moves').expect.visible();
  await ui.get('game-session-takeback').expect.hidden();
  await ui.get('game-session-resume').tap();
  const after = await playRound(s, 'chess', 'c7c5');
  await undoRound(s, first, after);
  const replacement = await playRound(s, 'chess', 'e7e5');
  expect(replacement.moves[0]).toEqual(first.moves[0]);
}, 120_000);

test.each([
  { id: 'chess', move: 'e2e4', minutes: 3 },
  { id: 'battleship', move: 'f2', minutes: 0 },
])(
  'the $id bot game with a clock or private information has no undo',
  async ({ id, move, minutes }) => {
    await using s = await openConformanceHarness();
    if (minutes) {
      await s.apply(establishGameSession, id, {
        second: 'bot',
        clock: { minutes, increment: 2 },
      });
    } else await startBots(s, id);
    const after = await playRound(s, id, move);
    expect(after.minutes).toBe(minutes);
    expect(after.black.kind).toBe('bot');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('game-session-commands').tap();
    await ui.get('game-session-review-moves').expect.visible();
    await ui.get('game-session-takeback').expect.hidden();
    await ui.get('game-session-request-undo').expect.hidden();
    await ui.get('game-session-resume').tap();
    await s.apply(attemptGameSession, 'alice', { operation: 'takeback' });
    const refused = await s.read(gameSessionView, 'alice');
    expect(refused.error).not.toBe('');
    expect(refused.current).toEqual(after);
  },
  120_000
);
