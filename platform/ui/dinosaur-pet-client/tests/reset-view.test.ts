import { expect, test } from 'bun:test';
import type { Performance } from '../src/performance';
import { isAtDefaultView } from '../src/performance';

test('reset view is disabled only at the default view', () => {
  const idle: Performance = { action: 'idle' };
  expect(isAtDefaultView(idle)).toBe(true);
  expect(isAtDefaultView({ ...idle, zoom: 1.2 })).toBe(false);
  expect(isAtDefaultView({ ...idle, zoom: 0.8 })).toBe(false);
  expect(isAtDefaultView({ ...idle, action: 'wave' })).toBe(false);
  expect(isAtDefaultView({ ...idle, zoom: 1, action: 'idle' })).toBe(true);
});
