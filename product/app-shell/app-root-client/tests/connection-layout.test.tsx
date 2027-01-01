import { afterEach, expect, test } from 'bun:test';
import { CurrentValue } from '@platform/ui-semantic-client/semantic-status';
import type { ConnectionCause } from '@product/app-root-client/connection-cause';
import { ConnectionScreenView } from '@product/app-root-client/connection-screen-view';
import { isolateName } from '@product/app-root-shared/i18n-boot';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('connection explanations keep their space when the check completes', () => {
  const [cause, setCause] = createSignal<ConnectionCause>('checking');
  renderChrome(() => (
    <ConnectionScreenView
      cause={cause()}
      lastSyncedAtMs={null}
      perfEnabled={false}
      onCheckAgain={() => Promise.resolve(cause())}
      onNavigate={() => undefined}
    />
  ));
  const checking = screen.getByText(/Checking whether/);
  const connected = screen.getByText(
    `${isolateName(PRODUCT_NAME)} can be reached.`
  );
  expect(checking.getAttribute('aria-hidden')).toBe('false');
  expect(connected.getAttribute('aria-hidden')).toBe('true');

  setCause('connected');
  flush();

  expect(checking.getAttribute('aria-hidden')).toBe('true');
  expect(connected.getAttribute('aria-hidden')).toBe('false');
  expect(connected.parentElement).toBe(checking.parentElement);
});

test('a longer status uses the same leading edge in the value column', () => {
  const [value, setValue] = createSignal('Not yet');
  renderChrome(() => <CurrentValue value={value()} />);
  const label = screen.getByText('Not yet');
  expect(label.classList.contains('text-start')).toBe(true);

  setValue('Dec 6, 2026, 10:24 AM');
  flush();

  expect(screen.getByText('Dec 6, 2026, 10:24 AM')).toBe(label);
});

test('a connection check updates one polite status without reading every possible explanation', () => {
  const [cause, setCause] = createSignal<ConnectionCause>('checking');
  renderChrome(() => (
    <ConnectionScreenView
      cause={cause()}
      lastSyncedAtMs={null}
      perfEnabled={false}
      onCheckAgain={() => Promise.resolve(cause())}
      onNavigate={() => undefined}
    />
  ));
  const status = screen.getByText('Checking…', { selector: '[role="status"]' });
  expect(status.getAttribute('aria-live')).toBe('polite');
  expect(status.getAttribute('aria-atomic')).toBe('true');
  for (const next of ['deviceOffline', 'connected'] as const) {
    setCause(next);
    flush();
    expect(status.isConnected).toBe(true);
    expect(status.textContent).toBe(
      next === 'connected' ? 'Connected' : 'This device is offline'
    );
  }
});
