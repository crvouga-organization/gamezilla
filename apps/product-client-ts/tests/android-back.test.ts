import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { handleBackButton } from '@pkgs/device-capacitor-client-ts/wall-capacitor-navigation';
import { pushEscapeDismissHandler } from '@pkgs/ui-root-shared-ts/escape-dismiss-stack';

const back = spyOn(history, 'back').mockImplementation(() => undefined);
afterEach(() => {
  back.mockClear();
  document.body.replaceChildren();
});
afterAll(() => back.mockRestore());

function openOverlay(role: string): HTMLElement {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', role);
  overlay.setAttribute('data-open', '');
  overlay.append(document.createElement('button'));
  document.body.append(overlay);
  const forget = pushEscapeDismissHandler(() => {
    overlay.remove();
    forget();
  });
  return overlay;
}

// regression: android-back-ignored-by-dialogs
test.each(['dialog', 'alertdialog', 'menu'])(
  'Android Back closes an open %s and stays on the page',
  (role) => {
    const overlay = openOverlay(role);
    overlay.querySelector('button')?.focus();
    handleBackButton({ canGoBack: true });
    expect(overlay.isConnected).toBe(false);
    expect(back).not.toHaveBeenCalled();
  }
);

test('Android Back closes a dialog that does not hold the focus', () => {
  const overlay = openOverlay('dialog');
  handleBackButton({ canGoBack: true });
  expect(overlay.isConnected).toBe(false);
});

test('Android Back leaves the page once nothing is open', () => {
  handleBackButton({ canGoBack: true });
  expect(back).toHaveBeenCalledTimes(1);
});
