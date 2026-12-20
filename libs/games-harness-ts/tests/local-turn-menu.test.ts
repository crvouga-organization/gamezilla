import { expect, test } from 'bun:test';
import {
  clickConnectFourColumn,
  connectFourColumn,
  connectFourView,
} from '@libs/connect-four-harness-ts/connect-four-actions';
import {
  openGameChoice,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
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
