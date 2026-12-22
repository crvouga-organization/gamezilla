import { expect, test } from 'bun:test';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { openConformanceHarness as openHarness } from './conformance-world';
import { present } from './present-value';

type Question = { readonly name: string; readonly params: unknown };

async function answersTo(
  world: ProductHarness,
  person: string,
  questions: readonly Question[]
) {
  const env = await world.harness.client(person);
  const asking = present(world.actors.get(person), `${person}'s app`);
  const token = await asking.sessionToken();
  const device = present(await asking.deviceId(), `${person}'s device`);
  return Promise.all(
    questions.map(async (question) => {
      const response = await env.server(`${env.serverUrl}/api/query`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'x-anon-id': device,
          'x-sync-protocol': '4',
        },
        body: JSON.stringify({ queries: [question] }),
      });
      return {
        name: question.name,
        status: response.status,
        body: await response.text(),
      };
    })
  );
}

// regression: game-history-inline-query-limit
test('the composed session queries remain available to a second signed-in player', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogle, 'bob');
  const replies = await s.read((world) =>
    answersTo(
      world,
      'bob',
      world.harness.composition.app.sessionQueries.map((name) => ({
        name,
        params: {},
      }))
    )
  );
  expect(replies.filter((r) => r.status !== 200)).toEqual([]);
}, 120_000);

// regression: games-harness-misses-live-sessions-table
test('the server of the games harness answers every query a screen can ask', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  const replies = await s.read((world) =>
    answersTo(
      world,
      'alice',
      Object.values(world.harness.composition.app.queries).map((query) => ({
        name: query.name,
        params: query.sampleParams ?? {},
      }))
    )
  );
  expect(replies.map((r) => r.name)).toContain('matchmakingStats');
  expect(replies.filter((r) => r.status !== 200)).toEqual([]);
}, 120_000);
