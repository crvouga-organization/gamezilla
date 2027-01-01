import { expect, test } from 'bun:test';
import { compactGeneratedId } from '@platform/uuid-shared/uuid';

test('generated request names retain all sixteen bytes without separators or padding', () => {
  for (const id of [
    'ffffffff-ffff-4fff-bfff-ffffffffffff',
    '00000000-0000-7000-8000-000000000001',
  ]) {
    const key = compactGeneratedId(id);
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const bytes = atob(key.replaceAll('-', '+').replaceAll('_', '/') + '==');
    expect(
      Array.from(bytes)
        .map((b) => b.charCodeAt(0).toString(16).padStart(2, '0'))
        .join('')
    ).toBe(id.replaceAll('-', ''));
  }
});

test('noncanonical generated names keep their spelling', () => {
  for (const id of [
    'request-1',
    'ABCDEFAB-FFFF-4FFF-BFFF-FFFFFFFFFFFF',
    'already-a-short-name',
  ])
    expect(compactGeneratedId(id)).toBe(id);
});
