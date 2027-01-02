import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { FullscreenModalScreen } from '@platform/ui-client/fullscreen-modal-screen';
import {
  createNavigationTransitionRuntime,
  NavigationTransitionProvider,
} from '@platform/ui-client/navigation-transition';
import { ScreenStackDeck } from '@platform/ui-client/screen-stack-deck';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSignal, flush, Show } from 'solid-js';
import { createScreenGhostController } from '../src/screen-ghost';

function syncedFrame(): FramePort {
  let id = 0;
  return {
    synchronizedWithPaint: true,
    request: () => ++id,
    cancel: () => undefined,
  };
}

test('modal route prefixes resolve modal presentation on push and pop', () => {
  const runtime = createNavigationTransitionRuntime('/');
  runtime.controller.registerTabPaths(['/', '/profile']);
  runtime.controller.registerModalPrefixes(['/modal']);

  runtime.recordPush('/', '/modal/abc');
  flush();
  expect(runtime.controller.direction()).toBe('push');
  expect(runtime.controller.presentation()).toBe('modal');

  runtime.recordPop('/modal/abc', 1);
  flush();
  expect(runtime.controller.direction()).toBe('pop');
  expect(runtime.controller.presentation()).toBe('modal');

  runtime.recordPush('/', '/more');
  flush();
  expect(runtime.controller.direction()).toBe('push');
  expect(runtime.controller.presentation()).toBe('stack');

  runtime.recordPop('/more', 1);
  flush();
  expect(runtime.controller.direction()).toBe('pop');
  expect(runtime.controller.presentation()).toBe('stack');
});

test('screen ghost prunes hidden nodes and uses modal leave class for modals', () => {
  const host = document.createElement('div');
  const screen = document.createElement('div');
  const visible = document.createElement('span');
  visible.textContent = 'Visible';
  const hidden = document.createElement('div');
  hidden.hidden = true;
  hidden.textContent = 'Hidden';
  screen.append(visible, hidden);
  host.append(screen);
  document.body.append(host);

  try {
    const ghost = createScreenGhostController();
    const unregister = ghost.registerHost(host);
    expect(ghost.captureLeave('pop', '/modal/1', 'modal')).toBe(true);
    const leave = host.querySelector('.screenModalLeave');
    expect(leave).not.toBeNull();
    expect(leave?.textContent).toContain('Visible');
    expect(leave?.textContent).not.toContain('Hidden');
    unregister();
  } finally {
    host.remove();
  }
});

test('FullscreenModalScreen presents with screenModalEnter on compact push', () => {
  const { clock, timers } = createHarnessClock();
  const runtime = createNavigationTransitionRuntime('/');
  runtime.controller.registerModalPrefixes(['/modal']);
  runtime.recordPush('/', '/modal/1');

  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={syncedFrame()}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <NavigationTransitionProvider value={runtime.controller}>
          <FullscreenModalScreen
            dataSet={{ testid: 'modal-screen' }}
            onDismiss={() => undefined}
          >
            <div>Modal body</div>
          </FullscreenModalScreen>
        </NavigationTransitionProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();

  const el = view.getByTestId('modal-screen');
  expect(el.classList.contains('screenModalEnter')).toBe(true);
  expect(runtime.controller.pushPhase()).toBe('entering');

  clock.advance(400);
  flush();
  expect(el.classList.contains('screenModalEnter')).toBe(false);
  expect(runtime.controller.pushPhase()).toBe('idle');
  view.unmount();
});

test('ScreenStackDeck keeps root visible as underlay on push and pops detail left-to-right', () => {
  const { clock, timers } = createHarnessClock();
  const [showingRoot, setShowingRoot] = createSignal(true);

  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={syncedFrame()}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <ScreenStackDeck
          showingRoot={showingRoot}
          rootId="deck-root"
          root={() => <div data-testid="root-view">Root</div>}
        >
          <Show when={!showingRoot()}>
            <div data-testid="detail-view">Detail</div>
          </Show>
        </ScreenStackDeck>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();

  setShowingRoot(false);
  flush();
  const rootPane = view.container.querySelector('[data-tab-pane="deck-root"]');
  expect(rootPane?.classList.contains('screenUnderlay')).toBe(true);
  expect(rootPane?.getAttribute('data-underlay-state')).toBe('pushing');
  expect(view.container.querySelector('.screenPushEnter')).not.toBeNull();

  clock.advance(340);
  flush();
  expect(rootPane?.classList.contains('screenUnderlay')).toBe(false);

  setShowingRoot(true);
  flush();
  expect(rootPane?.classList.contains('screenPopReturn')).toBe(true);
  const ghost = view.container.querySelector('.screenPopLeave');
  expect(ghost).not.toBeNull();
  expect(ghost?.textContent).toContain('Detail');

  clock.advance(340);
  flush();
  expect(rootPane?.classList.contains('screenPopReturn')).toBe(false);
  expect(view.container.querySelector('.screenPopLeave')).toBeNull();
  view.unmount();
});
