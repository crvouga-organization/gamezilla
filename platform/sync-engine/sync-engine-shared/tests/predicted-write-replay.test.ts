import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  bindSaveWaveSeal,
  changesOf,
  createPredictedWriteSlot,
  finishWriteWave,
  LocalWriteReplay,
  noteSaveWaveTable,
  predictedWriteRows,
  saveWaveTables,
  settlePredictedQuery,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

function wave(sent: Sql<unknown>, fullReturning = true) {
  const slot = createPredictedWriteSlot();
  const rows = predictedWriteRows(slot);
  const ids: QueryRow[] = [];
  const images: QueryRow[] = [];
  const capture = {
    addIds(table: string, values: readonly QueryRow[]) {
      expect(table).toBe('notes');
      ids.push(...values);
    },
    addImages(table: string, values: readonly QueryRow[]) {
      expect(table).toBe('notes');
      images.push(...values);
    },
  };
  return {
    slot,
    rows,
    ids,
    images,
    settle: () =>
      settlePredictedQuery({
        sent,
        rows,
        fullReturning,
        table: 'notes',
        capture,
      }),
    release(actual: QueryRow[]) {
      slot.posted = true;
      slot.real = actual;
      for (const follow of slot.follows) follow(actual);
      slot.resolveReady(actual);
    },
  };
}

test('a bulk insert predicts bound IDs but publishes only authoritative returned images', async () => {
  const query = wave(
    sql`INSERT INTO notes (title,id) VALUES (coalesce(${'one'},'it''s,?'),${'n1'}), ('two,()',${'n2'}) RETURNING *`
  );
  const pending = await query.settle();
  expect(query.ids).toEqual([{ id: 'n1' }, { id: 'n2' }]);
  expect(query.images).toEqual([]);
  const count = changesOf(pending);
  expect(() => count.changes).toThrow(LocalWriteReplay);
  expect(() => pending[0]).toThrow(LocalWriteReplay);
  expect(() => 0 in pending).toThrow(LocalWriteReplay);
  expect('map' in pending).toBe(true);
  expect(() => [...pending]).toThrow(LocalWriteReplay);
  const actual = [{ id: 'n2', title: 'committed' }];
  query.release(actual);
  expect(query.images).toEqual(actual);
  expect(count.changes).toBe(1);
  expect(pending.map((row) => row['id'])).toEqual(['n2']);
});

test('unknown write targets force replay before posting and wait for actual rows after posting', async () => {
  for (const sent of [
    sql`INSERT INTO notes (title) VALUES (${'unknown'})`,
    sql`INSERT INTO notes (id) VALUES (lower(${'A'}))`,
    sql`UPDATE notes SET title=${'bulk'} WHERE owner_id=${'alice'}`,
    sql`INSERT INTO notes (id) VALUES (${''})`,
  ]) {
    const query = wave(sent);
    await expect(query.settle()).rejects.toThrow(LocalWriteReplay);
    query.slot.posted = true;
    const result = query.settle();
    expect(query.ids).toEqual([]);
    const actual = [{ id: 'recorded', title: 'one' }];
    query.release(actual);
    expect(await result).toEqual(actual);
    expect(query.images).toEqual(actual);
  }
});

test('partial returning captures only identifiers and an empty result cannot imply a successful update', async () => {
  const update = sql`UPDATE notes SET title=${'new'} WHERE id=${'note'} RETURNING id`;
  const pending = wave(update, false);
  await pending.settle();
  expect(pending.ids).toEqual([{ id: 'note' }]);
  pending.release([]);
  expect(changesOf(pending.rows).changes).toBe(0);
  expect(pending.images).toEqual([]);
  const done = wave(update, false);
  done.release([{ id: 'saved' }]);
  expect(await done.settle()).toEqual([{ id: 'saved' }]);
  expect(done.ids).toEqual([{ id: 'saved' }]);
  expect(done.images).toEqual([]);
});

test('write waves share a seal only within their request scope', async () => {
  const root = attachRequestReadScope({});
  const tx = propagateRequestMeta(root, {});
  const other = attachRequestReadScope({});
  const sealed: object[] = [];
  bindSaveWaveSeal(root, (item) => sealed.push(item));
  noteSaveWaveTable(tx, 'notes');
  noteSaveWaveTable(root, 'labels');
  noteSaveWaveTable(tx, 'notes');
  expect(saveWaveTables(root)).toEqual(['notes', 'labels']);
  expect(saveWaveTables(other)).toEqual([]);
  expect(await finishWriteWave(other, Promise.resolve('other'))).toBe('other');
  expect(sealed).toHaveLength(0);
  expect(await finishWriteWave(tx, Promise.resolve('saved'))).toBe('saved');
  expect(sealed).toHaveLength(1);
  expect(sealed[0]).toBe(tx);
});
