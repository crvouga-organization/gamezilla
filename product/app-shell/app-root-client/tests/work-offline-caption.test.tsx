import { afterEach, expect, test } from 'bun:test';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

function mountSettings(
  offline: boolean,
  connectivity: () => 'online' | 'pending' = () => 'online'
): void {
  renderChrome(() => (
    <SettingsScreenView
      connectivity={connectivity()}
      offline={offline}
      canViewBilling={false}
      version="1.0.0"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
    />
  ));
}

test('connection changes keep the label space and expose only the current status', () => {
  const [status, setStatus] = createSignal<'online' | 'pending'>('pending');
  mountSettings(false, status);
  const row = screen.getByTestId(Handles.settingsConnection);
  const current = () =>
    row.querySelector('[data-value-explanations] [aria-hidden="false"]');
  expect(current()?.textContent).toBe('Syncing');
  const widest = screen.getByText('Sync issue');
  expect(widest.getAttribute('aria-hidden')).toBe('true');
  setStatus('online');
  flush();
  expect(current()?.textContent).toBe('Online');
  expect(row.contains(widest)).toBe(true);
});

// regression: work-offline-silent-on-multiplayer
test('online, the row says turning it on pauses multiplayer', () => {
  mountSettings(false);
  expect(screen.getByText('Work offline')).toBeTruthy();
  expect(
    screen.getByText('Pause sync and multiplayer on this device')
  ).toBeTruthy();
  const toggle = screen.getByRole('switch', { name: 'Work offline' });
  expect(toggle.getAttribute('aria-checked')).toBe('false');
});

// regression: work-offline-silent-on-multiplayer
test('offline, the row says multiplayer is paused', () => {
  mountSettings(true);
  expect(screen.getByText('Sync and multiplayer are paused')).toBeTruthy();
  const toggle = screen.getByRole('switch', { name: 'Work offline' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
});

// regression: work-offline-looks-like-a-preference
test('the switch sits in its own Connection group that says what it ends', () => {
  mountSettings(false);
  expect(screen.getByText('Connection')).toBeTruthy();
  expect(
    screen.getByText('Pause sync and multiplayer on this device')
  ).toBeTruthy();
  expect(screen.queryByText('Look, sound and connection')).toBeNull();
});

// regression: work-offline-needs-a-paragraph
test('the one caption explains the switch, with no paragraph under it', () => {
  mountSettings(false);
  expect(screen.queryByText(/nobody can play with you/)).toBeNull();
  expect(screen.queryByText(/until you go back online/)).toBeNull();
});

// regression: settings-label-column-wraps
test('on a desktop every settings group says what it holds in a short line', () => {
  renderChrome(
    () => (
      <SettingsScreenView
        connectivity="online"
        offline={false}
        canViewBilling={false}
        version="1.0.0"
        bugReportsWaiting={0}
        onReportBug={() => undefined}
        onOfflineChange={() => undefined}
        onNavigate={() => undefined}
      />
    ),
    { width: 1440, height: 900 }
  );
  expect(screen.getByText('Online play and sync')).toBeTruthy();
  const descriptions = [
    ...document.querySelectorAll(
      '[data-component="MenuSection"][data-layout="aside"] p'
    ),
  ].map((node) => node.textContent ?? '');
  expect(descriptions.length).toBeGreaterThan(2);
  for (const text of descriptions) expect(text.length).toBeLessThanOrEqual(24);
});

test('the companion count holds the finished count\u2019s room while it climbs', () => {
  renderChrome(() => (
    <SettingsScreenView
      connectivity="online"
      offline={false}
      companion={{ saved: 0, total: 120, busy: true }}
      canViewBilling={false}
      version="1.0.0"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
    />
  ));
  expect(screen.getByText('0 of 120').getAttribute('aria-hidden')).toBe(
    'false'
  );
  expect(screen.getByText('120 of 120').getAttribute('aria-hidden')).toBe(
    'true'
  );
});

// regression: companion-count-says-zero-of-zero
test('the companion count is left out until the number of recordings is known', () => {
  const [total, setTotal] = createSignal(0);
  renderChrome(() => (
    <SettingsScreenView
      connectivity="online"
      offline={false}
      companion={{ saved: 0, total: total(), busy: true }}
      canViewBilling={false}
      version="1.0.0"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
    />
  ));
  expect(screen.getByText('Checking recordings…')).toBeTruthy();
  expect(screen.queryAllByText(/^\d+ of \d+$/)).toEqual([]);
  setTotal(80);
  flush();
  expect(screen.getByText('0 of 80')).toBeTruthy();
});
