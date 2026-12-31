import { afterAll, beforeAll, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { tapVisibleAccountBack } from './retained-back-buttons';

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// regression: tap-hits-collapsed-retained-copy
test('tap presses the visible back when a retained copy is collapsed to no size', async () => {
  const clicks = await tapVisibleAccountBack('collapsed');
  expect(clicks.length).toBeGreaterThan(0);
  expect(clicks.every((id) => id === 'visible-back')).toBe(true);
});
