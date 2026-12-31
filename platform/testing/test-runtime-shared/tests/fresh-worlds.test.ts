import { expect, test } from 'bun:test';
import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

test('a world begins without what an earlier one remembered', async () => {
  const pictures = createBoundedCache<string, string>(4);
  const first = await virtualTimeRuntime().open(1);
  pictures.set('alice', 'drawn');
  expect(pictures.get('alice')).toBe('drawn');
  await first.dispose();
  const second = await virtualTimeRuntime().open(1);
  expect(pictures.keys()).toEqual([]);
  await second.dispose();
});
