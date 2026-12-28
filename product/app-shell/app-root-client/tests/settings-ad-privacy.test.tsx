import { afterEach, expect, mock, test } from 'bun:test';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('Ad privacy announces opening and failure, blocks repeat taps and lets you retry', async () => {
  const pending = Promise.withResolvers<void>();
  const open = mock(() => Promise.resolve()).mockImplementationOnce(
    () => pending.promise
  );
  renderChrome(() => (
    <SettingsScreenView
      onOpenAdPrivacy={open}
      connectivity="online"
      offline={false}
      canViewBilling
      version="1.0.0"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
    />
  ));

  const choices = screen.getByRole('button', { name: /Ad privacy choices/ });
  fireEvent.click(choices);
  fireEvent.click(choices);
  flush();
  expect(open).toHaveBeenCalledTimes(1);
  expect(choices.hasAttribute('disabled')).toBe(true);
  const status = screen.getByText('Opening your choices…');
  expect(status.getAttribute('role')).toBe('status');

  pending.reject(new Error('Unavailable'));
  expect(
    await screen.findByText('Could not open your choices. Try again.')
  ).toBe(status);
  expect(choices.hasAttribute('disabled')).toBe(false);
  fireEvent.click(choices);
  expect(await screen.findByText('Manage consent for Google ads')).toBe(status);
  expect(open).toHaveBeenCalledTimes(2);
});
