import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { DesignSystemProvider } from '@platform/design-system-client/testing';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function createManualPaintClock(): {
  harness: ReturnType<typeof createHarnessClock>;
  frame: FramePort;
  beforePostPaintCalls: () => number;
  paintNext: () => void;
} {
  const harness = createHarnessClock();
  const callbacks = new Map<number, (at: number) => void>();
  let nextId = 0;
  let beforePostPaint = 0;
  let nowMs = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    monotonicNow: () => {
      nowMs += 9;
      return nowMs;
    },
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
    beforePostPaint: () => {
      beforePostPaint += 1;
    },
  };
  return {
    harness,
    frame,
    beforePostPaintCalls: () => beforePostPaint,
    paintNext: () => {
      const queued = [...callbacks.values()];
      callbacks.clear();
      for (const cb of queued) cb(0);
      harness.clock.advance(0);
      flush();
    },
  };
}

test('SettingsScreenView stages lower sections across paint frames when synchronized with paint', () => {
  const { harness, frame, beforePostPaintCalls, paintNext } =
    createManualPaintClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });

  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider
        clock={harness.clock}
        timers={harness.timers}
        frame={frame}
      >
        <DesignSystemProvider fixedLayout={{ width: 390, height: 844 }}>
          <TaskSession>
            <SettingsScreenView
              connectivity="online"
              offline={false}
              canViewBilling={true}
              version="1.0.0"
              bugReportsWaiting={0}
              onReportBug={() => undefined}
              onOfflineChange={() => undefined}
              onNavigate={() => undefined}
            />
          </TaskSession>
        </DesignSystemProvider>
      </ClockProvider>
    </I18nProvider>
  ));

  expect(screen.getByTestId('settings-account')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Preferences' })).toBeNull();

  paintNext();
  expect(beforePostPaintCalls()).toBe(1);
  expect(screen.getByRole('heading', { name: 'Preferences' })).toBeTruthy();
  expect(screen.queryByRole('slider', { name: 'Volume' })).toBeNull();

  paintNext();
  expect(beforePostPaintCalls()).toBe(2);
  expect(screen.getByRole('slider', { name: 'Volume' })).toBeTruthy();
  expect(screen.queryByTestId(Handles.settingsAbout)).toBeNull();

  paintNext();
  expect(beforePostPaintCalls()).toBe(3);
  expect(screen.getByTestId(Handles.settingsConnection)).toBeTruthy();
  expect(screen.getByTestId(Handles.settingsAbout)).toBeTruthy();
});
