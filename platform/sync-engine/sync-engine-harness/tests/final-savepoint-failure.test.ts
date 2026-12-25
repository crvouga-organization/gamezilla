import { expect, test } from 'bun:test';
import { pendingNote } from '@platform/sync-engine-harness/mutations';
import { processMutationsBatch } from '@platform/sync-engine-server/process-mutations-batch';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import {
  AUTH,
  NOW,
  noteRow,
  openFinalSavepoint,
} from './final-savepoint-fixture';

const FAULTS = [
  { name: 'earlier observability', stage: 'observability', at: 1 },
  { name: 'late observability', stage: 'observability', at: 2 },
  { name: 'late fanout', stage: 'fanout', at: 1 },
] as const;

for (const driver of ['sqlite', 'postgres'] as const)
  for (const { name, stage, at } of FAULTS)
    test(`${name} failure rolls the entire HTTP batch back before acknowledgement (${driver})`, async () => {
      const h = await openFinalSavepoint(driver);
      try {
        h.arm(stage, at);
        const rows = [noteRow('milk', 1), noteRow('bread', 2)];
        expect((await h.send(rows)).status).toBe(503);
        expect(await h.notes()).toEqual([]);
        expect(await h.markers()).toEqual([]);
        expect(await h.rejections()).toEqual([]);
        expect(await h.observations()).toEqual([]);
        expect(h.publications).toEqual([]);
        h.arm('none');
        expect((await h.send(rows)).status).toBe(200);
        expect((await h.notes()).map((row) => row.body)).toEqual([
          'milk',
          'bread',
        ]);
        expect(await h.observations()).toHaveLength(2);
        expect(h.maxDepth()).toBe(1);
      } finally {
        await h.db.disconnect();
      }
    });

test('a fault after the final replay rolls back its retained savepoint with the outer batch', async () => {
  const h = await openFinalSavepoint();
  let id = 0;
  try {
    await expect(
      h.db.transaction((transaction) =>
        processMutationsBatch({
          transaction,
          registry: mutationRegistry([pendingNote]),
          auth: AUTH,
          mutations: [noteRow('milk', 1), noteRow('bread', 2)],
          now: () => NOW,
          createId: () => `id-${++id}`,
          onAfterMutation: (index) => {
            if (index === 1) throw new Error('Final replay boundary fault');
          },
        })
      )
    ).rejects.toThrow('Final replay boundary fault');
    expect(await h.notes()).toEqual([]);
    expect(await h.markers()).toEqual([]);
    expect(await h.observations()).toEqual([]);
    expect(h.maxDepth()).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});
