import { afterAll, beforeAll, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { tapVisibleAccountBack } from './retained-back-buttons';

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// regression: health-account-back-hits-retained-settings
test('tap presses the visible Account back when Settings keeps a hidden copy', async () => {
  const clicks = await tapVisibleAccountBack('hidden');
  expect(clicks.length).toBeGreaterThan(0);
  expect(clicks.every((id) => id === 'visible-back')).toBe(true);
});
