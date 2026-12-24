import { expect, test } from 'bun:test';
import { readGameSessionSeconds } from '@product/game-session-harness/game-session-clocks';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { splitCommittedProposal } from '@product/game-session-harness/played-rules';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { HEARTS_PLAYABLE } from '@product/hearts-harness/hearts-playable';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const players = ['alice', 'bob', 'carol', 'dave'];
const sides = ['white', 'black', 'red', 'blue'] as const;
const { fixtures, shared } = HEARTS_PLAYABLE;

async function checkClocks(
  s: OpenHarness,
  actor: string,
  active: GameSide | null
) {
  await s.read(bringToFront, actor);
  const ui = await s.read(actorUi, actor);
  const paused = ui.get('game-session-clocks-paused');
  if (active === null) await paused.expect.visible();
  else await paused.expect.hidden();
  const doc = new DOMParser().parseFromString(
    (await ui.snapshotHtml()) ?? '',
    'text/html'
  );
  for (const side of sides) {
    const id = 'game-session-' + side + '-clock';
    await ui.get(id).expect.visible();
    const timer = doc
      .querySelector('[data-testid="' + id + '"]')
      ?.closest('[role="timer"]');
    expect(timer?.getAttribute('data-active')).toBe(String(active === side));
  }
}

test('Hearts players and spectators see all four clocks pause for passing, then only the turn clock runs', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  await s.apply(establishGameSession, shared.id, {
    clock: { minutes: 5, increment: 0 },
    draws: present(fixtures.knownDeal, 'Hearts deal').draws,
    watchers: ['eve'],
  });
  expect((await s.read(gameSessionView, 'eve')).mySide).toBeNull();
  await checkClocks(s, 'alice', null);
  await checkClocks(s, 'eve', null);
  const passes = present(
    splitCommittedProposal(present(fixtures.firstSideVictory[0], 'opening')),
    'passes'
  );
  for (const [i, actor] of players.entries()) {
    if (i === 3) {
      await s.advanceTime(5000);
      await checkClocks(s, 'alice', null);
      for (const side of sides)
        expect(await s.read(readGameSessionSeconds, 'alice', side)).toBe(300);
    }
    await s.apply(configureGameSessionChoice, actor, {
      operation: 'commit',
      commitment: present(passes[i], actor),
      ply: 0,
    });
  }
  await checkClocks(s, 'alice', 'white');
  await checkClocks(s, 'eve', 'white');
  await s.advanceTime(3000);
  for (const actor of ['alice', 'eve']) {
    expect(await s.read(readGameSessionSeconds, actor, 'white')).toBeLessThan(
      300
    );
    expect(await s.read(readGameSessionSeconds, actor, 'black')).toBe(300);
  }
  await s.read(bringToFront, 'alice');
  await s.apply(makeGameSessionMove, 'alice', shared.id, '2C');
  await checkClocks(s, 'bob', 'black');
  await checkClocks(s, 'eve', 'black');
  const stopped = await s.read(readGameSessionSeconds, 'eve', 'white');
  await s.advanceTime(2000);
  expect(await s.read(readGameSessionSeconds, 'eve', 'white')).toBe(stopped);
  expect(await s.read(readGameSessionSeconds, 'eve', 'black')).toBeLessThan(
    300
  );
}, 120000);
