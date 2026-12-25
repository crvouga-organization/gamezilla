import { afterEach, expect, test } from 'bun:test';
import { DiagnosticsSection } from '@product/app-root-client/diagnostics-section';
import { PerformanceSettingsScreenView } from '@product/app-root-client/performance-screen-view';
import { EMPTY_PERF_SNAPSHOT } from '@product/app-root-shared/types';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('PerformanceSettingsScreenView describes the monitor in plain user language', () => {
  renderChrome(() => (
    <PerformanceSettingsScreenView
      enabled={false}
      metrics={EMPTY_PERF_SNAPSHOT}
      onEnabledChange={() => undefined}
    />
  ));
  expect(screen.queryByText(/Shows frame rate/)).toBeNull();
  screen.getByRole('button', { name: 'Performance monitor' }).click();
  flush();
  expect(
    screen.getByText(
      'Shows frame rate and responsiveness at the top of the screen.'
    )
  ).toBeTruthy();
  expect(screen.queryByText(/FPS|INP|jank/)).toBeNull();
});

test('DiagnosticsSection labels app configuration without developer jargon', () => {
  renderChrome(() => (
    <DiagnosticsSection perfEnabled={false} onNavigate={() => undefined} />
  ));
  expect(screen.getByText('App configuration')).toBeTruthy();
  expect(screen.queryByText('Client config')).toBeNull();
});
