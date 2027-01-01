import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  createRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  hasCapturedImage,
  patchCapturedImage,
} from '@platform/sync-engine-shared/write-capture';

const TOKEN_SYMBOL = Symbol.for(
  '@platform/sync-engine-shared/captured-image-token'
);

function testEnv() {
  let seq = 0;
  return {
    actorId: 'alice',
    deviceId: 'device-1',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date('2026-12-31T21:00:00.000Z'),
    createId: () => `id-${++seq}`,
  };
}

function fakeDb(
  rowsFor: (query: Sql<unknown>) => Record<string, unknown>[] = () => []
) {
  const seen: string[] = [];
  function query<T>(q: Sql<T>): Promise<T[]>;
  async function query(q: Sql<unknown>): Promise<unknown[]> {
    seen.push(q.sql);
    return rowsFor(q);
  }
  const tx: MutationDb = {
    query,
    run: async (q) => {
      seen.push(q.sql);
      return { changes: 1, lastInsertRowid: 0 };
    },
  };
  return { tx, seen };
}

test('patchCapturedImage merges into captured row images, preserves other columns and id, and emits no extra SQL', async () => {
  const { tx, seen } = fakeDb(() => [
    { id: 'game-1', fen: 'start', pgn: '', outcome: 'white', revision: 7 },
  ]);
  const wrapped = wrapMutationDb(tx, testEnv());
  await wrapped.tx.run(
    sql`UPDATE chess_multiplayer_games SET pgn = ${''}, outcome = ${'white'} WHERE id = ${'game-1'}`
  );
  expect(seen).toHaveLength(1);
  expect(
    hasCapturedImage(wrapped.tx, 'chess_multiplayer_games', 'game-1')
  ).toBe(true);
  expect(hasCapturedImage(wrapped.tx, 'chess_multiplayer_games', 'other')).toBe(
    false
  );
  expect(hasCapturedImage(wrapped.tx, 'other_table', 'game-1')).toBe(false);

  patchCapturedImage(wrapped.tx, 'chess_multiplayer_games', 'game-1', {
    pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
    id: 'tampered',
  });
  patchCapturedImage(wrapped.tx, 'chess_multiplayer_games', 'missing', {
    pgn: 'ignored',
  });
  patchCapturedImage(wrapped.tx, 'other_table', 'game-1', {
    pgn: 'ignored',
  });

  expect(seen).toHaveLength(1);
  expect(wrapped.getCapture().images['chess_multiplayer_games']).toEqual([
    {
      id: 'game-1',
      fen: 'start',
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
      outcome: 'white',
      revision: 7,
    },
  ]);
});

test('patchCapturedImage is a safe no-op for unwrapped tx and follows token-propagating wrappers', async () => {
  const { tx, seen } = fakeDb(() => [
    { id: 'game-2', pgn: '', outcome: 'black' },
  ]);
  expect(hasCapturedImage(tx, 'chess_multiplayer_games', 'game-2')).toBe(false);
  patchCapturedImage(tx, 'chess_multiplayer_games', 'game-2', {
    pgn: '1. e4 e5',
  });
  expect(seen).toHaveLength(0);

  const wrapped = wrapMutationDb(tx, testEnv());
  const delegating: MutationDb = propagateRequestMeta(wrapped.tx, {
    query: (q) => wrapped.tx.query(q),
    run: (q) => wrapped.tx.run(q),
  });
  const token: unknown = Reflect.get(wrapped.tx, TOKEN_SYMBOL);
  Reflect.set(delegating, TOKEN_SYMBOL, token);

  await delegating.run(
    sql`UPDATE chess_multiplayer_games SET pgn = ${''} WHERE id = ${'game-2'}`
  );
  expect(
    hasCapturedImage(delegating, 'chess_multiplayer_games', 'game-2')
  ).toBe(true);
  patchCapturedImage(delegating, 'chess_multiplayer_games', 'game-2', {
    pgn: '1. d4 d5',
  });
  expect(wrapped.getCapture().images['chess_multiplayer_games']).toEqual([
    { id: 'game-2', pgn: '1. d4 d5', outcome: 'black' },
  ]);
});

test('separate wrapMutationDb instances sharing one RequestReadScope keep capture patches isolated', async () => {
  const scope = createRequestReadScope();
  const dbA = attachRequestReadScope(
    fakeDb(() => [{ id: 'shared-id', pgn: '' }]).tx,
    scope
  );
  const dbB = attachRequestReadScope(
    fakeDb(() => [{ id: 'shared-id', pgn: '' }]).tx,
    scope
  );
  const wrappedA = wrapMutationDb(dbA, testEnv());
  const wrappedB = wrapMutationDb(dbB, testEnv());
  await wrappedA.tx.run(
    sql`UPDATE chess_multiplayer_games SET pgn = ${''} WHERE id = ${'shared-id'}`
  );
  await wrappedB.tx.run(
    sql`UPDATE chess_multiplayer_games SET pgn = ${''} WHERE id = ${'shared-id'}`
  );
  patchCapturedImage(wrappedA.tx, 'chess_multiplayer_games', 'shared-id', {
    pgn: 'game A',
  });
  expect(wrappedA.getCapture().images['chess_multiplayer_games']).toEqual([
    { id: 'shared-id', pgn: 'game A' },
  ]);
  expect(wrappedB.getCapture().images['chess_multiplayer_games']).toEqual([
    { id: 'shared-id', pgn: '' },
  ]);
});
