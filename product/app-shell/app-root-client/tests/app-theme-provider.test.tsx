import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskSession } from '@platform/ui-semantic-client/testing';

import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
});

test('a saved light preference applies through ThemeProvider while reduced motion still follows the device', async () => {
  const kv = new KvImplInMemory();
  await kv.put(asKeyword('ui.prefs/color-scheme'), {
    [asKeyword('ui.prefs/value')]: 'light',
  });
  const time = createHarnessClock();
  const motion = createMotionPreference(true);
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskSession scope="content" collection={{ width: 320, height: 480 }}>
        <AppPreferences kv={kv} motion={motion}>
          <Observation>Shell</Observation>
        </AppPreferences>
      </TaskSession>
    </ClockProvider>
  ));
  const host = view
    .getByText('Shell')
    .closest('[data-component="ThemeProvider"]');
  expect(host).toHaveAttribute('data-reduced-motion', 'true');
  await Promise.resolve();
  flush();
  expect(host).toHaveAttribute('data-theme', 'light');
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  motion.setReduced(false);
  flush();
  expect(host).not.toHaveAttribute('data-reduced-motion');
});
