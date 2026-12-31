import { expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { contentBelow, LoadingState } from '@platform/ui-client/loading-state';
import { Tabs } from '@platform/ui-client/tabs';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { fireEvent, render } from '@solidjs/testing-library';
import { Show } from 'solid-js';

// regression: a-loading-tab-pushed-the-page-down
test('a tab that starts to load does not share the page with the tab before it', () => {
  const view = render(() => (
    <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <Tabs
          aria-label="Profile"
          keepMounted
          defaultValue="stats"
          items={[
            { value: 'matches', label: 'Matches' },
            { value: 'stats', label: 'Stats' },
          ]}
        >
          {(value) => (
            <Show when={value === 'matches'} fallback={<p>No rankings yet</p>}>
              <LoadingState />
            </Show>
          )}
        </Tabs>
      </ThemeProvider>
    </I18nProvider>
  ));
  const stats = view.getByText('No rankings yet').closest('[role="tabpanel"]');
  expect(stats?.classList.contains('hidden')).toBe(false);
  fireEvent.click(view.getByRole('tab', { name: 'Matches' }));
  expect(stats?.classList.contains('hidden')).toBe(true);
  const wait = view.container.querySelector('[data-component="LoadingState"]');
  if (wait === null) throw new Error('expected a loading match history');
  fireEvent.click(view.getByRole('tab', { name: 'Stats' }));
  expect(stats?.classList.contains('hidden')).toBe(false);
  expect(wait.isConnected).toBe(true);
  expect(contentBelow(wait)).toBeNull();
});
