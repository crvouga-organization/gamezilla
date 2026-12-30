import { expect, test } from 'bun:test';
import { offerWelcomeDue } from '@product/billing-client/offer-welcome-state';

test('a new trialing subscription is welcomed once', () => {
  expect(offerWelcomeDue({ state: 'trialing', welcomed: false })).toBe(true);
  expect(offerWelcomeDue({ state: 'active', welcomed: false })).toBe(true);
  expect(offerWelcomeDue({ state: 'trialing', welcomed: true })).toBe(false);
});

test('an account without a subscription and a subscription still loading are not welcomed', () => {
  expect(offerWelcomeDue({ state: 'none', welcomed: false })).toBe(false);
  expect(offerWelcomeDue({ state: 'loading', welcomed: false })).toBe(false);
  expect(offerWelcomeDue({ state: 'ended', welcomed: false })).toBe(false);
  expect(offerWelcomeDue({ state: 'confirming', welcomed: false })).toBe(false);
});
