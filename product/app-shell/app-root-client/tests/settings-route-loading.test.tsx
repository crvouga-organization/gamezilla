import { afterEach, expect, test } from 'bun:test';
import { SettingsLoading } from '@product/app-root-client/more';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

// regression: health-settings-deferred-boot-spinner
test('Settings keeps its title and Back while its code arrives, without a boot spinner', () => {
  renderChrome(() => <SettingsLoading />);
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  expect(screen.queryByTestId(Handles.bootLoading)).toBeNull();
  expect(document.querySelector('[data-activity-indicator]')).toBeNull();
});
