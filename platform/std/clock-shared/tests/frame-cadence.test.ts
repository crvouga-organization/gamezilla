import { expect, test } from 'bun:test';
import { frameCadence } from '../src/frame-cadence';

test.each([60, 90, 120])(
  'gaps are judged at a sustained %i Hz cadence',
  (hz) => {
    const missed = frameCadence();
    const frame = 1000 / hz;
    for (let i = 0; i < 120; i++) expect(missed(frame)).toBe(0);
    expect(missed(frame * 2)).toBe(1);
    expect(missed(frame * 5)).toBe(4);
    expect(missed(Number.NaN)).toBe(0);
    expect(missed(0)).toBe(0);
  }
);
test('a single short callback interval cannot switch the cadence, and refresh reductions settle', () => {
  const missed = frameCadence();
  missed(8);
  expect(missed(17)).toBe(0);
  for (let i = 0; i < 20; i++) missed(8);
  expect(missed(17)).toBe(1);
  for (let i = 0; i < 90; i++) missed(17);
  expect(missed(17)).toBe(0);
});
