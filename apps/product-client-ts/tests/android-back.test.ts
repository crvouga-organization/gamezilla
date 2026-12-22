import { afterEach, expect, test } from 'bun:test';
import { handleBackButton } from '@pkgs/device-capacitor-client-ts/wall-capacitor-navigation';
import { pushEscapeDismissHandler } from '@pkgs/ui-root-shared-ts/escape-dismiss-stack';

const back = history.back;
let wentBack = 0;
history.back = () => {
  wentBack += 1;
};
afterEach(() => {
  wentBack = 0;
  document.body.replaceChildren();
});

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
    handleBackButton(true);
    expect(overlay.isConnected).toBe(false);
    expect(wentBack).toBe(0);
  }
);

test('Android Back closes a dialog that does not hold the focus', () => {
  const overlay = openOverlay('dialog');
  handleBackButton(true);
  expect(overlay.isConnected).toBe(false);
});

test('Android Back leaves the page once nothing is open', () => {
  handleBackButton(true);
  expect(wentBack).toBe(1);
  history.back = back;
});
