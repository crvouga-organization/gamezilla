import { beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { LiveSpacePill } from '@platform/ui-client/app-bar';
import { AppFrameChromeProvider } from '@platform/ui-client/app-frame-chrome';
import { Notice } from '@platform/ui-client/notice';
import { preloadSwipeDismiss } from '@platform/ui-client/presence';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import type { ToastPlacement } from '@platform/ui-client/toast-stack';
import { ToastStack } from '@platform/ui-client/toast-stack';
import { ToastProvider, useToast } from '@platform/ui-client/toaster';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { renderUi } from './render';

// The swipe engine loads after first paint; the swipe tests swipe at once.
beforeAll(preloadSwipeDismiss);

test('an alert floats outside the page, never changes it, and closes until it changes', () => {
  const [away, setAway] = createSignal(false);
  renderUi(() => (
    <div data-testid="page">
      <ToastStack>
        <Show when={away()}>
          <Notice tone="info">The host is offline.</Notice>
        </Show>
      </ToastStack>
      <p>Board</p>
    </div>
  ));
  const page = screen.getByTestId('page');
  const before = page.innerHTML;
  const stack = () => document.querySelector('[data-component="ToastStack"]');
  expect(stack()).toBeNull();
  setAway(true);
  flush();
  expect(stack()?.getAttribute('role')).toBe('region');
  expect(stack()?.getAttribute('aria-live')).toBe('polite');
  expect(page.contains(stack())).toBe(false);
  expect(stack()?.textContent).toContain('The host is offline.');
  expect(page.innerHTML).toBe(before);
  fireEvent.click(screen.getByTestId('toast-dismiss'));
  expect(stack()).toBeNull();
  setAway(false);
  flush();
  setAway(true);
  flush();
  expect(stack()).not.toBeNull();
});

test('an alert with its own dismiss shows exactly one close, and the stack keeps its close for alerts without one', () => {
  // regression: alert-shows-two-dismiss-buttons
  const [own, setOwn] = createSignal(true);
  const dismissed: string[] = [];
  renderUi(() => (
    <ToastStack>
      <Notice
        tone="warning"
        onDismiss={own() ? () => dismissed.push('notice') : undefined}
      >
        Your new space wasn't created.
      </Notice>
    </ToastStack>
  ));
  const closes = () =>
    document.querySelectorAll(
      '[data-component="ToastStack"] [data-component="NoticeDismiss"], [data-component="ToastStack"] [data-testid="toast-dismiss"]'
    );
  expect(closes()).toHaveLength(1);
  expect(screen.queryByTestId('toast-dismiss')).toBeNull();
  setOwn(false);
  flush();
  expect(closes()).toHaveLength(1);
  expect(screen.queryByTestId('toast-dismiss')).not.toBeNull();
});

test('alerts rise clear of a live space pill docked above the tab bar', () => {
  // regression: alerts-and-floating-action-overlap-docked-pill
  const [docked, setDocked] = createSignal(true);
  renderUi(() => (
    <AppFrameChromeProvider>
      <Show when={docked()}>
        <LiveSpacePill
          title="Chess"
          label="Return to Chess"
          placement="dock"
          onOpen={() => undefined}
        />
      </Show>
      <ToastStack>
        <Notice tone="warning">Your new space wasn't created.</Notice>
      </ToastStack>
    </AppFrameChromeProvider>
  ));
  const stack = () => document.querySelector('[data-component="ToastStack"]');
  expect(stack()?.hasAttribute('data-docked-pill')).toBe(true);
  setDocked(false);
  flush();
  expect(stack()?.hasAttribute('data-docked-pill')).toBe(false);
});

// regression: toast-dismiss-clipped-inside-short-alert
test('a one-line alert is as tall as the close control that sits in its corner', () => {
  const css = readFileSync(
    new URL(
      '../../../../platform/ui/ui-client/src/toast-stack/toast-stack.module.css',
      import.meta.url
    ),
    'utf8'
  );
  const item = css.slice(
    css.indexOf('.item {'),
    css.indexOf('}', css.indexOf('.item {'))
  );
  expect(item).toContain(
    'min-height: calc(var(--ui-control-size-md) + 2 * var(--ui-space-1))'
  );
});

// regression: two-alert-stacks-lie-over-each-other
test('bottom stacks share one host whatever clears they ask for, the top keeps its own', () => {
  renderUi(() => (
    <>
      <ToastStack>
        <Notice tone="info">The host is offline.</Notice>
      </ToastStack>
      <ToastStack>
        <Notice tone="error">That did not go through.</Notice>
      </ToastStack>
      <ToastStack placement="above-commands">
        <Notice tone="warning">Pick a column.</Notice>
      </ToastStack>
      <ToastStack placement="top">
        <Notice tone="info">Reconnecting.</Notice>
      </ToastStack>
    </>
  ));
  const stacks = [
    ...document.querySelectorAll('[data-component="ToastStack"]'),
  ];
  expect(stacks).toHaveLength(4);
  expect(stacks[0]?.parentElement).toBe(stacks[1]?.parentElement);
  expect(stacks[2]?.parentElement).toBe(stacks[0]?.parentElement);
  expect(stacks[3]?.parentElement).not.toBe(stacks[0]?.parentElement);
});

test('an alert nearer the edge that leaves keeps its room, so the other stays put', () => {
  const [left, setLeft] = createSignal(true);
  const [right, setRight] = createSignal(true);
  renderUi(() => (
    <>
      <ToastStack placement="above-commands">
        <Show when={left()}>
          <Notice tone="info">Left.</Notice>
        </Show>
      </ToastStack>
      <ToastStack placement="above-commands">
        <Show when={right()}>
          <Notice tone="info">Right.</Notice>
        </Show>
      </ToastStack>
    </>
  ));
  const host = document.querySelector(
    '[data-component="ToastStack"]'
  )?.parentElement;
  const places = () => document.querySelectorAll('[data-toast-place]').length;
  expect(host?.children).toHaveLength(2);
  const nearest = host?.firstElementChild?.textContent.includes('Left.')
    ? { leave: setLeft, other: setRight }
    : { leave: setRight, other: setLeft };
  nearest.leave(false);
  flush();
  expect(places()).toBe(1);
  expect(host?.firstElementChild?.hasAttribute('data-toast-place')).toBe(true);
  expect(host?.firstElementChild?.getAttribute('data-placement')).toBe(
    'above-commands'
  );
  nearest.other(false);
  flush();
  expect(places()).toBe(0);
});

test('alerts pile up from the edge they sit on', () => {
  const sheet = readFileSync(
    new URL(
      '../../../../platform/ui/ui-client/src/toast-stack/toast-stack.module.css',
      import.meta.url
    ),
    'utf8'
  );
  expect(sheet).toMatch(/\.host \{[^}]*flex-direction: column-reverse;/);
  expect(sheet).toMatch(
    /\.host\[data-placement="top"\] \{\s*flex-direction: column;/
  );
});

test('changing hosted placement mounts a fresh stack node while keeping ToastReserve intact', () => {
  const [placement, setPlacement] = createSignal<ToastPlacement>('top');
  const [reserve, setReserve] = createSignal(true);
  renderUi(() => (
    <div data-testid="page">
      <ToastStack placement={placement()} reserve={reserve()}>
        <Notice tone="info">
          {placement() === 'top' ? 'Host offline.' : 'Reconnected.'}
        </Notice>
      </ToastStack>
      <p>Stage</p>
    </div>
  ));
  const reserved = document.querySelector(
    '[data-component="ToastStackReserve"]'
  );
  const initialStack = document.querySelector('[data-component="ToastStack"]');
  expect(reserved).not.toBeNull();
  expect(initialStack?.parentElement?.getAttribute('data-toast-host')).toBe(
    'top'
  );

  setPlacement('above-commands');
  setReserve(false);
  flush();

  const updatedStack = document.querySelector('[data-component="ToastStack"]');
  expect(document.querySelector('[data-component="ToastStackReserve"]')).toBe(
    reserved
  );
  expect(updatedStack).not.toBeNull();
  expect(updatedStack).not.toBe(initialStack);
  expect(updatedStack?.parentElement?.getAttribute('data-toast-host')).toBe(
    'bottom'
  );
  expect(updatedStack?.textContent).toContain('Reconnected.');
});

function readToastStackCss(): string {
  return readFileSync(
    new URL(
      '../../../../platform/ui/ui-client/src/toast-stack/toast-stack.module.css',
      import.meta.url
    ),
    'utf8'
  );
}

function swipeRight(target: HTMLElement): void {
  fireEvent(
    target,
    new PointerEvent('pointerdown', {
      bubbles: true,
      pointerId: 1,
      button: 0,
      clientX: 200,
      clientY: 700,
    })
  );
  fireEvent(
    document,
    new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: 1,
      clientX: 340,
      clientY: 700,
    })
  );
  fireEvent(
    document,
    new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 1,
      clientX: 340,
      clientY: 700,
    })
  );
}

function renderToasterProbe(): {
  readonly api: () => ReturnType<typeof useToast>;
} {
  let current: ReturnType<typeof useToast> | undefined;
  function Probe() {
    current = useToast();
    return null;
  }
  renderUi(
    () => (
      <ToastProvider>
        <Probe />
      </ToastProvider>
    ),
    { width: 400, height: 800 }
  );
  return {
    api: () => {
      if (current === undefined) throw new Error('Expected toaster API');
      return current;
    },
  };
}

test('every animation referenced by toast-stack.module.css is defined locally in the CSS module', () => {
  const sheet = readToastStackCss();
  const keyframes = new Set(
    [...sheet.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1] ?? '')
  );
  const animations = [...sheet.matchAll(/animation:\s*([\w-]+)/g)]
    .map((m) => m[1] ?? '')
    .filter((name) => name !== 'none');
  expect(animations.length).toBeGreaterThan(0);
  for (const name of animations) {
    expect(keyframes.has(name)).toBe(true);
  }
  expect(sheet).not.toContain('ui-dialog-enter');
  expect(sheet).not.toContain('ui-dialog-exit');
});

test('bottom toasts detect visible bottom chrome and docked pills while ignoring hidden keep-alive panes', () => {
  const sheet = readToastStackCss();
  expect(sheet).toContain('--ui-safe-area-bottom');
  expect(sheet).toContain('--toast-chrome-lift: var(--ui-space-4);');
  expect(sheet).toContain('.host:has([data-bottom-chrome="commands"])');
  expect(sheet).toContain('.host:has([data-bottom-chrome="bar"])');

  const [showCommands, setShowCommands] = createSignal(false);
  const [showTabBar, setShowTabBar] = createSignal(false);
  const [showToast, setShowToast] = createSignal(false);
  renderUi(() => (
    <div>
      <div hidden>
        <div data-component="AppTabBar" />
        <div data-component="LiveSpacePill" data-placement="dock" />
      </div>
      <Show when={showCommands()}>
        <div data-game-slot="controls">
          <div data-component="GameCommandBar" />
        </div>
      </Show>
      <Show when={showTabBar()}>
        <div data-component="AppTabBar" />
        <div data-component="LiveSpacePill" data-placement="dock" />
      </Show>
      <ToastStack>
        <Show when={showToast()}>
          <Notice tone="success">Saved</Notice>
        </Show>
      </ToastStack>
    </div>
  ));

  const stack = () => document.querySelector('[data-component="ToastStack"]');

  setShowToast(true);
  flush();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBeNull();
  expect(stack()?.hasAttribute('data-docked-pill')).toBe(false);

  setShowToast(false);
  setShowCommands(true);
  flush();
  setShowToast(true);
  flush();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBe('commands');
  expect(stack()?.hasAttribute('data-docked-pill')).toBe(false);

  setShowToast(false);
  setShowTabBar(true);
  flush();
  setShowToast(true);
  flush();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBe('bar');
  expect(stack()?.hasAttribute('data-docked-pill')).toBe(true);
});

test('replacing a live toast alternates data-swap so each replacement animates cleanly', () => {
  const probe = renderToasterProbe();
  const itemOf = () =>
    document.querySelector<HTMLElement>('[data-component="ToastStack"] > div');

  probe.api().success('First');
  flush();
  expect(itemOf()?.getAttribute('data-swap')).toBeNull();

  probe.api().info('Second');
  flush();
  expect(itemOf()?.getAttribute('data-swap')).toBe('odd');

  probe.api().success('Third');
  flush();
  expect(itemOf()?.getAttribute('data-swap')).toBe('even');
});

test('swiping a toast to dismiss resets swipe transforms and engagement before the next toast appears', () => {
  const probe = renderToasterProbe();
  const itemOf = () =>
    document.querySelector<HTMLElement>('[data-component="ToastStack"] > div');

  probe.api().success('First');
  flush();
  const card = document.querySelector<HTMLElement>(
    '[data-component="ToastStack"] [data-component="Notice"]'
  );
  expect(card).not.toBeNull();
  if (card === null) throw new Error('Expected toast notice');
  swipeRight(card);
  flush();
  expect(document.querySelector('[data-component="ToastStack"]')).toBeNull();

  probe.api().success('Second');
  flush();
  const nextItem = itemOf();
  expect(nextItem).not.toBeNull();
  expect(nextItem?.style.transform).toBe('');
  expect(nextItem?.style.opacity).toBe('');
  expect(nextItem?.hasAttribute('data-swipe-engaged')).toBe(false);
  expect(nextItem?.getAttribute('data-swap')).toBeNull();
});

test('above-commands toasts use chrome-aware bottom lift instead of a hardcoded 136px jump', () => {
  const sheet = readToastStackCss();
  expect(sheet).not.toContain('136px');
  expect(sheet).toContain('.host:has([data-bottom-chrome="commands"])');
  expect(sheet).toContain('.host:has([data-bottom-chrome="commands-tools"])');
});

test('above-commands detects bottom chrome mounted after the stack, distinguishes tool rows, and ignores display:none controls', async () => {
  const [showControls, setShowControls] = createSignal(true);
  const [showTools, setShowTools] = createSignal(false);
  const [hideControlsCss, setHideControlsCss] = createSignal(false);

  renderUi(() => (
    <div>
      <ToastStack placement="above-commands">
        <Notice tone="info">Control moved here.</Notice>
      </ToastStack>
      <div
        data-game-fixed="true"
        style={{ display: hideControlsCss() ? 'none' : 'grid' }}
      >
        <Show when={showTools()}>
          <div data-game-tools="" />
        </Show>
        <Show when={showControls()}>
          <div data-game-slot="controls">
            <div data-component="GameCommandBar" />
          </div>
        </Show>
      </div>
    </div>
  ));

  const stack = () => document.querySelector('[data-component="ToastStack"]');
  const settle = async () => {
    flush();
    await Promise.resolve();
    flush();
  };
  flush();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBe('commands');

  setShowTools(true);
  await settle();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBe('commands-tools');

  setHideControlsCss(true);
  await settle();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBeNull();

  setHideControlsCss(false);
  setShowTools(false);
  setShowControls(false);
  await settle();
  expect(stack()?.getAttribute('data-bottom-chrome')).toBeNull();
});

test('ToastStack inside an inactive KeepAlivePane hides its portaled toast and restores it on return', () => {
  const [outerActive, setOuterActive] = createSignal(true);
  const [innerActive, setInnerActive] = createSignal(true);
  renderUi(() => (
    <KeepAlivePane paneId="__tabs__" active={outerActive}>
      <KeepAlivePane paneId="/profile" active={innerActive}>
        <ToastStack>
          <Notice tone="neutral">Choose a new username.</Notice>
        </ToastStack>
      </KeepAlivePane>
    </KeepAlivePane>
  ));

  const stack = () => document.querySelector('[data-component="ToastStack"]');
  expect(stack()?.textContent).toContain('Choose a new username.');

  setInnerActive(false);
  flush();
  expect(stack()).toBeNull();

  setInnerActive(true);
  flush();
  expect(stack()?.textContent).toContain('Choose a new username.');

  setOuterActive(false);
  flush();
  expect(stack()).toBeNull();

  setOuterActive(true);
  flush();
  expect(stack()?.textContent).toContain('Choose a new username.');
});
