import { expect, test } from 'bun:test';
import { connectFourView } from '@product/connect-four-harness/board-reads';
import {
  clickConnectFourColumn,
  connectFourColumn,
} from '@product/connect-four-harness/connect-four-actions';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

test('one-device setup lets the second player win Connect Four on the shared board', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'connect-four');
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameChoice('one-device')).expect.hidden();
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await ui.get('friend-device-local').tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();
  await ui.get('game-session-create').expect.hidden();
  const view = await s.read(gameSessionView, 'alice');
  const game = present(view.current, 'one-device game');
  expect(game).toMatchObject({
    status: 'active',
    mode: 'vs-human',
    white: { kind: 'person', person: view.myId },
    black: { kind: 'local', person: '' },
    minutes: 0,
    increment: 0,
    moves: [],
  });

  const columns = [0, 3, 1, 3, 0, 3, 1, 3];
  for (const [ply, column] of columns.entries()) {
    await s.until((world) => gameSessionView(world, 'alice'), {
      pred: (probe) =>
        probe.gates['move'] === true && probe.current?.moves.length === ply,
    });
    const target = await s.read(connectFourColumn, 'alice', column);
    expect(target.disabled).toBe('false');
    await s.apply(clickConnectFourColumn, 'alice', column);
  }

  await ui
    .get('game-session-result-headline')
    .expect.text('Yellow diamond won');
  await ui
    .get('game-session-outcome')
    .expect.text('Yellow diamond wins by four in a row.', { exact: false });
  const finished = await s.read(connectFourView, 'alice');
  expect(finished.current).toMatchObject({
    id: game.id,
    status: 'completed',
    outcome: 'black wins by four in a row',
  });
  expect(finished.current?.moves.map((move) => move.uci)).toEqual(
    columns.map(String)
  );
  expect(finished.winningShown).toBe(4);
}, 120_000);
