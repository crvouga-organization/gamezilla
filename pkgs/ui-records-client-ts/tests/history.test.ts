import { expect, test } from 'bun:test';
import { createRowReuse, historyRows, recordPlan } from '../src/history-policy';

test('day boundaries and virtual identities survive filtering and appends', () => {
  const reuse = createRowReuse<{ id: string; text: string }>();
  for (const count of [0, 1, 2, 3, 100, 1000]) {
    const clusters = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      text: 'Δ'.repeat(i),
    }));
    const days = ['today', 'yesterday'].map((key) => ({
      key,
      dateLabel: key,
      clusters,
    }));
    const read = () => reuse(historyRows(days, (row) => row.id));
    const rows = read();
    expect(rows).toHaveLength((count + 1) * 2);
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
    const again = read();
    expect(again.every((row, i) => row === rows[i])).toBe(true);
    for (const offset of [0, count + 1]) {
      expect(rows[offset]).toMatchObject({
        kind: 'day',
        leading: offset === 0,
      });
      if (count > 0)
        expect(rows[offset + 1]).toMatchObject({
          place: count === 1 ? 'only' : 'first',
        });
      if (count > 1)
        expect(rows[offset + count]).toMatchObject({ place: 'last' });
      if (count > 2)
        expect(rows[offset + 2]).toMatchObject({ place: 'middle' });
    }
    clusters.push({ id: 'more', text: 'new' });
    const changed = read();
    expect(changed[0]).toBe(rows[0]);
    if (count > 0) expect(changed[count]).not.toBe(rows[count]);
  }
});

test('each source yields stable nonzero scroll estimates', () => {
  for (const source of ['person', 'space'] as const) {
    const plan = recordPlan(source);
    expect(recordPlan(source)).toEqual(plan);
    for (const value of [plan.first, plan.day, plan.entry])
      expect(value).toBeGreaterThan(0);
  }
});
