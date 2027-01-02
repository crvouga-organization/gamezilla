import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  SteadyArrival,
  useArrivalHold,
  useCoverAgain,
} from '@platform/ui-client/steady-arrival';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function opened(content: () => JSX.Element, synchronizedWithPaint = true) {
  const harness = createHarnessClock();
  const callbacks = new Map<number, (at: number) => void>();
  let nextId = 0;
  const frame: FramePort = {
    synchronizedWithPaint,
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
    beforePostPaint: () => undefined,
  };
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const view = render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider
        clock={harness.clock}
        timers={harness.timers}
        frame={frame}
      >
        <ThemeProvider fixedLayout={{ width: 1280, height: 800 }}>
          <SteadyArrival>{content()}</SteadyArrival>
        </ThemeProvider>
      </ClockProvider>
    </I18nProvider>
  ));
  flush();
  return {
    arrived: () =>
      view.container
        .querySelector('[data-component="SteadyArrival"]')
        ?.getAttribute('data-arrived') === 'true',
    spinners: () =>
      view.container.querySelectorAll('[data-component="LoadingState"]').length,
    advance: (ms: number) => {
      harness.clock.advance(ms);
      flush();
    },
    paint: () => {
      const queued = [...callbacks.values()];
      callbacks.clear();
      for (const cb of queued) cb(0);
      harness.clock.advance(0);
      flush();
    },
  };
}

function Waits(props: { on: boolean; again?: boolean }): JSX.Element {
  useArrivalHold(() => props.on, props.again);
  return <p>Board</p>;
}

function Replaced(): JSX.Element {
  useCoverAgain();
  return <p>Next</p>;
}

test('a screen with nothing to wait for is shown at once', () => {
  const screen = opened(() => <p>Board</p>);
  expect(screen.arrived()).toBe(true);
  expect(screen.spinners()).toBe(0);
});

test('a screen is shown once its last step has stayed finished for two paints', () => {
  const [first, setFirst] = createSignal(true);
  const [second, setSecond] = createSignal(false);
  const screen = opened(() => (
    <>
      <Waits on={first()} />
      <Waits on={second()} />
    </>
  ));
  expect(screen.arrived()).toBe(false);
  expect(screen.spinners()).toBe(1);
  setFirst(false);
  flush();
  screen.paint();
  expect(screen.arrived()).toBe(false);
  // The next step starts in the gap, so the screen stays covered.
  setSecond(true);
  flush();
  screen.paint();
  screen.paint();
  screen.paint();
  expect(screen.arrived()).toBe(false);
  setSecond(false);
  flush();
  screen.paint();
  screen.paint();
  expect(screen.arrived()).toBe(true);
});

test('a shown screen stays shown through a later wait, unless the wait asks for the cover', () => {
  const [later, setLater] = createSignal(false);
  const [starting, setStarting] = createSignal(false);
  const screen = opened(() => (
    <>
      <Waits on={later()} />
      <Waits on={starting()} again />
    </>
  ));
  setLater(true);
  flush();
  expect(screen.arrived()).toBe(true);
  setLater(false);
  setStarting(true);
  flush();
  expect(screen.arrived()).toBe(false);
  setStarting(false);
  flush();
  screen.paint();
  screen.paint();
  expect(screen.arrived()).toBe(true);
});

test('a wait that replaced the screen covers until it is gone', () => {
  const [replaced, setReplaced] = createSignal(false);
  const screen = opened(() => (
    <Show when={replaced()} fallback={<p>Board</p>}>
      <Replaced />
    </Show>
  ));
  setReplaced(true);
  flush();
  expect(screen.arrived()).toBe(false);
  setReplaced(false);
  flush();
  screen.paint();
  screen.paint();
  expect(screen.arrived()).toBe(true);
});

test('a wait that never ends cannot hide the screen for more than four seconds', () => {
  const screen = opened(() => <Waits on />);
  screen.advance(3999);
  expect(screen.arrived()).toBe(false);
  screen.advance(1);
  expect(screen.arrived()).toBe(true);
});

test('without paints to follow, the screen is never covered', () => {
  expect(opened(() => <Waits on />, false).arrived()).toBe(true);
});
