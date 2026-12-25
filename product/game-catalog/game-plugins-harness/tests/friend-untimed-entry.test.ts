import { expect, test } from 'bun:test';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { joinGameSessions } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

test('Quoridor sends an untimed invitation in one tap and leaves the table open when declined', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', 'quoridor');
  await s.apply(joinGameSessions, 'quoridor', 'alice', 'bob');
  const guest = await s.read(gameSessionView, 'bob');
  const host = await s.read(gameSessionView, 'alice');
  expect(guest.current).toBeNull();
  expect(host.current).toBeNull();
  expect(host.myId).not.toBe(guest.myId);
  const alice = await s.read(actorUi, 'alice');
  await alice.get('play-friend-challenge').tap();
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  const invitation = bob.get('game-session-black-invitation');
  await invitation.expect.visible();
  const table = present(
    (await s.read(gameSessionView, 'bob')).current,
    'invited table'
  );
  const waiting = {
    id: table.id,
    status: 'configuring',
    white: { kind: 'person', person: host.myId },
    minutes: 0,
    increment: 0,
    startedAt: null,
    moves: [],
  };
  expect(table).toMatchObject({
    ...waiting,
    black: { kind: 'invitation', person: guest.myId },
  });
  await bob.get('game-session-black-decline').tap();
  await invitation.expect.hidden();
  for (const actor of ['bob', 'alice']) {
    const view = await s.read(gameSessionView, actor);
    expect(view.current).toMatchObject({
      ...waiting,
      black: { kind: 'open', person: '' },
    });
    const ui = await s.read(actorUi, actor);
    await ui.get('game-session-board').expect.hidden();
  }
}, 120_000);
