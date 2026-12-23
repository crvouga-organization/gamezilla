import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import sql from '@pkgs/sql-root-shared-ts/sql';
import fc from 'fast-check';
import { applied, drain, queueWith } from './mutation-upload-fixture';

type Fault = 'status' | 'duplicate' | 'missing' | 'foreign' | 'refusal';

async function recover(fault: Fault, size: number, index: number) {
  const db = await queueWith(
    Array.from({ length: size }, (_, n) => JSON.stringify({ n }))
  );
  const calls: string[][] = [];
  try {
    const result = await drain(db, (rows) => {
      calls.push(rows.map((row) => row.id));
      if (calls.length > 1) {
        return Promise.resolve(applied(rows));
      }
      const at = index % rows.length;
      const good = applied(rows);
      const verdicts: unknown[] = [...good.verdicts];
      if (fault === 'status')
        verdicts[at] = {
          mutationId: present(rows[at], 'the faulted row').id,
          status: 'pending',
        };
      if (fault === 'duplicate')
        verdicts[at] = good.verdicts[(at + 1) % rows.length];
      if (fault === 'missing') verdicts.pop();
      if (fault === 'foreign')
        verdicts[at] = { mutationId: 'foreign', status: 'applied' };
      if (fault === 'refusal')
        verdicts[at] = {
          mutationId: present(rows[at], 'the refused row').id,
          status: 'rejected',
        };
      return Promise.resolve(Object.assign({}, good, { verdicts }));
    });
    expect(calls[0]).toEqual(['m-1', 'm-2']);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls.slice(1).flat()).toEqual(
      Array.from({ length: size }, (_, n) => 'm-' + String(n + 1))
    );
    expect(calls).toHaveLength(1 + Math.ceil(size / 2));
    expect(result.errors).toHaveLength(1);
    expect(result.refused).toEqual([]);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL`
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
}

// regression: malformed-mutation-verdict-retires-work
test('an unknown status cannot retire m-1 before a valid acknowledgement', async () => {
  await recover('status', 2, 0);
});

test('malformed batch verdicts preserve every queued write until a complete retry', async () => {
  await assertProperty(
    'malformed mutation verdicts cannot partially acknowledge durable work',
    fc.asyncProperty(
      fc.constantFrom<Fault>(
        'status',
        'duplicate',
        'missing',
        'foreign',
        'refusal'
      ),
      fc.integer({ min: 2, max: 4 }),
      fc.nat({ max: 3 }),
      async (fault, size, position) => {
        return recover(fault, size, position % size);
      }
    )
  );
});

test('malformed topicPushSeqs and rejection meta reject the response before retiring work', async () => {
  for (const badResponse of [
    (good: ReturnType<typeof applied>) => ({
      ...good,
      topicPushSeqs: { '': '1' },
    }),
    (good: ReturnType<typeof applied>) => ({
      ...good,
      topicPushSeqs: { friends: '' },
    }),
    (good: ReturnType<typeof applied>) => ({
      ...good,
      verdicts: good.verdicts.map((v) => ({
        mutationId: v.mutationId,
        status: 'rejected',
        code: 'bad',
        message: 'bad',
        meta: ['not-a-record'],
      })),
    }),
  ]) {
    const db = await queueWith([JSON.stringify({ n: 1 })]);
    let calls = 0;
    try {
      const result = await drain(db, (rows) => {
        calls += 1;
        if (calls > 1) {
          return Promise.resolve(applied(rows));
        }
        return Promise.resolve(badResponse(applied(rows)));
      });
      expect(calls).toBe(2);
      expect(result.errors).toHaveLength(1);
      expect(
        await db.query(
          sql<{
            id: string;
          }>`SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL`
        )
      ).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
});
