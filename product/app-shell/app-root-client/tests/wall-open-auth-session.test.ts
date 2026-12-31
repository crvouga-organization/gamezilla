import { expect, spyOn, test } from 'bun:test';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createWallOpenAuthSession,
  LEAVES_WITHIN_MS,
} from '@product/app-root-client/wall-open-auth-session';

// regression: social-auth-popup-blocked
test('OAuth navigates the current tab when an integrated browser blocks popups', async () => {
  const navigations: string[] = [];
  const open = spyOn(window, 'open').mockImplementation(() => {
    throw new Error(
      'Popup window was blocked by the browser or failed to open.'
    );
  });
  const assign = spyOn(window.location, 'assign').mockImplementation((url) => {
    navigations.push(String(url));
  });
  try {
    const launch =
      'http://localhost:3000/api/auth/oauth/launch?provider=google&callbackUrl=http%3A%2F%2Flocalhost%3A3000%2Fsso-callback';
    let settled = false;
    const pending = createWallOpenAuthSession(createHarnessClock().timers)(
      launch,
      'http://localhost:3000/sso-callback'
    );
    void pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      }
    );

    await Promise.resolve();
    expect(navigations).toEqual([launch]);
    expect(settled).toBe(false);
  } finally {
    open.mockRestore();
    assign.mockRestore();
  }
});

function leaveForApple() {
  const assign = spyOn(window.location, 'assign').mockImplementation(
    () => undefined
  );
  const { clock, timers } = createHarnessClock();
  const { page, comeBack } = createInMemoryPage();
  const told: unknown[] = [];
  const answer = createWallOpenAuthSession(timers, page)(
    'http://localhost:3000/api/auth/oauth/launch?provider=apple',
    'http://localhost:3000/sso-callback'
  ).then((result) => void told.push(result));
  assign.mockRestore();
  return { clock, comeBack, told, answer };
}

// regression: going-back-from-a-provider-left-the-sign-in-hanging
test('a person who goes back from the provider to the page they left has called it off', async () => {
  const { clock, comeBack, told, answer } = leaveForApple();
  comeBack(false);
  await Promise.resolve();
  expect(told).toEqual([]);
  comeBack(true);
  await answer;
  expect(told).toEqual([{ type: 'cancel' }]);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('a person who stays on the page after all can start again', async () => {
  const { clock, told, answer } = leaveForApple();
  clock.advance(LEAVES_WITHIN_MS - 1);
  await Promise.resolve();
  expect(told).toEqual([]);
  clock.advance(1);
  await answer;
  expect(told).toEqual([{ type: 'cancel' }]);
});
