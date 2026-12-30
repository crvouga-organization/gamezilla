import { expect, test } from 'bun:test';
import {
  dismissOfferWelcomeOn,
  type PersonUi,
} from '@product/billing-harness/billing-gestures';
import { Handles } from '@product/test-ids-shared/handles';

function personSeeing(welcomeShown: boolean) {
  const taps: string[] = [];
  let shown = welcomeShown;
  const node = (testId: string) => ({
    isVisible: () =>
      Promise.resolve(testId === Handles.billingOfferWelcome && shown),
    tap: () => {
      taps.push(testId);
      if (testId === Handles.billingOfferWelcomeContinue) shown = false;
      return Promise.resolve();
    },
    expect: {
      hidden: () =>
        shown
          ? Promise.reject(new Error('the welcome is still showing'))
          : Promise.resolve(),
    },
  });
  const ui: PersonUi = { get: node };
  return { ui, taps };
}

// regression: billing-harness-offer-welcome-blocks-taps
test('a person presses Continue on the welcome dialog before anything behind it', async () => {
  const { ui, taps } = personSeeing(true);
  await dismissOfferWelcomeOn(ui);
  expect(taps).toEqual([Handles.billingOfferWelcomeContinue]);
});

test('a person who is not shown the welcome presses nothing', async () => {
  const { ui, taps } = personSeeing(false);
  await dismissOfferWelcomeOn(ui);
  expect(taps).toEqual([]);
});
