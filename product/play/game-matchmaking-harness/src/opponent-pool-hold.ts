import sql, { join } from '@platform/sql-shared/sql';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { playerIdOf } from '@product/test-world-harness/identity';
import { holdStackLock } from '@product/test-world-harness/stack-lock';
import { stackManifestPath } from '@product/test-world-harness/stack-manifest';
import { multiplayerTransaction } from './multiplayer-fixtures-core';

const POOL_WAIT_MS = 180_000;

const held = new WeakMap<ProductHarness, Promise<() => void>>();

export async function holdOpponentPool(s: ProductHarness): Promise<void> {
  if (stackManifestPath() === null) return;
  let hold = held.get(s);
  if (hold === undefined) {
    hold = holdStackLock('opponent-pool', POOL_WAIT_MS).then((release) => {
      s.session.onDispose(release);
      return release;
    });
    held.set(s, hold);
  }
  await hold;
}

async function stopWaitingSearches(s: ProductHarness): Promise<void> {
  const owners: string[] = [];
  for (const actor of s.actors.keys()) {
    const owner = await playerIdOf(s, actor);
    if (owner !== null) owners.push(owner);
  }
  if (owners.length === 0) return;
  const waiting = await s.harness.serverSql.sqlClient.query(sql<{
    owner_id: string;
    search_id: string;
  }>`SELECT owner_id, search_id FROM chess_opponent_searches
    WHERE owner_id IN (${join(owners)}) AND standing = 'waiting' AND deleted_at IS NULL`);
  for (const search of waiting)
    await multiplayerTransaction(s, search.owner_id, async (tx, env) => {
      await stopFindingOpponentMutation.run(
        { tx, env },
        { requestId: s.session.ports.createId(), searchId: search.search_id }
      );
      return [search.owner_id];
    });
}

export async function leaveOpponentPool(s: ProductHarness): Promise<void> {
  const hold = held.get(s);
  if (hold === undefined) return;
  held.delete(s);
  const release = await hold;
  try {
    await stopWaitingSearches(s);
  } finally {
    release();
  }
}
