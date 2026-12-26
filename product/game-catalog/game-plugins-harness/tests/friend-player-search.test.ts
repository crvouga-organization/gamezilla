import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { joinGameSessions } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  openSpaceMembers,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { openConformanceHarness } from './conformance-world';

async function fillSpace(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openGameSessions, 'alice', 'chess');
  for (const actor of ['bob', 'carol', 'dave', 'eve']) {
    if (actor === 'carol') {
      await s.apply(signInWithGoogle, actor);
      await s.apply(claimActorUsername, actor);
    }
    await s.apply(joinGameSessions, 'chess', 'alice', actor);
  }
  const host = await s.read(actorUi, 'alice');
  expect((await s.read(gameSessionView, 'alice')).members).toHaveLength(5);
  await host.get('play-friend-challenge').expect.hidden();
  await host.get('play-friend-search').expect.hidden();
  await s.apply(signInWithGoogle, 'cedar');
  await s.apply(claimActorUsername, 'cedar');
  await s.apply(joinGameSessions, 'chess', 'alice', 'cedar');
  const cedar = await s.read(gameSessionView, 'cedar');
  expect((await s.read(gameSessionView, 'alice')).members).toHaveLength(6);
  return cedar.myId;
}

test('the host can search five opponents by visible name and invite the matching player', async () => {
  await using s = await openConformanceHarness();
  const cedarId = await fillSpace(s);
  const host = await s.read(actorUi, 'alice');
  const carol = await s.read(actorUsername, 'carol');
  const cedar = await s.read(actorUsername, 'cedar');
  await s.apply(openSpaceMembers, 'alice');
  const search = host.get('play-friend-search');
  await search.expect.visible();
  const invite = host.get('play-friend-challenge');
  await search.input('@' + carol);
  await invite.expect.visible();
  expect(await invite.attribute('aria-label')).toContain(carol);
  await search.clear();
  await search.input(cedarId);
  await invite.expect.hidden();
  await search.clear();
  await invite.expect.visible();
  await search.input('@' + cedar);
  await invite.expect.visible();
  expect(await invite.attribute('aria-label')).toContain(cedar);
  expect(await invite.attribute('aria-label')).not.toContain(cedarId);
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
  await invite.tap();
  await s.read(bringToFront, 'cedar');
  const recipient = await s.read(actorUi, 'cedar');
  await recipient.get('game-session-black-invitation').expect.visible();
  expect((await s.read(gameSessionView, 'cedar')).current?.black).toEqual({
    kind: 'invitation',
    person: cedarId,
  });
  await s.read(bringToFront, 'carol');
  const bystander = await s.read(actorUi, 'carol');
  await bystander.get('game-session-black-accept').expect.hidden();
}, 120_000);
