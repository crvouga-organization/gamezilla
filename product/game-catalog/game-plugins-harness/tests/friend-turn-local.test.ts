import { expect, test } from 'bun:test';
import {
  openGameSessions,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { selectedSetupMode } from '@product/test-world-harness/game-tiles';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

test.each([
  { id: 'chess', seats: 2, moves: ['e2e4', 'e7e5', 'g1f3'] },
  { id: 'connect-four', seats: 2, moves: ['0', '1', '0'] },
  { id: 'quoridor', seats: 2, moves: ['e2', 'd9', 'e3'] },
  { id: 'quoridor-four', seats: 4, moves: ['e2', 'a4', 'd9', 'i4', 'e3'] },
  { id: 'quoridor-hill', seats: 4, moves: ['e2', 'a4', 'e8', 'i4', 'e3'] },
])(
  '$id starts on one device and passes the board through every seat and back to the host',
  async ({ id, seats, moves }) => {
    await using s = await openConformanceHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', id);
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoice('vs-human')).expect.visible();
    await s.apply(openGameSessions, 'alice', id);
    const local = ui.get('friend-device-local');
    await ui.get('friend-device').tap();
    await local.expect.text('One device');
    await local.tap();
    if (id.startsWith('quoridor'))
      expect(await selectedSetupMode(ui, id)).toBe(true);
    await ui.get('play-friend-opponents').expect.hidden();
    await ui.get('friend-time').tap();
    await ui.get('friend-time-3+2').tap();
    const start = ui.get('game-session-create');
    await start.expect.text('Start game');
    expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
    await start.tap();
    await ui.get('game-session-board').expect.visible();

    let view = await s.read(gameSessionView, 'alice');
    const game = present(view.current, 'one-device game');
    expect(game).toMatchObject({
      status: 'active',
      mode: 'vs-human',
      white: { kind: 'person', person: view.myId },
      sides: ['white', 'black', 'red', 'blue'].slice(0, seats),
      minutes: 3,
      increment: 2,
      turn: 'white',
      moves: [],
    });
    for (const side of game.sides.slice(1)) {
      expect(game[side]).toEqual({ kind: 'local', person: '' });
    }

    for (const [ply, move] of moves.entries()) {
      expect(view.gates['move']).toBe(true);
      await s.apply(makeGameSessionMove, 'alice', id, move);
      view = await s.read(gameSessionView, 'alice');
      const next = present(view.current, 'game after ' + move);
      expect(next.id).toBe(game.id);
      expect(next.moves.map((played) => played.uci)).toEqual(
        moves.slice(0, ply + 1)
      );
      expect(next.turn).toBe(
        present(game.sides[(ply + 1) % game.sides.length], 'next seat')
      );
    }
  },
  120_000
);

test.each([
  'battleship',
  'hearts',
  'word-tiles',
  'word-tiles-3',
  'word-tiles-4',
])(
  '%s keeps private setups and hands off shared devices',
  async (id) => {
    await using s = await openConformanceHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', id);
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoice('one-device')).expect.hidden();
    await s.apply(openGameSessions, 'alice', id);
    if (id.startsWith('word-tiles'))
      expect(await selectedSetupMode(ui, id)).toBe(true);
    await ui.get('play-friend-opponents').expect.visible();
    await ui.get('friend-device').expect.hidden();
    const create = ui.get('game-session-create');
    await create.expect.text('Open table for anyone here');
    await create.tap();
    await ui.get('game-session-black-choices').tap();
    await ui.get('game-session-black-holder').tap();
    await ui.get('game-session-black-open').expect.visible();
    await ui.get('game-session-black-local').expect.hidden();
  },
  120_000
);
