import { test } from 'bun:test';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import { openConformanceHarness as openHarness } from './conformance-world';
import { present } from './present-value';

let on = false, count = 0;
const proto = SqlClientImplEmulatesPostgres.prototype as any;
const original = proto.query;
proto.query = async function (this: unknown, q: any) {
  if (on) { count++; await new Promise((r) => setTimeout(r, 50)); }
  return original.call(this, q);
};

test('scratch', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'bob');
  await s.read(async (world) => {
    const env = await world.harness.client('bob');
    const actor = present(world.actors.get('bob'), 'bob');
    const token = await actor.sessionToken();
    const device = present(await actor.deviceId(), 'device');
    const post = async (queries: unknown[]) => {
      count = 0; const t = performance.now();
      const r = await env.server(`${env.serverUrl}/api/query`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-anon-id': device, 'x-sync-protocol': '4' },
        body: JSON.stringify({ queries }),
      });
      await r.text();
      return [Math.round((performance.now() - t) / 50), count, r.status];
    };
    on = true;
    const [authDepth] = await post([{ name: 'nope', params: {} }]);
    const names = [...world.harness.composition.app.sessionQueries, 'myLiveWatches','matchRecord','matchActivity','matchLeaderboard','billingSummary','userProfileView','userActivityFeed','recommendedFriends','spaceByLink','chessMultiplayerSpace','profilesByIds'];
    console.log('auth depth', authDepth);
    for (const name of names) {
      const params = name === 'recommendedFriends' ? { limit: 6 } : name === 'spaceByLink' ? { slug: 'x', spaceId: 'x' } : name === 'profilesByIds' ? { ids: ['x'] } : {};
      const [d, n, st] = await post([{ name, params }]);
      if (d - authDepth > 1) console.log(name, 'depth', d - authDepth, 'statements', n, st);
    }
  });
}, 200_000);
