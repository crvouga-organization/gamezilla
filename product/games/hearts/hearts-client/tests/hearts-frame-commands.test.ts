import { expect, test } from 'bun:test';
import { heartsFrame } from '@product/hearts-client/hearts-frame';

test('Hearts offers no draw by agreement among its commands', () => {
  expect(heartsFrame.drawOffers).toBe(false);
});
