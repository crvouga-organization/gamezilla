import { expect, test } from 'bun:test';
import { BATTLESHIP_HARNESS_GAME } from '@product/battleship-harness/battleship-harness-game';
import { leaveGameSessionSpace } from '@product/game-session-harness/game-session-departure';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { leaveSpace } from '@product/spaces-harness/space-actions';
import { openConformanceHarness } from './conformance-world';

const holdUpload = scenarioAction({
  name: 'holdLeaveUpload',
  act: (s, actor: string, delayMs?: number) => {
    s.harness.net.holdHttp(actor, '/api/mutations');
    if (delayMs !== undefined)
      s.session.ports.timers.setTimeout(
        () => s.harness.net.releaseHttp(actor, '/api/mutations'),
        delayMs
      );
  },
});
const releaseUpload = scenarioAction({
  name: 'releaseLeaveUpload',
  act: (s, actor: string) => s.harness.net.releaseHttp(actor, '/api/mutations'),
});

async function finishBattleship(
  s: Awaited<ReturnType<typeof openConformanceHarness>>
) {
  await s.apply(establishGameSession, BATTLESHIP_HARNESS_GAME.shared.id, {
    history: BATTLESHIP_HARNESS_GAME.fixtures.firstSideVictory,
  });
}

// regression: departed-rematch-before-space-membership
test("the rematch fixture waits for Bob's delayed departure to reach Alice", async () => {
  await using s = await openConformanceHarness();
  await finishBattleship(s);
  const bob = (await s.read(gameSessionView, 'bob')).myId;
  await s.apply(holdUpload, 'bob', 1_000);
  await s.apply(leaveGameSessionSpace, 'bob', 'alice');
  expect((await s.read(gameSessionView, 'alice')).members).not.toContain(bob);
  await s.apply(configureGameSessionChoice, 'alice', { operation: 'rematch' });
  const seen = await s.read(gameSessionView, 'alice');
  expect(seen.current?.white).toEqual({ kind: 'open', person: '' });
  expect(seen.current?.black).toEqual({ kind: 'person', person: seen.myId });
}, 120_000);

test('a Battleship rematch asked for before a departure arrives waits, then leads to a table with an open seat', async () => {
  await using s = await openConformanceHarness();
  await finishBattleship(s);
  const before = (await s.read(gameSessionView, 'alice')).current;
  const bob = (await s.read(gameSessionView, 'bob')).myId;
  if (before === null) throw new Error('No Battleship game to rematch');
  expect(before.status).toBe('completed');
  expect(before.black).toEqual({ kind: 'person', person: bob });

  await s.apply(holdUpload, 'bob');
  try {
    await s.apply(leaveSpace, 'bob');
    await s.apply(configureGameSessionChoice, 'alice', {
      operation: 'rematch',
    });
    const asked = await s.read(gameSessionView, 'alice');
    expect(asked.members).toContain(bob);
    expect(asked.current?.id).toBe(before.id);
  } finally {
    await s.apply(releaseUpload, 'bob');
  }
  const settled = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (host) =>
      host.connected &&
      host.members.includes(host.myId) &&
      !host.members.includes(bob),
  });
  expect(settled.current?.id).toBe(before.id);

  await s.apply(configureGameSessionChoice, 'alice', { operation: 'rematch' });
  const table = await s.read(gameSessionView, 'alice');
  expect(table.current?.id).not.toBe(before.id);
  expect(table.current?.status).toBe('configuring');
  expect(table.current?.moves).toEqual([]);
  expect(table.current?.white).toEqual({ kind: 'open', person: '' });
  expect(table.current?.black).toEqual(before.white);
  expect(table.history).toEqual([before]);
}, 120_000);
