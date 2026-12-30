import { afterEach, expect, test } from 'bun:test';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('Settings keeps billing and account privacy available without ad controls', () => {
  renderChrome(() => (
    <SettingsScreenView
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

  expect(screen.getByText('Billing')).toBeDefined();
  expect(screen.getByText('Sign-in, devices and privacy')).toBeDefined();
  expect(screen.queryByText(/ad privacy|google ads/i)).toBeNull();
});
