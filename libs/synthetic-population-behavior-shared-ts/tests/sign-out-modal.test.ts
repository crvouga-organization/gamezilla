import { expect, test } from 'bun:test';
import { logOutThroughUi } from '@libs/synthetic-population-behavior-shared-ts/application-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { stubDriver, stubNode } from './automation-driver';

test('sign-out waits for the dismissed success surface to release the screen', async () => {
  // regression: sign-out-dismissal-still-covers-screen
  const waiting = Promise.withResolvers<undefined>();
  const closing = Promise.withResolvers<undefined>();
  let signedOut = false;
  let dismissed = false;
  let modalVisible = true;
  const driver = stubDriver((id) =>
    stubNode({
      isVisible: () =>
        new Promise((resolve) => {
          resolve(
            id === Handles.authSignOutModal
              ? modalVisible
              : (id === Handles.accountSignIn ||
                  id === Handles.authSignOutDone) &&
                  signedOut
          );
        }),
      tap: () => {
        if (id === Handles.authSignOutConfirm) signedOut = true;
        if (id === Handles.authSignOutDone) dismissed = true;
        return Promise.resolve();
      },
      wait: async (state, options) => {
        if (id !== Handles.authSignOutModal || state !== 'hidden') return;
        if (options?.visibleOr?.includes(Handles.authSignOutDone)) return;
        expect(dismissed).toBe(true);
        waiting.resolve(undefined);
        await closing.promise;
        modalVisible = false;
      },
    })
  );
  const operation = logOutThroughUi(driver);
  try {
    expect(
      await Promise.race([
        waiting.promise.then(() => 'waiting'),
        operation.then(() => 'returned'),
      ])
    ).toBe('waiting');
    expect(modalVisible).toBe(true);
  } finally {
    closing.resolve(undefined);
    await operation;
  }
  expect(modalVisible).toBe(false);
});

test('the signed-out screen can replace the pending confirmation', async () => {
  // regression: sign-out-dialog-replaced-during-submit
  let modalVisible = true;
  const driver = stubDriver((id) =>
    stubNode({
      isVisible: () =>
        new Promise((resolve) => {
          resolve(id === Handles.authSignOutModal && modalVisible);
        }),
      tap: () =>
        new Promise<void>((resolve) => {
          expect(id).not.toBe(Handles.authSignOutDone);

          resolve();
        }),
      wait: (state, options) => {
        if (id === Handles.authSignOutModal && modalVisible) {
          expect(state).toBe('hidden');
          expect(options?.visibleOr).toEqual([Handles.authSignOutDone]);
          modalVisible = false;
        }
        return Promise.resolve();
      },
    })
  );
  await logOutThroughUi(driver);
  expect(modalVisible).toBe(false);
});

test.each([true, false])(
  'an unavailable Done button is accepted only if the sign-out dialog closed (%s)',
  async (closedDuringTap) => {
    let open = true;
    const failedTap = new Error('The Done button disappeared during the tap');
    const driver = stubDriver((id) =>
      stubNode({
        isVisible: () =>
          Promise.resolve(
            id === Handles.authSignOutModal
              ? open
              : id === Handles.authSignOutDone
          ),
        tap: () => {
          if (id === Handles.authSignOutDone) {
            open = !closedDuringTap;
            return Promise.reject(failedTap);
          }
          return Promise.resolve();
        },
        wait: () => Promise.resolve(),
      })
    );
    const operation = logOutThroughUi(driver);
    if (closedDuringTap) await operation;
    else await expect(operation).rejects.toBe(failedTap);
    expect(open).toBe(!closedDuringTap);
  }
);
