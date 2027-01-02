import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createNavigationTransitionRuntime,
  NavigationTransitionProvider,
  useRegisterModalPrefixes,
  useRegisterTabPaths,
} from '@platform/ui-client/navigation-transition';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

function syncedFrame(): FramePort {
  let id = 0;
  return {
    synchronizedWithPaint: true,
    request: () => ++id,
    cancel: () => undefined,
  };
}

test('tab paths and modal prefixes follow the accessors they register', () => {
  const runtime = createNavigationTransitionRuntime('/');
  const [tabs, setTabs] = createSignal<readonly string[]>(['/', '/games']);
  const [modals, setModals] = createSignal<readonly string[]>(['/modal']);
  function Probe(): JSX.Element {
    useRegisterTabPaths(tabs);
    useRegisterModalPrefixes(modals);
    return null;
  }
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={syncedFrame()}>
      <ThemeProvider>
        <NavigationTransitionProvider value={runtime.controller}>
          <Probe />
        </NavigationTransitionProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  expect(runtime.controller.isTabPath('/games')).toBe(true);
  expect(runtime.controller.isTabPath('/more')).toBe(false);
  expect(runtime.controller.isModalPath('/modal/1')).toBe(true);

  setTabs(['/', '/more']);
  setModals(['/sheet']);
  flush();
  expect(runtime.controller.isTabPath('/games')).toBe(false);
  expect(runtime.controller.isTabPath('/more')).toBe(true);
  expect(runtime.controller.isModalPath('/modal/1')).toBe(false);
  expect(runtime.controller.isModalPath('/sheet/1')).toBe(true);

  view.unmount();
  flush();
  expect(runtime.controller.isTabPath('/more')).toBe(false);
  expect(runtime.controller.isModalPath('/sheet/1')).toBe(false);
});
