import { expect, test } from 'bun:test';
import { snapshotOccupancy } from '../scripts/ci-size';

test('pre-checkout demand data preserves worker weights and excludes the current run', () => {
  const queued = [
    { id: 3, path: '.github/workflows/verify-pr.yml' },
    { id: 4, path: '.github/workflows/deploy.yml' },
    { id: 2, path: 'unrelated' },
    { id: 1, path: 'own' },
  ];
  expect(snapshotOccupancy(JSON.stringify(queued), '1')).toBe(27);
  expect(snapshotOccupancy('[]', '1')).toBe(0);
  for (const data of [
    '{}',
    '[null]',
    '[{"id":5}]',
    '[{"id":0,"path":"test"}]',
    JSON.stringify(Array(41).fill(queued[0])),
  ])
    expect(() => snapshotOccupancy(data, '1')).toThrow();
});
