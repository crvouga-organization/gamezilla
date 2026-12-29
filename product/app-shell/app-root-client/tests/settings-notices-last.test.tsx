import { afterEach, expect, test } from 'bun:test';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('notices for this device arrive below the last row, so nothing moves', () => {
  const [arrived, setArrived] = createSignal(false);
  renderChrome(() => (
    <SettingsScreenView
      connectivity="online"
      offline={false}
      notices={arrived() ? 'Late' : null}
      canViewBilling={false}
      version="1.0.0"
      bugReportsWaiting={0}
      onReportBug={() => undefined}
      onOfflineChange={() => undefined}
      onNavigate={() => undefined}
    />
  ));
  const before = document.body.textContent;
  expect(before).toContain('About1.0.0');
  setArrived(true);
  flush();
  expect(document.body.textContent).toBe(
    before.replace('About1.0.0', 'About1.0.0Late')
  );
});
