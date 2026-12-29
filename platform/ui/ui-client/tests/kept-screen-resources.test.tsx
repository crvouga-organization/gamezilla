import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { attachElement } from '@platform/ui-client/element-handle';
import { ListEndLoader } from '@platform/ui-client/list-end-loader';
import {
  createMeasure,
  ELEMENT_LAYOUT_EVENT,
} from '@platform/ui-client/measure';
import { createMediaQuery } from '@platform/ui-client/media-query';
import { useRelativeTimeLabel } from '@platform/ui-client/relative-time';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { Tabs } from '@platform/ui-client/tabs';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { useButtonShortcut } from '@platform/ui-client/use-document-shortcuts';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  createElementWidth,
  createKeyedWidths,
} from '../src/create-keyed-widths';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

test('a visited profile panel keeps its DOM but listens only when both it and the screen are showing', () => {
  const [active, show] = createSignal(true);
  const [selected, select] = createSignal('activity');
  const listening = new Set<string>();
  function Panel(props: { name: string }) {
    const matches = createMediaQuery('(hover: hover)', () => ({
      matches: true,
      addEventListener: () => listening.add(props.name),
      removeEventListener: () => listening.delete(props.name),
    }));
    return <input data-testid={props.name} disabled={!matches()} />;
  }
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <KeepAlivePane paneId="profile" active={active}>
        <Tabs
          aria-label="Profile"
          keepMounted
          items={[
            { value: 'activity', label: 'Activity' },
            { value: 'friends', label: 'Friends' },
          ]}
          value={selected()}
        >
          {(name) => <Panel name={name} />}
        </Tabs>
      </KeepAlivePane>
    </ThemeProvider>
  ));
  const input = view.getByTestId('activity');
  expect([...listening]).toEqual(['activity']);
  select('friends');
  flush();
  expect([...listening]).toEqual(['friends']);
  show(false);
  flush();
  select('activity');
  flush();
  expect(listening.size).toBe(0);
  show(true);
  flush();
  expect([...listening]).toEqual(['activity']);
  expect(view.getByTestId('activity')).toBe(input);
});

test('hidden screens keep measured sizes, detach observers and remeasure the same controls on return', () => {
  const { targets, restore } = recordResizeTargets();
  let width = 125;
  const [active, show] = createSignal(true);
  function Controls() {
    const measure = createMeasure();
    const widths = createKeyedWidths();
    const track = widths.track('action');
    const [target, setTarget] = createSignal<HTMLElement | null>(null);
    const barWidth = createElementWidth(target);
    const scroll = createScrollStop();
    return (
      <div
        data-testid="bar"
        ref={(element) => {
          element.getBoundingClientRect = () => new DOMRect(0, 0, width, 60);
          attachElement(measure.target, element);
          track(element);
          setTarget(element);
          scroll.ref(element);
        }}
      >
        {measure.width()} / {widths.width('action')} / {barWidth()}
      </div>
    );
  }
  try {
    const view = render(() => (
      <KeepAlivePane paneId="controls" active={active}>
        <Controls />
      </KeepAlivePane>
    ));
    const bar = view.getByTestId('bar');
    expect(targets()).toHaveLength(4);
    expect(bar).toHaveTextContent('125 / 125 / 125');
    show(false);
    flush();
    expect(targets()).toHaveLength(0);
    width = 420;
    bar.dispatchEvent(new Event(ELEMENT_LAYOUT_EVENT));
    flush();
    expect(bar).toHaveTextContent('125 / 125 / 125');
    show(true);
    flush();
    expect(targets()).toHaveLength(4);
    expect(bar).toHaveTextContent('420 / 420 / 420');
    view.unmount();
    expect(targets()).toHaveLength(0);
  } finally {
    restore();
  }
});

test('hidden panes release media listeners, document shortcuts and pending key pulses', () => {
  const { clock, timers } = createHarnessClock();
  const [active, show] = createSignal(true);
  const listeners = new Set<() => void>();
  let presses = 0;
  let matches = true;
  function Shortcut() {
    const hover = createMediaQuery('(hover: hover)', () => ({
      get matches() {
        return matches;
      },
      addEventListener: (_, listener) => listeners.add(listener),
      removeEventListener: (_, listener) => listeners.delete(listener),
    }));
    const pressed = useButtonShortcut({
      enabled: () => true,
      keys: () => ['x'],
      onTrigger: () => presses++,
    });
    return (
      <span data-testid="state">
        {hover() ? 'mouse' : 'touch'} {pressed() ? 'down' : 'up'}
      </span>
    );
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KeepAlivePane paneId="actions" active={active}>
        <Shortcut />
      </KeepAlivePane>
    </ClockProvider>
  ));
  const press = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    flush();
  };
  press();
  const state = view.getByTestId('state');
  expect(state).toHaveTextContent('mouse down');
  expect(listeners.size).toBe(1);
  show(false);
  flush();
  expect(listeners.size).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
  press();
  expect(presses).toBe(1);
  matches = false;
  show(true);
  flush();
  expect(state).toHaveTextContent('touch up');
  expect(listeners.size).toBe(1);
  press();
  expect(presses).toBe(2);
  view.unmount();
  expect(listeners.size).toBe(0);
  expect(clock.nextDueAt()).toBeNull();
});

test('relative labels skip unchanged ticks and reschedule when their timestamp changes', () => {
  const day = 86_400_000;
  const { clock, timers } = createHarnessClock({ startMs: day * 2 });
  const [at, setAt] = createSignal(new Date(0).toISOString());
  function Timestamp() {
    const ago = useRelativeTimeLabel(at);
    return <span data-testid="ago">{ago()}</span>;
  }
  const view = render(() => (
    <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
      <ClockProvider clock={clock} timers={timers}>
        <Timestamp />
      </ClockProvider>
    </I18nProvider>
  ));
  const label = view.getByTestId('ago');
  expect(label).toHaveTextContent('2d ago');
  expect(clock.nextDueAt()).toBe(day * 3);
  clock.advance(day);
  flush();
  expect(label).toHaveTextContent('3d ago');
  setAt(new Date(clock.now() - 3_600_000).toISOString());
  flush();
  expect(label).toHaveTextContent('1h ago');
  expect(clock.nextDueAt()).toBe(clock.now() + 3_600_000);
  setAt('');
  flush();
  expect(label).toHaveTextContent('just now');
  expect(clock.nextDueAt()).toBeNull();
});

test('nested panes suspend relative timestamps and sample the clock immediately on return', () => {
  const { clock, timers } = createHarnessClock();
  const [outer, showOuter] = createSignal(true);
  const [inner, showInner] = createSignal(false);
  const [at, setAt] = createSignal(new Date(0).toISOString());
  function Timestamp() {
    const ago = useRelativeTimeLabel(at);
    return <span data-testid="ago">{ago()}</span>;
  }
  const view = render(() => (
    <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
      <ClockProvider clock={clock} timers={timers}>
        <KeepAlivePane paneId="tabs" active={outer}>
          <KeepAlivePane paneId="inbox" active={inner}>
            <Timestamp />
          </KeepAlivePane>
        </KeepAlivePane>
      </ClockProvider>
    </I18nProvider>
  ));
  const label = view.getByTestId('ago');
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(60_000);
  showInner(true);
  flush();
  expect(label).toHaveTextContent('1m ago');
  clock.advance(60_000);
  flush();
  expect(label).toHaveTextContent('2m ago');
  showOuter(false);
  flush();
  setAt(new Date(60_000).toISOString());
  clock.advance(180_000);
  flush();
  expect(clock.nextDueAt()).toBeNull();
  expect(label).toHaveTextContent('2m ago');
  showOuter(true);
  flush();
  expect(label).toHaveTextContent('4m ago');
  view.unmount();
  expect(clock.nextDueAt()).toBeNull();
});

test('a hidden list cannot request more rows from an already queued intersection', () => {
  const original = globalThis.IntersectionObserver;
  const [active, show] = createSignal(true);
  const [count, setCount] = createSignal(8);
  const callbacks: (() => void)[] = [];
  let watching = 0;
  let requests = 0;
  class Observer {
    constructor(next: (entries: { isIntersecting: boolean }[]) => void) {
      callbacks.push(() => next([{ isIntersecting: true }]));
    }
    observe() {
      watching++;
    }
    disconnect() {
      watching--;
    }
  }
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: Observer,
  });
  try {
    const view = render(() => (
      <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
        <KeepAlivePane paneId="messages" active={active}>
          <ListEndLoader loadedCount={count()} onReach={() => requests++} />
        </KeepAlivePane>
      </I18nProvider>
    ));
    expect(watching).toBe(1);
    show(false);
    flush();
    setCount(16);
    flush();
    expect(watching).toBe(0);
    callbacks[0]?.();
    expect(requests).toBe(0);
    show(true);
    flush();
    expect(watching).toBe(1);
    callbacks[0]?.();
    callbacks[1]?.();
    expect(requests).toBe(1);
    view.unmount();
    expect(watching).toBe(0);
  } finally {
    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      value: original,
    });
  }
});
