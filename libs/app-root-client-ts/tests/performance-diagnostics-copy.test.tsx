import { afterEach, expect, test } from 'bun:test';
import { DiagnosticsSection } from '@libs/app-root-client-ts/diagnostics-section';
import { PerformanceSettingsScreenView } from '@libs/app-root-client-ts/performance-screen-view';
import { EMPTY_PERF_SNAPSHOT } from '@libs/app-root-shared-ts/types';
import { cleanup, screen } from '@solidjs/testing-library';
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
  expect(
    screen.getByText(
      'Shows frame rate and responsiveness at the top of the screen. Off by default.'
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
