import { afterEach, expect, mock, test } from 'bun:test';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

function mountSettings(width: number, ready: boolean) {
  const [arrived, setArrived] = createSignal(ready);
  const [enabled, setEnabled] = createSignal(false);
  const onReportBug = mock();
  renderChrome(
    () => (
      <SettingsScreenView
        connectivity="online"
        offline={false}
        notices={
          <Show when={arrived()}>
            <Collection scope="topic" title="Notifications">
              <PreferenceToggle
                title="Notify me on this device"
                value={enabled()}
                change={setEnabled}
              />
            </Collection>
          </Show>
        }
        canViewBilling
        offlinePlay="ready"
        install="share"
        companion={{ busy: true, saved: 2, total: 6 }}
        version="1.0.0"
        bugReportsWaiting={0}
        onReportBug={onReportBug}
        onOfflineChange={() => undefined}
        onNavigate={() => undefined}
      />
    ),
    { width, height: 568 }
  );
  return { onReportBug, setArrived };
}

function headings() {
  return screen.getAllByRole('heading').map((heading) => heading.textContent);
}

test.each([320, 1440])(
  'feedback and available device alerts stay ahead of expanded sound options at %i',
  (width) => {
    const { onReportBug } = mountSettings(width, true);
    const expected = [
      'Settings',
      'Your account',
      'Connection',
      'Help and about',
      'Notifications',
      'Without a connection',
      'Preferences',
      'Sound',
    ];
    expect(headings()).toEqual(expected);
    expect(
      screen.getByText(/Ready to play\./).closest('[aria-live="polite"]')
    ).toBeTruthy();
    const alerts = screen.getByRole('switch', {
      name: 'Notify me on this device',
    });
    fireEvent.click(alerts);
    fireEvent.click(screen.getByRole('button', { name: /Kinds of sound/ }));
    flush();
    expect(
      screen.getByRole('switch', { name: 'Companion voice' })
    ).toBeTruthy();
    expect(alerts.getAttribute('aria-checked')).toBe('true');
    expect(headings()).toEqual(expected);
    fireEvent.click(screen.getByRole('button', { name: /Send feedback/ }));
    expect(onReportBug).toHaveBeenCalledTimes(1);
  }
);

test('late notices append below the last row, so nothing moves', () => {
  const { setArrived } = mountSettings(390, false);
  const before = headings();
  const kinds = screen.getByRole('button', { name: /Kinds of sound/ });
  kinds.focus();
  setArrived(true);
  flush();
  expect(headings()).toEqual([...before, 'Notifications']);
  expect(document.activeElement).toBe(kinds);
  expect(
    screen.getByRole('switch', { name: 'Notify me on this device' })
  ).toBeTruthy();
});
