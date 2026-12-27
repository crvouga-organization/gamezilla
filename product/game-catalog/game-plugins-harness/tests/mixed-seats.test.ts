import { expect, test } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  establishGameSession,
  joinGameSessions,
} from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  openSpaceMembers,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import { openConformanceHarness } from './conformance-world';

const tap = scenarioAction({
  name: 'chooseSeatStrength',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

test.each(['vs-human', 'vs-bot'] as const)(
  'Hearts keeps independent bot levels from %s setup',
  async (mode) => {
    await using s = await openConformanceHarness();
    if (mode === 'vs-human') await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', 'hearts');
    await s.apply(openGameChoice, 'alice', mode);
    if (mode === 'vs-human') {
      await s.apply(joinGameSessions, 'hearts', 'alice', 'bob');
      await s.read(bringToFront, 'alice');
    }
    for (const [id, level] of [
      ['play-bots-red-difficulty', 'hard'],
      ['play-bots-blue-difficulty', 'easy'],
    ] as const) {
      const ui = await s.read((world) => actorUi(world, 'alice'));
      if (!(await ui.get(`${id}-${level}`).isVisible())) await s.apply(tap, id);
      await s.apply(tap, `${id}-${level}`);
    }
    if (mode === 'vs-human') {
      await s.apply(openSpaceMembers, 'alice');
      await s.apply(tap, 'play-friend-challenge');
      await s.read(bringToFront, 'bob');
      const bob = await s.read(actorUi, 'bob');
      await bob.get('game-session-black-accept').tap();
      await bob.get('game-session-ready').expect.text("I'm not ready");
      await s.read(bringToFront, 'alice');
      expect(
        await (await s.read(actorUi, 'alice'))
          .get('game-session-ready')
          .isVisible()
      ).toBe(false);
    }
    await s.apply(tap, 'game-session-start');
    const seen = await s.until((world) => gameSessionView(world, 'alice'), {
      pred: (view) => view.current?.status === 'active',
    });
    expect(seen.current).toMatchObject({
      mode,
      black: { kind: mode === 'vs-human' ? 'person' : 'bot' },
      red: { kind: 'bot' },
      blue: { kind: 'bot' },
      difficulty: { red: 'hard', blue: 'easy' },
    });
  },
  120_000
);

test('a mixed lineup seats both friends before starting with two bots', async () => {
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'hearts', {
    third: 'bot',
    fourth: 'bot',
  });
  expect((await s.read(gameSessionView, 'alice')).current).toMatchObject({
    mode: 'vs-human',
    status: 'active',
    white: { kind: 'person' },
    black: { kind: 'person' },
    red: { kind: 'bot' },
    blue: { kind: 'bot' },
  });
}, 120_000);
